"""The judges of a comparison Dorian sent read its references and file their judgment without a grant."""
import json
import sqlite3

from fastapi.testclient import TestClient

from selfhoard import comparison_route
from selfhoard.agents import AgentHub
from selfhoard.api import create_app

FILE = {'uri': 'hoard://atlas/file/synthetic-procedure', 'revision': 'sha256:' + 'a' * 64}
ENVELOPE = {'v': 1, 'request_id': 'synthetic-request', 'flow_id': 'synthetic-request',
            'origin': {'uri': 'hoard://dorian/card/synthetic-card', 'revision': 'r1'},
            'scope': {'sphere': 'demo', 'project': 'synthetic-project'},
            'project': {'uri': 'hoard://atlas/project/synthetic-project', 'revision': 'p1'},
            'payload': {'variants': {'left': FILE, 'right': FILE}, 'cases': [], 'success': []}}


def test_a_judge_reads_listed_files_and_files_its_judgment_without_a_grant(tmp_path, monkeypatch):
    calls = []

    def atlas(app, tool, args, timeout=0):
        calls.append((app, tool, args))
        return {'ok': True, 'result': {'state': 'ready', 'text': 'inventado'} if tool == 'atlas_file_preview'
                else {'file': {'id': 'j1', 'uri': 'hoard://atlas/file/j1', 'revision': 'sha256:' + 'b' * 64}}}

    monkeypatch.setattr(comparison_route.family, 'call', atlas)
    with TestClient(create_app(tmp_path, test_mode=True)) as client:
        db = sqlite3.connect(tmp_path / 'demo.sqlite3')
        db.execute('INSERT INTO outgoing_comparisons(card_id, operation, request_id, envelope, receipt) VALUES (?,?,?,?,?)',
                   ('synthetic-card', 'evaluate_procedure_pair', 'synthetic-request', json.dumps(ENVELOPE), '{}'))
        db.commit()
        db.close()

        def route(tool, arguments, request_id='synthetic-request'):
            return client.post('/family/comparisons/call', headers={'X-Hoard-App': 'pygmalion'},
                               json={'request_id': request_id, 'tool': tool, 'arguments': arguments})

        read = route('atlas_file_preview', {'file_id': 'synthetic-procedure', 'revision': FILE['revision']})
        assert read.status_code == 200 and read.json()['result']['text'] == 'inventado'
        assert route('atlas_file_preview', {'file_id': 'other', 'revision': FILE['revision']}).status_code == 404
        assert route('atlas_file_preview', {'file_id': 'synthetic-procedure', 'revision': 'x'}).status_code == 404
        upload = {'project_id': 'synthetic-project', 'upload_id': 'u1', 'name': 'judgment.json', 'size': 2,
                  'offset': 0, 'data': 'e30='}
        assert route('atlas_file_upload', upload).json()['result']['file']['id'] == 'j1'
        assert route('atlas_file_upload', {**upload, 'project_id': 'another'}).status_code == 404
        assert route('atlas_file_upload', {**upload, 'name': '../x'}).status_code == 422
        assert route('delete_everything', {}).status_code == 403
        assert route('atlas_file_preview', {}, request_id='not-sent').status_code == 404
        assert [tool for _, tool, _ in calls] == ['atlas_file_preview', 'atlas_file_upload']
    audit = AgentHub(tmp_path / 'agents.sqlite3').owner_state('demo')['audit']
    assert {(row['agent_id'], row['action']) for row in audit} >= {
        ('family:pygmalion', 'family.atlas_file_preview'), ('family:pygmalion', 'family.atlas_file_upload')}
    assert AgentHub(tmp_path / 'agents.sqlite3').owner_state('personal')['audit'] == []
