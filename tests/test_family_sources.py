from fastapi.testclient import TestClient

from selfhoard.api import create_app
from selfhoard.hoard_link import fam_know, family
from selfhoard.models import Archive
from selfhoard.store import Store


ORIGIN = 'hoard://fixture/document/lighthouse'


def test_source_family_links_survive_backup_and_can_be_removed(tmp_path):
    with TestClient(create_app(tmp_path / 'original', test_mode=True)) as client:
        client.get('/api/session')
        client.headers.update({'X-Hoard-Request': '1'})
        source = client.post('/api/sources', json={'title': 'Synthetic reference', 'text': 'Original passage.'}).json()
        endpoint = '/api/sources/' + source['id'] + '/family-links'
        link = {'uri': ORIGIN + '#page:3', 'title': 'Synthetic companion'}
        assert client.put(endpoint, json=link).json() == [link]
        assert client.get(endpoint).json() == [link]
        backup = client.get('/api/export?format=json').json()
        assert client.request('DELETE', endpoint, json={'uri': link['uri']}).json() == []
    restored = Store(tmp_path / 'restored.db')
    restored.restore(Archive.model_validate(backup))
    assert restored.family_links(source['id']) == [link]
    restored.delete_source(source['id'])
    assert 'family_links' not in restored.snapshot()


def test_imports_saved_text_directly_from_original_apps(tmp_path, monkeypatch):
    calls = []

    def call(app, tool, args, **options):
        calls.append((app, tool, args))
        if app == 'links':
            return {'ok': True, 'result': {'title': 'Synthetic article', 'text': 'A saved paragraph.', 'has_more': False}}
        return {'ok': True, 'result': {'document': {'title': 'Synthetic document'},
                                      'pages': [{'page': 3, 'text': 'An extracted passage.', 'chars': 21}]}}

    monkeypatch.setattr(family, 'call', call)
    with TestClient(create_app(tmp_path, test_mode=True)) as client:
        client.get('/api/session')
        client.headers.update({'X-Hoard-Request': '1'})
        link = 'hoard://links/document/article-synthetic-a'
        page = 'hoard://kafka/document/synthetic-b#page:3'
        endpoint = '/api/family-sources/import-original'
        saved = [client.post(endpoint, json={'uri': uri}).json() for uri in (link, page)]
        assert [row['text'] for row in saved] == [
            'A saved paragraph.\n\n' + link, 'An extracted passage.\n\n' + page,
        ]
        assert all(row['kind'] == 'attributed' for row in saved)
        assert client.post(endpoint, json={'uri': link}).json()['id'] == saved[0]['id']
    assert calls[:2] == [
        ('links', 'read_link', {'id': 'synthetic-a', 'offset': 0, 'max_chars': 20_000}),
        ('kafka', 'doc_get', {'doc': 'synthetic-b', 'pages': [3]}),
    ]


def test_imports_saved_meeting_minutes_without_generating_them(tmp_path, monkeypatch):
    calls = []

    def call(app, tool, args, **options):
        calls.append((app, tool, args))
        return {'ok': True, 'result': {
            'status': 'ready', 'title': 'Synthetic meeting', 'summary': 'Summary written in the originating app.',
            'decisions': ['Keep the original conclusion.'],
            'action_items': [{'text': 'Test the prototype.', 'owner': 'Example attendee', 'due': '2040-01-03',
                              'quote': 'I will test the prototype.'}],
        }}

    monkeypatch.setattr(family, 'call', call)
    with TestClient(create_app(tmp_path, test_mode=True)) as client:
        client.get('/api/session')
        client.headers.update({'X-Hoard-Request': '1'})
        uri = 'hoard://talos/digest/meeting-synthetic'
        saved = client.post('/api/family-sources/import-original', json={'uri': uri}).json()
        assert saved['kind'] == 'attributed' and saved['author'] == 'talos'
        assert 'I will test the prototype.' in saved['text']
        assert 'Keep the original conclusion.' in saved['text']
        assert saved['text'].endswith(uri)
    assert calls == [('talos', 'minutes_get', {'minutes_id': 'synthetic', 'generate': False})]


