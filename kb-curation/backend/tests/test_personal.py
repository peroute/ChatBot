"""Personal KB: each person's own sources, found by a hybrid search, and private to them."""
from __future__ import annotations

import io
import zipfile

import numpy as np
from conftest import needs_db


def test_split_and_read(tmp_path) -> None:
    from app import personal as pk

    text = "\n\n".join(f"Paragraph {i}. " + "Words that fill the line. " * 12 for i in range(30))
    parts = pk.split(text)
    assert len(parts) > 5 and all(len(p) <= pk.CHUNK for p in parts) and parts[0].startswith("Paragraph 0")
    assert "Paragraph 29" in parts[-1]
    (tmp_path / "a.md").write_text("# Leave\nStaff get 12 days.")
    assert "12 days" in pk.read_file(tmp_path / "a.md", "a.md")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("ppt/slides/slide1.xml", '<p:sld xmlns:p="p" xmlns:a="a"><a:t>Budget review</a:t><a:t>Q3 is over plan</a:t></p:sld>')
    (tmp_path / "d.pptx").write_bytes(buf.getvalue())
    assert "Q3 is over plan" in pk.read_file(tmp_path / "d.pptx", "d.pptx")
    try:
        pk.read_file(tmp_path / "a.md", "a.exe")
        raise AssertionError("an unknown type must be refused")
    except pk.PkError:
        pass


@needs_db
def test_projects_and_access(env, monkeypatch, tmp_path) -> None:
    from fastapi.testclient import TestClient

    from app import personal as pk
    from app.db import get_db
    from app.main import app
    from app.models import User
    from app.users import current_user

    s = env[0]
    pat, lee = User(name="Pat", password_hash="x"), User(name="Lee", password_hash="x")
    kim = User(name="Kim", password_hash="x", personal_kb=False)
    sky = User(name="Sky", password_hash="x", pk_can_create=False)
    ada = User(name="Ada", password_hash="x", is_admin=True)
    s.add_all([pat, lee, kim, sky, ada])
    s.commit()
    who = {"u": pat}
    app.dependency_overrides[get_db] = lambda: s
    app.dependency_overrides[current_user] = lambda: who["u"]
    monkeypatch.setattr(pk, "DATA_DIR", tmp_path)
    c = TestClient(app)
    try:
        r = c.post("/api/personal/projects", json={"name": "Robot", "members": [{"user_id": lee.id, "can_upload": True}]})
        assert r.status_code == 200, r.text
        p = r.json()
        pid = p["id"]
        assert p["role"] == "owner" and p["members"] == 2 and p["owner"] == {"id": pat.id, "name": "Pat"}
        assert c.post("/api/personal/projects", json={"name": "  "}).status_code == 400
        for bad in ([{"user_id": pat.id}], [{"user_id": lee.id}, {"user_id": lee.id}], [{"user_id": 99999}], [{"user_id": kim.id}]):
            assert c.post("/api/personal/projects", json={"name": "X", "members": bad}).status_code == 400
            assert c.put(f"/api/personal/projects/{pid}/members", json=bad).status_code == 400
        assert [x["name"] for x in c.get("/api/personal/projects").json()["projects"]] == ["Robot"]   # nothing half-made
        assert sorted(x["name"] for x in c.get("/api/personal/people").json()) == ["Ada", "Lee", "Sky"]
        (tmp_path / "personal" / "projects" / str(pid)).mkdir(parents=True)

        who["u"] = kim                                                         # Personal KB off for her
        assert c.get("/api/personal/projects").status_code == 403
        who["u"] = sky                                                         # may use it, not create
        assert c.post("/api/personal/projects", json={"name": "Mine"}).status_code == 403
        assert c.get("/api/personal/projects").json() == {"projects": [], "can_create": False}

        who["u"] = lee
        mine = c.get("/api/personal/projects").json()
        assert mine["can_create"] is True
        assert [(x["name"], x["role"], x["can_upload"], x["can_see_chats"]) for x in mine["projects"]] == [("Robot", "member", True, False)]
        assert [m["name"] for m in c.get(f"/api/personal/projects/{pid}").json()["team"]] == ["Lee"]
        assert c.patch(f"/api/personal/projects/{pid}", json={"name": "Mine"}).status_code == 403
        assert c.delete(f"/api/personal/projects/{pid}").status_code == 403
        assert c.put(f"/api/personal/projects/{pid}/members", json=[]).status_code == 403
        assert c.get(f"/api/personal/projects/{pid}").json()["name"] == "Robot"                    # nothing written

        who["u"] = ada                                                         # an admin, not a member: no such project
        assert c.get(f"/api/personal/projects/{pid}").status_code == 404 and c.get("/api/personal/public").json() == []
        who["u"] = pat
        assert c.patch(f"/api/personal/projects/{pid}", json={"is_public": True}).json()["is_public"] is True
        who["u"] = ada
        seen = c.get(f"/api/personal/projects/{pid}").json()
        assert seen["role"] == "visitor" and seen["team"] == [] and not seen["can_upload"]
        assert [x["name"] for x in c.get("/api/personal/public").json()] == ["Robot"]
        assert c.get("/api/personal/projects").json()["projects"] == []      # a visitor is not in it

        who["u"] = pat
        assert c.put(f"/api/personal/projects/{pid}/members", json=[]).status_code == 200
        assert c.patch(f"/api/personal/projects/{pid}", json={"is_public": False}).status_code == 200
        who["u"] = lee                                                         # removed: gone at once
        assert c.get(f"/api/personal/projects/{pid}").status_code == 404

        who["u"] = pat
        assert c.delete(f"/api/personal/projects/{pid}").json() == {"ok": True}
        assert c.get("/api/personal/projects").json()["projects"] == []
        assert not (tmp_path / "personal" / "projects" / str(pid)).exists()
    finally:
        app.dependency_overrides.clear()


