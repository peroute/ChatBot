"""Bring text that someone typed or pasted into the KB's own line format, whatever shape it arrived in.

The format (see sn_html): one item per line, no blank lines; "## " section headings, "### " sub-headings, "- " bullets
("  - " one level in), "1. " steps, table rows "a | b", links [text](url), images ![alt](src).

Two passes, and neither ever changes a word:
1. tidy(): rules, at once on every save. Bullet symbols, "1)" steps, "#" / "####" headings, **bold** lines, markdown
   and tab-separated tables, tabs, odd spaces and blank lines.
2. structure(): for lines that carry no marker (pasted from a web page or Word, headings and lists arrive as plain
   lines), the AI only says what each line is (heading, bullet, step or text); the code adds the marker. It runs a few
   seconds after the save, in the background, and is logged as "Formatting tidied" in the item's history.
"""
from __future__ import annotations

import logging
import queue
import re
import threading
import time

log_ = logging.getLogger(__name__)

SPACES = re.compile(r"[  -   　]")
INVISIBLE = re.compile(r"[​-‍⁠﻿­]")
BULLET = re.compile(r"^([ \t]*)(?:[*+•·▪◦‣●○■□➢➤►▶✓✔–—]|o(?=\t))[ \t]+(?=\S)")
DASH = re.compile(r"^([ \t]*)-[ \t]+(?=\S)")
STEP = re.compile(r"^([ \t]*)(?:\((\d{1,2})\)|(\d{1,2})[.)])[ \t]+(?=\S)")
HEADING = re.compile(r"^(#{1,6})[ \t]*(?=\S)(.*)$")
BOLD_LINE = re.compile(r"^(?:\*\*|__)(.+?)(?:\*\*|__):?$")
RULE = re.compile(r"^(?:-{3,}|\*{3,}|_{3,}|={3,})$")
MD_SEP = re.compile(r"^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$")
BOLD = re.compile(r"\*\*(?=\S)(.+?)(?<=\S)\*\*|__(?=\S)(.+?)(?<=\S)__")
MARKED = re.compile(r"^(#{2,3} |\s*- |\s*\d{1,2}\. |!\[)")
LINK = re.compile(r"(!?)\[([^\]\n]+)\]\(([^)\s]+)\)")


