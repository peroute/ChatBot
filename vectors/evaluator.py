from __future__ import annotations

import hashlib
import re
from collections import deque
from functools import lru_cache
from typing import Any

# ── Thresholds ─────────────────────────────────────────────────────────────────

_SHORT_THRESHOLD      = 60
_LONG_THRESHOLD       = 1500
_CONFIDENCE_THRESHOLD = 0.60
_SCORE_DEDUCTION      = 0.15

_FALLBACK_PHRASES = [
    "i don't know",
    "i'm not sure",
    "i cannot find",
    "not in my knowledge",
    "i don't have information",
    "please contact",
    "i'm unable to",
]

# How the chatbots actually say a question is outside what the KB covers ("The available information does not
# specify ...", "I cannot confirm ..."). Found in the saved answers: about 1 in 11 says this, and none of the
# phrases above matched them, so a question the KB could not answer looked answered.
_NO_ANSWER = re.compile(
    r"available (?:official )?information (?:does not|doesn't|did not) (?:specify|confirm|provide|include|mention|say|state"
    r"|list|cover|address|contain|indicate|detail)"
    r"|\bi (?:cannot|can't|could not|couldn't|am unable to|was unable to) (?:confirm|find|locate|determine|verify)"
    r"|\bnot (?:included|covered|available|mentioned|specified|listed|provided) in the (?:available|official|provided)"
    r"|\bi (?:don't|do not) have (?:specific |that |any |the |more |detailed )?(?:information|details)"
    r"|\bno (?:specific )?(?:information|details) (?:is |are )?(?:available|provided) (?:about|on|regarding|for)"
    r"|\bi can only (?:provide|help|answer)",
    re.IGNORECASE,
)


def says_not_answered(response_text: str) -> bool:
    """True when the answer says the KB doesn't have what was asked (in whole or in part)."""
    return bool(_NO_ANSWER.search(response_text or ""))

# ── Response cache (last 50 hashes) ───────────────────────────────────────────

_response_cache: deque[str] = deque(maxlen=50)


# ── Crisis detection ──────────────────────────────────────────────────────────

# Unambiguous self-harm phrases: always treated as a crisis, instantly.
CRISIS_STRONG_PHRASES = [
    "killing myself", "kill myself", "suicide", "overdose", "self harm",
    "harm myself", "hurt myself", "end my life", "want to die",
]

# Phrases that can also appear in ordinary questions (program names, policies).
# Only used as a fallback when the semantic crisis classifier is unavailable;
# otherwise the classifier decides from the whole message.
CRISIS_FALLBACK_PHRASES = [
    "panic attack", "severe panic", "medical emergency", "having an emergency",
]


def is_crisis_query(query: str) -> bool:
    lower = query.lower()
    return any(kw in lower for kw in CRISIS_STRONG_PHRASES)


# ── Term extraction ────────────────────────────────────────────────────────────

_PHONE = re.compile(r'(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b')


def _extract_specific_terms(text: str) -> set[str]:
    """The checkable facts in an answer: links, emails, phone numbers, money and other numbers.

    Names and capitalised words are left out: answers rephrase and capitalise freely ("Gifted/Talented", a bold
    heading), so on the saved answers they flagged most correct answers. Numbers and addresses are what a wrong
    answer gets wrong.
    """
    terms: set[str] = set()

    # URLs, compared without their query string and trailing punctuation (tracking parameters differ)
    for m in re.finditer(r'https?://[^\s)\]>"\']+', text):
        terms.add(m.group().split("?")[0].split("#")[0].rstrip(".,;:!*").lower())

    # Email addresses
    for m in re.finditer(r'\b[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b', text, re.IGNORECASE):
        terms.add(m.group().lower())

    # Phone numbers, as their digits (and then out of the way of the number check)
    for m in re.finditer(_PHONE, text):
        terms.add("tel:" + re.sub(r"\D", "", m.group())[-10:])
    rest = re.sub(r'https?://\S+|\S+@\S+', " ", re.sub(_PHONE, " ", text))

    # Numbers of 2+ digits (money, fees, credit hours, years), without thousands separators or a ".00"
    for m in re.finditer(r'(?<![\d.,])\d[\d,]*(?:\.\d+)?%?', rest):
        n = m.group().replace(",", "")
        n = re.sub(r"\.0+(?=%?$)", "", n)
        if len(n.rstrip("%")) >= 2:
            terms.add(n)

    return terms


@lru_cache(maxsize=8)
def _searchable(text: str) -> str:
    """The context in the form the terms are in: lower case, numbers without separators, phone digits added."""
    low = text.lower()
    plain = re.sub(r"(?<=\d),(?=\d{3})", "", low)
    plain = re.sub(r"(\d)\.0+\b", r"\1", plain)
    phones = " ".join("tel:" + re.sub(r"\D", "", m.group())[-10:] for m in re.finditer(_PHONE, text))
    return plain + " " + phones


# ── Individual flag checks ─────────────────────────────────────────────────────

def _flag_response_too_short(response_text: str) -> bool:
    text = response_text.strip()
    if len(text) >= _SHORT_THRESHOLD:
        return False
    if re.search(r'\d{3}[.\-]\d{3}[.\-]\d{4}', text):
        return False
    if re.search(r'\S+@\S+\.\S+', text):
        return False
    if re.search(r'https?://', text):
        return False
    if re.search(r'\b(?:stands for|is an abbreviation)\b', text, re.IGNORECASE):
        return False
    return True


