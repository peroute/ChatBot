"""Ceasar's Schedule: drafting a week, editing it, publishing it, and the draft rules."""
from datetime import date

import pytest
from sqlalchemy import select

from app.models import DraftRules, FreeHours, Schedule, Shift, User
from tests.conftest import make_user, needs_db

pytestmark = needs_db

ALL, NONE = "1" * 90, "0" * 90
THIS, NEXT, PAST = "2026-12-14", "2026-12-21", "2026-12-07"
DEFAULTS = {"need": 7, "min_slots": 4, "max_slots": 12, "gap_slots": 2, "cap_slots": 40}


@pytest.fixture()
def sched_client(manager_client, monkeypatch):
    """Ceasar, signed in, in the week of Monday Dec 14, 2026."""
    monkeypatch.setattr("app.free.this_monday", lambda: date(2026, 12, 14))
    return manager_client


def add_sas(db, n: int, slots: str = ALL) -> list[int]:
    """n students (invited is enough) whose normal week is `slots`."""
    ids = []
    for i in range(n):
        u = make_user(db, f"s{i}@ttu.edu", "sa", name=f"S{i:02d}")
        db.add(FreeHours(user_id=u.id, week="normal", slots=slots))
        ids.append(u.id)
    db.commit()
    return ids


def test_sa_refused(client, db):
    make_user(db, "maria@ttu.edu", "sa", password="longenough1", name="Maria")
    client.post("/api/login", json={"email": "maria@ttu.edu", "password": "longenough1"})
    assert client.get(f"/api/schedule/{NEXT}").status_code == 403
    assert client.get("/api/schedule/rules").status_code == 403


def test_get_drafts_next_week(sched_client, db):
    add_sas(db, 21)
    v = sched_client.get(f"/api/schedule/{NEXT}").json()
    assert v["week"] == NEXT and v["editable"] and v["exists"] and v["published_at"] is None
    assert all(len(people) == 7 for people in v["slots"]) and len(v["slots"]) == 90
    assert v["rules"] == DEFAULTS
    assert len(v["students"]) == 21 and sum(s["hours"] for s in v["students"]) == 7 * 45
    assert len(db.scalars(select(Schedule)).all()) == 1


def test_get_twice_keeps_edits(sched_client, db):
    add_sas(db, 21)
    first = sched_client.get(f"/api/schedule/{NEXT}").json()["slots"][0][0]
    assert sched_client.delete(f"/api/schedule/{NEXT}/slots/0/{first}").status_code == 200
    assert len(sched_client.get(f"/api/schedule/{NEXT}").json()["slots"][0]) == 6


def test_past_week_read_only(sched_client, db):
    [u] = add_sas(db, 1)
    v = sched_client.get(f"/api/schedule/{PAST}").json()
    assert not v["editable"] and not v["exists"] and v["slots"] == [[]] * 90
    assert db.scalars(select(Schedule)).all() == []
    r = sched_client.put(f"/api/schedule/{PAST}/slots/0/{u}")
    assert r.status_code == 422 and r.json()["detail"] == "Past weeks can't be changed"


@pytest.mark.parametrize("week,msg", [("2026-12-15", "Pick a Monday"), ("nope", "Pick a Monday"),
                                      ("2026-12-28", "Pick this week or next")])
def test_bad_week(sched_client, week, msg):
    r = sched_client.get(f"/api/schedule/{week}")
    assert r.status_code == 422 and r.json()["detail"] == msg


def test_add_anyone(sched_client, db):
    u = make_user(db, "new@ttu.edu", "sa", name="Newbie")  # invited, no free hours: Ceasar can still add them
    sched_client.get(f"/api/schedule/{NEXT}")
    v = sched_client.put(f"/api/schedule/{NEXT}/slots/5/{u.id}").json()
    assert v["slots"][5] == [u.id]
    assert [s["hours"] for s in v["students"] if s["id"] == u.id] == [0.5]


def test_add_twice_remove_absent(sched_client, db):
    [u] = add_sas(db, 1, NONE)
    sched_client.get(f"/api/schedule/{NEXT}")
    sched_client.put(f"/api/schedule/{NEXT}/slots/3/{u}")
    assert sched_client.put(f"/api/schedule/{NEXT}/slots/3/{u}").status_code == 200
    assert len(db.scalars(select(Shift)).all()) == 1
    assert sched_client.delete(f"/api/schedule/{NEXT}/slots/4/{u}").status_code == 200


def test_bad_slot_and_user(sched_client, db):
    [u] = add_sas(db, 1)
    sched_client.get(f"/api/schedule/{NEXT}")
    r = sched_client.put(f"/api/schedule/{NEXT}/slots/90/{u}")
    assert r.status_code == 422 and r.json()["detail"] == "Slot must be 0 to 89"
    manager = db.scalar(select(User).where(User.role == "manager"))
    r = sched_client.put(f"/api/schedule/{NEXT}/slots/0/{manager.id}")
    assert r.status_code == 404 and r.json()["detail"] == "No such student"


