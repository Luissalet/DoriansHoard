from fastapi.testclient import TestClient

from selfhoard.api import create_app
from selfhoard.hoard_link import fam_know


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
