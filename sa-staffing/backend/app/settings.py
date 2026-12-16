"""Ceasar's gap settings: whether open spots are texted out automatically, and how late a student can drop a shift."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .db import get_db
from .models import Settings
from .users import require_manager

router = APIRouter(prefix="/api/settings", dependencies=[Depends(require_manager)])


class SettingsIn(BaseModel):
    auto_fill: bool
    notice_hours: int


def current_settings(db: Session) -> tuple[bool, int]:
    """(auto_fill, notice_hours): Ceasar's saved values, or Manual and 0 if he never saved."""
    s = db.get(Settings, 1)
    return (s.auto_fill, s.notice_hours) if s else (False, 0)


@router.get("")
def get_settings(db: Session = Depends(get_db)):
    auto_fill, notice_hours = current_settings(db)
    return {"auto_fill": auto_fill, "notice_hours": notice_hours}


@router.put("")
def save_settings(b: SettingsIn, db: Session = Depends(get_db)):
    if not 0 <= b.notice_hours <= 72:
        raise HTTPException(422, "Notice must be 0 to 72 hours")
    s = db.get(Settings, 1)
    if not s:
        s = Settings(id=1)
        db.add(s)
    s.auto_fill, s.notice_hours = b.auto_fill, b.notice_hours
    db.commit()
    return b.model_dump()
