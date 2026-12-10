"""Tests for YouTube URL parsing, duration/chapter extraction, and API error handling."""

import json
import unittest
from types import SimpleNamespace

import urllib3

from services.youtube_service import (
    YouTubeAPIClient,
    YouTubeServiceError,
    extract_chapters_from_description,
    parse_iso8601_duration,
    parse_youtube_url,
)


class FakePool:
    """Deterministic fake urllib3 PoolManager for testing YouTube API responses."""

    def __init__(self, routes):
        self.routes = routes
        self.calls = []

    def request(self, method, url, **options):
        self.calls.append((method, url))
        for matcher, outcome in self.routes:
            if matcher(url):
                if isinstance(outcome, Exception):
                    raise outcome
                status, payload = outcome
                return SimpleNamespace(
                    status=status,
                    data=json.dumps(payload).encode("utf-8"),
                )
        return SimpleNamespace(status=404, data=b"{}")


class TestYouTubeService(unittest.TestCase):
    def test_parse_youtube_urls(self):
        pl = parse_youtube_url("https://www.youtube.com/playlist?list=PLhQjrBD2T3817j24-GogXmWqO5Q5vYy0V")
        self.assertEqual(pl["source_type"], "playlist")
        self.assertEqual(pl["source_id"], "PLhQjrBD2T3817j24-GogXmWqO5Q5vYy0V")

        watch_pl = parse_youtube_url("https://www.youtube.com/watch?v=nLRL_NcnK-4&list=PLhQjrBD2T3817j24-GogXmWqO5Q5vYy0V&index=2")
        self.assertEqual(watch_pl["source_type"], "playlist")

        single = parse_youtube_url("https://youtu.be/nLRL_NcnK-4")
        self.assertEqual(single["source_type"], "video")
        self.assertEqual(single["source_id"], "nLRL_NcnK-4")

        mix_fallback = parse_youtube_url("https://www.youtube.com/watch?v=nLRL_NcnK-4&list=RDnLRL_NcnK-4")
        self.assertEqual(mix_fallback["source_type"], "video")
        self.assertEqual(mix_fallback["source_id"], "nLRL_NcnK-4")

    def test_invalid_urls_raise(self):
        for bad in ["", "   ", "https://vimeo.com/12345", "https://youtube.com/channel/abc", "https://youtube.com/watch?v=short"]:
            with self.assertRaises(YouTubeServiceError):
                parse_youtube_url(bad)

    def test_parse_iso8601_duration(self):
        self.assertEqual(parse_iso8601_duration("PT15M"), 900)
        self.assertEqual(parse_iso8601_duration("PT1H2M3S"), 3723)
        self.assertEqual(parse_iso8601_duration("PT45S"), 45)
        self.assertEqual(parse_iso8601_duration("P1DT1H"), 90000)
        self.assertEqual(parse_iso8601_duration("invalid"), 0)

    def test_extract_chapters_from_description(self):
        desc = (
            "Welcome to CS50 Python!\n"
            "00:00 - Introduction\n"
            "15:30 - Variables and Types\n"
            "1:02:00 Functions\n"
            "Random note with no timestamp\n"
        )
        chapters = extract_chapters_from_description(desc, 5400)
        self.assertEqual(len(chapters), 3)
        self.assertEqual(chapters[0], {"title": "Introduction", "start_seconds": 0, "end_seconds": 930})
        self.assertEqual(chapters[1], {"title": "Variables and Types", "start_seconds": 930, "end_seconds": 3720})
        self.assertEqual(chapters[2], {"title": "Functions", "start_seconds": 3720, "end_seconds": 5400})

        # Must not invent chapters when starting timestamp is not 0:00
        no_zero = "05:00 Topic A\n12:00 Topic B\n"
        self.assertEqual(extract_chapters_from_description(no_zero, 1800), [])

    def test_api_client_missing_key(self):
        client = YouTubeAPIClient(api_key="")
        with self.assertRaises(YouTubeServiceError) as ctx:
            client.fetch_course("https://youtu.be/nLRL_NcnK-4")
        self.assertEqual(ctx.exception.code, "API_KEY_MISSING")

    def test_api_client_playlist_pagination_and_deleted_videos(self):
        pool = FakePool([
            (
                lambda u: "/playlists?" in u,
                (200, {
                    "items": [{
                        "snippet": {
                            "title": "Python Mastery",
                            "channelTitle": "Code Academy",
                            "thumbnails": {"high": {"url": "https://img.example/pl.jpg"}},
                        },
                        "status": {"privacyStatus": "public"},
                    }]
                }),
            ),
            (
                lambda u: "/playlistItems?" in u and "pageToken=" not in u,
                (200, {
                    "nextPageToken": "PAGE2",
                    "items": [
                        {
                            "snippet": {"title": "Lesson 1"},
                            "contentDetails": {"videoId": "vid11111111"},
                            "status": {"privacyStatus": "public"},
                        },
                        {
                            "snippet": {"title": "Deleted video"},
                            "contentDetails": {"videoId": "vidDeleted1"},
                            "status": {"privacyStatus": "privacyStatusUnspecified"},
                        },
                    ],
                }),
            ),
            (
                lambda u: "/playlistItems?" in u and "pageToken=PAGE2" in u,
                (200, {
                    "items": [
                        {
                            "snippet": {"title": "Lesson 2"},
                            "contentDetails": {"videoId": "vid22222222"},
                            "status": {"privacyStatus": "public"},
                        },
                    ],
                }),
            ),
            (
                lambda u: "/videos?" in u,
                (200, {
                    "items": [
                        {
                            "id": "vid11111111",
                            "snippet": {
                                "title": "Lesson 1",
                                "description": "00:00 Intro\n10:00 Setup",
                                "thumbnails": {"medium": {"url": "https://img.example/v1.jpg"}},
                            },
                            "contentDetails": {"duration": "PT20M"},
                            "status": {"privacyStatus": "public"},
                        },
                        {
                            "id": "vid22222222",
                            "snippet": {
                                "title": "Lesson 2",
                                "description": "",
                                "thumbnails": {"medium": {"url": "https://img.example/v2.jpg"}},
                            },
                            "contentDetails": {"duration": "PT15M"},
                            "status": {"privacyStatus": "public"},
                        },
                    ]
                }),
            ),
        ])

        client = YouTubeAPIClient(api_key="test-key", http_pool=pool)
        course = client.fetch_course("https://www.youtube.com/playlist?list=PL1234567890")
        self.assertEqual(course["title"], "Python Mastery")
        self.assertEqual(course["video_count"], 2)
        self.assertEqual(course["skipped_count"], 1)
        self.assertEqual(course["total_duration_seconds"], 2100)
        self.assertEqual(len(course["videos"][0]["chapters"]), 2)
        self.assertEqual(course["videos"][1]["chapters"], [])

        first = client.fetch_course(course["source_url"], paged=True)
        second = client.fetch_course(course["source_url"], paged=True, page_token=first["next_page_token"])
        self.assertEqual(first["title"], "Python Mastery")
        self.assertEqual(first["skipped_count"], 1)
        self.assertEqual([video["title"] for video in first["videos"] + second["videos"]], ["Lesson 1", "Lesson 2"])
        self.assertIsNone(second["next_page_token"])

    def test_api_client_errors_handled_cleanly(self):
        # Private playlist
        private_pool = FakePool([
            (lambda u: "/playlists?" in u, (200, {"items": [{"status": {"privacyStatus": "private"}}]}))
        ])
        with self.assertRaises(YouTubeServiceError) as ctx1:
            YouTubeAPIClient("k", http_pool=private_pool).fetch_course(
                "https://www.youtube.com/playlist?list=PL1234567890"
            )
        self.assertEqual(ctx1.exception.code, "PRIVATE_PLAYLIST")

        # Quota exceeded
        quota_pool = FakePool([
            (lambda u: True, (403, {"error": {"errors": [{"reason": "quotaExceeded"}], "message": "Quota"}}))
        ])
        with self.assertRaises(YouTubeServiceError) as ctx2:
            YouTubeAPIClient("k", http_pool=quota_pool).fetch_course("https://youtu.be/nLRL_NcnK-4")
        self.assertEqual(ctx2.exception.code, "QUOTA_EXCEEDED")

        # Network timeout
        timeout_pool = FakePool([(lambda u: True, urllib3.exceptions.TimeoutError("timed out"))])
        with self.assertRaises(YouTubeServiceError) as ctx3:
            YouTubeAPIClient("k", http_pool=timeout_pool).fetch_course("https://youtu.be/nLRL_NcnK-4")
        self.assertEqual(ctx3.exception.code, "NETWORK_TIMEOUT")


if __name__ == "__main__":
    unittest.main()