@needs_db
def test_personal_kb_is_private_and_answers_from_chosen_sources(env, monkeypatch, tmp_path) -> None:
    from fastapi.testclient import TestClient

    from app import personal as pk
    from app.db import get_db
    from app.main import app
    from app.models import User
    from app.users import current_user

    s = env[0]
    pat, lee = User(name="Pat", password_hash="x", is_admin=False), User(name="Lee", password_hash="x", is_admin=True)
    s.add_all([pat, lee])
    s.commit()
    who = {"u": pat}
    app.dependency_overrides[get_db] = lambda: s
    app.dependency_overrides[current_user] = lambda: who["u"]

    class Same:                                                              # index on the test session, at once, and leave it open
        def __getattr__(self, name):
            return (lambda: None) if name == "close" else getattr(s, name)
    monkeypatch.setattr(pk, "SessionLocal", Same)
    monkeypatch.setattr(pk, "start", pk.process)
    monkeypatch.setattr(pk, "DATA_DIR", tmp_path)

    def vec(text: str) -> np.ndarray:                                        # a stand-in embedding: one axis per topic
        t = text.lower()
        return np.asarray([("vacation" in t or "leave" in t or "time off" in t) + 0.01, ("parking" in t or "garage" in t) + 0.01, 0.01], dtype=np.float32)
    monkeypatch.setattr(pk, "OPENAI_API_KEY", "test")
    monkeypatch.setattr(pk, "embed", lambda texts: [vec(t) for t in texts])
    asked: dict = {}

    def fake_answer(question, passages, history):
        asked.update(passages=passages, history=history)
        return f"Staff get 12 days [1]. Not this one [{len(passages) + 3}]." if passages else "Nothing found."
    monkeypatch.setattr(pk, "answer", fake_answer)
    c = TestClient(app)
    try:
        up = c.post("/api/personal/sources/upload", params={"filename": "Leave policy.md"}, content=b"# Leave\nStaff get 12 days of vacation each year.")
        assert up.status_code == 200 and up.json()["title"] == "Leave policy"
        note = c.post("/api/personal/sources/note", json={"title": "Parking", "content": "The garage on 4th street opens at 6 am."}).json()
        assert c.post("/api/personal/sources/upload", params={"filename": "virus.exe"}, content=b"x").status_code == 400
        rows = c.get("/api/personal/sources").json()["sources"]
        assert {r["title"] for r in rows} == {"Leave policy", "Parking"} and all(r["status"] == "ready" and r["embedded"] for r in rows)
        leave = up.json()["id"]

        r = c.post("/api/personal/ask", json={"question": "How much time off do staff get?"}).json()     # no shared words: found by meaning
        assert asked["passages"][0]["source_id"] == leave
        assert [x["n"] for x in r["message"]["citations"]] == [1] and r["message"]["citations"][0]["title"] == "Leave policy"
        c.post("/api/personal/ask", json={"question": "When does the garage open?", "source_ids": [leave], "chat_id": r["chat"]["id"]})
        assert all(p["source_id"] == leave for p in asked["passages"]) and len(asked["history"]) == 2    # only the chosen source, with the chat so far
        assert len(c.get(f"/api/personal/chats/{r['chat']['id']}").json()["messages"]) == 4

        edited = c.put(f"/api/personal/sources/{note['id']}", json={"content": "The garage is closed for repairs."}).json()
        assert edited["status"] == "ready" and "closed for repairs" in edited["text"]
        assert c.put(f"/api/personal/sources/{leave}", json={"content": "x"}).status_code == 400            # a file is not edited here
        assert c.get(f"/api/personal/sources/{leave}/file").content.startswith(b"# Leave")

        who["u"] = lee                                                         # another person, an admin even, sees none of it
        assert c.get("/api/personal/sources").json()["sources"] == [] and c.get("/api/personal/chats").json() == []
        for call in (c.get(f"/api/personal/sources/{leave}"), c.get(f"/api/personal/sources/{leave}/file"), c.delete(f"/api/personal/sources/{leave}"),
                     c.put(f"/api/personal/sources/{note['id']}", json={"title": "Mine now"}), c.get(f"/api/personal/chats/{r['chat']['id']}")):
            assert call.status_code == 404
        assert c.post("/api/personal/ask", json={"question": "vacation?", "source_ids": [leave]}).status_code == 400
        c.post("/api/personal/ask", json={"question": "How many vacation days?"})
        assert asked["passages"] == []                                         # nothing of Pat's reaches Lee's answer

        who["u"] = pat
        assert c.delete(f"/api/personal/sources/{leave}").json() == {"ok": True}
        assert not list((tmp_path / "personal" / str(pat.id)).iterdir())
        assert [r["title"] for r in c.get("/api/personal/sources").json()["sources"]] == ["Parking"]
    finally:
        app.dependency_overrides.clear()
