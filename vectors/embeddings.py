from __future__ import annotations

import os
import time

from fastembed import SparseTextEmbedding
from dotenv import load_dotenv
from openai import OpenAI

from ai_usage import record as record_usage

load_dotenv()

EMBEDDING_MODEL = os.getenv("OPENAI_EMBEDDING_MODEL", "text-embedding-3-large").strip()
_EMBEDDING_DIMS_RAW = os.getenv("OPENAI_EMBEDDING_DIMENSIONS", "").strip()
VECTOR_DIM = int(_EMBEDDING_DIMS_RAW) if _EMBEDDING_DIMS_RAW else 3072
_BATCH_SIZE = int(os.getenv("OPENAI_EMBEDDING_BATCH_SIZE", "96"))

_client = OpenAI(api_key=os.getenv("OPENAI_API_KEY", ""))
SPARSE_MODEL_NAME = "Qdrant/bm25"

_sparse_model: SparseTextEmbedding | None = None


def get_sparse_model() -> SparseTextEmbedding:
    global _sparse_model
    if _sparse_model is None:
        print(f"Loading {SPARSE_MODEL_NAME} sparse encoder...")
        _sparse_model = SparseTextEmbedding(model_name=SPARSE_MODEL_NAME)
    return _sparse_model


# ── Dense ──────────────────────────────────────────────────────────────────────

def _batches(items: list[str], batch_size: int) -> list[list[str]]:
    if batch_size <= 0:
        return [items]
    return [items[i:i + batch_size] for i in range(0, len(items), batch_size)]


def _embed_batch_openai(texts: list[str]) -> list[list[float]]:
    if not texts:
        return []

    out: list[list[float]] = []
    kwargs: dict = {"model": EMBEDDING_MODEL, "input": texts}
    if _EMBEDDING_DIMS_RAW:
        kwargs["dimensions"] = VECTOR_DIM

    # Simple retry for transient rate limiting
    for attempt in range(6):
        try:
            started = time.monotonic()
            resp = _client.embeddings.create(**kwargs)
            _record_embedding(resp, started)
            out.extend([d.embedding for d in resp.data])
            return out
        except Exception as e:
            status = getattr(e, "status_code", None)
            if status == 429 and attempt < 5:
                time.sleep(0.5 * (2 ** attempt))
                continue
            raise


def _record_embedding(resp, started: float) -> None:
    """One AI_USAGE line for the Operations Console: search (a chat question) or indexing (ingestion)."""
    try:
        import sys
        from llm import _agent_display_name, _find_agent
        agent = _find_agent(sys._getframe(1)) or "background"
        names = []
        probe = sys._getframe(1)
        while probe is not None and len(names) < 12:
            names.append(probe.f_code.co_name)
            probe = probe.f_back
        feature = "index" if any("ingest" in n for n in names) else "search"
        record_usage(app="chatbot", project=agent, project_name=_agent_display_name(agent), feature=feature,
                     model=getattr(resp, "model", None) or EMBEDDING_MODEL, usage=getattr(resp, "usage", None),
                     ms=(time.monotonic() - started) * 1000, provider="openai", kind="embedding")
    except Exception:  # noqa: BLE001 - recording must never break a search
        pass


def embed(text: str) -> list[float]:
    return embed_batch([text])[0]


def embed_batch(texts: list[str]) -> list[list[float]]:
    vectors: list[list[float]] = []
    for batch in _batches(texts, _BATCH_SIZE):
        vectors.extend(_embed_batch_openai(batch))
    return vectors


# ── Sparse (BM25) ──────────────────────────────────────────────────────────────

def sparse_embed(text: str) -> tuple[list[int], list[float]]:
    result = next(get_sparse_model().embed([text]))
    return result.indices.tolist(), result.values.tolist()


def sparse_embed_batch(texts: list[str]) -> list[tuple[list[int], list[float]]]:
    results = list(get_sparse_model().embed(texts))
    return [(r.indices.tolist(), r.values.tolist()) for r in results]
