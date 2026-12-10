"""Use references from the family's central memory as attributed evidence."""

from datetime import date
import json
from threading import Lock
from typing import Literal
from urllib.parse import quote

from fastapi import Request

from .hoard_link import fam_know, fam_open, fam_related, family
from .models import FamilyLinkInput, SourceInput, StrictModel
from .store import DomainError


publication_lock = Lock()


class FamilyReference(StrictModel):
    uri: str
    title: str = ''
    locator: str | None = None
    snippet: str = ''


class FamilySearch(StrictModel):
    query: str


class FamilyAddress(StrictModel):
    uri: str


class ReviewDeadline(StrictModel):
    day: date
    title: str
    destination: Literal['kafka', 'people'] = 'kafka'


def references(rows, locator=None, excluded=()):
    items = []
    seen = set(excluded)
    for row in rows:
        parsed = fam_open.parse(row.get('uri'))
        if not parsed or not parsed['id'] or parsed['uri'] in seen:
            continue
        seen.add(parsed['uri'])
        item = {
            'uri': parsed['uri'],
            'app': parsed['app'],
            'title': str(row.get('title') or '').strip(),
            'locator': locator or row.get('locator') or parsed['locator'],
            'snippet': row.get('snippet') or '',
        }
        if original_target(parsed):
            item['original_uri'] = parsed['uri']
            if item['locator']:
                item['original_uri'] += '#' + quote(item['locator'], safe=':')
        items.append(item)
    return items


def memory_error(response):
    unavailable = ('hub_down', 'app_down', 'app_missing', 'owner_down', 'not_running')
    return {'items': [], 'error': 'unavailable' if response.get('kind') in unavailable else 'failed'}


def source_origin(source):
    if source['kind'] not in ('attributed', 'assistant'):
        return None
    origin = fam_open.parse(source['text'].rstrip().splitlines()[-1])
    return origin if origin and origin['id'] and origin['app'] != 'dorian' else None


def published_uri(source_id):
    return 'hoard://dorian/source-reference/' + quote(source_id, safe='')


def withdraw_reference(archive, source_id):
    with publication_lock:
        with archive.connect() as db:
            if not db.execute('SELECT 1 FROM published_source_references WHERE source_id=?', (source_id,)).fetchone():
                return {'ok': True}
        result = fam_know.silence(published_uri(source_id), timeout_s=5)
        if result.get('ok') or result.get('queued'):
            with archive.connect() as db:
                db.execute('DELETE FROM published_source_references WHERE source_id=?', (source_id,))
        return {'ok': bool(result.get('ok')), 'queued': bool(result.get('queued'))}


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


def links_original_id(address):
    if not address or address['app'] != 'links':
        return None
    if address['kind'] == 'link':
        return address['id']
    if address['kind'] == 'document':
        return address['id'].removeprefix('article-').removeprefix('digest-')
    return None


def original_target(address):
    app, kind, object_id = address['app'], address['kind'], address['id']
    if link_id := links_original_id(address):
        return app, link_id
    if (app, kind) in (('kafka', 'document'), ('people', 'person')):
        return app, object_id
    if (app, kind) == ('talos', 'digest') and object_id.startswith('meeting-'):
        if meeting_id := object_id.removeprefix('meeting-'):
            return app, meeting_id
    return None


def meeting_minutes(meeting_id):
    answer = family.call('talos', 'minutes_get', {'minutes_id': meeting_id, 'generate': False}, timeout=8)
    row = answer.get('result')
    if isinstance(row, dict) and row.get('status') in ('not_generated', 'not_ready', 'no_speech'):
        raise DomainError('family_minutes_missing', 422)
    if not answer.get('ok') or not isinstance(row, dict) or row.get('status') != 'ready':
        raise DomainError('family_document_unavailable', 502)
    parts = []
    if row.get('date'):
        parts.append('Fecha / Date: ' + row['date'])
    if row.get('attendees'):
        parts.append('Asistentes / Attendees: ' + ', '.join(row['attendees']))
    if row.get('summary'):
        parts.append(row['summary'])
    actions = []
    for action in row.get('action_items', []):
        context = ' · '.join(filter(None, (action.get('owner'), action.get('counterpart'),
                                          action.get('due') or action.get('due_text'), action.get('t'))))
        line = action['text'] + (f' ({context})' if context else '')
        if action.get('quote'):
            line += '\n  ' + action['quote']
        actions.append(line)
    for label, entries in (
        ('Acuerdos / Decisions', row.get('decisions')),
        ('Tareas / Actions', actions),
        ('Preguntas / Questions', row.get('open_questions')),
    ):
        if entries:
            parts.append(label + '\n' + '\n'.join('- ' + entry for entry in entries))
    return row.get('title'), '\n\n'.join(parts), None, False


