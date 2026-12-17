"""Ceasar's gap settings and everyone's change-password."""
from __future__ import annotations

from tests.conftest import make_user, needs_db
from fastapi.testclient import TestClient

pytestmark = needs_db


def sa_client(db) -> TestClient:
    """A second, independent browser signed in as the same SA (cookies are per client)."""
    from app import main

    c = TestClient(main.app)
    assert c.post("/api/login", json={"email": "ana@ttu.edu", "password": "longenough1"}).status_code == 200
    return c


def test_settings_defaults(manager_client):
    assert manager_client.get("/api/settings").json() == {"auto_fill": False, "notice_hours": 0, "allow_pickups": True}


def test_settings_save(manager_client):
    body = {"auto_fill": True, "notice_hours": 24, "allow_pickups": False}
    assert manager_client.put("/api/settings", json=body).json() == body
    assert manager_client.get("/api/settings").json() == body


def test_settings_bad_notice(manager_client):
    for n in (-1, 73):
        r = manager_client.put("/api/settings", json={"auto_fill": False, "notice_hours": n, "allow_pickups": True})
        assert r.status_code == 422
        assert r.json()["detail"] == "Notice must be 0 to 72 hours"


def test_settings_sa_forbidden(client, db):
    make_user(db, "ana@ttu.edu", "sa", password="longenough1", name="Ana")
    client.post("/api/login", json={"email": "ana@ttu.edu", "password": "longenough1"})
    assert client.get("/api/settings").status_code == 403
    assert client.put("/api/settings", json={"auto_fill": True, "notice_hours": 1, "allow_pickups": True}).status_code == 403


def test_change_password(client, db):
    make_user(db, "ana@ttu.edu", "sa", password="longenough1", name="Ana")
    client.post("/api/login", json={"email": "ana@ttu.edu", "password": "longenough1"})
    assert client.post("/api/me/password", json={"current": "nope", "new": "brandnewpass1"}).status_code == 400
    r = client.post("/api/me/password", json={"current": "longenough1", "new": "short"})
    assert r.status_code == 422 and r.json()["detail"] == "Use at least 10 characters"
    assert client.post("/api/me/password", json={"current": "longenough1", "new": "brandnewpass1"}).json() == {"ok": True}
    assert client.post("/api/login", json={"email": "ana@ttu.edu", "password": "longenough1"}).status_code == 401
    assert client.post("/api/login", json={"email": "ana@ttu.edu", "password": "brandnewpass1"}).status_code == 200


def test_change_password_signs_out_others(client, db):
    make_user(db, "ana@ttu.edu", "sa", password="longenough1", name="Ana")
    a, b = sa_client(db), sa_client(db)
    assert a.post("/api/me/password", json={"current": "longenough1", "new": "brandnewpass1"}).status_code == 200
    assert b.get("/api/me").status_code == 401
    assert a.get("/api/me").status_code == 200
