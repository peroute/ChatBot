"""What the Compass Operations Console needs to list KB Curation: the parts that ask the AI and the AI settings in
.env. The Compass AI-usage collector runs `python -m app.ai_inventory` now and then and reads the JSON it prints.
Settings only: no AI calls."""

from __future__ import annotations

import json

from .ai import AREAS
from .config import (AI_PROVIDER, ANTHROPIC_API_KEY, ANTHROPIC_MODEL, ANTHROPIC_SMALL_MODEL, CATEGORIZE_MODEL, OPENAI_API_KEY,
                     SN_MODEL)

#: The parts that call the AI (modules that use ai.ask / ai.ask_json), in the order the console lists them.
PARTS = ("sn_ai", "verify", "personal", "categorize", "scope")


def inventory() -> dict:
    keys = {"anthropic": bool(ANTHROPIC_API_KEY), "openai": bool(OPENAI_API_KEY)}
    want = AI_PROVIDER if AI_PROVIDER in ("anthropic", "openai") else "openai"
    provider = want if keys[want] else ("anthropic" if want == "openai" and keys["anthropic"] else "openai")
    return {
        "app": "kb-curation",
        "keys": keys,
        "roles": ["main", "small"],
        "default": {"provider": provider,
                    "anthropic": {"main": ANTHROPIC_MODEL, "small": ANTHROPIC_SMALL_MODEL},
                    "openai": {"main": SN_MODEL, "small": CATEGORIZE_MODEL}},
        "projects": [{"id": p, "name": AREAS.get(p, p), "prompt_tokens": None} for p in PARTS],
    }


if __name__ == "__main__":
    print("AI_INVENTORY " + json.dumps(inventory(), separators=(",", ":")))