def person_profile(person_id):
    answer = family.call('people', 'get_person', {'person': person_id}, timeout=8)
    row = answer.get('result')
    if not answer.get('ok') or not isinstance(row, dict) or row.get('id') != person_id:
        raise DomainError('family_document_unavailable', 502)
    parts = [row['name']]
    parts.extend(row[field] for field in ('summary', 'how_met', 'notes') if row.get(field))
    facts = [fact['key'] + ': ' + fact['value'] for fact in row.get('facts', [])]
    if facts:
        parts.append('\n'.join(facts))
    return row['name'], '\n\n'.join(parts), None, False


def available_document(address):
    target = original_target(address)
    if not target:
        raise DomainError('family_document_unsupported', 422)
    app, object_id = target
    if app == 'links':
        parts, offset = [], 0
        while offset < 98_000:
            answer = family.call('links', 'read_link', {
                'id': object_id, 'offset': offset, 'max_chars': 20_000,
            }, timeout=8)
            row = answer.get('result')
            if not answer.get('ok') or not isinstance(row, dict):
                raise DomainError('family_document_unavailable', 502)
            text = row.get('text') or ''
            parts.append(text)
            if not text or not row.get('has_more'):
                break
            offset += 20_000
        # A JavaScript slice can split a surrogate pair at a page boundary.
        original = ''.join(parts).encode('utf-16-le', 'surrogatepass').decode('utf-16-le', 'replace')
        return row.get('title'), original, address['locator'], bool(row.get('has_more'))

    if app == 'kafka':
        locator = address['locator'] or 'page:1'
        prefix, _, number = locator.partition(':')
        if prefix not in ('page', 'p') or not number.isdecimal() or not int(number):
            raise DomainError('family_page_address', 422)
        page = int(number)
        answer = family.call('kafka', 'doc_get', {'doc': object_id, 'pages': [page]}, timeout=8)
        row = answer.get('result')
        if not answer.get('ok') or not isinstance(row, dict):
            raise DomainError('family_document_unavailable', 502)
        selected = next((entry for entry in row.get('pages', []) if entry.get('page') == page), {})
        text = selected.get('text') or ''
        return (row.get('document') or {}).get('title'), text, f'page:{page}', len(text) < (selected.get('chars') or 0)

    if app == 'talos':
        return meeting_minutes(object_id)
    return person_profile(object_id)


def describe_report_ref(ref):
    uri = ref['uri']
    if ref.get('locator'):
        uri += '#' + quote(ref['locator'], safe=':')
    revision = ref.get('revision')
    return f'{uri} (revisión {revision})' if revision else uri


def file_document(title, text, reference, reason):
    answer = family.call('kafka', 'doc_add_text', {
        'title': title[:160],
        'text': text + '\n\n' + reference,
        'reason': reason,
    }, timeout=12)
    result = answer.get('result')
    if not answer.get('ok') or not isinstance(result, dict):
        return {'ok': False}
    documents = result.get('documents') or []
    document_id = result.get('duplicate_of') or (documents[0].get('id') if documents else None)
    if not document_id:
        return {'ok': False}
    return {'ok': True, 'uri': 'hoard://kafka/document/' + quote(str(document_id), safe='')}


