"""Exercise the family address contract and the owner-session HTTP routes."""
import json
import os
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from selfhoard.api import create_app
from selfhoard.hoard_link import fam_open, fam_related

ROOT = Path(__file__).resolve().parent.parent
HUB = Path(os.environ.get('HOARD_HUB_DIR') or ROOT.parent / 'Hoard Hub')

# (uri, path expected under the app's address)
CASES = [
    ('hoard://dorian/claim/c_7f3a', '/#/claim/c_7f3a'),
    ('hoard://dorian/source/3f2b9c1e-aa10-4c55-9d0e-000000000001', '/#/source/3f2b9c1e-aa10-4c55-9d0e-000000000001'),
    ('hoard://dorian/claim/c%20x', '/#/claim/c%20x'),
    ('hoard://dorian/source/s_1#chars:0-120', '/#/source/s_1'),
    ('hoard://dorian/source-reference/fixture', '/#/source/fixture'),
    ('hoard://dorian/comparison/synthetic-card.receipt', '/#/comparison/synthetic-card.receipt'),
    ('hoard://dorian/comparison/synthetic-card.receipt#case:a%2Fb%20%232', '/#/comparison/synthetic-card.receipt?case=a%2Fb%20%232'),
    ('hoard://dorian/comparison/synthetic-card.receipt#against:fictional-run', '/#/comparison/synthetic-card.receipt?against=fictional-run'),
]
for kind in ('review', 'subject', 'persona', 'person', 'card', 'conversation', 'turn',
             'trial', 'decision-example', 'decision-trial'):
    CASES.append((f'hoard://dorian/{kind}/synthetic', f'/#/{kind}/synthetic'))

NOT_LINKED = ['hoard://dorian/migration/personal-v1', 'hoard://dorian/claim/c_1/extra']

RESOLVER = r"""
import json, sys
sys.path.insert(0, sys.argv[1])
from hoard_link.hub.open_uri import declared_patterns, resolve
data = json.loads(sys.stdin.read())
family = data["manifest"].get("x-family") or {}
patterns, errors = declared_patterns(family)
apps = [{"id": data["manifest"]["id"], "name": data["manifest"]["name"], "url": "http://app.test", "state": "running",
         "launchable": True, "family": family}]
print(json.dumps({"patterns": len(patterns), "errors": errors,
                  "results": [resolve(c, None, apps) for c in data["cases"]]}))
"""


def manifest():
    return json.loads((ROOT / 'faustus-plugin.json').read_text(encoding='utf-8'))


def hub_resolve(tmp_path, cases):
    python = next((HUB / rel for rel in ('.venv/Scripts/python.exe', '.venv/bin/python', 'venv/Scripts/python.exe',
                                         'venv/bin/python') if (HUB / rel).is_file()), None)
    if python is None or not (HUB / 'hoard_link' / 'hub' / 'open_uri.py').is_file():
        pytest.skip('the Hub repository (with its venv) is not next to this one; set HOARD_HUB_DIR')
    script = tmp_path / 'resolve_with_hub.py'
    script.write_text(RESOLVER, encoding='utf-8')
    out = subprocess.run([str(python), str(script), str(HUB)], input=json.dumps({'manifest': manifest(), 'cases': cases}),
                         capture_output=True, text=True, timeout=120, cwd=str(tmp_path))
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def test_open_patterns_are_valid_for_the_hub(tmp_path):
    declared = manifest()['x-family']['open']
    answer = hub_resolve(tmp_path, [])
    assert answer['errors'] == [] and answer['patterns'] == len(declared)
    assert len([entry for entry in declared if 'locator' not in entry]) == len({uri.split('/')[3].split('#')[0] for uri, _ in CASES})
    assert [entry['locator'] for entry in declared if 'locator' in entry] == ['case:{case_id}', 'against:{comparison_id}']


def test_each_uri_opens_the_exact_item_and_the_rest_open_home(tmp_path):
    results = hub_resolve(tmp_path, [u for u, _ in CASES] + NOT_LINKED)['results']
    for (uri, path), res in zip(CASES, results):
        assert res['ok'] and res['exact'], (uri, res)
        assert res['url'] == 'http://app.test' + path, (uri, res['url'])
    for uri, res in zip(NOT_LINKED, results[len(CASES):]):
        assert res['exact'] is False and res['url'] == 'http://app.test/', uri


def test_session_identifies_the_app_and_links_use_the_existing_owner_session(tmp_path, monkeypatch):
    app = create_app(tmp_path, test_mode=True)
    calls = []

    def resolve(uri, locator, **kwargs):
        calls.append((uri, locator, kwargs))
        return {'ok': True, 'exact': True, 'url': 'http://app.test/#/claim/synthetic'}

    def open_in_app(uri, locator, **kwargs):
        calls.append((uri, locator, kwargs))
        return {'ok': True, 'opened': True, 'status': 200}

    monkeypatch.setattr(fam_open, 'open_target', resolve)
    monkeypatch.setattr(fam_open, 'open_in_app', open_in_app)
    with TestClient(app) as client:
        script = client.get('/api/family/uri-links.js')
        assert script.status_code == 200 and 'customElements.define' in script.text
        uri = 'hoard://dorian/claim/synthetic'
        params = {'uri': uri, 'locator': 'page:2'}
        assert client.get('/api/family/open', params=params).status_code == 401
        assert client.get('/api/session').json()['service'] == manifest()['id']
        assert client.get('/api/family/open', params={'uri': 'https://external.test'}).status_code == 400
        assert client.get('/api/family/open', params=params).json()['exact'] is True
        assert client.post('/api/family/open', json=params).status_code == 403
        assert client.post('/api/family/open', json=params, headers={'X-Hoard-Request': '1'}).json()['opened']
    assert calls == [
        (uri, 'page:2', {'timeout_s': 3.0, 'full': True}),
        (uri, 'page:2', {'start': False, 'mode': 'window', 'timeout_s': 3.0, 'title': None, 'origin': {}}),
    ]


def test_related_declines_even_if_the_browser_supplies_a_title_and_scope(tmp_path, monkeypatch):
    def forbidden(*args, **kwargs):
        pytest.fail('A private archive must never ask the central memory for related items.')

    monkeypatch.setattr(fam_related, 'related', forbidden)
    app = create_app(tmp_path, test_mode=True)
    with TestClient(app) as client:
        client.get('/api/session')
        for space in ('personal', 'demo'):
            result = client.get('/api/family/related', params={
                'uri': 'hoard://dorian/source/synthetic', 'title': 'Synthetic title',
                'text': 'Synthetic private text', 'scope': 'work',
            }, headers={'X-Hoard-Space': space})
            assert result.status_code == 200
            assert result.json() == fam_related.declined('private')
    assert app.state.knowledge.summary()['backend'] == 'local'
