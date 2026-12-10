"""End-to-end Flask + SQLite integration tests for CourseFlow."""

import os
import re
import tempfile
import unittest

from app import create_app
from config import Config
from database import db


class TestApiIntegration(unittest.TestCase):
    def setUp(self):
        self.db_fd, self.db_path = tempfile.mkstemp(suffix=".db")

        class TempDBConfig(Config):
            TESTING = True
            SQLALCHEMY_DATABASE_URI = f"sqlite:///{self.db_path}"
            YOUTUBE_API_KEY = ""

        self.config_cls = TempDBConfig
        self.app = create_app(TempDBConfig)
        self.client = self.app.test_client()
        self.extra_apps = []
        csrf = self._csrf_token(self.client, "/register")
        register_res = self.client.post(
            "/register",
            data={
                "csrf_token": csrf,
                "full_name": "CourseFlow Tester",
                "email": "tester@example.com",
                "password": "CourseFlow-Test-2026!",
                "confirm_password": "CourseFlow-Test-2026!",
            },
        )
        self.assertEqual(register_res.status_code, 302)
        self.client.environ_base["HTTP_X_CSRFTOKEN"] = csrf

    @staticmethod
    def _csrf_token(client, path):
        response = client.get(path)
        match = re.search(rb'name="csrf_token" value="([^"]+)"', response.data)
        if not match:
            match = re.search(rb'<meta name="csrf-token" content="([^"]+)"', response.data)
        if not match:
            raise AssertionError("CSRF token not found in rendered form")
        return match.group(1).decode()

    def tearDown(self):
        for application in [self.app, *self.extra_apps]:
            with application.app_context():
                db.session.remove()
                db.engine.dispose()
        os.close(self.db_fd)
        if os.path.exists(self.db_path):
            os.remove(self.db_path)

    def test_full_course_lifecycle_and_persistence(self):
        # 1. Status indicates Demo Mode when API key is missing
        status_res = self.client.get("/api/status").get_json()
        self.assertFalse(status_res["youtube_api_configured"])
        self.assertTrue(status_res["demo_mode_available"])

        # 2. Live inspect returns clear 503 API_KEY_MISSING error rather than faking YouTube data
        inspect_res = self.client.post("/api/youtube/inspect", json={"url": "https://youtu.be/nLRL_NcnK-4"})
        self.assertEqual(inspect_res.status_code, 503)
        self.assertEqual(inspect_res.get_json()["code"], "API_KEY_MISSING")

        # 3. Load clearly labelled demo course and preview schedule
        demo_res = self.client.get("/api/youtube/demo-courses").get_json()
        demo_course = demo_res["demo_courses"][0]
        self.assertTrue(demo_course["is_demo"])

        preview_res = self.client.post(
            "/api/youtube/preview-schedule",
            json={"videos": demo_course["videos"], "daily_minutes": 30},
        )
        self.assertEqual(preview_res.status_code, 200)
        preview = preview_res.get_json()
        self.assertGreaterEqual(preview["total_days"], 2)

        # 4. Create course in SQLite
        create_res = self.client.post(
            "/api/courses",
            json={
                "source_type": demo_course["source_type"],
                "source_id": demo_course["source_id"],
                "source_url": demo_course["source_url"],
                "title": demo_course["title"],
                "channel_title": demo_course["channel_title"],
                "thumbnail_url": demo_course["thumbnail_url"],
                "is_demo": True,
                "daily_minutes": 30,
                "videos": demo_course["videos"],
                "today": "2026-12-10",
            },
        )
        self.assertEqual(create_res.status_code, 201)
        course = create_res.get_json()
        course_id = course["id"]
        first_session = course["progress"]["days"][0]["sessions"][0]

        # 5. Toggle first session completed and verify dashboard stats + streak
        toggle_res = self.client.post(
            f"/api/sessions/{first_session['id']}/toggle",
            json={"is_completed": True, "today": "2026-12-10"},
        )
        self.assertEqual(toggle_res.status_code, 200)
        dash = self.client.get("/api/dashboard?today=2026-12-10").get_json()
        self.assertEqual(dash["stats"]["total_courses"], 1)
        self.assertEqual(dash["stats"]["current_streak"], 1)
        self.assertGreater(dash["stats"]["total_learning_seconds"], 0)

        # 6. Regenerate schedule preserving completed session
        regen_res = self.client.post(
            f"/api/courses/{course_id}/regenerate",
            json={"daily_minutes": 45, "today": "2026-12-10"},
        )
        self.assertEqual(regen_res.status_code, 200)
        regen_course = regen_res.get_json()
        self.assertEqual(regen_course["daily_minutes"], 45)
        self.assertEqual(regen_course["progress"]["completed_sessions"], 1)

        # 7. Pause and resume
        pause_res = self.client.post(f"/api/courses/{course_id}/pause").get_json()
        self.assertEqual(pause_res["status"], "paused")
        resume_res = self.client.post(f"/api/courses/{course_id}/resume").get_json()
        self.assertEqual(resume_res["status"], "active")

        # 8. Edit a session & rollover unfinished tasks
        incomplete_day = next(
            d for d in resume_res["progress"]["days"] if not d["is_completed"]
        )
        target_sess = incomplete_day["sessions"][0]
        patch_res = self.client.patch(
            f"/api/sessions/{target_sess['id']}",
            json={"notes": "Review functions closely"},
        )
        self.assertEqual(patch_res.status_code, 200)
        self.assertEqual(patch_res.get_json()["session"]["notes"], "Review functions closely")

        roll_res = self.client.post(
            f"/api/courses/{course_id}/rollover",
            json={"day_number": incomplete_day["day_number"]},
        )
        self.assertEqual(roll_res.status_code, 200)

        # 9. Persistence across a fresh Flask app instance pointing to the same SQLite DB
        new_app = create_app(self.config_cls)
        self.extra_apps.append(new_app)
        new_client = new_app.test_client()
        csrf = self._csrf_token(new_client, "/login")
        new_client.post(
            "/login",
            data={
                "csrf_token": csrf,
                "email": "tester@example.com",
                "password": "CourseFlow-Test-2026!",
            },
        )
        new_client.environ_base["HTTP_X_CSRFTOKEN"] = csrf
        persisted = new_client.get(f"/api/courses/{course_id}").get_json()
        self.assertEqual(persisted["title"], demo_course["title"])
        self.assertEqual(persisted["progress"]["completed_sessions"], 1)

        # 10. Reset progress and delete course
        reset_res = new_client.post(f"/api/courses/{course_id}/reset", json={"regenerate": True})
        self.assertEqual(reset_res.status_code, 200)
        self.assertEqual(reset_res.get_json()["progress"]["completed_sessions"], 0)

        del_res = new_client.delete(f"/api/courses/{course_id}")
        self.assertEqual(del_res.status_code, 200)


if __name__ == "__main__":
    unittest.main()