def install(app, store, space_of):
    @app.get('/api/sources/{source_id}/family-links')
    def list_source_links(source_id: str, request: Request):
        return store(request).family_links(source_id)

    @app.put('/api/sources/{source_id}/family-links')
    def save_source_link(source_id: str, data: FamilyLinkInput, request: Request):
        address = fam_open.parse(data.uri)
        if not address or not address['id']:
            raise DomainError('family_link_address', 422)
        uri = address['uri']
        if address['locator']:
            uri += '#' + quote(address['locator'], safe=':')
        archive = store(request)
        archive.save_family_link(source_id, uri, data.title.strip())
        return archive.family_links(source_id)

    @app.delete('/api/sources/{source_id}/family-links')
    def delete_source_link(source_id: str, data: FamilyAddress, request: Request):
        archive = store(request)
        archive.remove_family_link(source_id, data.uri)
        return archive.family_links(source_id)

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
        origin = source_origin(source)
        if not origin:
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

    @app.post('/api/family-sources/import-original')
    def import_original(data: FamilyAddress, request: Request):
        if space_of(request) != 'personal':
            raise DomainError('family_document_demo', 422)
        address = fam_open.parse(data.uri)
        if not address or not address['id']:
            raise DomainError('family_document_unsupported', 422)
        title, text, locator, partial = available_document(address)
        if not text.strip():
            raise DomainError('family_document_empty', 422)
        reference = address['uri'] + ('#' + quote(locator, safe=':') if locator else '')
        room = 100_000 - len(reference) - 2
        source = store(request).add_source(SourceInput(
            title=(title or address['uri'])[:200],
            text=text[:room] + '\n\n' + reference,
            kind='attributed',
            author=address['app'],
        ))
        return source | {'partial': partial or len(text) > room}

    @app.post('/api/claims/{claim_id}/family-copy')
    def file_claim_quote(claim_id: str, request: Request):
        if space_of(request) != 'personal':
            return {'ok': False, 'reason': 'demo'}
        archive = store(request)
        with archive.connect() as db:
            claim = archive.get(db, 'claims', claim_id)
            source = archive.get(db, 'sources', claim['source_id'])
        reference = 'hoard://dorian/claim/' + quote(claim_id, safe='')
        return file_document(source['title'], claim['quote'], reference, 'Archive a quote from the personal archive.')

    @app.post('/api/reflection/cards/{card_id}/family-copy')
    def file_reflection_card(card_id: str, request: Request):
        if space_of(request) != 'personal':
            return {'ok': False, 'reason': 'demo'}
        with store(request).connect() as db:
            row = db.execute('SELECT payload FROM cards WHERE id=?', (card_id,)).fetchone()
            if not row:
                raise DomainError('not_found', 404)
            card = json.loads(row['payload'])
        reference = 'hoard://dorian/card/' + quote(card_id, safe='')
        return file_document(card['title'], card['text'], reference, 'Archive a reflection card.')

    @app.post('/api/claims/{claim_id}/family-highlight')
    def highlight_claim_quote(claim_id: str, request: Request):
        if space_of(request) != 'personal':
            return {'ok': False, 'reason': 'demo'}
        archive = store(request)
        with archive.connect() as db:
            claim = archive.get(db, 'claims', claim_id)
            source = archive.get(db, 'sources', claim['source_id'])
        link_id = links_original_id(source_origin(source))
        if not link_id:
            return {'ok': False}
        answer = family.call('links', 'add_highlight', {
            'id': link_id,
            'text': claim['quote'],
            'note': 'hoard://dorian/claim/' + quote(claim_id, safe=''),
        }, timeout=8)
        result = answer.get('result')
        if not answer.get('ok') or not isinstance(result, dict) or not result.get('id'):
            return {'ok': False}
        return {'ok': True, 'uri': 'hoard://links/highlight/' + quote(str(result['id']), safe='')}

    @app.post('/api/sources/{source_id}/review-deadline')
    def create_review_deadline(source_id: str, data: ReviewDeadline, request: Request):
        if space_of(request) != 'personal':
            return {'ok': False, 'reason': 'demo'}
        archive = store(request)
        with archive.connect() as db:
            source = archive.get(db, 'sources', source_id)
        reference = 'hoard://dorian/source/' + quote(source_id, safe='')
        if data.destination == 'people':
            origin = source_origin(source)
            if not origin or (origin['app'], origin['kind']) != ('people', 'person'):
                return {'ok': False, 'reason': 'unavailable'}
            answer = family.call('people', 'add_reminder', {
                'person': origin['id'],
                'due': data.day.isoformat(),
                'text': data.title.strip() + '\n\n' + reference,
            }, timeout=8)
            result = answer.get('result')
            reminder = result.get('reminder') if isinstance(result, dict) else None
            if not answer.get('ok') or not isinstance(reminder, dict) or not reminder.get('id'):
                return {'ok': False, 'reason': 'unavailable'}
            return {'ok': True, 'uri': 'hoard://people/reminder/' + quote(str(reminder['id']), safe='')}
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

    @app.get('/api/sources/{source_id}/family-reference')
    def reference_state(source_id: str, request: Request):
        archive = store(request)
        with archive.connect() as db:
            source = archive.get(db, 'sources', source_id)
            published = db.execute('SELECT 1 FROM published_source_references WHERE source_id=?', (source_id,)).fetchone()
        return {'available': space_of(request) == 'personal' and source_origin(source) is not None,
                'published': bool(published)}

    @app.post('/api/sources/{source_id}/family-reference')
    def publish_reference(source_id: str, request: Request):
        if space_of(request) != 'personal':
            return {'ok': False}
        archive = store(request)
        with publication_lock:
            with archive.connect() as db:
                source = archive.get(db, 'sources', source_id)
            origin = source_origin(source)
            if not origin:
                return {'ok': False}
            uri = published_uri(source_id)
            result = fam_know.remember({
                'uri': uri,
                'kind': 'source-reference',
                'title': 'Dorian · Family source reference',
                'source': origin['uri'],
                'scope': {'sphere': 'personal'},
            }, timeout_s=5)
            if result.get('ok') or result.get('queued'):
                with archive.connect() as db:
                    db.execute('INSERT OR IGNORE INTO published_source_references VALUES (?)', (source_id,))
                result = fam_know.restore(uri, timeout_s=5)
        return {'ok': bool(result.get('ok')), 'queued': bool(result.get('queued'))}

    @app.delete('/api/sources/{source_id}/family-reference')
    def remove_reference(source_id: str, request: Request):
        return withdraw_reference(store(request), source_id)
