"""The provider switch: the same questions go to Claude or to OpenAI."""
from __future__ import annotations

import asyncio
import unittest
from unittest.mock import AsyncMock, patch

import llm


class _Block:
    def __init__(self, type, text=""):
        self.type, self.text = type, text


class _Message:
    def __init__(self, text, stop="end_turn"):
        self.content, self.stop_reason, self.model = [_Block("thinking"), _Block("text", text)], stop, "claude-test"


class ProviderTests(unittest.TestCase):
    def test_openai_is_used_unless_claude_is_switched_on_with_a_key(self):
        with patch.object(llm, "AI_PROVIDER", "anthropic"), patch.object(llm, "_ANTHROPIC_API_KEY", ""):
            self.assertEqual(llm.llm_provider(), "openai")
        with patch.object(llm, "AI_PROVIDER", "openai"), patch.object(llm, "_ANTHROPIC_API_KEY", "k"):
            self.assertEqual(llm.llm_provider(), "openai")
            self.assertFalse(any(m.startswith("claude") for m in llm.get_answer_models() + llm.get_utility_models()))
        with patch.object(llm, "AI_PROVIDER", "anthropic"), patch.object(llm, "_ANTHROPIC_API_KEY", "k"):
            self.assertEqual(llm.llm_provider(), "anthropic")
            self.assertEqual(llm.get_answer_models()[0], "claude-opus-5-5")
            self.assertEqual(llm.get_utility_models()[0], "claude-haiku-5-5")
            self.assertEqual(llm.get_verifier_models()[0], "claude-opus-5-5")

    def test_a_claude_request_is_shaped_for_the_model(self):
        messages = [{"role": "system", "content": "rules and evidence"}, {"role": "assistant", "content": "left over"},
                    {"role": "user", "content": "q1"}, {"role": "assistant", "content": "a1"}, {"role": "user", "content": "q2"}]
        kw, beta = llm._claude_request("claude-opus-5-5", messages, 2048, False)
        self.assertTrue(beta)
        self.assertEqual(kw["fallbacks"], "default")
        self.assertNotIn("temperature", kw)
        self.assertNotIn("thinking", kw)                          # Opus 5.5 always thinks; effort sets how much
        self.assertGreater(kw["max_tokens"], 2048)                # room for thinking on top of the answer
        self.assertEqual(kw["system"][0]["text"], "rules and evidence")
        self.assertEqual(kw["system"][0]["cache_control"]["type"], "ephemeral")
        self.assertEqual([m["role"] for m in kw["messages"]], ["user", "assistant", "user"])

        kw, beta = llm._claude_request("claude-haiku-5-5", messages, 20, True)
        self.assertFalse(beta)
        self.assertEqual(kw["thinking"], {"type": "disabled"})
        self.assertNotIn("fallbacks", kw)
        self.assertIn("JSON object only", kw["system"][0]["text"])

    def test_no_answer_moves_on_to_the_next_model(self):
        self.assertEqual(llm._claude_text(_Message("hello")), "hello")
        for stop, text in (("refusal", ""), ("refusal", "partial"), ("max_tokens", "")):
            with self.assertRaises(llm.LLMDeclined) as e:
                llm._claude_text(_Message(text, stop))
            self.assertTrue(llm._is_model_fallback_error(e.exception))
        self.assertEqual(llm._claude_text(_Message("a long answer", "max_tokens")), "a long answer")

    def test_a_reply_comes_from_claude_when_it_is_switched_on(self):
        create = AsyncMock(return_value=_Message('{"crisis": false}'))
        client = type("C", (), {"messages": type("M", (), {"create": create})()})()
        with patch.object(llm, "AI_PROVIDER", "anthropic"), patch.object(llm, "_ANTHROPIC_API_KEY", "k"), \
                patch.object(llm, "_anthropic_client", client):
            self.assertIs(asyncio.run(llm.classify_crisis("what are the library hours")), False)
        self.assertEqual(create.await_args.kwargs["model"], "claude-haiku-5-5")
