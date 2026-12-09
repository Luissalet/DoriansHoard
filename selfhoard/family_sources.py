"""Use references from the family's central memory as attributed evidence."""

from urllib.parse import quote

from fastapi import Request

from .hoard_link import fam_know, fam_open
from .models import SourceInput, StrictModel
from .store import DomainError


class FamilyReference(StrictModel):
    uri: str
    title: str = ''
    locator: str | None = None
    snippet: str = ''


class FamilySearch(StrictModel):
    query: str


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
        reason = response.get('kind')
        return {'items': [], 'error': 'unavailable' if reason in ('hub_down', 'owner_down', 'not_running') else 'failed'}
    result = response.get('result')
    if not isinstance(result, dict):
        return {'items': [], 'error': 'failed'}
    items = []
    seen = set()
    for row in result.get(key, []):
        parsed = fam_open.parse(row.get('uri'))
        if not parsed or not parsed['id'] or parsed['uri'] in seen:
            continue
        seen.add(parsed['uri'])
        items.append({
            'uri': parsed['uri'],
            'app': parsed['app'],
            'title': str(row.get('title') or '').strip(),
            'locator': address['locator'] if address else row.get('locator') or parsed['locator'],
            'snippet': row.get('snippet') or '',
        })
    return {'items': items, 'cached': bool(response.get('cached'))}


def install(app, store, space_of):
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

