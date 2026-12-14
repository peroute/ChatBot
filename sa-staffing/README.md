# SA Staffing

Ceasar schedules and manages the support center's Student Assistants; SAs keep their free hours up to date.
Roadmap: `docs/superpowers/sa-staffing-roadmap.md` · Design: `docs/superpowers/specs/2026-12-11-sa-staffing-design.md`

## Run locally

Needs PostgreSQL and Python 3.11+.

```bash
createdb sa_staffing && createdb sa_staffing_test
cd backend
python -m venv .venv && .venv/Scripts/pip install -r requirements.txt     # macOS/Linux: .venv/bin/pip
cp .env.example .env                                                       # then fill in the password
.venv/Scripts/uvicorn app.main:app --port 8020 --reload --reload-dir app   # API  http://localhost:8020
```

Tables are created on first start. Create Ceasar's account (asks for the password; run again to reset it):

```bash
.venv/Scripts/python -m app.users add-manager "Ceasar Name" ceasar@ttu.edu "806 555 0100"
```

## Tests

```bash
.venv/Scripts/python -m pytest -q    # database tests run when SA_TEST_DATABASE_URL is set (in .env or the shell)
cd ../web && npm test                 # the free-hours grid logic
```

## Web app

```bash
cd web && npm install && cp .env.example .env.local
npm run dev -- -p 3020                                                     # UI   http://localhost:3020
```

## Docker

```bash
cp .env.example .env                    # then set SA_DB_PASSWORD (and the URLs/sub-path on the server)
docker compose up -d --build            # API on 127.0.0.1:8020, web on 127.0.0.1:3020
docker compose exec api python -m app.users add-manager "Ceasar Name" ceasar@ttu.edu "806 555 0100"
```
