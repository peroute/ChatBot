from concurrent.futures import ThreadPoolExecutor
from datetime import date
from threading import Barrier, BrokenBarrierError

from sqlalchemy import select

from app.models import FreeHours, Schedule, Shift, User
from tests.conftest import make_user, needs_db

pytestmark = needs_db


# ── Ceasar's student list ─────────────────────────────────────────────────────
def test_add_and_list_student(manager_client):
    r = manager_client.post("/api/students", json={"name": "Maria Lopez", "email": "Maria@TTU.edu", "phone": "(806) 555-0101"})
    assert r.status_code == 200 and r.json()["status"] == "invited"
    assert [s["email"] for s in manager_client.get("/api/students").json()] == ["maria@ttu.edu"]


def test_list_shows_hours_next_week(manager_client, db, monkeypatch):
    monkeypatch.setattr("app.free.this_monday", lambda: date(2026, 12, 14))
    u = make_user(db, "m@ttu.edu", "sa", name="Maria")
    assert manager_client.get("/api/students").json()[0]["hours_next_week"] is None
    db.add(Schedule(week="2026-12-21"))
    db.add_all([Shift(week="2026-12-21", slot=s, user_id=u.id) for s in range(5)])
    db.commit()
    assert manager_client.get("/api/students").json()[0]["hours_next_week"] == 2.5


def test_list_is_sorted_and_shows_status(manager_client, db):
    make_user(db, "z@ttu.edu", "sa", name="Zoe Adams", password="longenough1")
    make_user(db, "a@ttu.edu", "sa", name="Ana Cruz")
    rows = manager_client.get("/api/students").json()
    assert [(s["name"], s["status"]) for s in rows] == [("Ana Cruz", "invited"), ("Zoe Adams", "signed_up")]  # Ceasar not listed


def test_list_shows_different_weeks_from_this_week_on(manager_client, db, monkeypatch):
    monkeypatch.setattr("app.free.this_monday", lambda: date(2026, 12, 14))
    maria = make_user(db, "maria@ttu.edu", "sa", name="Maria", password="longenough1")
    zoe = make_user(db, "zoe@ttu.edu", "sa", name="Zoe", password="longenough1")
    make_user(db, "ana@ttu.edu", "sa", name="Ana")  # invited: no free hours at all
    rows = [(maria, "2026-12-07", "past"), (maria, "2026-12-21", None), (maria, "2026-12-14", "out of town"),
            (maria, "normal", None), (zoe, "normal", None)]
    db.add_all([FreeHours(user_id=u.id, week=week, slots="0" * 90, note=note) for u, week, note in rows])
    db.commit()
    changes = {s["name"]: s["changes"] for s in manager_client.get("/api/students").json()}
    assert changes == {"Ana": [], "Zoe": [], "Maria": [{"week": "2026-12-14", "note": "out of town"},
                                                       {"week": "2026-12-21", "note": None}]}


def test_add_without_phone(manager_client):
    for i, phone in enumerate((None, "", "  ")):  # left out, empty, blank
        body = {"name": "Ana Cruz", "email": f"ana{i}@ttu.edu"} | ({} if phone is None else {"phone": phone})
        r = manager_client.post("/api/students", json=body)
        assert r.status_code == 200 and r.json()["phone"] is None


def test_add_duplicate_email_any_case(manager_client):
    body = {"name": "M", "email": "maria@ttu.edu", "phone": "8065550101"}
    manager_client.post("/api/students", json=body)
    r = manager_client.post("/api/students", json={**body, "email": "MARIA@ttu.edu"})
    assert r.status_code == 409 and r.json()["detail"] == "That email is already on the list"


def test_add_refuses_bad_phone_name_or_email(manager_client):
    assert manager_client.post("/api/students", json={"name": "M", "email": "m@ttu.edu", "phone": "555-0101"}).status_code == 422
    assert manager_client.post("/api/students", json={"name": "  ", "email": "m@ttu.edu", "phone": "8065550101"}).status_code == 422
    assert manager_client.post("/api/students", json={"name": "M", "email": "not-an-email", "phone": "8065550101"}).status_code == 422
    assert manager_client.get("/api/students").json() == []


def test_sa_cannot_list_or_add_students(client, db):
    make_user(db, "s@ttu.edu", "sa", password="longenough1")
    client.post("/api/login", json={"email": "s@ttu.edu", "password": "longenough1"})
    assert client.get("/api/students").status_code == 403
    assert client.post("/api/students", json={"name": "X", "email": "x@ttu.edu", "phone": "8065550101"}).status_code == 403


def test_students_need_sign_in(client):
    assert client.get("/api/students").status_code == 401


# ── sign-up ───────────────────────────────────────────────────────────────────
SIGNUP = {"name": "Maria Lopez", "email": "maria@ttu.edu", "phone": "806 555 0199", "password": "longenough1"}


def test_signup_invited_email(client, db):
    make_user(db, "maria@ttu.edu", "sa", name="Maria")
    assert client.post("/api/signup", json=SIGNUP).json() == {"name": "Maria Lopez", "role": "sa"}
    assert client.get("/api/me").json()["email"] == "maria@ttu.edu"  # signed in straight away
    db.expire_all()
    u = db.scalar(select(User).where(User.email == "maria@ttu.edu"))
    assert (u.name, u.phone) == ("Maria Lopez", "8065550199") and u.signed_up_at is not None


def test_signup_matching_phone_in_any_format(client, db):
    make_user(db, "maria@ttu.edu", "sa", phone="8065550199")
    assert client.post("/api/signup", json={**SIGNUP, "phone": "(806) 555-0199"}).status_code == 200


