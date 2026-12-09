"""x-family.open: the Hub's own resolver turns the URI of a claim or a source into the address this app's interface
reads. Dorian adopts nothing else of the family pieces: no «related across the family», no «family links», no
question to the central memory. These tests fail if any of that is mounted or if opening an item makes a request."""
import json
import os
import re
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from selfhoard.api import create_app

ROOT = Path(__file__).resolve().parent.parent
HUB = Path(os.environ.get('HOARD_HUB_DIR') or ROOT.parent / 'Hoard Hub')
SRC = ROOT / 'frontend' / 'src'

# (uri, path expected under the app's address)
CASES = [
    ('hoard://dorian/claim/c_7f3a', '/#/claim/c_7f3a'),
    ('hoard://dorian/source/3f2b9c1e-aa10-4c55-9d0e-000000000001', '/#/source/3f2b9c1e-aa10-4c55-9d0e-000000000001'),
    ('hoard://dorian/claim/c%20x', '/#/claim/c%20x'),
    ('hoard://dorian/source/s_1#chars:0-120', '/#/source/s_1'),
]
# kinds the central memory's importer writes that have no page of their own, and anything deeper than one id
NOT_LINKED = ['hoard://dorian/card/k_1', 'hoard://dorian/persona/p_1', 'hoard://dorian/review/r_1',
              'hoard://dorian/person/owner', 'hoard://dorian/subject/other', 'hoard://dorian/claim/c_1/extra']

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
    assert answer['errors'] == [] and answer['patterns'] == len(declared) == 2
    assert [entry['uri'] for entry in declared] == ['hoard://dorian/claim/{id}', 'hoard://dorian/source/{id}']
    assert all('locator' not in entry for entry in declared)          # no passage address: a locator is never read


def test_each_uri_opens_the_exact_item_and_the_rest_open_home(tmp_path):
    results = hub_resolve(tmp_path, [u for u, _ in CASES] + NOT_LINKED)['results']
    for (uri, path), res in zip(CASES, results):
        assert res['ok'] and res['exact'], (uri, res)
        assert res['url'] == 'http://app.test' + path, (uri, res['url'])
    for uri, res in zip(NOT_LINKED, results[len(CASES):]):
        assert res['exact'] is False and res['url'] == 'http://app.test/', uri


def test_the_interface_reads_the_address_and_only_selects_a_loaded_item():
    reader = (SRC / 'open-uri.ts').read_text(encoding='utf-8')
    assert r'/^#\/(claim|source)\/([^/?#]{1,200})$/' in reader
    for word in ('fetch(', 'XMLHttpRequest', 'import(', 'localStorage', 'sessionStorage', 'sendBeacon'):
        assert word not in reader, word
    app = (SRC / 'App.tsx').read_text(encoding='utf-8')
    block = app[app.index('const openLinked = () => {'):app.index('window.addEventListener("hashchange", openLinked);')]
    assert 'linkedItem(window.location.hash)' in block
    assert 'claims.some((c) => c.id === target.id)' in block and 'sources.some((s) => s.id === target.id)' in block
    assert 'window.history.replaceState' in block                      # the address does not stay in the bar
    for word in ('api(', 'api<', 'fetch(', 'refresh('):                # opening an item asks the server nothing
        assert word not in block, word


def test_no_family_piece_that_asks_anyone_is_mounted(tmp_path):
    app = create_app(tmp_path, test_mode=True)
    paths = {getattr(route, 'path', '') for route in app.router.routes}
    assert not [p for p in paths if p.startswith('/api/family')]
    with TestClient(app) as client:
        client.get('/api/session')
        client.headers.update({'X-Hoard-Request': '1', 'X-Hoard-Space': 'personal'})
        for path in ('/api/family/related', '/api/family/related.js', '/api/family/related/open', '/api/family/open',
                     '/api/family/open/describe', '/api/family/uri-links.js'):
            assert client.get(path, params={'uri': 'hoard://dorian/claim/c_1', 'title': 'Invented'}).status_code == 404, path
        assert client.post('/api/family/open', json={'uri': 'hoard://dorian/claim/c_1'}).status_code in (404, 405)
    assert app.state.knowledge.summary()['backend'] == 'local'         # the shadow towards the memory stays off


def test_the_app_code_imports_no_related_or_links_module():
    own = [p for p in (ROOT / 'selfhoard').glob('*.py')]
    assert own
    for path in own:
        text = path.read_text(encoding='utf-8')
        assert not re.search(r'\bfam_related\b|\bfam_open\b|related_element|uri_links_element', text), path.name
    pages = ''.join(p.read_text(encoding='utf-8') for p in SRC.glob('*.ts*'))
    for word in ('hoard-related', 'related.js', 'uri-links.js', 'hoardLinks', '/api/family/'):
        assert word not in pages, word
