import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql+psycopg://localhost:5432/sa_staffing")
WEB_ORIGIN = os.getenv("WEB_ORIGIN", "http://localhost:3020")
