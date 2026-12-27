# ACTORA
## Problem Statement
Procrastination is a common barrier to productivity. ACTORA helps users overcome it by converting natural language instructions and voice commands into actionable tasks, structured plans, scheduled reminders, and executable actions.

## Proposed Solution
An AI-powered personal action agent that uses Sarvam AI for natural language understanding, reasoning, speech recognition, and voice responses. Users interact via "Describe a Goal" and "Voice to Action" features.

## Technology Stack
- Frontend: React, Vite, JavaScript, Tailwind CSS, React Router, Axios, Lucide React
- Backend: Python, FastAPI, Uvicorn, Pydantic, Pydantic Settings
- Database: PostgreSQL, SQLAlchemy 2.x, Alembic, Psycopg 3
- AI Integration: Sarvam 105B, Sarvam Saaras, Sarvam Bulbul
- Task Scheduling: APScheduler

## Folder Structure
```
actora/
├── frontend/
│   ├── src/
│   │   ├── assets/
│   │   ├── components/common/
│   │   ├── components/layout/
│   │   ├── pages/
│   │   ├── hooks/
│   │   ├── services/
│   │   ├── context/
│   │   ├── utils/
│   │   └── styles/
│   ├── index.html
│   ├── main.jsx
│   ├── App.jsx
│   ├── package.json
│   ├── vite.config.js
│   ├── tailwind.config.js
│   ├── postcss.config.js
│   └── .env.example
├── backend/
│   ├── app/
│   │   ├── __init__.py
│   │   ├── main.py
│   │   ├── api/routes/
│   │   ├── core/config.py
│   │   ├── db/database.py
│   │   ├── models/
│   │   ├── schemas/
│   │   ├── services/
│   │   ├── agents/
│   │   ├── tools/
│   │   ├── scheduler/
│   │   ├── middleware/
│   │   └── utils/
│   ├── tests/
│   ├── alembic/
│   ├── requirements.txt
│   └── .env.example
├── .gitignore
└── README.md
```

## Installation Instructions

### Prerequisites
- Windows 11
- Python 3.12+
- Node.js 18+
- npm
- Git
- PostgreSQL

### Backend Setup
1. Navigate to the backend directory:
   ```powershell
   cd D:\sarvam\actora\backend
   ```
2. Create and activate the virtual environment:
   ```powershell
   python -m venv .venv
   .venv\Scripts\activate
   ```
3. Install dependencies:
   ```powershell
   pip install -r requirements.txt
   ```

### Frontend Setup
1. Navigate to the frontend directory:
   ```powershell
   cd D:\sarvam\actora\frontend
   ```
2. Install dependencies:
   ```powershell
   npm install
   ```

## Environment Variable Configuration
Create `backend/.env` locally and set `DATABASE_URL` to
`postgresql+psycopg://USER:PASSWORD@localhost:5432/actora`, replacing the
placeholders with your PostgreSQL user and password. URL-encode special
characters in the password. Set `SARVAM_API_KEY` if you use AI/voice features.
Do not commit `.env`. The backend creates the task and chat-history tables on
startup.

For local development, the frontend defaults to the backend on port 8001 using
the current page's hostname. If setting `VITE_API_BASE_URL` in `frontend/.env`,
use the same hostname for frontend and backend (both `localhost` or both
`127.0.0.1`) so the session cookie remains same-site. Restart Vite after
changing frontend environment variables.
When deploying, set the backend's `FRONTEND_URL` to the frontend's deployed
origin so browser requests pass CORS checks.

Users can create an account with an email and password, then log in and out.
Passwords are stored as PBKDF2 hashes and the browser receives a seven-day,
HTTP-only session cookie. Tasks, chat history, and voice-created tasks are
isolated by account. The first account created claims existing anonymous tasks
and chat history; later accounts start with their own private data.

The session cookie is same-site. For production, serve the frontend and API
from the same site (for example, proxy `/api` through the frontend domain) so
browsers will send the cookie. Set `FRONTEND_URL` to the exact frontend origin.
Set `APP_ENV=production` in the backend deployment to enable the cookie's
`Secure` flag.

The Vercel frontend project should use `frontend/` as its Root Directory. Its
`vercel.json` proxies `/api/*` to the FastAPI deployment, and production
frontend requests use the same-origin `/api` path so the session cookie works.
Update the rewrite destination if the backend's Vercel domain changes.

AI chat history is saved as separate conversations. The existing single chat
is retained as “Previous chat”; conversations can be reopened, renamed, or
deleted from the assistant's chat list.

Tasks, text chat messages, and voice transcripts are stored in PostgreSQL. Raw
audio recordings are held temporarily in memory for transcription and are not
saved to disk or to the database.

Tasks can have a date-and-time deadline and appear chronologically on the
Timeline page. Repeat schedules support daily, weekdays, selected weekdays, and
monthly patterns. Each scheduled occurrence is saved as a separate task, even
if an earlier occurrence is unfinished; stopping a schedule keeps existing
tasks and prevents future ones. Recurrences preserve their local wall-clock
time across daylight-saving changes when possible. A spring-forward time that
does not exist moves forward by the daylight-saving gap; an ambiguous
fall-back time uses its first occurrence. Monthly dates that do not exist in a
shorter month use that month's last day.

Browser deadline reminders require notification permission and only work while
ACTORA is open. When enabled, a reminder is sent during the five minutes before
the deadline. The backend scheduler stores recurring occurrences, so normal
recurrence creation does not depend on the browser being open.

## Frontend Execution Instructions
```powershell
cd D:\sarvam\actora\frontend
npm run dev
```

## Backend Execution Instructions
```powershell
cd D:\sarvam\actora\backend
.venv\Scripts\activate
uvicorn app.main:app --host 0.0.0.0 --port 8001 --reload
```

## Current Implementation Status
- React dashboard with persistent task management and AI chat history.
- Individual account registration, login, logout, and private task/chat data.
- Deadline timeline, daily/weekday/weekly/monthly recurrence, and stop controls.
- Optional browser reminders while the app is open.
- Separate, saved AI conversations with rename and delete controls.
- FastAPI backend with PostgreSQL persistence for tasks, chats, and voice transcripts.
- Sarvam 105B chat, Saaras v4 speech-to-text, and Bulbul v4-flash text-to-speech.
- Voice recordings are not retained after processing.

## Verification
Run the backend and frontend as described above. Visit `http://localhost:8001/docs` for Swagger UI.