def test_imports_a_person_profile_as_an_attributed_source(tmp_path, monkeypatch):
    calls = []

    def call(app, tool, args, **options):
        calls.append((app, tool, args))
        return {'ok': True, 'result': {
            'id': 'synthetic-person', 'name': 'Fictional cartographer',
            'summary': 'Keeps a collection of imaginary maps.',
            'how_met': 'At an invented exhibition.', 'notes': 'Prefers printed atlases.',
            'facts': [{'key': 'Project', 'value': 'Synthetic star atlas'}],
            'aliases': [{'value': 'unused-fixture-alias'}],
        }}

    monkeypatch.setattr(family, 'call', call)
    with TestClient(create_app(tmp_path, test_mode=True)) as client:
        client.get('/api/session')
        client.headers.update({'X-Hoard-Request': '1'})
        uri = 'hoard://people/person/synthetic-person'
        endpoint = '/api/family-sources/import-original'
        response = client.post(endpoint, json={'uri': uri})
        assert response.status_code == 200
        saved = response.json()
        assert saved['kind'] == 'attributed' and saved['author'] == 'people'
        assert saved['title'] == 'Fictional cartographer'
        assert saved['text'] == ('Fictional cartographer\n\nKeeps a collection of imaginary maps.\n\n'
                                 'At an invented exhibition.\n\nPrefers printed atlases.\n\n'
                                 'Project: Synthetic star atlas\n\n' + uri)
        assert client.post(endpoint, json={'uri': uri}).json()['id'] == saved['id']
    assert calls == [('people', 'get_person', {'person': 'synthetic-person'})] * 2


def test_sends_the_literal_claim_to_its_original_link_as_a_highlight(tmp_path, monkeypatch):
    seen = []

    def call(app, tool, args, **options):
        seen.append((app, tool, args))
        return {'ok': True, 'result': {'id': 'synthetic-highlight'}}

    monkeypatch.setattr(family, 'call', call)
    with TestClient(create_app(tmp_path, test_mode=True)) as client:
        client.get('/api/session')
        client.headers.update({'X-Hoard-Request': '1'})
        source = client.post('/api/family-sources', json={
            'uri': 'hoard://links/document/article-origin#p-3', 'snippet': 'The exact original quotation.',
        }).json()
        claim = client.post('/api/claims', json={
            'source_id': source['id'], 'quote': 'The exact original quotation.',
            'text': 'A separate interpretation.', 'kind': 'inference',
        }).json()
        result = client.post('/api/claims/' + claim['id'] + '/family-highlight', json={}).json()
        assert result == {'ok': True, 'uri': 'hoard://links/highlight/synthetic-highlight'}
    assert seen == [('links', 'add_highlight', {
        'id': 'origin', 'text': 'The exact original quotation.', 'note': 'hoard://dorian/claim/' + claim['id'],
    })]


def test_files_the_literal_quote_with_a_link_back(tmp_path, monkeypatch):
    sent = []

    def call(app, tool, args, **options):
        sent.append((app, tool, args))
        result = {'documents': [{'id': 'synthetic-doc'}]} if len(sent) == 1 else {'duplicate_of': 'synthetic-doc'}
        return {'ok': True, 'result': result}

    monkeypatch.setattr(family, 'call', call)
    with TestClient(create_app(tmp_path, test_mode=True)) as client:
        client.get('/api/session')
        client.headers.update({'X-Hoard-Request': '1'})
        source = client.post('/api/sources', json={
            'title': 'Synthetic field notes', 'text': 'A literal passage. A separate detail.', 'kind': 'attributed',
        }).json()
        claim = client.post('/api/claims', json={
            'source_id': source['id'], 'text': 'A synthetic interpretation.',
            'quote': 'A literal passage.', 'kind': 'inference',
        }).json()
        for _ in range(2):
            filed = client.post('/api/claims/' + claim['id'] + '/family-copy', json={}).json()
            assert filed == {'ok': True, 'uri': 'hoard://kafka/document/synthetic-doc'}
    assert sent == [('kafka', 'doc_add_text', {
        'title': 'Synthetic field notes', 'text': 'A literal passage.\n\nhoard://dorian/claim/' + claim['id'],
        'reason': 'Archive a quote from the personal archive.',
    })] * 2


def test_files_a_reflection_card_with_a_link_back(tmp_path, monkeypatch):
    sent = []

    def call(app, tool, args, **options):
        sent.append((app, tool, args))
        return {'ok': True, 'result': {'documents': [{'id': 'synthetic-memory-doc'}]}}

    monkeypatch.setattr(family, 'call', call)
    with TestClient(create_app(tmp_path, test_mode=True)) as client:
        client.get('/api/session')
        client.headers.update({'X-Hoard-Request': '1'})
        text = 'An invented observation about a star clock.'
        card = client.post('/api/reflection/cards', json={
            'title': 'Synthetic memory', 'text': text, 'attribution': 'attributed',
            'author': 'Fictional diarist',
        }).json()
        client.post('/api/reflection/cards/' + card['id'] + '/review', json={'state': 'confirmed'})
        response = client.post('/api/reflection/cards/' + card['id'] + '/family-copy', json={})
        assert response.json() == {'ok': True, 'uri': 'hoard://kafka/document/synthetic-memory-doc'}
    assert sent == [('kafka', 'doc_add_text', {
        'title': 'Synthetic memory', 'text': text + '\n\nhoard://dorian/card/' + card['id'],
        'reason': 'Archive a reflection card.',
    })]


