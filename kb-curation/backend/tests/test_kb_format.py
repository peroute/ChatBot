"""Text typed or pasted in any shape is saved in the KB's line format, and never with different words."""
from __future__ import annotations

import pytest

from app import kb_format as f
from tests.conftest import needs_db

PASTED = """Steps:
1) Open Canvas
(2) Click **Submit**

• Item one
\to\tnested
# Big
#### small
**Contact**
| a | b |
|---|---|
| 1 | 2 |
Name\tPhone
Ann\t555
---
Title
=====
10:30 am meeting


- [Apply](https://x.edu) now"""


def test_tidy_puts_markers_in_the_kb_format():
    out = f.tidy(PASTED)
    assert out.split("\n") == [
        "Steps:", "1. Open Canvas", "2. Click Submit", "- Item one", "  - nested", "## Big", "### small", "## Contact",
        "a | b", "1 | 2", "Name | Phone", "Ann | 555", "## Title", "10:30 am meeting", "- [Apply](https://x.edu) now"]
    assert f.tidy(out) == out                                         # running it again changes nothing


def test_tidy_cleans_odd_spaces_and_blank_lines():
    assert f.tidy("Hello there​\r\n\r\n\r\n  Next   line  ") == "Hello there\nNext line"


def test_relink_puts_back_links_lost_in_a_paste():
    old = "See [Industry Career Certificates](https://a.b/icc) and ![logo](sn-asset:1)."
    assert f.relink("Go to Industry Career Certificates page.", old) == "Go to [Industry Career Certificates](https://a.b/icc) page."
    assert f.relink("Industry Career Certificatesx", old) == "Industry Career Certificatesx"     # only whole words
    assert f.relink("logo", old) == "logo"                                                      # images are not guessed


def test_structure_only_adds_markers(monkeypatch):
    text = "About\nTable of Contents\nDesigned for you\nWhat is it?\nDesigned for you\nBody text here.\nHow we help:\nAnswer questions\nHelp you apply\nOpen Canvas\nClick Submit\nWhat is it?\nMore."
    asked = []

    def fake(title, rows):
        asked.append([n for n, _, ask in rows if ask])
        return {3: "h2", 4: "h3", 5: "h2", 8: "bullet", 9: "bullet", 10: "step", 11: "step", 12: "h2", 13: "nonsense", 99: "h2"}

    monkeypatch.setattr(f, "_ask", fake)
    out = f.structure(text, "Microcredentials")
    assert out.split("\n") == [
        "About", "## Table of Contents", "- Designed for you", "- What is it?", "## Designed for you", "Body text here.",
        "How we help:", "- Answer questions", "- Help you apply", "1. Open Canvas", "2. Click Submit", "## What is it?", "More."]
    assert f.words(out) == f.words(text)

    # with the text from before the edit, only the new lines are asked about
    asked.clear()
    f.structure(text + "\nA new line", before=text)
    assert asked == [[14]]


def test_structure_never_changes_the_words(monkeypatch):
    monkeypatch.setattr(f, "_ask", lambda title, rows: {1: "h2"})
    monkeypatch.setattr(f, "words", lambda t: [t])                    # pretend the markers changed a word
    assert f.structure("Heading\nText.") == "Heading\nText."


@needs_db
def test_saving_tidies_and_the_background_pass_adds_headings(env, monkeypatch):
    from app import ai, chatbot_kb as cb
    from app.models import CbEntry, SnArticle, SnArticleEvent, CbEntryEvent
    from sqlalchemy import select

    s, bot, sn = env
    queued = []
    monkeypatch.setattr(ai, "enabled", lambda: True)
    monkeypatch.setattr(f, "_jobs", type("Q", (), {"put": lambda self, job: queued.append(job)})())
    monkeypatch.setattr(f, "_started", True)
    monkeypatch.setattr(f, "_ask", lambda title, rows: {n: "h2" for n, line, ask in rows if ask and line == "Need help?"})

    a = SnArticle(chatbot_id=bot.id, sys_id="x1", number="KB1", status="published", title="Help", content="Use [Focus](https://focus.k12)\nThat is all.")
    s.add(a)
    s.commit()
    sn.edit(s, a, "Ryan", content="Use Focus\r\n\r\n• Log in\r\n\r\nNeed help?\r\n\r\nCall us.")
    s.commit()
    assert a.p_content == "Use [Focus](https://focus.k12)\n- Log in\nNeed help?\nCall us."
    assert queued == [("sn", a.id, a.p_content, "Use [Focus](https://focus.k12)\nThat is all.", 0)]

    assert f.run(*queued[0][:4]) is True
    s.expire_all()
    assert a.p_content == "Use [Focus](https://focus.k12)\n- Log in\n## Need help?\nCall us." and a.content.startswith("Use [Focus]")
    ev = s.scalars(select(SnArticleEvent).where(SnArticleEvent.article_id == a.id, SnArticleEvent.action == "formatted")).one()
    assert ev.actor == "KB Curation" and ev.detail["content"].endswith("Need help?\nCall us.")
    assert f.run(*queued[0][:4]) is None                       # the text moved on: nothing is written twice

    # a chatbot KB entry edited directly
    e = CbEntry(chatbot_id=bot.id, status="live", title="Help", content="Old text.", revision=1, position=1)
    s.add(e)
    s.commit()
    queued.clear()
    cb.edit_entry(s, e, "Help", "Need help?\n\n\nCall us.", "Ryan")
    assert e.content == "Need help?\nCall us." and e.revision == 2
    assert f.run(*queued[0][:4]) is True
    s.expire_all()
    assert e.content == "## Need help?\nCall us." and e.revision == 3
    assert s.scalars(select(CbEntryEvent).where(CbEntryEvent.entry_id == e.id, CbEntryEvent.action == "formatted")).one().actor == "KB Curation"


@pytest.mark.parametrize("line", ["- a", "## b", "1. c", "a | b", "![x](y)"])
def test_marked_lines_are_never_asked_about(line):
    assert not f.candidate(line)
