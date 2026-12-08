"""Regressions found on the live LMS chatbot (December 2026)."""
from __future__ import annotations

import unittest
from unittest.mock import patch

from main import _cross_agent_referral, _is_topics_query


class LmsRegressionTests(unittest.TestCase):
    """Found on the live LMS chatbot: ordinary Canvas questions were answered with the topic list or sent to
    another assistant, and model failures were cached as answers."""

    def test_canvas_questions_are_not_the_topic_list(self):
        for q in ("How do I cross-list all sections of my course?",
                  "How do I make a discussion topic available to students?",
                  "How do I send an announcement to all students in my sections?"):
            self.assertFalse(_is_topics_query(q), q)

    def test_asking_about_the_assistant_still_gets_the_topic_list(self):
        for q in ("What can you help with?", "all the topics", "main topics you can help me with",
                  "topics you can answer about", "What topics are available?", "Which sections can you cover?"):
            self.assertTrue(_is_topics_query(q), q)

    def test_lms_never_refers_its_users_away(self):
        self.assertIsNone(_cross_agent_referral("lms", "I am a TTU Online student, how do I submit an assignment in Canvas?"))
        self.assertIsNone(_cross_agent_referral("lms", "How does a high school student submit a quiz?"))

    def test_model_failure_text_is_recognised(self):
        from main import _is_llm_failure
        self.assertTrue(_is_llm_failure("All available models are rate-limited. Please try again in a few minutes."))
        self.assertTrue(_is_llm_failure("Error generating response: timeout"))
        self.assertFalse(_is_llm_failure("**How to Create an Assignment**"))

    def test_ingest_needs_the_token(self):
        import os
        from fastapi import HTTPException
        from main import _require_ingest_token
        with patch.dict(os.environ, {"INGEST_TOKEN": ""}):
            with self.assertRaises(HTTPException):
                _require_ingest_token("anything")
        with patch.dict(os.environ, {"INGEST_TOKEN": "s3cret"}):
            with self.assertRaises(HTTPException):
                _require_ingest_token(None)
            with self.assertRaises(HTTPException):
                _require_ingest_token("wrong")
            _require_ingest_token("s3cret")

    def test_a_long_article_is_expanded_whole(self):
        import main
        a = "If asked questions about Assignments in Canvas, answer with"
        b = "If asked questions about Quizzes in Canvas, answer with"
        chunks = [{"source": "lms-kb.docx", "chunk_index": i, "text": t} for i, t in enumerate([
            f"{a}\n\nStep 1: open Assignments.", f"{a}\n\nStep 9: set the due date.", "Step 15: publish it.",
            f"{b}\n\nOpen Quizzes.", f"{a}\n\nA second article with the same opening line."])]
        with patch.object(main, "_full_kb_chunks", return_value=chunks):
            out = main._expand_to_articles("lms", [chunks[1]])          # the match is the middle of the long article
        self.assertEqual([c["chunk_index"] for c in out], [0, 1, 2])
        with patch.object(main, "_full_kb_chunks", return_value=chunks):
            out = main._expand_to_articles("lms", [chunks[4]])          # same opening line later on is its own article
        self.assertEqual([c["chunk_index"] for c in out], [4])


if __name__ == "__main__":
    unittest.main()
