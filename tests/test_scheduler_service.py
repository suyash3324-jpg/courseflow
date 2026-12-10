"""Tests for smart scheduling algorithm and progress/streak calculations."""

from datetime import date, timedelta
import unittest

from services.progress_service import calculate_streak
from services.scheduler_service import generate_schedule


class TestSchedulerService(unittest.TestCase):
    def test_cs50_example_timestamp_splitting(self):
        videos = [
            {
                "id": 1,
                "youtube_video_id": "intro123456",
                "position": 0,
                "title": "Introduction to Python",
                "duration_seconds": 2700,  # 45 minutes
                "chapters": [],
            },
            {
                "id": 2,
                "youtube_video_id": "funcs123456",
                "position": 1,
                "title": "Functions",
                "duration_seconds": 1800,  # 30 minutes
                "chapters": [],
            },
        ]

        plan = generate_schedule(videos, daily_minutes=30)
        sessions = plan["sessions"]
        self.assertEqual(plan["total_days"], 3)

        day1 = [s for s in sessions if s["day_number"] == 1]
        day2 = [s for s in sessions if s["day_number"] == 2]
        day3 = [s for s in sessions if s["day_number"] == 3]

        self.assertEqual(
            [(s["video_title"], s["start_seconds"], s["end_seconds"]) for s in day1],
            [
                ("Introduction to Python", 0, 900),
                ("Introduction to Python", 900, 1800),
            ],
        )
        self.assertEqual(
            [(s["video_title"], s["start_seconds"], s["end_seconds"]) for s in day2],
            [
                ("Introduction to Python", 1800, 2700),
                ("Functions", 0, 900),
            ],
        )
        self.assertEqual(
            [(s["video_title"], s["start_seconds"], s["end_seconds"]) for s in day3],
            [
                ("Functions", 900, 1800),
            ],
        )
        # Never invent chapter titles
        self.assertTrue(all(s["chapter_title"] is None for s in sessions))

    def test_chapter_aware_scheduling(self):
        videos = [
            {
                "id": 10,
                "youtube_video_id": "chap1234567",
                "position": 0,
                "title": "Full Lecture",
                "duration_seconds": 3600,
                "chapters": [
                    {"title": "Setup", "start_seconds": 0, "end_seconds": 600},
                    {"title": "Core Concepts", "start_seconds": 600, "end_seconds": 2400},
                    {"title": "Project Build", "start_seconds": 2400, "end_seconds": 3600},
                ],
            }
        ]
        plan = generate_schedule(videos, daily_minutes=30)
        sessions = plan["sessions"]
        self.assertEqual(plan["total_days"], 2)
        self.assertEqual(sessions[0]["chapter_title"], "Setup")
        self.assertEqual(sessions[1]["chapter_title"], "Core Concepts")
        self.assertEqual((sessions[1]["start_seconds"], sessions[1]["end_seconds"]), (600, 1800))
        self.assertEqual(sessions[2]["chapter_title"], "Core Concepts")
        self.assertEqual((sessions[2]["start_seconds"], sessions[2]["end_seconds"]), (1800, 2400))
        self.assertEqual(sessions[3]["chapter_title"], "Project Build")

    def test_regenerate_preserves_completed_sessions(self):
        videos = [
            {
                "id": 1,
                "youtube_video_id": "v1111111111",
                "position": 0,
                "title": "Lesson 1",
                "duration_seconds": 3600,
                "chapters": [],
            }
        ]
        completed = [
            {
                "id": 99,
                "video_id": 1,
                "youtube_video_id": "v1111111111",
                "day_number": 1,
                "session_order": 1,
                "video_title": "Lesson 1",
                "chapter_title": None,
                "start_seconds": 0,
                "end_seconds": 900,
                "duration_seconds": 900,
                "is_completed": True,
            }
        ]
        regen = generate_schedule(videos, daily_minutes=45, completed_sessions=completed)
        self.assertEqual(regen["sessions"][0]["id"], 99)
        self.assertTrue(regen["sessions"][0]["is_completed"])
        remaining_total = sum(s["duration_seconds"] for s in regen["sessions"] if not s["is_completed"])
        self.assertEqual(remaining_total, 2700)
        # Newly generated sessions start after Day 1
        self.assertTrue(all(s["day_number"] >= 2 for s in regen["sessions"] if not s["is_completed"]))

    def test_streak_calculation(self):
        today = date(2026, 12, 10)
        self.assertEqual(calculate_streak([], today=today), 0)
        self.assertEqual(
            calculate_streak(["2026-12-10", "2026-12-09", "2026-12-08"], today=today),
            3,
        )
        # Streak remains valid if studied yesterday even before studying today
        self.assertEqual(calculate_streak(["2026-12-09", "2026-12-08"], today=today), 2)
        # Streak breaks if missed yesterday and today
        self.assertEqual(calculate_streak(["2026-12-07"], today=today), 0)


if __name__ == "__main__":
    unittest.main()