def _flag_fallback_triggered(response_text: str, fallback_triggered: bool) -> bool:
    if fallback_triggered:
        return True
    lower = response_text.lower()
    return any(phrase in lower for phrase in _FALLBACK_PHRASES) or says_not_answered(response_text)


def _flag_hallucination_risk(response_text: str, chunks: list[dict], context_text: str | None = None) -> bool:
    """A number, address, email or name in the answer that appears nowhere in what the model was given.
    context_text: everything the model was given, when that wasn't retrieved chunks (the whole KB)."""
    lower_start = response_text.lower().lstrip()
    if lower_start.startswith(("error generating response", "503", "unavailable")):
        return False
    if context_text is None and not chunks:
        return False  # no_chunks_retrieved covers this
    combined = _searchable(context_text if context_text is not None else " ".join(c.get("text", "") for c in chunks))
    return any(term not in combined for term in _extract_specific_terms(response_text))


def _flag_low_retrieval_confidence(chunks: list[dict]) -> bool:
    if not chunks:
        return False
    top_score = float(chunks[0].get("qdrant_score") or 0.0)
    return top_score < _CONFIDENCE_THRESHOLD


def _flag_no_chunks_retrieved(chunks: list[dict] | None) -> bool:
    return not chunks


def _flag_response_too_long(response_text: str) -> bool:
    return len(response_text.strip()) > _LONG_THRESHOLD


def _flag_repeated_response(response_text: str) -> bool:
    h = hashlib.sha256(response_text.strip().encode()).hexdigest()
    found = h in _response_cache
    _response_cache.append(h)
    return found


# ── Main evaluation function ───────────────────────────────────────────────────

def evaluate_response(
    query: str,
    response_text: str,
    chunks: list[dict] | None,
    fallback_triggered: bool,
    context_text: str | None = None,
) -> dict[str, Any]:
    """Run all deterministic checks on a bot response.

    chunks items must have at least: text (str), qdrant_score (float).
    context_text: the whole KB, when the model was given all of it (FULL_KB_CONTEXT_MODE) rather than retrieved
    chunks. Then the answer is checked against all of it, and the retrieval checks don't apply.
    Returns a structured eval dict — no external calls, no I/O.
    """
    if is_crisis_query(query):
        _all_false = {
            "response_too_short": False, "fallback_triggered": False,
            "hallucination_risk": False, "low_retrieval_confidence": False,
            "no_chunks_retrieved": False, "response_too_long": False,
            "repeated_response": False,
        }
        return {
            "passed": True,
            "flags": _all_false,
            "score": 1.0,
            "triggered_flags": [],
            "recommendation": "ok",
            "note": "crisis_redirect — scored as ok automatically",
        }

    safe_chunks = chunks or []
    full_kb = context_text is not None

    flags: dict[str, bool] = {
        "response_too_short":       _flag_response_too_short(response_text),
        "fallback_triggered":       _flag_fallback_triggered(response_text, fallback_triggered),
        "hallucination_risk":       _flag_hallucination_risk(response_text, safe_chunks, context_text),
        "low_retrieval_confidence": not full_kb and _flag_low_retrieval_confidence(safe_chunks),
        "no_chunks_retrieved":      not full_kb and _flag_no_chunks_retrieved(chunks),
        "response_too_long":        _flag_response_too_long(response_text),
        "repeated_response":        _flag_repeated_response(response_text),
    }

    triggered = [name for name, hit in flags.items() if hit]
    score = max(0.0, round(1.0 - len(triggered) * _SCORE_DEDUCTION, 4))

    if score >= 0.8:
        recommendation = "ok"
    elif score >= 0.5:
        recommendation = "review"
    else:
        recommendation = "escalate"

    return {
        "passed": len(triggered) == 0,
        "flags": flags,
        "score": score,
        "triggered_flags": triggered,
        "recommendation": recommendation,
        "answered": not flags["fallback_triggered"],
        "context": "full_kb" if full_kb else "retrieved",
    }


# ── Batch summary ──────────────────────────────────────────────────────────────

_ALL_FLAGS = [
    "response_too_short",
    "fallback_triggered",
    "hallucination_risk",
    "low_retrieval_confidence",
    "no_chunks_retrieved",
    "response_too_long",
    "repeated_response",
]


def get_eval_summary(eval_results: list[dict]) -> dict[str, Any]:
    """Aggregate a list of evaluate_response() dicts into a summary report."""
    total = len(eval_results)
    if total == 0:
        return {
            "total_evaluated": 0,
            "passed": 0,
            "failed": 0,
            "pass_rate": 0.0,
            "flag_counts": {f: 0 for f in _ALL_FLAGS},
            "avg_score": 0.0,
            "escalations": 0,
        }

    passed      = sum(1 for r in eval_results if r.get("passed"))
    escalations = sum(1 for r in eval_results if r.get("recommendation") == "escalate")
    avg_score   = round(sum(r.get("score", 0.0) for r in eval_results) / total, 4)

    flag_counts: dict[str, int] = {f: 0 for f in _ALL_FLAGS}
    for r in eval_results:
        for flag, hit in r.get("flags", {}).items():
            if flag in flag_counts and hit:
                flag_counts[flag] += 1

    return {
        "total_evaluated": total,
        "passed": passed,
        "failed": total - passed,
        "pass_rate": round(passed / total, 4),
        "flag_counts": flag_counts,
        "avg_score": avg_score,
        "escalations": escalations,
    }