def _indent(ws: str) -> str:
    width = len(ws.replace("\t", "  "))
    return "  " * min(2, width // 2)


def tidy(text: str) -> str:
    """The rules pass. Safe to run on anything any number of times: it only changes markers and spacing."""
    text = INVISIBLE.sub("", SPACES.sub(" ", (text or "").replace("\r\n", "\n").replace("\r", "\n")))
    raw = [ln.rstrip() for ln in text.split("\n")]
    out: list[str] = []
    i = 0
    while i < len(raw):
        ln = raw[i]
        nxt = raw[i + 1].strip() if i + 1 < len(raw) else ""
        s = ln.strip()
        if not s:
            i += 1
            continue
        if re.fullmatch(r"={3,}", nxt) and not MARKED.match(s) and "\t" not in s and len(s) <= 120:   # "Title" over ===
            out.append("## " + s)
            i += 2
            continue
        if RULE.match(s) or MD_SEP.match(s) and "|" in s:
            i += 1
            continue
        if s.startswith("|") and s.endswith("|") and s.count("|") >= 3:           # markdown table row
            out.append(" | ".join(c.strip() for c in s[1:-1].split("|")))
            i += 1
            continue
        m = BULLET.match(ln) or DASH.match(ln)
        if m:
            out.append(_indent(m.group(1)) + "- " + _plain(_one(ln[m.end():])))
            i += 1
            continue
        m = STEP.match(ln)
        if m:
            out.append(_indent(m.group(1)) + f"{m.group(2) or m.group(3)}. " + _plain(_one(ln[m.end():])))
            i += 1
            continue
        if "\t" in ln.strip("\t "):                                             # cells pasted from Word or Excel
            cells = [c.strip() for c in ln.strip().split("\t")]
            out.append(" | ".join(c for c in cells if c) if sum(1 for c in cells if c) > 1 else " ".join(c for c in cells if c))
            i += 1
            continue
        m = HEADING.match(s)
        if m and (len(m.group(1)) > 1 or s.startswith("# ")):
            level = "## " if len(m.group(1)) <= 2 else "### "
            out.append(level + _plain(m.group(2).strip().rstrip("#").strip()))
            i += 1
            continue
        m = BOLD_LINE.match(s)
        if m and len(m.group(1)) <= 120 and "**" not in m.group(1):
            out.append("## " + m.group(1).strip() + (":" if s.endswith(":") else ""))
            i += 1
            continue
        out.append(_plain(re.sub(r"[ \t]{2,}", " ", s)))
        i += 1
    return "\n".join(out).strip()


def _one(s: str) -> str:
    return re.sub(r"[ \t]{2,}|\t", " ", s.strip())


def _plain(s: str) -> str:
    return BOLD.sub(lambda m: m.group(1) or m.group(2), s)


def words(text: str) -> list[str]:
    """The words of a text without any of the format's markers: two texts with the same words say the same thing."""
    t = LINK.sub(lambda m: f" {m.group(2)} {m.group(3)} ", text or "")
    t = re.sub(r"(?m)^\s*(#{1,6} |- |\d{1,2}\. )", " ", t)
    return re.findall(r"[^\s|*_#]+", t)


def relink(new: str, old: str | None) -> str:
    """Put back links that were lost when the text was copied from the page: a link text from the old version that is
    plain text in the new one gets its link again (first place only)."""
    if not old:
        return new
    have = {m.group(2) for m in LINK.finditer(new)}
    for m in LINK.finditer(old):
        bang, label, url = m.groups()
        if bang or label in have or len(label.strip()) < 4 or url in new:
            continue
        pat = re.compile(r"(?<![\[\w])" + re.escape(label) + r"(?![\]\w])")
        hit = None
        for ln_m in re.finditer(r"[^\n]+", new):                 # skip lines that hold links already, to stay simple
            if "](" in ln_m.group(0):
                continue
            hit = pat.search(new, ln_m.start(), ln_m.end())
            if hit:
                break
        if hit:
            new = new[:hit.start()] + f"[{label}]({url})" + new[hit.end():]
            have.add(label)
    return new


# ---- the AI pass -------------------------------------------------------------------------------------------------

LABELS = {"h2", "h3", "bullet", "sub", "step", "text"}
CHUNK = 160
SYSTEM = """You help keep a knowledge base tidy. An article's text arrives one line per item, but some lines lost their
markers when someone pasted them in. For each numbered line marked "?" say what it is:
- h2: a section heading (a short title that starts a part of the article, e.g. "Table of Contents", "Benefits & Features")
- h3: a sub-heading inside a section (e.g. each question in an FAQ, a sub-topic under an h2)
- bullet: one item of a list of parallel short items (e.g. each entry under "Table of Contents", each item after "How we help:")
- sub: an item nested under a bullet
- step: one step of a numbered procedure (do this, then this)
- text: a sentence or paragraph, or anything else (this is the default)
Use the lines without "?" (already formatted) as context and keep the article's heading levels consistent with them.
A heading is short and does not end a sentence; "Back to Top" is text. A line that ends with a colon and introduces a
list is text, not a heading, unless it is clearly a title. Never change any text: you only label.
Answer with JSON only: {"labels": {"<line number>": "<label>", ...}} listing only lines that are NOT text."""


def _ask(title: str, rows: list[tuple[int, str, bool]]) -> dict[int, str]:
    from . import ai
    shown = "\n".join(f"{n}{' ?' if ask else '  '} {s[:220] + ('…' if len(s) > 220 else '')}" for n, s, ask in rows)
    out = ai.ask_json(SYSTEM, f"Article title: {title}\n\nLines:\n{shown}", kind="main", max_tokens=4000, timeout=120)
    labels = out.get("labels") if isinstance(out.get("labels"), dict) else {}
    asked = {n for n, _, ask in rows if ask}
    got: dict[int, str] = {}
    for k, v in labels.items():
        try:
            n = int(k)
        except (TypeError, ValueError):
            continue
        if n in asked and v in LABELS and v != "text":
            got[n] = v
    return got


def candidate(s: str) -> bool:
    return bool(s.strip()) and not MARKED.match(s) and " | " not in s and len(s) <= 400


def structure(text: str, title: str = "", before: str | None = None) -> str:
    """The AI pass. Only lines without a marker are asked about, and with `before`, only the ones that are new since
    then (so an edit to one section does not reshape the rest). Raises ai.AIError when the AI can't be reached."""
    lines = text.split("\n")
    old = {ln.strip() for ln in (before or "").split("\n")} if before is not None else set()
    ask = [candidate(ln) and ln.strip() not in old for ln in lines]
    if sum(ask) == 0:
        return text
    labels: dict[int, str] = {}
    for start in range(0, len(lines), CHUNK):
        if not any(ask[start:start + CHUNK]):
            continue
        lo, hi = max(0, start - 8), min(len(lines), start + CHUNK + 4)          # a little context on both sides
        rows = [(n + 1, lines[n], ask[n] and start <= n < start + CHUNK) for n in range(lo, hi)]
        labels.update(_ask(title, rows))
    for n, k in _contents_entries(lines, ask).items():
        labels[n] = k
    out: list[str] = []
    step = 0
    for n, ln in enumerate(lines, 1):
        lab = labels.get(n)
        s = ln.strip()
        if lab == "step":
            step += 1
            out.append(f"{step}. {s}")
            continue
        if lab != "sub":
            step = 0
        out.append({"h2": "## ", "h3": "### ", "bullet": "- ", "sub": "  - "}.get(lab or "", "") + (s if lab else ln))
    result = "\n".join(out)
    if words(result) != words(text):                                          # can't happen; never risk the wording
        log_.warning("Formatting changed the words of %r; kept the text as it was", title)
        return text
    return result


def _key(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", re.sub(r"^(#{1,6} |- )", "", s.strip()).lower()).strip()


def _contents_entries(lines: list[str], ask: list[bool]) -> dict[int, str]:
    """A "Table of Contents" block: the heading itself, then the short lines under it up to the section that repeats
    its first entry. Those are a list of links, not headings, whatever the AI said. Line numbers count from 1."""
    got: dict[int, str] = {}
    for i, ln in enumerate(lines):
        if _key(ln) not in ("table of contents", "contents") or len(ln) > 40:
            continue
        if ask[i]:
            got[i + 1] = "h2"
        first = None
        for j in range(i + 1, len(lines)):
            s = lines[j]
            if not ask[j] and not s.startswith("- ") or len(s) > 300:
                break
            if first is None:
                first = _key(s)
            elif _key(s) == first:
                break
            if ask[j]:
                got[j + 1] = "bullet"
    return got


def format_text(text: str, title: str = "", before: str | None = None, use_ai: bool = True) -> str:
    """Both passes at once (used for tidying existing items in bulk)."""
    t = relink(tidy(text), before)
    return structure(t, title, before) if use_ai else t


# ---- the background worker ---------------------------------------------------------------------------------------

_jobs: "queue.Queue[tuple[str, int, str, str | None, int]]" = queue.Queue()
_started = False
_lock = threading.Lock()


def later(kind: str, item_id: int, text: str, before: str | None) -> bool:
    """Queue the AI pass for an article ("sn") or a chatbot KB entry ("cb") whose text was just saved as `text`.
    Returns True when queued (the AI is on and some lines may need a marker)."""
    from . import ai
    if not ai.enabled() or not any(candidate(ln) for ln in text.split("\n")):
        return False
    global _started
    with _lock:
        if not _started:
            threading.Thread(target=_worker, name="kb-format", daemon=True).start()
            _started = True
    _jobs.put((kind, item_id, text, before, 0))
    return True


def _worker() -> None:
    while True:
        kind, item_id, text, before, tries = _jobs.get()
        time.sleep(1.5)                                     # let the request that saved the text commit first
        try:
            if run(kind, item_id, text, before) is None and tries < 3:
                _jobs.put((kind, item_id, text, before, tries + 1))   # not committed yet, or changed again since
        except Exception:  # noqa: BLE001
            log_.exception("Formatting: could not tidy %s %s", kind, item_id)


def run(kind: str, item_id: int, text: str, before: str | None) -> bool | None:
    """Do one queued job now. Writes only if the item still holds exactly the text that was queued: True when it
    changed something, False when nothing needed it, None when the item doesn't hold that text (now)."""
    from .db import SessionLocal
    from .models import CbEntry, SnArticle
    from . import chatbot_kb as cb, servicenow as sn
    with SessionLocal() as db:
        if kind == "sn":
            a = db.get(SnArticle, item_id)
            if a is None or a.p_content != text:
                return None
            new = structure(text, a.p_title or a.title or "", before)
            if new == text:
                return False
            a.p_content = new
            sn.log(db, a, "formatted", "KB Curation", content=text)
        else:
            e = db.get(CbEntry, item_id)
            if e is None:
                return None
            field = "p_content" if e.p_content == text and e.p_kind in ("update", "new") else "content" if e.content == text else None
            if field is None:
                return None
            new = structure(text, (e.p_title if field == "p_content" else e.title) or "", before)
            if new == text:
                return False
            setattr(e, field, new)
            if field == "content":
                e.revision += 1
            cb.log(db, e, "formatted", "KB Curation", old_content=text)
        db.commit()
        return True
