from fastapi.testclient import TestClient

from selfhoard.api import create_app
from selfhoard.hoard_link import fam_know, family


ORIGIN = 'hoard://fixture/document/lighthouse'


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
