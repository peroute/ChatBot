"""What the Compass Operations Console needs to list this app: its agents, the size of what each one sends per
question, and the AI settings in .env. The Compass AI-usage collector runs `python ai_inventory.py` now and then
and reads the one JSON object it prints. Settings only: no AI calls."""

from __future__ import annotations

import json
import os


def inventory() -> dict:
    import llm
    from agents_config import AGENTS

    full_kb = os.getenv("FULL_KB_CONTEXT_MODE", "false").strip().lower() in {"1", "true", "yes", "y"}
    projects = []
    for agent_id, cfg in AGENTS.items():
        tokens = None
        # only agents that send their whole knowledge base have a large prompt; the rest send retrieved passages
        if full_kb and cfg.get("full_kb_context", True):
            try:
                import main
                tokens = sum(len(c.get("text", "")) for c in main._full_kb_chunks(agent_id)) // 4
            except Exception:  # noqa: BLE001
                tokens = None
        projects.append({"id": agent_id, "name": cfg.get("display_name") or cfg.get("name") or agent_id,
                         "prompt_tokens": tokens})
    return {
        "app": "chatbot",
        "keys": {"anthropic": bool(llm._ANTHROPIC_API_KEY), "openai": bool(os.getenv("OPENAI_API_KEY", ""))},
        "roles": ["main", "small"],
        "default": {
            "provider": llm._env_provider(),
            "anthropic": {"main": llm._env_models("main", "anthropic")[0], "small": llm._env_models("small", "anthropic")[0]},
            "openai": {"main": os.getenv("FULL_KB_CONTEXT_MODEL", "gpt-4.1") if full_kb else llm._env_models("main", "openai")[0],
                       "small": llm._env_models("small", "openai")[0]},
        },
        "projects": projects,
        "full_kb": full_kb,
    }


if __name__ == "__main__":
    print("AI_INVENTORY " + json.dumps(inventory(), separators=(",", ":")))
