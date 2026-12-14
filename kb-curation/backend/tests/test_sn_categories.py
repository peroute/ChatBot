"""Categories made in KB Curation: top level or inside another, renamed, deleted when empty, kept by a re-import."""
from __future__ import annotations

import pytest
from app.models import SnArticle, SnCategory
from conftest import needs_db
from sn_helpers import CATS, rec


def _tree(s, bot):
    return [c.path for c in s.query(SnCategory).filter_by(chatbot_id=bot.id).order_by(SnCategory.position)]


@needs_db
def test_create_subcategory_sits_under_its_parent(env):
    s, bot, sn = env
    sn.import_kb(s, bot, {"categories": CATS, "articles": [rec("KB1", "published")]}, "import")
    top = s.query(SnCategory).filter_by(name="Financial Questions").one()
    c = sn.create_category(s, bot, "  Payment   plans ", top.id, "Pat")
    s.commit()
    assert (c.name, c.path, c.parent_id, sn.is_local(c)) == ("Payment plans", "Financial Questions > Payment plans", top.id, True)
    assert _tree(s, bot) == ["Financial Questions", "Financial Questions > Payment plans", "Financial Questions > Refunds"]
    new_top = sn.create_category(s, bot, "Admissions", None, "Pat")
    assert new_top.path == "Admissions" and _tree(s, bot)[0] == "Admissions"
    # an article can go straight into it
    a = sn.create_article(s, bot, "Pat", title="Q", content="A", category_id=c.id, flags=[], review=False)
    assert a.p_category_id == c.id or a.category_id == c.id


@needs_db
def test_create_rules(env):
    s, bot, sn = env
    sn.import_kb(s, bot, {"categories": CATS, "articles": []}, "import")
    top = s.query(SnCategory).filter_by(name="Financial Questions").one()
    with pytest.raises(sn.SnError, match="name"):
        sn.create_category(s, bot, "   ", None, "Pat")
    with pytest.raises(sn.SnError, match="already"):
        sn.create_category(s, bot, "refunds", top.id, "Pat")
    with pytest.raises(sn.SnError, match=">"):
        sn.create_category(s, bot, "A > B", None, "Pat")
    with pytest.raises(sn.SnError, match="isn't in this"):
        sn.create_category(s, bot, "X", 999999, "Pat")
    sn.create_category(s, bot, "Refunds", None, "Pat")   # same name at another level is fine


@needs_db
def test_rename_and_delete_only_local_and_empty(env):
    s, bot, sn = env
    sn.import_kb(s, bot, {"categories": CATS, "articles": []}, "import")
    refunds = s.query(SnCategory).filter_by(name="Refunds").one()
    with pytest.raises(sn.SnError, match="ServiceNow"):
        sn.rename_category(s, refunds, "Money back", "Pat")
    with pytest.raises(sn.SnError, match="ServiceNow"):
        sn.delete_category(s, refunds, "Pat")
    mine = sn.create_category(s, bot, "Payment plna", refunds.id, "Pat")
    deep = sn.create_category(s, bot, "Late fees", mine.id, "Pat")
    sn.rename_category(s, mine, "Payment plans", "Pat")
    assert deep.path == "Financial Questions > Refunds > Payment plans > Late fees"
    with pytest.raises(sn.SnError, match="subcategories"):
        sn.delete_category(s, mine, "Pat")
    a = sn.create_article(s, bot, "Pat", title="Q", content="A", category_id=deep.id, flags=[], review=False)
    with pytest.raises(sn.SnError, match="articles"):
        sn.delete_category(s, deep, "Pat")
    sn.edit(s, a, "Pat", category_id=refunds.id)
    s.commit()
    sn.delete_category(s, deep, "Pat")
    sn.delete_category(s, mine, "Pat")
    s.commit()
    assert _tree(s, bot) == ["Financial Questions", "Financial Questions > Refunds"]


@needs_db
def test_reimport_keeps_local_categories_where_they_are(env):
    s, bot, sn = env
    sn.import_kb(s, bot, {"categories": CATS, "articles": []}, "import")
    refunds = s.query(SnCategory).filter_by(name="Refunds").one()
    mine = sn.create_category(s, bot, "Payment plans", refunds.id, "Pat")
    s.commit()
    sn.import_kb(s, bot, {"categories": CATS, "articles": [rec("KB1", "published")]}, "import")
    s.commit()
    s.refresh(mine)
    assert (mine.parent_id, mine.path) == (refunds.id, "Financial Questions > Refunds > Payment plans")


@needs_db
def test_api_access(env, api_client):
    s, bot, sn = env
    sn.import_kb(s, bot, {"categories": CATS, "articles": []}, "import")
    top = s.query(SnCategory).filter_by(name="Financial Questions").one()
    refunds = s.query(SnCategory).filter_by(name="Refunds").one()
    r = api_client.post("/api/chatbots/k12/servicenow/categories", json={"name": "Admissions"})
    assert r.status_code == 200 and r.json()["path"] == "Admissions"
    r = api_client.post("/api/chatbots/k12/servicenow/categories", json={"name": "Admissions"})
    assert r.status_code == 400
    cats = api_client.get("/api/chatbots/k12/servicenow/categories").json()["categories"]
    assert {c["path"]: c["local"] for c in cats} == {"Admissions": True, "Financial Questions": False, "Financial Questions > Refunds": False}

    # someone who has only Refunds: subcategories of it, nothing at the top or elsewhere
    from app.main import app
    from app.models import User
    from app.users import current_user
    app.dependency_overrides[current_user] = lambda: User(id=2, name="Sam", password_hash="x", is_admin=False, kb_ids=[], cat_ids=[refunds.id])
    assert api_client.post("/api/chatbots/k12/servicenow/categories", json={"name": "X"}).status_code == 403
    assert api_client.post("/api/chatbots/k12/servicenow/categories", json={"name": "X", "parent_id": top.id}).status_code == 403
    r = api_client.post("/api/chatbots/k12/servicenow/categories", json={"name": "Payment plans", "parent_id": refunds.id})
    assert r.status_code == 200
    sub = r.json()["id"]
    assert sub in {c["id"] for c in api_client.get("/api/chatbots/k12/servicenow/categories").json()["categories"] if c["open"]}
    assert api_client.patch(f"/api/servicenow/categories/{sub}", json={"name": "Plans"}).json()["path"] == "Financial Questions > Refunds > Plans"
    admissions = s.query(SnCategory).filter_by(name="Admissions").one().id
    assert api_client.delete(f"/api/servicenow/categories/{admissions}").status_code == 404
    assert api_client.delete(f"/api/servicenow/categories/{sub}").status_code == 200
    assert s.query(SnArticle).count() == 0