def test_search_and_file_family_evidence(tmp_path, monkeypatch):
    row = {'uri': ORIGIN, 'title': 'Synthetic lighthouse', 'snippet': 'A synthetic observation.',
           'locator': 'page:2'}
    calls = []

    def recall(query, **options):
        calls.append((query, options['scope']))
        return {'ok': True, 'result': {'hits': [row, row]}}

    def get(uri, **options):
        calls.append((uri, options['scope']))
        return {'ok': True, 'result': {'items': [row]}}

    monkeypatch.setattr(fam_know, 'recall', recall)
    monkeypatch.setattr(fam_know, 'get', get)
    with TestClient(create_app(tmp_path, test_mode=True)) as client:
        client.get('/api/session')
        client.headers.update({'X-Hoard-Request': '1'})
        items = client.post('/api/family-sources/search', json={'query': 'lighthouse'}).json()['items']
        assert items == [row | {'app': 'fixture'}]
        addressed = client.post('/api/family-sources/search', json={'query': ORIGIN + '#page:3'})
        assert addressed.json()['items'][0]['locator'] == 'page:3'
        reference = {key: value for key, value in items[0].items() if key != 'app'}
        saved = client.post('/api/family-sources', json=reference).json()
        repeated = client.post('/api/family-sources', json=reference).json()
        assert saved['kind'] == 'attributed'
        assert saved['author'] == 'fixture'
        assert saved['text'] == 'A synthetic observation.\n\n' + ORIGIN + '#page:2'
        assert repeated['id'] == saved['id'] and repeated['duplicate']
        assert len(client.get('/api/archive').json()['sources']) == 1
        demo = client.post('/api/family-sources/search', json={'query': 'demo'},
                           headers={'X-Hoard-Space': 'demo'})
        assert demo.json() == {'items': [], 'error': 'demo'}
    assert calls == [('lighthouse', {'sphere': 'personal'}), (ORIGIN, {'sphere': 'personal'})]


def test_family_search_results_offer_the_original_at_the_result_page(tmp_path, monkeypatch):
    uri = 'hoard://kafka/document/synthetic-handbook'
    calls = []

    def recall(query, **options):
        return {'ok': True, 'result': {'hits': [
            {'uri': uri, 'title': 'Synthetic handbook', 'locator': 'page:4'},
            {'uri': ORIGIN, 'title': 'Synthetic reference'},
        ]}}

    def call(app, tool, args, **options):
        calls.append((app, tool, args))
        return {'ok': True, 'result': {'document': {'title': 'Synthetic handbook'},
                                      'pages': [{'page': 4, 'text': 'Original fourth page.'}]}}

    monkeypatch.setattr(fam_know, 'recall', recall)
    monkeypatch.setattr(family, 'call', call)
    with TestClient(create_app(tmp_path, test_mode=True)) as client:
        client.get('/api/session')
        client.headers.update({'X-Hoard-Request': '1'})
        document, reference = client.post('/api/family-sources/search', json={'query': 'handbook'}).json()['items']
        assert document['original_uri'] == uri + '#page:4'
        assert 'original_uri' not in reference
        response = client.post('/api/family-sources/import-original', json={'uri': document['original_uri']})
        assert response.status_code == 200
        saved = response.json()
        assert saved['kind'] == 'attributed'
        assert saved['text'] == 'Original fourth page.\n\n' + uri + '#page:4'
    assert calls == [('kafka', 'doc_get', {'doc': 'synthetic-handbook', 'pages': [4]})]


def test_related_reads_only_the_external_address(tmp_path, monkeypatch):
    calls = []

    def around(uri, **options):
        calls.append((uri, options['depth']))
        return {'ok': True, 'result': {'nodes': [
            {'uri': ORIGIN},
            {'uri': 'hoard://fixture/note/companion', 'title': 'Synthetic companion'},
        ]}}

    monkeypatch.setattr(fam_know, 'around', around)
    with TestClient(create_app(tmp_path, test_mode=True)) as client:
        client.get('/api/session')
        client.headers.update({'X-Hoard-Request': '1'})
        private = client.post('/api/sources', json={'title': 'Synthetic private note', 'text': ORIGIN}).json()
        imported = client.post('/api/family-sources', json={'uri': ORIGIN, 'snippet': 'Synthetic excerpt'}).json()
        results = []
        for item in (private, imported):
            results.append(client.get('/api/family/related', params={
                'uri': 'hoard://dorian/source/' + item['id'], 'text': 'Synthetic text that should stay local',
            }).json())
        assert results[0]['reason'] == 'declined'
        assert results[1]['items'][0]['title'] == 'Synthetic companion'
    assert calls == [(ORIGIN, 1)]


