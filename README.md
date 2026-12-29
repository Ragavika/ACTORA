# ACTORA

ACTORA is an AI-powered task and progress assistant. Add tasks by typing or
speaking, organize them with descriptions and deadlines, and use the assistant
for general help or ongoing, task-specific progress coaching.

## Features

- Account registration, login, and logout with private, per-account data.
- Task create, read, update, and delete (CRUD), including descriptions,
  priorities, completion status, and deadlines.
- Live speech-to-text task entry through an authenticated backend WebSocket
  proxy. Microphone audio is streamed to Sarvam and is not saved by ACTORA.
- General AI assistant with saved, reopenable, renameable, and deletable chats.
- A separate progress chat for each task. Opening it asks for a progress
  update; the assistant uses the task description and prior progress. Say
  “stop this task” to mark it complete. No scheduled task-chat check-ins are
  sent.
- Daily, weekday, weekly, and monthly recurring tasks. The backend scheduler
  creates each occurrence and preserves the scheduled local time across
  daylight-saving changes where possible.
- A timeline for upcoming deadlines and optional browser reminders while the
  app is open.
- An optional audio-processing API that can transcribe an uploaded recording,
  make a task, and return a spoken response.

## Technology and dependencies

The dependency manifests are the source of truth. These are the direct
dependencies currently used by the project.

### Backend (`backend/requirements.txt`)

```text
fastapi>=0.111.0
uvicorn[standard]>=0.29.0
sqlalchemy>=2.0.0
psycopg[binary]>=3.2.0
alembic>=1.13.0
pydantic>=2.7.0
pydantic-settings>=2.1.0
python-dotenv>=1.0.0
python-multipart>=0.0.9
httpx>=0.27.0
apscheduler>=3.10.0
sarvamai>=0.1.52
websockets>=14.0
```

FastAPI and Uvicorn serve the API; SQLAlchemy and Psycopg connect to
PostgreSQL; Pydantic validates requests and loads settings; APScheduler
materializes recurring tasks; Sarvam AI and `websockets` provide the AI and
real-time speech integrations. Alembic is included for migration tooling.

### Frontend (`frontend/package.json`)

Runtime dependencies:

```text
react ^18.3.1
react-dom ^18.3.1
react-router-dom ^6.24.1
axios ^1.7.7
lucide-react ^0.400.0
```

Development and build dependencies:

```text
@types/react ^18.3.3
@types/react-dom ^18.3.0
@vitejs/plugin-react ^4.3.0
autoprefixer ^10.4.20
postcss ^8.4.47
tailwindcss ^3.4.14
vite ^5.4.0
```

Install the declared dependencies with `pip install -r requirements.txt` and
`npm install`; do not install the individual packages manually.

## Prerequisites

- Python 3.10 or newer.
- Node.js 18 or newer and npm.
- PostgreSQL.
- A Sarvam API key for AI chat and voice features.

## Setup

Commands below use PowerShell and paths relative to the repository root. Start
the backend and frontend in separate terminals.

### 1. Create a PostgreSQL database

Start PostgreSQL, connect with your PostgreSQL account, and create the app
database:

```sql
CREATE DATABASE actora;
```

### 2. Configure and install the backend

From the repository root:

```powershell
cd backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit `backend/.env` and set at least:

```dotenv
APP_ENV=development
DATABASE_URL=postgresql+psycopg://YOUR_DB_USER:YOUR_DB_PASSWORD@localhost:5432/actora
SARVAM_API_KEY=YOUR_SARVAM_API_KEY
FRONTEND_URL=http://localhost:5173
```

URL-encode special characters in the database password. The other Sarvam
settings have defaults in `backend/.env.example`: API and real-time WebSocket
URLs, chat/STT/TTS model names, and the TTS speaker. Keep `.env` private and
never put the Sarvam key in frontend code or commit it.

Start the backend from the `backend` directory:

```powershell
.\.venv\Scripts\Activate.ps1
uvicorn app.main:app --reload --host 0.0.0.0 --port 8001
```

The app creates its tables and applies compatibility updates at startup. API
documentation is available at [http://localhost:8001/docs](http://localhost:8001/docs).

### 3. Install and start the frontend

In another terminal, from the repository root:

```powershell
cd frontend
npm install
Copy-Item .env.example .env
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). The example frontend
configuration uses `http://localhost:8001/api`. Use `localhost` consistently
for both frontend and backend (or consistently use `127.0.0.1`) so the
browser's session cookie stays on the same host. Microphone access requires
localhost or HTTPS.

## Common commands

Run these from the corresponding directory.

### Backend (`backend/`)

```powershell
# Activate the virtual environment if it is not already active
.\.venv\Scripts\Activate.ps1

# Run the API with automatic reload
uvicorn app.main:app --reload --host 0.0.0.0 --port 8001

# Run backend tests
python -m unittest discover -s tests

# Compile-check Python source and tests
python -m compileall -q app tests
```

### Frontend (`frontend/`)

```powershell
# Start the Vite development server
npm run dev

# Create a production build
npm run build

# Preview a production build locally
npm run preview
```

## Voice-to-task options

Live transcription is provided at `/api/voice/transcribe`; the browser sends
audio through the authenticated backend so the Sarvam API key stays server-side.
The WebSocket accepts `language_code` (`auto`, `bn-IN`, `en-IN`, `gu-IN`,
`hi-IN`, `kn-IN`, `ml-IN`, `mr-IN`, `od-IN`, `pa-IN`, `ta-IN`, or `te-IN`),
`mode` (`transcribe`, `translate`, `verbatim`, `translit`, or `codemix`), and
`stream_type` (`fast`, `balanced`, or `simulated`).

The optional uploaded-audio endpoint is `POST /api/voice/process`. It can
transcribe audio, create a task or recurring task, and return generated speech.

## Data and privacy

Passwords are stored as PBKDF2 hashes. The browser receives a seven-day,
HTTP-only session cookie. Tasks and chats are scoped to the signed-in account.
The first account created in a database claims any pre-existing anonymous task
and chat data; subsequent accounts get their own data.

Task progress chats are distinct from general assistant conversations. Clearing
general chat history does not remove task progress; deleting a task removes its
associated progress chat. Live microphone audio is streamed and is not retained
by ACTORA.

## Deployment notes

- For the Vercel deployment, set `VITE_API_BASE_URL` in the frontend project to
  the backend's absolute API URL, for example
  `https://actora-tq6z.vercel.app/api`. Rebuild/redeploy the frontend after
  changing this Vite build-time variable. This makes HTTP and WebSocket traffic
  connect directly to the backend instead of relying on the frontend rewrite
  for WebSocket upgrades.
- In the backend project, set `FRONTEND_URL` to the exact deployed frontend
  origin (for example `https://actora.vercel.app`), `APP_ENV=production`, and
  `SARVAM_API_KEY`. On Vercel, the backend also recognizes `VERCEL_ENV=production`
  or `preview`. The backend allows credentialed requests from this origin;
  deployed auth cookies use `SameSite=None; Secure` for the cross-origin API
  connection.
- If using different Vercel domains, the browser may treat the backend cookie
  as third-party and block it. For reliable production sign-in, prefer a custom
  domain with frontend and API on the same site, or proxy both over one origin.
- `frontend/vercel.json` proxies `/api/*` to the backend and rewrites frontend
  routes to the SPA entry point. Update the API destination if the backend
  deployment changes.
- Do not commit `.env` files or API credentials.
