"""Use references from the family's central memory as attributed evidence."""

from datetime import date
from urllib.parse import quote

from fastapi import Request

from .hoard_link import fam_know, fam_open, fam_related, family
from .models import SourceInput, StrictModel
from .store import DomainError


class FamilyReference(StrictModel):
    uri: str
    title: str = ''
    locator: str | None = None
    snippet: str = ''


class FamilySearch(StrictModel):
    query: str


class ReviewDeadline(StrictModel):
    day: date
    title: str


def references(rows, locator=None, excluded=()):
    items = []
    seen = set(excluded)
    for row in rows:
        parsed = fam_open.parse(row.get('uri'))
        if not parsed or not parsed['id'] or parsed['uri'] in seen:
            continue
        seen.add(parsed['uri'])
        items.append({
            'uri': parsed['uri'],
            'app': parsed['app'],
            'title': str(row.get('title') or '').strip(),
            'locator': locator or row.get('locator') or parsed['locator'],
            'snippet': row.get('snippet') or '',
        })
    return items


def memory_error(response):
    unavailable = ('hub_down', 'app_down', 'app_missing', 'owner_down', 'not_running')
    return {'items': [], 'error': 'unavailable' if response.get('kind') in unavailable else 'failed'}


def search(query):
    query = query.strip()
    if not query:
        return {'items': []}
    address = fam_open.parse(query)
    if address:
        response = fam_know.get(address['uri'], scope={'sphere': 'personal'}, timeout_s=5)
        key = 'items'
    else:
        response = fam_know.recall(query, scope={'sphere': 'personal'}, limit=12, timeout_s=5)
        key = 'hits'
    if not response.get('ok'):
        return memory_error(response)
    result = response.get('result')
    if not isinstance(result, dict):
        return {'items': [], 'error': 'failed'}
    items = references(result.get(key, []), locator=address['locator'] if address else None)
    return {'items': items, 'cached': bool(response.get('cached'))}


def install(app, store, space_of):
    @app.get(fam_related.RELATED_PATH, include_in_schema=False)
    def related_items(request: Request, uri: str = ''):
        address = fam_open.parse(uri)
        if space_of(request) != 'personal' or not address or (address['app'], address['kind']) != ('dorian', 'source'):
            return fam_related.declined('private')
        archive = store(request)
        try:
            with archive.connect() as db:
                source = archive.get(db, 'sources', address['id'])
        except DomainError:
            return fam_related.declined('private')
        origin = fam_open.parse(source['text'].rstrip().splitlines()[-1])
        if source['kind'] not in ('attributed', 'assistant') or not origin or origin['app'] == 'dorian':
            return fam_related.declined('private')
        response = fam_know.around(origin['uri'], depth=1, timeout_s=5)
        if not response.get('ok'):
            return memory_error(response)
        nodes = response['result'].get('nodes', [])
        return {'ok': True, 'items': references(nodes, excluded={origin['uri'], address['uri']})[:8],
                'cached': bool(response.get('cached'))}

    @app.post('/api/family-sources/search')
    def search_family(data: FamilySearch, request: Request):
        if space_of(request) != 'personal':
            return {'items': [], 'error': 'demo'}
        return search(data.query)

    @app.post('/api/family-sources')
    def save_family_source(data: FamilyReference, request: Request):
        address = fam_open.parse(data.uri)
        if not address or not address['id']:
            raise DomainError('invalid_fields', 422)
        reference = address['uri']
        locator = data.locator or address['locator']
        if locator:
            reference += '#' + quote(locator, safe=':')
        return store(request).add_source(SourceInput(
            title=(data.title.strip() or reference)[:200],
            text=(data.snippet + '\n\n' if data.snippet.strip() else '') + reference,
            kind='attributed',
            author=address['app'],
        ))

    @app.post('/api/sources/{source_id}/review-deadline')
    def create_review_deadline(source_id: str, data: ReviewDeadline, request: Request):
        if space_of(request) != 'personal':
            return {'ok': False, 'reason': 'demo'}
        archive = store(request)
        with archive.connect() as db:
            archive.get(db, 'sources', source_id)
        reference = 'hoard://dorian/source/' + quote(source_id, safe='')
        answer = family.call('kafka', 'deadline_add', {
            'title': data.title,
            'date': data.day.isoformat(),
            'source': 'dorian',
            'external_key': 'review-' + source_id,
            'source_ref': reference,
            'reason': 'Review a source at the date chosen by the owner.',
        }, timeout=8)
        result = answer.get('result')
        if not answer.get('ok') or not isinstance(result, dict) or not result.get('deadline_id'):
            return {'ok': False, 'reason': 'unavailable'}
        return {'ok': True, 'uri': 'hoard://kafka/deadline/' + quote(str(result['deadline_id']), safe='')}

