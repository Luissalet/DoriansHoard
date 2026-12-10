"""The family route of the comparisons Dorian sends (``POST /family/comparisons/call``).

The apps that judge a comparison (Hyde for style, Pygmalion for procedures) need three things from the request
Dorian sent them: Dorian's own replies, the Atlas files the request names, and a place in the request's Atlas
project for their judgment. They ask Dorian for them here, on the same loopback-only boundary as the rest of Dorian,
so no agent grant in Dorian and no Atlas membership of the judge is needed. Each call is bound to a request Dorian
sent: only the references listed in that request are read, and only its project receives the file (Dorian files it
with its own Atlas membership). Every call is written to the agents audit of the request's space as
``family.<tool>`` with the calling app.
"""

import json
import re

from fastapi import Request
from pydantic import Field

from .card_comparisons import ComparisonInputQuery, comparison_references, read_comparison_input
from .hoard_link import fam_open, family
from .models import StrictModel
from .store import DomainError

TOOLS = ('read_comparison_input', 'atlas_file_preview', 'atlas_file_upload')
APP = re.compile(r'^[a-z][a-z0-9_-]{0,59}$')


class RouteCall(StrictModel):
    request_id: str = Field(min_length=1, max_length=200)
    tool: str
    arguments: dict = Field(default_factory=dict)


def find_request(stores, request_id):
    """The space and the envelope of a request Dorian sent, else ``not_found``."""
    for space, archive in stores.items():
        with archive.connect() as db:
            row = db.execute('SELECT envelope FROM outgoing_comparisons WHERE request_id=?', (request_id,)).fetchone()
            if row:
                return space, archive, json.loads(row['envelope'])
    raise DomainError('not_found', 404)


def caller_of(header):
    value = (header or '').strip().lower()
    return value if APP.match(value) else 'unknown'


def answer(stores, data, atlas_call=None):
    """``{ok, result}`` like a family call; Atlas's own answer is passed through unchanged."""
    atlas_call = atlas_call or family.call
    space, archive, envelope = find_request(stores, data.request_id)
    args = data.arguments
    if data.tool == 'read_comparison_input':
        try:
            query = ComparisonInputQuery.model_validate({'request_id': data.request_id, 'ref': args.get('ref')})
        except ValueError:
            raise DomainError('invalid_arguments', 422) from None
        return space, {'ok': True, 'result': read_comparison_input(archive, query)}
    if data.tool == 'atlas_file_preview':
        file_id, revision = args.get('file_id'), args.get('revision')
        with archive.connect() as db:
            sent = comparison_references(db, data.request_id)
        def listed(ref):
            address = fam_open.parse(ref['uri']) or {}
            return ((address.get('app'), address.get('kind'), address.get('id')) == ('atlas', 'file', file_id)
                    and ref['revision'] == revision)
        if not any(listed(ref) for ref in sent):
            raise DomainError('not_found', 404)
        return space, atlas_call('atlas', 'atlas_file_preview', {'file_id': file_id, 'revision': revision}, timeout=15)
    if data.tool == 'atlas_file_upload':
        project = fam_open.parse(envelope['project']['uri']) or {}
        if args.get('project_id') != project.get('id') or (project.get('app'), project.get('kind')) != ('atlas', 'project'):
            raise DomainError('not_found', 404)
        name = args.get('name')
        if not isinstance(name, str) or not 0 < len(name) <= 120 or re.search(r'[\\/:]|\.\.', name):
            raise DomainError('invalid_arguments', 422)
        return space, atlas_call('atlas', 'atlas_file_upload', args, timeout=30)
    raise DomainError('tool_not_allowed', 403)


def install(app, stores, agents, atlas_call=None):
    @app.post('/family/comparisons/call')
    def comparison_call(data: RouteCall, request: Request):
        """Read a reference of a request Dorian sent, or file the judgment in its project (loopback, no grant)."""
        caller = caller_of(request.headers.get('X-Hoard-App'))
        try:
            space = find_request(stores, data.request_id)[0]
        except DomainError:
            space = None   # not a request Dorian sent: nothing to read, nothing to audit
        outcome = 'ok'
        try:
            result = answer(stores, data, atlas_call)[1]
            if isinstance(result, dict) and result.get('ok') is False:
                outcome = 'refused'
            return result
        except DomainError as error:
            outcome = error.code
            raise
        finally:
            if space:
                with agents.connect() as db:
                    agents.log(db, space, 'family:' + caller,
                               'family.' + (data.tool if data.tool in TOOLS else 'unknown_tool'), outcome)
