"""Authentication, authorization, privacy, and legacy migration tests."""

import hashlib
import os
import re
import sqlite3
import tempfile
import unittest
from datetime import timedelta
from unittest.mock import patch

from app import create_app
from config import Config
from database import db
from models import Course, PasswordResetToken, User, utcnow
from werkzeug.security import check_password_hash


PASSWORD = "CourseFlow-Test-2026!"


class TestAuthentication(unittest.TestCase):
    def setUp(self):
        self.db_fd, self.db_path = tempfile.mkstemp(suffix=".db")

        class TempDBConfig(Config):
            TESTING = True
            SQLALCHEMY_DATABASE_URI = f"sqlite:///{self.db_path}"
            YOUTUBE_API_KEY = ""

        self.app = create_app(TempDBConfig)
        self.client = self.app.test_client()
        self.token = self.csrf_token(self.client, "/register")

    def tearDown(self):
        with self.app.app_context():
            db.session.remove()
            db.engine.dispose()
        os.close(self.db_fd)
        if os.path.exists(self.db_path):
            os.remove(self.db_path)

    @staticmethod
    def csrf_token(client, path="/"):
        response = client.get(path)
        match = re.search(rb'name="csrf_token" value="([^"]+)"', response.data)
        if not match:
            match = re.search(rb'<meta name="csrf-token" content="([^"]+)"', response.data)
        if not match:
            raise AssertionError("CSRF token not found")
        return match.group(1).decode()

    def register(self, email="learner@example.com", client=None, token=None):
        client = client or self.client
        token = token or self.token
        return client.post(
            "/register",
            data={
                "csrf_token": token,
                "full_name": "CourseFlow Learner",
                "email": email,
                "password": PASSWORD,
                "confirm_password": PASSWORD,
            },
        )

    def api_headers(self, token=None):
        return {"X-CSRFToken": token or self.token}

    def create_course(self, client, token, title="Private course"):
        response = client.post(
            "/api/courses",
            headers=self.api_headers(token),
            json={
                "source_type": "video",
                "source_id": "video-owner-test",
                "source_url": "https://youtu.be/owner-test",
                "title": title,
                "user_id": "attacker-controlled-owner",
                "daily_minutes": 30,
                "videos": [
                    {
                        "youtube_video_id": "ownerTest123",
                        "title": "Ownership lesson",
                        "duration_seconds": 600,
                    }
                ],
            },
        )
        self.assertEqual(response.status_code, 201, response.get_json())
        return response.get_json()

    def create_second_account(self):
        other = self.app.test_client()
        token = self.csrf_token(other, "/register")
        response = self.register("second@example.com", client=other, token=token)
        self.assertEqual(response.status_code, 302)
        other.environ_base["HTTP_X_CSRFTOKEN"] = token
        return other, token

    def test_registration_hashes_password_and_logs_user_in(self):
        response = self.register()
        self.assertEqual(response.status_code, 302)
        self.assertEqual(response.location, "/")
        dashboard = self.client.get(response.location)
        self.assertIn(b"Your account is ready. Let", dashboard.data)
        profile = self.client.get("/api/profile").get_json()
        self.assertEqual(profile["email"], "learner@example.com")
        with self.app.app_context():
            user = User.query.filter_by(email="learner@example.com").one()
            self.assertNotEqual(user.password_hash, PASSWORD)
            self.assertTrue(check_password_hash(user.password_hash, PASSWORD))

    def test_duplicate_email_is_case_insensitive(self):
        self.assertEqual(self.register().status_code, 302)
        self.client.post("/logout", data={"csrf_token": self.token})
        duplicate = self.client.post(
            "/register",
            data={
                "csrf_token": self.token,
                "full_name": "Duplicate",
                "email": "LEARNER@example.com",
                "password": PASSWORD,
                "confirm_password": PASSWORD,
            },
        )
        self.assertEqual(duplicate.status_code, 200)
        self.assertIn(b"already exists", duplicate.data)

    def test_login_success_and_invalid_credentials(self):
        self.register()
        self.client.post("/logout", data={"csrf_token": self.token})
        login_page_token = self.csrf_token(self.client, "/login")
        wrong = self.client.post(
            "/login",
            data={"csrf_token": login_page_token, "email": "learner@example.com", "password": "wrong"},
        )
        self.assertEqual(wrong.status_code, 200)
        self.assertIn(b"Email or password is incorrect", wrong.data)
        success = self.client.post(
            "/login",
            data={"csrf_token": login_page_token, "email": "LEARNER@example.com", "password": PASSWORD},
        )
        self.assertEqual(success.status_code, 302)
        self.assertEqual(self.client.get("/api/profile").status_code, 200)

    def test_logout_and_protected_access(self):
        self.register()
        response = self.client.post("/logout", data={"csrf_token": self.token})
        self.assertEqual(response.status_code, 302)
        self.assertEqual(self.client.get("/").status_code, 302)
        self.assertEqual(self.client.get("/api/dashboard").status_code, 401)
        self.assertEqual(self.client.get("/api/courses").status_code, 401)

    def test_csrf_is_required_for_state_changes(self):
        self.register()
        response = self.client.patch("/api/profile", json={"theme": "dark"})
        self.assertEqual(response.status_code, 400)
        self.assertIn("security token", response.get_json()["error"])

    def test_course_and_session_ids_are_isolated_between_users(self):
        self.register()
        course_a = self.create_course(self.client, self.token, "Account A")
        client_b, token_b = self.create_second_account()
        course_b = self.create_course(client_b, token_b, "Account B")
        session_b = course_b["progress"]["days"][0]["sessions"][0]["id"]

        self.assertEqual(self.client.get(f"/api/courses/{course_b['id']}").status_code, 404)
        self.assertEqual(
            self.client.patch(
                f"/api/sessions/{session_b}",
                headers=self.api_headers(),
                json={"notes": "unauthorized edit"},
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.post(
                f"/api/sessions/{session_b}/toggle",
                headers=self.api_headers(),
                json={"is_completed": True},
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.delete(
                f"/api/courses/{course_b['id']}", headers=self.api_headers()
            ).status_code,
            404,
        )
        self.assertEqual(client_b.get(f"/api/courses/{course_b['id']}").status_code, 200)
        self.assertEqual(self.client.get(f"/api/courses/{course_a['id']}").status_code, 200)

    def test_progress_and_dashboard_are_account_scoped(self):
        self.register()
        course_a = self.create_course(self.client, self.token, "A progress")
        client_b, token_b = self.create_second_account()
        course_b = self.create_course(client_b, token_b, "B progress")
        session_a = course_a["progress"]["days"][0]["sessions"][0]["id"]

        completed = self.client.post(
            f"/api/sessions/{session_a}/toggle",
            headers=self.api_headers(),
            json={"is_completed": True, "today": "2026-12-10"},
        )
        self.assertEqual(completed.status_code, 200)
        dashboard_a = self.client.get("/api/dashboard?today=2026-12-10").get_json()
        dashboard_b = client_b.get("/api/dashboard?today=2026-12-10").get_json()
        self.assertEqual(dashboard_a["stats"]["total_courses"], 1)
        self.assertEqual(dashboard_a["stats"]["total_completed_sessions"], 1)
        self.assertEqual(dashboard_b["stats"]["total_courses"], 1)
        self.assertEqual(dashboard_b["stats"]["total_completed_sessions"], 0)
        self.assertEqual(dashboard_b["courses"][0]["id"], course_b["id"])

    def test_course_schedule_is_still_generated(self):
        self.register()
        course = self.create_course(self.client, self.token)
        self.assertEqual(course["progress"]["total_sessions"], 1)
        self.assertEqual(course["progress"]["days"][0]["sessions"][0]["duration_seconds"], 600)
        with self.app.app_context():
            saved_course = db.session.get(Course, course["id"])
            owner = User.query.filter_by(email="learner@example.com").one()
            self.assertEqual(saved_course.user_id, owner.id)

    def test_password_recovery_does_not_claim_to_send_without_smtp(self):
        self.register()
        response = self.client.post(
            "/forgot-password",
            data={"csrf_token": self.token, "email": "learner@example.com"},
        )
        self.assertIn(b"requires SMTP", response.data)
        with self.app.app_context():
            self.assertEqual(PasswordResetToken.query.count(), 0)

    def test_profile_preferences_and_password_change_are_persisted(self):
        self.register()
        profile = self.client.patch(
            "/api/profile",
            headers=self.api_headers(),
            json={"full_name": "Updated Learner", "theme": "dark", "daily_minutes": 45},
        )
        self.assertEqual(profile.status_code, 200)
        self.assertEqual(profile.get_json()["full_name"], "Updated Learner")
        self.assertEqual(profile.get_json()["theme"], "dark")
        self.assertEqual(profile.get_json()["daily_minutes"], 45)

        updated_password = "CourseFlow-New-2026!"
        changed = self.client.post(
            "/api/change-password",
            headers=self.api_headers(),
            json={
                "current_password": PASSWORD,
                "new_password": updated_password,
                "confirm_password": updated_password,
            },
        )
        self.assertEqual(changed.status_code, 200)
        self.client.post("/logout", data={"csrf_token": self.token})
        login = self.client.post(
            "/login",
            data={
                "csrf_token": self.token,
                "email": "learner@example.com",
                "password": updated_password,
            },
        )
        self.assertEqual(login.status_code, 302)

    def test_login_rate_limit(self):
        page_token = self.token
        statuses = []
        for _ in range(6):
            response = self.client.post(
                "/login",
                data={"csrf_token": page_token, "email": "nobody@example.com", "password": "wrong"},
            )
            statuses.append(response.status_code)
        self.assertIn(429, statuses)

    def test_password_reset_tokens_are_hashed_expiring_and_single_use(self):
        self.register()
        captured = {}
        with patch("routes.auth._smtp_configured", return_value=True), patch(
            "routes.auth._send_reset_email", side_effect=lambda user, token: captured.update(token=token)
        ):
            response = self.client.post(
                "/forgot-password",
                data={"csrf_token": self.token, "email": "learner@example.com"},
            )
        self.assertEqual(response.status_code, 200)
        reset_token = captured["token"]
        with self.app.app_context():
            stored = PasswordResetToken.query.one()
            self.assertEqual(stored.token_hash, hashlib.sha256(reset_token.encode()).hexdigest())
            self.assertNotEqual(stored.token_hash, reset_token)
            user = User.query.filter_by(email="learner@example.com").one()
            expired = PasswordResetToken(
                user_id=user.id,
                token_hash=hashlib.sha256(b"expired-token").hexdigest(),
                expires_at=utcnow() - timedelta(days=1),
            )
            db.session.add(expired)
            db.session.commit()
        expired_response = self.client.post(
            "/reset-password/expired-token",
            data={
                "csrf_token": self.token,
                "password": "CourseFlow-Expired-2026!",
                "confirm_password": "CourseFlow-Expired-2026!",
            },
        )
        self.assertIn(b"invalid or has expired", expired_response.data)
        reset = self.client.post(
            f"/reset-password/{reset_token}",
            data={
                "csrf_token": self.token,
                "password": "CourseFlow-New-2026!",
                "confirm_password": "CourseFlow-New-2026!",
            },
        )
        self.assertEqual(reset.status_code, 302)
        reused = self.client.post(
            f"/reset-password/{reset_token}",
            data={
                "csrf_token": self.token,
                "password": "CourseFlow-Again-2026!",
                "confirm_password": "CourseFlow-Again-2026!",
            },
        )
        self.assertIn(b"invalid or has expired", reused.data)


class TestLegacyMigration(unittest.TestCase):
    def test_migration_preserves_records_without_claiming_legacy_owner(self):
        db_fd, db_path = tempfile.mkstemp(suffix=".db")
        connection = sqlite3.connect(db_path)
        connection.executescript(
            """
            CREATE TABLE courses (
                id INTEGER NOT NULL PRIMARY KEY, user_id VARCHAR(64) NOT NULL,
                source_type VARCHAR(20) NOT NULL, source_id VARCHAR(128) NOT NULL,
                source_url VARCHAR(512) NOT NULL, title VARCHAR(300) NOT NULL,
                channel_title VARCHAR(200) NOT NULL, thumbnail_url VARCHAR(512) NOT NULL,
                is_demo BOOLEAN NOT NULL, daily_minutes INTEGER NOT NULL,
                total_duration_seconds INTEGER NOT NULL, status VARCHAR(20) NOT NULL,
                start_date DATE NOT NULL, created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL
            );
            CREATE TABLE videos (
                id INTEGER NOT NULL PRIMARY KEY, course_id INTEGER NOT NULL,
                youtube_video_id VARCHAR(32) NOT NULL, position INTEGER NOT NULL,
                title VARCHAR(300) NOT NULL, thumbnail_url VARCHAR(512) NOT NULL,
                duration_seconds INTEGER NOT NULL, chapters_json TEXT NOT NULL,
                FOREIGN KEY(course_id) REFERENCES courses(id) ON DELETE CASCADE
            );
            CREATE TABLE learning_sessions (
                id INTEGER NOT NULL PRIMARY KEY, course_id INTEGER NOT NULL, video_id INTEGER NOT NULL,
                youtube_video_id VARCHAR(32) NOT NULL, day_number INTEGER NOT NULL,
                session_order INTEGER NOT NULL, video_title VARCHAR(300) NOT NULL,
                chapter_title VARCHAR(300), start_seconds INTEGER NOT NULL, end_seconds INTEGER NOT NULL,
                duration_seconds INTEGER NOT NULL, is_completed BOOLEAN NOT NULL,
                completed_at DATETIME, completed_date VARCHAR(10), notes VARCHAR(500) NOT NULL,
                FOREIGN KEY(course_id) REFERENCES courses(id) ON DELETE CASCADE,
                FOREIGN KEY(video_id) REFERENCES videos(id) ON DELETE CASCADE
            );
            INSERT INTO courses VALUES (
                7, 'local', 'video', 'legacy-source', 'https://youtu.be/legacy',
                'Legacy course', '', '', 0, 30, 600, 'active', '2026-01-01',
                '2026-01-01 00:00:00', '2026-01-01 00:00:00'
            );
            INSERT INTO videos VALUES (
                3, 7, 'legacyVideo01', 0, 'Legacy video', '', 600, '[]'
            );
            INSERT INTO learning_sessions VALUES (
                9, 7, 3, 'legacyVideo01', 1, 1, 'Legacy video', NULL,
                0, 600, 600, 1, '2026-01-01 00:00:00', '2026-01-01', ''
            );
            """
        )
        connection.commit()
        connection.close()

        class LegacyConfig(Config):
            TESTING = True
            SQLALCHEMY_DATABASE_URI = f"sqlite:///{db_path}"

        app = create_app(LegacyConfig)
        try:
            with app.app_context():
                course = db.session.get(Course, 7)
                self.assertEqual(course.title, "Legacy course")
                self.assertIsNone(course.user_id)
                self.assertEqual(len(course.videos), 1)
                self.assertEqual(len(course.sessions), 1)
                self.assertTrue(course.sessions[0].is_completed)
                fk_rows = db.session.execute(db.text("PRAGMA foreign_key_list(courses)")).all()
                self.assertTrue(any(row[2] == "users" for row in fk_rows))
        finally:
            with app.app_context():
                db.session.remove()
                db.engine.dispose()
            os.close(db_fd)
            if os.path.exists(db_path):
                os.remove(db_path)


if __name__ == "__main__":
    unittest.main()
