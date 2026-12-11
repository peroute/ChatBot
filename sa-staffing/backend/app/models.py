"""Data model: people (Ceasar and the Student Assistants) and their sign-in sessions."""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import DateTime, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base

TS = DateTime(timezone=True)


def now() -> datetime:
    """The current time in UTC (shown in Central time by the web app)."""
    return datetime.now(timezone.utc)


class User(Base):
    """Ceasar (role "manager") or a Student Assistant (role "sa").

    An SA starts as a row Ceasar adds (invited, no password). Signing up sets the password and signed_up_at."""

    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    email: Mapped[str] = mapped_column(String(200), unique=True)  # always lower-case
    phone: Mapped[str | None] = mapped_column(String(10))  # 10 digits, no +1 (added when texting); None until they sign up
    role: Mapped[str] = mapped_column(String(10))  # "manager" | "sa"
    password_hash: Mapped[str | None] = mapped_column(String(200))  # None = invited, not signed up yet
    signed_up_at: Mapped[datetime | None] = mapped_column(TS)  # signing up = agreeing to texts (said on the page), so also when they agreed
    created_at: Mapped[datetime] = mapped_column(TS, default=now)


class LoginSession(Base):
    """One signed-in browser. Only a hash of the cookie's token is stored, so a leaked table can't be used to sign in."""

    __tablename__ = "login_sessions"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    expires_at: Mapped[datetime] = mapped_column(TS)
