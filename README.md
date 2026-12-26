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
Copy the example files and edit as needed:
- Backend: `backend/.env.example` -> `backend/.env`
- Frontend: `frontend/.env.example` -> `frontend/.env`

Create an `actora` database in PostgreSQL, then set `DATABASE_URL` in
`backend/.env` to `postgresql+psycopg://USER:PASSWORD@localhost:5432/actora`,
replacing the placeholders with your local PostgreSQL user and password. URL-encode
special characters in the password. If `backend/.env` already exists, add this
setting without overwriting your existing API key. Do not commit `.env`. The
backend creates the task and chat-history tables on startup.

For local development, set `VITE_API_BASE_URL=http://localhost:8001/api` in
`frontend/.env`. Restart Vite after changing frontend environment variables.
When deploying, set the backend's `FRONTEND_URL` to the frontend's deployed
origin so browser requests pass CORS checks.

Tasks, text chat messages, and voice transcripts are stored in PostgreSQL. Raw
audio recordings are held temporarily in memory for transcription and are not
saved to disk or to the database.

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
- FastAPI backend with PostgreSQL persistence for tasks, chats, and voice transcripts.
- Sarvam 105B chat, Saaras v4 speech-to-text, and Bulbul v4-flash text-to-speech.
- Voice recordings are not retained after processing.

## Verification
Run the backend and frontend as described above. Visit `http://localhost:8001/docs` for Swagger UI.
