"""Sign-in checks with locally generated keys. Google is never contacted."""

from __future__ import annotations

import time
from types import SimpleNamespace

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

import auth
import main
from conftest import SITE_REKO_DIQ, mock_terrain_result
from llm_provider import LLMProvider, LLMResponse

PROJECT = "khazana-test"
KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
ANALYSIS = {"site_id": "PK001", "lat": None, "lon": None, "analysis_type": "terrain", "radius_km": 10}


def token(key=KEY, algorithm="RS256", **overrides):
    now = int(time.time())
    claims = {"sub": "alice", "aud": PROJECT, "iss": f"https://securetoken.google.com/{PROJECT}", "iat": now - 60, "exp": now + 3600}
    return jwt.encode({**claims, **overrides}, key, algorithm=algorithm)


def bearer(value):
    return {"Authorization": f"Bearer {value}"}


@pytest.fixture
def api(monkeypatch, make_db, client):
    monkeypatch.setenv("FIREBASE_PROJECT_ID", PROJECT)
    monkeypatch.setattr(auth._jwks_client, "get_signing_key_from_jwt", lambda _t: SimpleNamespace(key=KEY.public_key()))
    monkeypatch.setattr(main, "compute_terrain_analysis", lambda **kw: mock_terrain_result())
    return client(make_db(sites=[SITE_REKO_DIQ]))


def test_paid_and_private_endpoints_need_a_token_but_reading_does_not(api):
    chat = {"session_id": "s", "site_id": None, "message": "hi"}
    for res in (api.post("/analysis", json=ANALYSIS), api.post("/chat", json=chat), api.get("/chat/s")):
        assert res.status_code == 401
        assert res.json()["code"] == "UNAUTHENTICATED"
    assert api.get("/sites").status_code == 200
    assert api.get("/analyses").status_code == 200
    assert api.get("/health").status_code == 200


def test_valid_token_is_accepted(api):
    assert api.post("/analysis", json=ANALYSIS, headers=bearer(token())).status_code == 200


@pytest.mark.parametrize(
    "bad",
    [
        lambda: token(exp=int(time.time()) - 600),
        lambda: token(aud="another-project"),
        lambda: token(iss="https://securetoken.google.com/another-project"),
        lambda: token(sub=""),
        lambda: token(key=OTHER_KEY),
        lambda: token(key=None, algorithm="none"),
        lambda: token(key="shared-secret-that-is-long-enough-for-hs256", algorithm="HS256"),
        lambda: "not-a-token",
    ],
)
def test_forged_expired_and_foreign_tokens_are_rejected(api, bad):
    res = api.post("/analysis", json=ANALYSIS, headers=bearer(bad()))
    assert res.status_code == 401
    assert res.json()["code"] == "UNAUTHENTICATED"


def test_unsigned_emulator_tokens_work_locally_and_never_on_cloud_run(api, monkeypatch):
    unsigned = bearer(token(key=None, algorithm="none"))
    monkeypatch.setenv("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099")
    assert api.post("/analysis", json=ANALYSIS, headers=unsigned).status_code == 200
    expired = bearer(token(key=None, algorithm="none", exp=int(time.time()) - 600))
    assert api.post("/analysis", json=ANALYSIS, headers=expired).status_code == 401
    monkeypatch.setenv("K_SERVICE", "khazana-api")
    assert api.post("/analysis", json=ANALYSIS, headers=unsigned).status_code == 401


def test_cloud_run_without_auth_settings_refuses_instead_of_staying_open(api, monkeypatch):
    monkeypatch.setenv("FIREBASE_PROJECT_ID", "")
    assert api.post("/analysis", json=ANALYSIS).status_code == 200  # local development
    monkeypatch.setenv("K_SERVICE", "khazana-api")
    assert api.post("/analysis", json=ANALYSIS).status_code == 503


def test_chat_history_is_private_to_each_account(api, monkeypatch):
    class Echo(LLMProvider):
        model_name = "echo"
        seen: list = []

        def complete(self, **kwargs):
            self.seen.append([m["content"] for m in kwargs["messages"]])
            return LLMResponse(text="Noted.")

    provider = Echo()
    monkeypatch.setattr(main, "get_llm_provider", lambda: provider)
    alice, bob = bearer(token()), bearer(token(sub="bob"))
    body = {"session_id": "shared", "site_id": None}
    assert api.post("/chat", json={**body, "message": "alice secret"}, headers=alice).status_code == 200
    assert api.post("/chat", json={**body, "message": "bob here"}, headers=bob).status_code == 200
    assert provider.seen[1] == ["bob here"]
    assert [m["content"] for m in api.get("/chat/shared", headers=alice).json()["messages"]] == ["alice secret", "Noted."]
    assert "alice secret" not in api.get("/chat/shared", headers=bob).text


def test_rate_limit_reply_is_readable_by_the_browser(api):
    origin = {"Origin": "http://localhost:5173"}
    for _ in range(main._limiter._limits["/analysis"]):
        api.post("/analysis", json=ANALYSIS, headers=origin)
    blocked = api.post("/analysis", json=ANALYSIS, headers=origin)
    assert blocked.status_code == 429
    assert blocked.headers["access-control-allow-origin"] == "http://localhost:5173"
    preflight = api.options("/chat", headers={**origin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type"})
    assert preflight.status_code == 200
