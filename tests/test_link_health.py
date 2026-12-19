import json
from pathlib import Path

from fastapi.testclient import TestClient

from selfhoard import api


def test_link_health_is_independent_and_does_not_grant_archive_access(tmp_path, monkeypatch):
    app = api.create_app(tmp_path)
    manifest = json.loads((Path(__file__).resolve().parents[1] / "faustus-plugin.json").read_text())
    name = manifest["x-family"]["link_check"]["health_tool"]

    def forbidden(*args, **kwargs):
        raise AssertionError("Health accessed the evidence archive")

    monkeypatch.setattr(api.Decisions, "connect", forbidden)
    token = (tmp_path / "mcp-token").read_text()
    headers = {"Authorization": f"Bearer {token}"}
    with TestClient(app, base_url="http://127.0.0.1:8741", client=("127.0.0.1", 50000)) as client:
        rows = client.get("/api/agent/tools", headers=headers).json()["tools"]
        assert [row["name"] for row in rows] == [name]
        assert rows[0]["annotations"]["readOnlyHint"] is True
        assert not rows[0]["inputSchema"].get("required")
        request = {"name": name, "arguments": {}}
        assert client.post("/api/agent/call", json=request).status_code == 401
        assert client.post("/api/agent/call", json={**request, "arguments": {"unexpected": True}},
                           headers=headers).status_code == 400
        assert client.post("/api/agent/call", json={"name": "unknown"}, headers=headers).status_code == 404
        response = client.post("/api/agent/call", json=request, headers=headers)
        assert response.status_code == 200
        assert response.json() == {"ok": True, "app": "dorian", "status": "ready"}
        assert client.get("/api/agents", headers=headers).status_code == 403