def test_signup_phone_must_match_ceasars(client, db):
    make_user(db, "maria@ttu.edu", "sa", phone="8065550100")
    r = client.post("/api/signup", json=SIGNUP)
    assert r.status_code == 422
    assert r.json()["detail"] == "This phone number doesn't match the one Ceasar has for you. Check it, or ask him to fix it."
    assert client.post("/api/login", json={"email": "maria@ttu.edu", "password": "longenough1"}).status_code == 401  # nothing saved


def test_signup_needs_phone(client, db):
    make_user(db, "maria@ttu.edu", "sa")
    assert client.post("/api/signup", json={**SIGNUP, "phone": ""}).status_code == 422


def test_signup_unknown_email(client):
    r = client.post("/api/signup", json=SIGNUP)
    assert r.status_code == 403 and r.json()["detail"] == "Ceasar hasn't added this email yet. Ask him to add you."


def test_signup_twice_keeps_first_password(client, db):
    make_user(db, "maria@ttu.edu", "sa")
    client.post("/api/signup", json=SIGNUP)
    r = client.post("/api/signup", json={**SIGNUP, "password": "otherpass99"})
    assert r.status_code == 409 and r.json()["detail"] == "This email already has an account. Sign in instead."
    assert client.post("/api/login", json={"email": "maria@ttu.edu", "password": "longenough1"}).status_code == 200


def test_signup_refuses_short_password_and_bad_phone(client, db):
    make_user(db, "maria@ttu.edu", "sa")
    assert client.post("/api/signup", json={**SIGNUP, "password": "short"}).status_code == 422
    assert client.post("/api/signup", json={**SIGNUP, "phone": "555-0101"}).status_code == 422
    assert client.post("/api/login", json={"email": "maria@ttu.edu", "password": "short"}).status_code == 401  # nothing saved


def test_signup_cannot_claim_manager(client, db):
    make_user(db, "c@ttu.edu", "manager", password="longenough1")
    assert client.post("/api/signup", json={**SIGNUP, "email": "c@ttu.edu"}).status_code == 403


# ── Ceasar fixes a student's details ──────────────────────────────────────────
def add(client, **kw):
    return client.post("/api/students", json={"name": "Maria Lopz", "email": "maria@ttu.edu"} | kw).json()["id"]


def test_edit_fixes_name_email_phone(manager_client):
    sid = add(manager_client, phone="8065550100")
    r = manager_client.patch(f"/api/students/{sid}", json={"name": "Maria Lopez", "email": "Maria.Lopez@ttu.edu", "phone": "(806) 555-0199"})
    assert r.status_code == 200
    assert {k: r.json()[k] for k in ("name", "email", "phone")} == {"name": "Maria Lopez", "email": "maria.lopez@ttu.edu", "phone": "8065550199"}


def test_edit_only_changes_fields_sent(manager_client):
    sid = add(manager_client, phone="8065550100")
    r = manager_client.patch(f"/api/students/{sid}", json={"name": "Maria Lopez"})
    assert (r.json()["email"], r.json()["phone"]) == ("maria@ttu.edu", "8065550100")


def test_edit_can_clear_phone(manager_client):
    sid = add(manager_client, phone="8065550100")
    assert manager_client.patch(f"/api/students/{sid}", json={"phone": ""}).json()["phone"] is None


def test_edit_to_taken_email(manager_client):
    add(manager_client, email="ana@ttu.edu")
    sid = add(manager_client)
    r = manager_client.patch(f"/api/students/{sid}", json={"email": "ANA@ttu.edu"})
    assert r.status_code == 409 and r.json()["detail"] == "That email is already on the list"


def test_edit_refuses_bad_values(manager_client):
    sid = add(manager_client)
    for body in ({"name": " "}, {"email": "nope"}, {"phone": "555-0101"}, {"name": None}, {"email": None}):
        assert manager_client.patch(f"/api/students/{sid}", json=body).status_code == 422
    assert manager_client.get("/api/students").json()[0]["name"] == "Maria Lopz"  # unchanged


def test_edit_unknown_or_manager_is_404(manager_client, db):
    assert manager_client.patch("/api/students/9999", json={"name": "X"}).status_code == 404
    ceasar = db.scalar(select(User.id).where(User.role == "manager"))
    assert manager_client.patch(f"/api/students/{ceasar}", json={"name": "X"}).status_code == 404


def test_sa_cannot_edit(client, db):
    me = make_user(db, "s@ttu.edu", "sa", password="longenough1")
    client.post("/api/login", json={"email": "s@ttu.edu", "password": "longenough1"})
    assert client.patch(f"/api/students/{me.id}", json={"name": "X"}).status_code == 403


def test_fixed_phone_lets_student_sign_up(manager_client):
    sid = add(manager_client, phone="8065550100")  # Ceasar's typo
    manager_client.patch(f"/api/students/{sid}", json={"phone": "8065550199"})
    manager_client.post("/api/logout")
    assert manager_client.post("/api/signup", json=SIGNUP).status_code == 200


def test_two_signups_at_the_same_moment_only_one_wins(client, db, monkeypatch):
    from app import main

    make_user(db, "maria@ttu.edu", "sa")
    both_in, real = Barrier(2), main.hash_password

    def slow_hash(pw: str) -> str:
        try:
            both_in.wait(2)  # hold the first request here so the second can catch up, if nothing stops it
        except BrokenBarrierError:
            pass
        return real(pw)

    monkeypatch.setattr(main, "hash_password", slow_hash)
    with ThreadPoolExecutor(2) as pool:
        codes = pool.map(lambda pw: client.post("/api/signup", json={**SIGNUP, "password": pw}).status_code,
                         ["firstpass11", "secondpass22"])
    assert sorted(codes) == [200, 409]