def test_write_before_open(sched_client, db):
    [u] = add_sas(db, 1)
    r = sched_client.put(f"/api/schedule/{NEXT}/slots/0/{u}")
    assert r.status_code == 404 and r.json()["detail"] == "Open the week first"


def test_redraft_only_that_week(sched_client, db):
    [u] = add_sas(db, 1, NONE)
    for week in (THIS, NEXT):
        sched_client.get(f"/api/schedule/{week}")
        sched_client.put(f"/api/schedule/{week}/slots/0/{u}")
    v = sched_client.post(f"/api/schedule/{NEXT}/redraft").json()
    assert v["slots"][0] == []  # not free, so the fresh draft doesn't have them
    assert sched_client.get(f"/api/schedule/{THIS}").json()["slots"][0] == [u]


def test_published_week_is_locked(sched_client, db):
    [u] = add_sas(db, 1)
    sched_client.get(f"/api/schedule/{NEXT}")
    assert sched_client.post(f"/api/schedule/{NEXT}/publish").json()["published_at"]
    r = sched_client.post(f"/api/schedule/{NEXT}/redraft")
    assert r.status_code == 409 and r.json()["detail"] == "Unpublish first"
    for method in ("PUT", "DELETE"):
        r = sched_client.request(method, f"/api/schedule/{NEXT}/slots/0/{u}")
        assert r.status_code == 409 and r.json()["detail"] == "Unpublish first"


def test_unpublish_reopens_week(sched_client, db):
    [u] = add_sas(db, 1, NONE)
    sched_client.get(f"/api/schedule/{NEXT}")
    sched_client.post(f"/api/schedule/{NEXT}/publish")
    assert sched_client.post(f"/api/schedule/{NEXT}/unpublish").json()["published_at"] is None
    assert sched_client.put(f"/api/schedule/{NEXT}/slots/0/{u}").json()["slots"][0] == [u]
    assert sched_client.post(f"/api/schedule/{NEXT}/redraft").status_code == 200


def test_republish_updates_time(sched_client, db, monkeypatch):
    from datetime import datetime, timezone

    sched_client.get(f"/api/schedule/{NEXT}")
    monkeypatch.setattr("app.schedule.now", lambda: datetime(2026, 12, 15, 14, 0, tzinfo=timezone.utc))
    assert sched_client.post(f"/api/schedule/{NEXT}/publish").json()["published_at"] == "2026-12-15T14:00:00+00:00"
    sched_client.post(f"/api/schedule/{NEXT}/unpublish")
    monkeypatch.setattr("app.schedule.now", lambda: datetime(2026, 12, 16, 9, 30, tzinfo=timezone.utc))
    assert sched_client.post(f"/api/schedule/{NEXT}/publish").json()["published_at"] == "2026-12-16T09:30:00+00:00"


def test_unpublish_past_week_refused(sched_client):
    r = sched_client.post(f"/api/schedule/{PAST}/unpublish")
    assert r.status_code == 422 and r.json()["detail"] == "Past weeks can't be changed"


def test_uses_different_week(sched_client, db):
    [u] = add_sas(db, 1)
    db.add(FreeHours(user_id=u, week=NEXT, slots=NONE))  # out of town that week
    db.commit()
    v = sched_client.get(f"/api/schedule/{NEXT}").json()
    assert all(p == [] for p in v["slots"]) and v["students"][0]["free"] == NONE
    assert any(sched_client.get(f"/api/schedule/{THIS}").json()["slots"])


def test_rules_default_then_save(sched_client, db):
    assert sched_client.get("/api/schedule/rules").json() == DEFAULTS
    assert sched_client.put("/api/schedule/rules", json=DEFAULTS | {"need": 5}).json()["need"] == 5
    sched_client.put("/api/schedule/rules", json=DEFAULTS | {"need": 6})
    assert sched_client.get("/api/schedule/rules").json()["need"] == 6
    assert len(db.scalars(select(DraftRules)).all()) == 1


@pytest.mark.parametrize("bad", [{"need": 0}, {"need": 31}, {"min_slots": 0}, {"max_slots": 3, "min_slots": 4},
                                 {"max_slots": 19}, {"gap_slots": 0}, {"gap_slots": 17}, {"cap_slots": 0},
                                 {"cap_slots": 59},
                                 {"cap_slots": 3}])  # cap under the 2 h minimum: nobody could ever start
def test_rules_bad_values(sched_client, db, bad):
    r = sched_client.put("/api/schedule/rules", json=DEFAULTS | bad)
    assert r.status_code == 422 and r.json()["detail"] == "Check the draft rules"
    assert db.scalars(select(DraftRules)).all() == []


def test_rule_change_keeps_schedule_until_redraft(sched_client, db):
    add_sas(db, 7)
    assert len(sched_client.get(f"/api/schedule/{NEXT}").json()["slots"][0]) == 7
    sched_client.put("/api/schedule/rules", json=DEFAULTS | {"need": 3})
    assert len(sched_client.get(f"/api/schedule/{NEXT}").json()["slots"][0]) == 7
    v = sched_client.post(f"/api/schedule/{NEXT}/redraft").json()
    assert len(v["slots"][0]) == 3 and v["rules"]["need"] == 3
