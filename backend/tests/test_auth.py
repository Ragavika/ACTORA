import unittest
from datetime import datetime, time as time_of_day, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.routes.ai import router as ai_router
from app.api.routes.auth import router as auth_router
from app.api.routes.tasks import router as tasks_router
from app.api.routes.voice import router as voice_router
from app.db.database import get_db
from app.db.migrations import ensure_task_assistant_columns, ensure_user_ownership_columns
from app.models import Base, RecurringSchedule
from app.scheduler.recurring import materialize_due_occurrences, next_occurrence


class AuthenticationTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        with self.engine.begin() as connection:
            connection.execute(text(
                "CREATE TABLE tasks ("
                "id VARCHAR(36) PRIMARY KEY, title VARCHAR(500) NOT NULL, "
                "priority VARCHAR(16) NOT NULL, due VARCHAR(80) NOT NULL, "
                "state VARCHAR(20) NOT NULL, created_at DATETIME NOT NULL)"
            ))
            connection.execute(text(
                "CREATE TABLE chat_messages ("
                "id VARCHAR(36) PRIMARY KEY, role VARCHAR(16) NOT NULL, "
                "content TEXT NOT NULL, source VARCHAR(16) NOT NULL, "
                "created_at DATETIME NOT NULL)"
            ))

        Base.metadata.create_all(bind=self.engine)
        ensure_user_ownership_columns(self.engine)
        ensure_task_assistant_columns(self.engine)
        self.session_factory = sessionmaker(bind=self.engine, expire_on_commit=False)
        app = FastAPI()
        app.include_router(auth_router, prefix="/api")
        app.include_router(tasks_router, prefix="/api")
        app.include_router(ai_router, prefix="/api")
        app.include_router(voice_router, prefix="/api")

        def override_get_db():
            with self.session_factory() as db:
                yield db

        app.dependency_overrides[get_db] = override_get_db
        self.client = TestClient(app)

    def tearDown(self):
        self.client.close()
        self.engine.dispose()

    def test_accounts_only_access_their_own_tasks_and_chat(self):
        created_at = datetime.now(timezone.utc).isoformat()
        with self.engine.begin() as connection:
            connection.execute(
                text(
                    "INSERT INTO tasks (id, title, priority, due, state, created_at) "
                    "VALUES ('legacy-task', 'My old task', 'Medium', 'Today', 'pending', :created_at)"
                ),
                {"created_at": created_at},
            )
            connection.execute(
                text(
                    "INSERT INTO chat_messages (id, role, content, source, created_at) "
                    "VALUES ('legacy-chat', 'user', 'Old chat', 'text', :created_at)"
                ),
                {"created_at": created_at},
            )

        alice = TestClient(self.client.app)
        bob = TestClient(self.client.app)
        alice_registration = alice.post(
            "/api/auth/register",
            json={"email": "alice@example.com", "password": "alice-password"},
        )
        self.assertEqual(alice_registration.status_code, 200)
        self.assertTrue(alice_registration.json()["claimed_legacy_data"])
        self.assertEqual(
            [task["title"] for task in alice.get("/api/tasks").json()["data"]],
            ["My old task"],
        )
        self.assertEqual(len(alice.get("/api/ai/history").json()["data"]), 1)
        previous_chats = alice.get("/api/ai/conversations").json()["data"]
        self.assertEqual(len(previous_chats), 1)
        self.assertEqual(previous_chats[0]["title"], "Previous chat")
        previous_messages = alice.get(
            f"/api/ai/conversations/{previous_chats[0]['id']}/messages"
        ).json()["data"]
        self.assertEqual([message["content"] for message in previous_messages], ["Old chat"])

        task_response = alice.post(
            "/api/tasks",
            json={"title": "Private task", "priority": "High", "due": "Today"},
        )
        self.assertEqual(task_response.status_code, 200)
        task_id = task_response.json()["data"]["id"]

        bob_registration = bob.post(
            "/api/auth/register",
            json={"email": "bob@example.com", "password": "bob-password"},
        )
        self.assertEqual(bob_registration.status_code, 200)
        self.assertFalse(bob_registration.json()["claimed_legacy_data"])
        self.assertEqual(bob.get("/api/tasks").json()["data"], [])
        self.assertEqual(bob.get("/api/ai/history").json()["data"], [])
        self.assertEqual(bob.patch(f"/api/tasks/{task_id}", json={"state": "done"}).status_code, 404)

        self.assertEqual(bob.delete("/api/ai/history").status_code, 200)
        self.assertEqual(len(alice.get("/api/ai/history").json()["data"]), 1)

        self.assertEqual(alice.post("/api/auth/logout").status_code, 200)
        self.assertEqual(alice.get("/api/tasks").status_code, 401)
        self.assertEqual(
            alice.post(
                "/api/auth/login",
                json={"email": "alice@example.com", "password": "alice-password"},
            ).status_code,
            200,
        )
        self.assertEqual(len(alice.get("/api/tasks").json()["data"]), 2)

    def test_chat_conversations_can_be_reopened_renamed_and_deleted_per_user(self):
        registration = self.client.post(
            "/api/auth/register",
            json={"email": "chats@example.com", "password": "chats-password"},
        )
        self.assertEqual(registration.status_code, 200)
        created = self.client.post("/api/ai/conversations")
        self.assertEqual(created.status_code, 200)
        conversation_id = created.json()["data"]["id"]
        self.assertEqual(created.json()["data"]["title"], "New chat")

        with (
            patch("app.api.routes.ai.settings.sarvam_api_key", "test-key"),
            patch(
                "app.api.routes.ai.llm.generate",
                new_callable=AsyncMock,
                return_value={"choices": [{"message": {"content": "Here is a plan."}}]},
            ),
        ):
            chat_response = self.client.post(
                "/api/ai/chat",
                json={"prompt": "Plan a garden", "conversation_id": conversation_id},
            )
        self.assertEqual(chat_response.status_code, 200, chat_response.text)
        self.assertEqual(chat_response.json()["conversation"]["title"], "Plan a garden")

        messages = self.client.get(
            f"/api/ai/conversations/{conversation_id}/messages"
        ).json()["data"]
        self.assertEqual([message["content"] for message in messages], ["Plan a garden", "Here is a plan."])

        renamed = self.client.patch(
            f"/api/ai/conversations/{conversation_id}",
            json={"title": "Garden plans"},
        )
        self.assertEqual(renamed.status_code, 200)
        self.assertEqual(renamed.json()["data"]["title"], "Garden plans")

        other_user = TestClient(self.client.app)
        self.assertEqual(
            other_user.post(
                "/api/auth/register",
                json={"email": "other-chats@example.com", "password": "other-password"},
            ).status_code,
            200,
        )
        self.assertEqual(other_user.get("/api/ai/conversations").json()["data"], [])
        self.assertEqual(
            other_user.get(f"/api/ai/conversations/{conversation_id}/messages").status_code,
            404,
        )
        self.assertEqual(
            other_user.delete(f"/api/ai/conversations/{conversation_id}").status_code,
            404,
        )
        other_user.close()

        self.assertEqual(self.client.delete(f"/api/ai/conversations/{conversation_id}").status_code, 200)
        self.assertEqual(self.client.get("/api/ai/conversations").json()["data"], [])

    def test_task_routes_require_authentication(self):
        self.assertEqual(self.client.get("/api/tasks").status_code, 401)
        self.assertEqual(self.client.get("/api/ai/history").status_code, 401)
        self.assertEqual(
            self.client.post("/api/ai/chat", json={"prompt": "Create a plan"}).status_code,
            401,
        )
        self.assertEqual(self.client.post("/api/voice/process").status_code, 401)
        self.assertEqual(
            self.client.post(
                "/api/tasks",
                json={"title": "Should not be created"},
            ).status_code,
            401,
        )

    def test_production_auth_cookies_support_cross_origin_backend(self):
        with patch("app.api.routes.auth.settings.app_env", "production"):
            registration = self.client.post(
                "/api/auth/register",
                json={"email": "cookie@example.com", "password": "cookie-password"},
            )
            self.assertEqual(registration.status_code, 200)
            self.assertIn("samesite=none", registration.headers["set-cookie"].lower())
            self.assertIn("secure", registration.headers["set-cookie"].lower())

            logout = self.client.post("/api/auth/logout")
            self.assertEqual(logout.status_code, 200)
            self.assertIn("samesite=none", logout.headers["set-cookie"].lower())
            self.assertIn("secure", logout.headers["set-cookie"].lower())

    def test_vercel_production_auth_cookies_support_cross_origin_backend(self):
        with (
            patch("app.api.routes.auth.settings.app_env", "development"),
            patch("app.api.routes.auth.settings.vercel_env", "production"),
        ):
            registration = self.client.post(
                "/api/auth/register",
                json={"email": "vercel-cookie@example.com", "password": "cookie-password"},
            )
            self.assertEqual(registration.status_code, 200)
            self.assertIn("samesite=none", registration.headers["set-cookie"].lower())
            self.assertIn("secure", registration.headers["set-cookie"].lower())

    def test_registration_rejects_duplicate_email_in_legacy_schema(self):
        with self.engine.begin() as connection:
            connection.execute(text("DROP TABLE users"))
            connection.execute(text(
                "CREATE TABLE users ("
                "id VARCHAR(36) PRIMARY KEY, email VARCHAR(254) NOT NULL, "
                "password_hash VARCHAR(256) NOT NULL, created_at DATETIME NOT NULL)"
            ))

        first_registration = self.client.post(
            "/api/auth/register",
            json={"email": "Same.Email@example.com", "password": "first-password"},
        )
        self.assertEqual(first_registration.status_code, 200, first_registration.text)

        duplicate_registration = self.client.post(
            "/api/auth/register",
            json={"email": " same.email@EXAMPLE.com ", "password": "second-password"},
        )
        self.assertEqual(duplicate_registration.status_code, 409)
        self.assertEqual(
            duplicate_registration.json()["detail"],
            "An account with this email already exists.",
        )

    def test_recurring_occurrences_are_created_on_schedule_and_can_be_stopped(self):
        registration = self.client.post(
            "/api/auth/register",
            json={"email": "schedule@example.com", "password": "schedule-password"},
        )
        self.assertEqual(registration.status_code, 200)
        first_deadline = datetime.now(timezone.utc) + timedelta(days=1)
        response = self.client.post(
            "/api/tasks/recurring",
            json={
                "title": "Water the plants",
                "description": "Spend 30 minutes checking the soil and watering.",
                "priority": "Medium",
                "due_at": first_deadline.isoformat(),
                "timezone": "UTC",
                "frequency": "weekly",
                "weekdays": [0, 2],
            },
        )
        self.assertEqual(response.status_code, 200, response.text)
        schedule_id = response.json()["data"]["schedule"]["id"]
        self.assertEqual(
            response.json()["data"]["task"]["description"],
            "Spend 30 minutes checking the soil and watering.",
        )
        self.assertEqual(response.json()["data"]["task"]["recurrence_frequency"], "weekly")

        other_user = TestClient(self.client.app)
        self.assertEqual(
            other_user.post(
                "/api/auth/register",
                json={"email": "other-schedule@example.com", "password": "other-password"},
            ).status_code,
            200,
        )
        self.assertEqual(other_user.post(f"/api/tasks/recurring/{schedule_id}/stop").status_code, 404)
        other_user.close()

        with self.session_factory() as db:
            schedule = db.get(RecurringSchedule, schedule_id)
            scheduled_time = schedule.next_occurrence_at
            self.assertEqual(materialize_due_occurrences(db, scheduled_time), 1)

        tasks = self.client.get("/api/tasks").json()["data"]
        self.assertEqual(len(tasks), 2)
        self.assertTrue(all(task["recurrence_id"] == schedule_id for task in tasks))
        self.assertTrue(all(
            task["description"] == "Spend 30 minutes checking the soil and watering."
            for task in tasks
        ))
        self.assertTrue(all(task["state"] == "pending" for task in tasks))

        self.assertEqual(self.client.post(f"/api/tasks/recurring/{schedule_id}/stop").status_code, 200)
        with self.session_factory() as db:
            schedule = db.get(RecurringSchedule, schedule_id)
            next_scheduled_time = schedule.next_occurrence_at
            self.assertEqual(materialize_due_occurrences(db, next_scheduled_time), 0)

    def test_task_assistant_tracks_progress_and_isolated_from_regular_chat(self):
        registration = self.client.post(
            "/api/auth/register",
            json={"email": "task-coach@example.com", "password": "coach-password"},
        )
        self.assertEqual(registration.status_code, 200)
        task_response = self.client.post(
            "/api/tasks",
            json={
                "title": "Learn Python",
                "description": "Study for two hours every weekday at 7 PM.",
            },
        )
        self.assertEqual(task_response.status_code, 200)
        task = task_response.json()["data"]
        self.assertEqual(task["description"], "Study for two hours every weekday at 7 PM.")

        regular_conversation = self.client.post("/api/ai/conversations").json()["data"]
        with (
            patch("app.api.routes.ai.settings.sarvam_api_key", "test-key"),
            patch(
                "app.api.routes.ai.llm.generate",
                new_callable=AsyncMock,
                return_value={"choices": [{"message": {"content": "Let's make a plan."}}]},
            ),
        ):
            regular_chat = self.client.post(
                "/api/ai/chat",
                json={
                    "prompt": "Help me plan my week.",
                    "conversation_id": regular_conversation["id"],
                },
            )
        self.assertEqual(regular_chat.status_code, 200, regular_chat.text)

        opened = self.client.post(f"/api/tasks/{task['id']}/assistant/open")
        self.assertEqual(opened.status_code, 200, opened.text)
        task_conversation_id = opened.json()["data"]["conversation"]["id"]
        check_in = opened.json()["data"]["messages"][-1]["content"]
        self.assertIn("how much time did you work", check_in)
        self.assertNotIn(
            task_conversation_id,
            [conversation["id"] for conversation in self.client.get("/api/ai/conversations").json()["data"]],
        )
        self.assertEqual(len(self.client.get("/api/ai/history").json()["data"]), 2)

        self.assertEqual(self.client.delete("/api/ai/history").status_code, 200)
        self.assertEqual(self.client.get("/api/ai/history").json()["data"], [])
        task_messages = self.client.get(
            f"/api/ai/conversations/{task_conversation_id}/messages"
        ).json()["data"]
        self.assertEqual([message["content"] for message in task_messages], [check_in])

        with (
            patch("app.api.routes.ai.settings.sarvam_api_key", "test-key"),
            patch(
                "app.api.routes.ai.llm.generate",
                new_callable=AsyncMock,
                return_value={"choices": [{"message": {"content": "Nice progress. Review variables next."}}]},
            ) as generate,
        ):
            progress_response = self.client.post(
                "/api/ai/chat",
                json={
                    "prompt": "I practiced for 45 minutes and wrote a small script.",
                    "conversation_id": task_conversation_id,
                },
            )
        self.assertEqual(progress_response.status_code, 200, progress_response.text)
        self.assertEqual(progress_response.json()["task_state"], "pending")
        self.assertIn("Study for two hours every weekday at 7 PM", generate.await_args.args[0])
        self.assertIn(check_in, generate.await_args.args[0])

        stopped = self.client.post(
            "/api/ai/chat",
            json={"prompt": "stop this task", "conversation_id": task_conversation_id},
        )
        self.assertEqual(stopped.status_code, 200, stopped.text)
        self.assertEqual(stopped.json()["task_state"], "done")
        task_after_stop = self.client.get("/api/tasks").json()["data"][0]
        self.assertEqual(task_after_stop["state"], "done")

        messages_before_reopen = self.client.get(
            f"/api/ai/conversations/{task_conversation_id}/messages"
        ).json()["data"]
        reopened = self.client.post(f"/api/tasks/{task['id']}/assistant/open")
        messages_after_reopen = reopened.json()["data"]["messages"]
        self.assertEqual(len(messages_after_reopen), len(messages_before_reopen))
        self.assertIn("marked complete", messages_after_reopen[-1]["content"])
        self.assertEqual(
            self.client.post(
                "/api/ai/chat",
                json={"prompt": "How do I continue?", "conversation_id": task_conversation_id},
            ).status_code,
            409,
        )
        self.assertEqual(self.client.delete(f"/api/tasks/{task['id']}").status_code, 200)
        self.assertEqual(
            self.client.get(
                f"/api/ai/conversations/{task_conversation_id}/messages"
            ).status_code,
            404,
        )

    def test_recurrence_calculates_common_calendar_patterns(self):
        weekly = SimpleNamespace(
            frequency="weekly",
            weekdays="0,2",
            timezone="UTC",
            local_time=time_of_day(9, 30),
            day_of_month=1,
        )
        monday = datetime(2026, 1, 5, 9, 30, tzinfo=timezone.utc)
        self.assertEqual(next_occurrence(weekly, monday), datetime(2026, 1, 7, 9, 30, tzinfo=timezone.utc))

        weekdays = SimpleNamespace(
            frequency="weekdays",
            weekdays="",
            timezone="UTC",
            local_time=time_of_day(9, 30),
            day_of_month=1,
        )
        friday = datetime(2026, 1, 9, 9, 30, tzinfo=timezone.utc)
        self.assertEqual(next_occurrence(weekdays, friday), datetime(2026, 1, 12, 9, 30, tzinfo=timezone.utc))

        monthly = SimpleNamespace(
            frequency="monthly",
            weekdays="",
            timezone="UTC",
            local_time=time_of_day(9, 30),
            day_of_month=31,
        )
        january_end = datetime(2026, 1, 31, 9, 30, tzinfo=timezone.utc)
        self.assertEqual(next_occurrence(monthly, january_end), datetime(2026, 2, 28, 9, 30, tzinfo=timezone.utc))

        daily = SimpleNamespace(
            frequency="daily",
            weekdays="",
            timezone="America/New_York",
            local_time=time_of_day(9, 30),
            day_of_month=1,
        )
        before_dst = datetime(2026, 3, 7, 14, 30, tzinfo=timezone.utc)
        self.assertEqual(
            next_occurrence(daily, before_dst),
            datetime(2026, 3, 8, 13, 30, tzinfo=timezone.utc),
        )

        daily.local_time = time_of_day(2, 30)
        self.assertEqual(
            next_occurrence(daily, before_dst),
            datetime(2026, 3, 8, 7, 30, tzinfo=timezone.utc),
        )

    def test_voice_tasks_keep_the_selected_deadline_and_repeat_schedule(self):
        self.assertEqual(
            self.client.post(
                "/api/auth/register",
                json={"email": "voice-schedule@example.com", "password": "voice-password"},
            ).status_code,
            200,
        )
        due_at = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()
        with (
            patch("app.api.routes.voice.settings.sarvam_api_key", "test-key"),
            patch(
                "app.api.routes.voice.stt.transcribe",
                new_callable=AsyncMock,
                return_value={"transcript": "Review weekly notes", "language_code": "en-IN"},
            ),
            patch(
                "app.api.routes.voice.llm.generate",
                new_callable=AsyncMock,
                return_value={"choices": [{"message": {"content": "Review the notes."}}]},
            ),
            patch(
                "app.api.routes.voice.tts.synthesize",
                new_callable=AsyncMock,
                return_value={"audios": ["YXVkaW8="]},
            ),
        ):
            response = self.client.post(
                "/api/voice/process",
                files={"audio": ("recording.webm", b"audio", "audio/webm")},
                data={
                    "due_at": due_at,
                    "timezone": "UTC",
                    "frequency": "weekly",
                    "weekdays": "[1,3]",
                },
            )

        self.assertEqual(response.status_code, 200, response.text)
        task = response.json()["task"]
        self.assertEqual(task["title"], "Review weekly notes")
        self.assertEqual(task["recurrence_frequency"], "weekly")
        self.assertEqual(task["due_at"], due_at)
        self.assertEqual(response.json()["conversation"]["title"], "Review weekly notes")


if __name__ == "__main__":
    unittest.main()