def test_schedule_a_followup_in_the_family(tmp_path, monkeypatch):
    calls = []

    def call(app, tool, arguments, **options):
        calls.append((app, tool, arguments))
        return {'ok': True, 'result': {'deadline_id': 'synthetic-review'}}

    monkeypatch.setattr(family, 'call', call)
    with TestClient(create_app(tmp_path, test_mode=True)) as client:
        client.get('/api/session')
        client.headers.update({'X-Hoard-Request': '1'})
        source = client.post('/api/sources', json={'title': 'Synthetic title', 'text': 'Synthetic note'}).json()
        path = '/api/sources/' + source['id'] + '/review-deadline'
        for day in ('2040-01-03', '2040-01-05'):
            result = client.post(path, json={'day': day, 'title': 'Review a Dorian source'}).json()
            assert result == {'ok': True, 'uri': 'hoard://kafka/deadline/synthetic-review'}
    assert [row[:2] for row in calls] == [('kafka', 'deadline_add')] * 2
    assert [row[2]['date'] for row in calls] == ['2040-01-03', '2040-01-05']
    assert {row[2]['external_key'] for row in calls} == {'review-' + source['id']}
    assert {row[2]['source_ref'] for row in calls} == {'hoard://dorian/source/' + source['id']}
    assert 'Synthetic note' not in repr(calls)


def test_schedules_a_reminder_for_the_source_person_with_a_link_back(tmp_path, monkeypatch):
    calls = []

    def call(app, tool, args, **options):
        calls.append((app, tool, args))
        return {'ok': True, 'result': {'reminder': {'id': 'synthetic-reminder'}}}

    monkeypatch.setattr(family, 'call', call)
    with TestClient(create_app(tmp_path, test_mode=True)) as client:
        client.get('/api/session')
        client.headers.update({'X-Hoard-Request': '1'})
        source = client.post('/api/sources', json={
            'title': 'Fictional cartographer', 'kind': 'attributed',
            'text': 'Synthetic profile.\n\nhoard://people/person/synthetic-person',
        }).json()
        response = client.post('/api/sources/' + source['id'] + '/review-deadline', json={
            'day': '2040-01-03', 'title': 'Ask about the next atlas.', 'destination': 'people',
        })
        assert response.json() == {'ok': True, 'uri': 'hoard://people/reminder/synthetic-reminder'}
    assert calls == [('people', 'add_reminder', {
        'person': 'synthetic-person', 'due': '2040-01-03',
        'text': 'Ask about the next atlas.\n\nhoard://dorian/source/' + source['id'],
    })]


def test_publish_and_withdraw_only_the_family_reference(tmp_path, monkeypatch):
    calls = []

    def remember(item, **options):
        calls.append(('publish', item))
        return {'ok': True}

    def restore(uri, **options):
        calls.append(('restore', uri))
        return {'ok': True}

    def silence(uri, **options):
        calls.append(('withdraw', uri))
        return {'ok': False, 'queued': True}

    monkeypatch.setattr(fam_know, 'remember', remember)
    monkeypatch.setattr(fam_know, 'restore', restore)
    monkeypatch.setattr(fam_know, 'silence', silence)
    with TestClient(create_app(tmp_path, test_mode=True)) as client:
        client.get('/api/session')
        client.headers.update({'X-Hoard-Request': '1'})
        source = client.post('/api/family-sources', json={
            'uri': ORIGIN, 'title': 'Synthetic title', 'snippet': 'Synthetic excerpt',
        }).json()
        path = '/api/sources/' + source['id']
        assert client.get(path + '/family-reference').json() == {'available': True, 'published': False}
        assert client.post(path + '/family-reference', json={}).json()['ok']
        assert client.get(path + '/family-reference').json()['published']
        assert client.delete(path).json()['family_reference'] == {'ok': False, 'queued': True}
    uri = 'hoard://dorian/source-reference/' + source['id']
    assert calls == [('publish', {
        'uri': uri, 'kind': 'source-reference', 'title': 'Dorian · Family source reference',
        'source': ORIGIN, 'scope': {'sphere': 'personal'},
    }), ('restore', uri), ('withdraw', uri)]
