"""Bugs found in the December 2026 review."""
from __future__ import annotations

import pytest
from conftest import needs_db


def test_only_public_addresses_can_be_watched() -> None:
    from app.servicenow import public_address

    for url in ("https://localhost:8443/", "https://127.0.0.1/x", "http://10.0.0.5/", "https://192.168.1.10/a", "http://169.254.169.254/latest/meta-data/",
                "https://[::1]/", "https://db.internal/", "https://printer.local/"):
        assert not public_address(url), url
    assert public_address("https://93.184.216.34/")              # a public address, by number: no lookup needed


def test_redirect_to_a_private_address_is_refused(monkeypatch) -> None:
    import httpx

    from app import servicenow as sn

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(302, headers={"location": "http://169.254.169.254/latest/meta-data/"})
    real = httpx.Client
    monkeypatch.setattr(sn.httpx, "Client", lambda **kw: real(transport=httpx.MockTransport(handler), **{k: v for k, v in kw.items() if k != "transport"}))
    with pytest.raises(sn.SnError, match="public internet"):
        sn._fetch("https://93.184.216.34/page")


def test_a_row_that_is_not_a_row_does_not_break_the_document() -> None:
    from app.cb_docx import build, parse

    doc = build([{"title": "Phones", "content": "Dept | Phone​\nAdmissions | 806-555-0100\nReal | Row"}])
    assert "Admissions" in parse(doc)[0]["content"]


def test_wrong_passwords_are_limited(monkeypatch) -> None:
    from app import main

    monkeypatch.setattr(main, "_login_fails", {})
    keys = ["name:pat", "ip:1.2.3.4"]
    assert not main._login_blocked(keys)
    main._login_fails["name:pat"] = [main.time.time()] * main.LOGIN_TRIES
    assert main._login_blocked(keys) and not main._login_blocked(["name:lee", "ip:5.6.7.8"])
    main._login_fails["name:pat"] = [main.time.time() - main.LOGIN_WINDOW - 1] * main.LOGIN_TRIES    # old tries no longer count
    assert not main._login_blocked(keys)


def test_a_source_is_queued_once() -> None:
    from app import personal as pk

    while not pk._queue.empty():
        pk._queue.get()
    pk._waiting.clear()
    pk.start(7)
    pk.start(7)
    pk.start(8)
    assert pk._queue.qsize() == 2


@needs_db
def test_servicenow_can_restrict_an_article_edited_here(env) -> None:
    from sn_helpers import CATS, T2, rec

    s, bot, sn = env
    sn.import_kb(s, bot, {"categories": CATS, "articles": [rec("KB1", "published")]}, "ServiceNow import")
    a = s.scalars(sn.select(sn.SnArticle)).one()
    a.app_changed = True                                         # someone published or edited it in the app
    s.commit()
    rev = a.revision
    sn.import_kb(s, bot, {"categories": CATS, "articles": [rec("KB1", "published", updated=T2, can_read=("Staff",))]}, "ServiceNow import")
    s.refresh(a)
    assert sn.INTERNAL in a.labels and a.revision == rev + 1     # no longer public in ServiceNow: hidden from the chatbot, and released
    sn.import_kb(s, bot, {"categories": CATS, "articles": [rec("KB1", "published", updated="2026-03-01 00:00:00")]}, "ServiceNow import")
    s.refresh(a)
    assert sn.INTERNAL in a.labels                               # making it public again is a person's decision
