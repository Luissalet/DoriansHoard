import pytest
from fastapi.testclient import TestClient
from selfhoard.api import create_app
from selfhoard.speech_rhythm import RhythmInput, speech_rhythm


def test_diarized_pauses_skip_turn_changes_overlaps_and_unlabelled_text():
    rows = [
        (0, 1, 'A', 'Uno dos'), (1.5, 2.5, 'A', 'Tres cuatro'),
        (3, 4, 'B', 'Intervención'), (5, 6, 'A', 'Otra vez'),
        (7, 10, 'A', 'Overlapping'), (8, 8.5, 'B', 'Nested'), (9, 9.5, 'A', 'Nested'),
        (11, 12, None, 'Unlabelled'),
    ]
    transcript = {'segments': [dict(start=s, end=e, speaker=p, text=t) for s, e, p, t in reversed(rows)]}
    result = speech_rhythm(RhythmInput(transcript=transcript))
    assert result['overlapping_marks'] == 3
    a, b, unknown = result['profiles']
    assert a['speaker'] == 'A' and a['pause_count'] == 1 and a['median_pause_seconds'] == 0.5
    assert a['words_per_minute'] == 120 and a['speech_seconds'] == 3
    assert [s['text'] for s in a['samples']] == ['Uno dos', 'Tres cuatro', 'Otra vez']
    assert b['speaker'] == 'B' and b['words'] == 1
    assert a['cadence'] == dict(version='hoard.cadence/v1', words_per_minute=120,
                                median_pause_seconds=0.5, pause_count=1, words=6)
    assert b['cadence'] == dict(version='hoard.cadence/v1', words_per_minute=60,
                                median_pause_seconds=None, pause_count=0, words=1)
    assert unknown['speaker'] == '' and unknown['samples'][0]['text'] == 'Unlabelled'


def test_structured_segment_keys_and_numeric_speaker():
    result = speech_rhythm(RhythmInput(transcript={'segments': [
        dict(start_time=0, end_time=2, speaker_id=0, text='Primer turno'),
        dict(start_time=2, end_time=3, speaker_id=1, text='Segundo'),
    ]}))
    assert [p['speaker'] for p in result['profiles']] == ['0', '1']


def test_word_timing_preview_api_and_scoped_agent_do_not_create_cards(tmp_path):
    data = {'transcript': {'language': 'es', 'engine': 'synthetic', 'words': [
        dict(word=' Hola,', start=0, end=0.4, probability=0.98),
        dict(word=' mundo.', start=0.45, end=1, probability=0.84),
        dict(word=' Seguimos.', start=1.6, end=2, probability=None),
    ]}}
    with TestClient(create_app(tmp_path, test_mode=True)) as client:
        client.get('/api/session')
        client.headers['X-Hoard-Request'] = '1'
        expected = client.post('/api/reflection/speech-rhythm', json=data).json()
        profile, = expected['profiles']
        assert profile['median_pause_seconds'] == 0.6
        assert profile['cadence'] == dict(version='hoard.cadence/v1', words_per_minute=128.6,
                                           median_pause_seconds=0.6, pause_count=1, words=3)
        assert profile['samples'][0] == dict(start=0, end=1, text='Hola, mundo.', min_probability=0.84)
        client.post('/api/agents/switch', json={'enabled': True})
        for scope in ('context.read', 'reflection.read'):
            grant = client.post('/api/agents/grants', json={'name': 'Synthetic', 'scopes': [scope]}).json()
            def preview():
                return client.post('/agent/call', headers={'Authorization': 'Bearer ' + grant['token']},
                                   json={'tool': 'analyze_speech_rhythm', 'arguments': data})
            assert preview().json() == (expected if scope == 'reflection.read' else {'error': 'scope_denied'})
            client.delete('/api/agents/grants/' + grant['id'])
            assert preview().status_code == 401
        assert not client.get('/api/reflection').json()['cards']
        assert not client.get('/api/archive').json()['sources']


@pytest.mark.parametrize('words', [[], [{'word': 'missing', 'start': 0}],
                                   [{'word': 'reversed', 'start': 2, 'end': 1}]])
def test_invalid_timestamps(tmp_path, words):
    with TestClient(create_app(tmp_path, test_mode=True)) as client:
        client.get('/api/session')
        client.headers['X-Hoard-Request'] = '1'
        assert client.post('/api/reflection/speech-rhythm', json={'transcript': {'words': words}}).status_code == 422
