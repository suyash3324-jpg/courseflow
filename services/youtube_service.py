"""YouTube URL validation, Data API v3 integration, chapter parsing, and Demo Mode."""

import json
import re
from time import monotonic
from urllib.parse import parse_qs, urlencode, urlparse

import certifi
import urllib3


class YouTubeServiceError(Exception):
    """Structured error raised for YouTube validation, API, or network failures."""

    def __init__(self, message, code="YOUTUBE_ERROR", status_code=400):
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code


YOUTUBE_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
    "www.youtu.be",
}

VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
PLAYLIST_ID_RE = re.compile(r"^[A-Za-z0-9_-]{10,128}$")
ISO_DURATION_RE = re.compile(
    r"^P(?:(?P<days>\d+)D)?(?:T(?:(?P<hours>\d+)H)?(?:(?P<minutes>\d+)M)?(?:(?P<seconds>\d+)S)?)?$"
)
TIMESTAMP_LINE_RE = re.compile(
    r"^\s*(?:[-•*]|\d+\.)?\s*[\[\(]?(?P<ts>(?:\d{1,2}:)?\d{1,2}:\d{2})[\]\)]?\s*(?:[-–—:|]+\s*)?(?P<title>.+?)\s*$"
)


def parse_youtube_url(raw_url):
    """Validate and extract YouTube playlist or video target from a URL.

    Playlists are prioritized when a valid `list` query parameter is present,
    except for personal/auto-generated mixes (`WL`, `LL`, `RD...`) when a video ID
    is also present.
    """
    if not raw_url or not isinstance(raw_url, str):
        raise YouTubeServiceError("Please enter a YouTube playlist or video URL.", "INVALID_URL", 400)

    url = raw_url.strip()
    if not url:
        raise YouTubeServiceError("Please enter a YouTube playlist or video URL.", "INVALID_URL", 400)

    if not re.match(r"^https?://", url, re.IGNORECASE):
        url = f"https://{url}"

    try:
        parsed = urlparse(url)
    except ValueError:
        raise YouTubeServiceError("Enter a valid YouTube URL.", "INVALID_URL", 400) from None
    host = (parsed.hostname or "").lower()
    if host not in YOUTUBE_HOSTS:
        raise YouTubeServiceError(
            "Invalid URL. Please paste a valid youtube.com or youtu.be playlist or video link.",
            "INVALID_URL",
            400,
        )

    query = parse_qs(parsed.query)
    path_parts = [p for p in parsed.path.split("/") if p]

    list_id = (query.get("list") or [None])[0]
    video_id = (query.get("v") or [None])[0]

    if host in {"youtu.be", "www.youtu.be"} and path_parts:
        video_id = path_parts[0]
    elif len(path_parts) >= 2 and path_parts[0] in {"shorts", "live", "embed"}:
        video_id = path_parts[1]

    # Ignore personal Watch Later / Liked / Radio Mix lists when a valid video ID exists
    is_special_mix = bool(list_id and (list_id in {"WL", "LL"} or list_id.startswith("RD")))

    if list_id and not is_special_mix:
        if not PLAYLIST_ID_RE.match(list_id):
            raise YouTubeServiceError(
                "The YouTube playlist ID in this URL appears malformed.", "INVALID_PLAYLIST_ID", 400
            )
        return {
            "source_type": "playlist",
            "source_id": list_id,
            "normalized_url": f"https://www.youtube.com/playlist?list={list_id}",
        }

    if list_id and is_special_mix and not video_id:
        raise YouTubeServiceError(
            "Personal or auto-generated mixes (Watch Later / Liked / Mix) cannot be accessed. Please use a public or unlisted YouTube playlist URL.",
            "UNSUPPORTED_PLAYLIST",
            400,
        )

    if video_id:
        if not VIDEO_ID_RE.match(video_id):
            raise YouTubeServiceError(
                "The YouTube video ID in this URL appears malformed.", "INVALID_VIDEO_ID", 400
            )
        return {
            "source_type": "video",
            "source_id": video_id,
            "normalized_url": f"https://www.youtube.com/watch?v={video_id}",
        }

    raise YouTubeServiceError(
        "Could not find a YouTube playlist or video ID in that URL.", "INVALID_URL", 400
    )


def parse_iso8601_duration(duration_str):
    """Convert YouTube ISO 8601 duration (e.g., PT1H15M30S) into total seconds."""
    if not duration_str or not isinstance(duration_str, str):
        return 0
    match = ISO_DURATION_RE.match(duration_str.strip())
    if not match:
        return 0
    days = int(match.group("days") or 0)
    hours = int(match.group("hours") or 0)
    minutes = int(match.group("minutes") or 0)
    seconds = int(match.group("seconds") or 0)
    return days * 86400 + hours * 3600 + minutes * 60 + seconds


def _parse_timestamp_to_seconds(ts_str):
    """Parse MM:SS or HH:MM:SS into integer seconds."""
    parts = [int(p) for p in ts_str.split(":")]
    if len(parts) == 2:
        minutes, seconds = parts
        if seconds >= 60:
            return None
        return minutes * 60 + seconds
    if len(parts) == 3:
        hours, minutes, seconds = parts
        if minutes >= 60 or seconds >= 60:
            return None
        return hours * 3600 + minutes * 60 + seconds
    return None


def extract_chapters_from_description(description, video_duration_seconds):
    """Extract genuine YouTube chapters from a video description.

    Returns a list of {title, start_seconds, end_seconds} only when valid
    ascending timestamps starting at 00:00 are present. Never invents titles.
    """
    if not description or video_duration_seconds <= 0:
        return []

    candidates = []
    for line in description.splitlines():
        match = TIMESTAMP_LINE_RE.match(line)
        if not match:
            continue
        start_sec = _parse_timestamp_to_seconds(match.group("ts"))
        if start_sec is None or start_sec >= video_duration_seconds:
            continue
        title = re.sub(r"^[-–—:|•\s]+|[-–—:|•\s]+$", "", match.group("title")).strip()
        if not title:
            continue
        candidates.append((start_sec, title))

    if len(candidates) < 2:
        return []

    # YouTube chapters must start at 0:00 (allow 0..5s tolerance) and ascend strictly
    if candidates[0][0] > 5:
        return []

    normalized = [(0, candidates[0][1])]
    for start_sec, title in candidates[1:]:
        if start_sec <= normalized[-1][0]:
            # Ignore non-chapter/out-of-order timestamps by invalidating block if erratic
            return []
        normalized.append((start_sec, title))

    chapters = []
    for idx, (start_sec, title) in enumerate(normalized):
        end_sec = normalized[idx + 1][0] if idx + 1 < len(normalized) else video_duration_seconds
        if end_sec - start_sec <= 0:
            continue
        chapters.append(
            {
                "title": title[:300],
                "start_seconds": start_sec,
                "end_seconds": end_sec,
            }
        )

    return chapters if len(chapters) >= 2 else []


def _pick_best_thumbnail(thumbnails_dict):
    """Choose the highest-clarity available thumbnail URL."""
    if not isinstance(thumbnails_dict, dict):
        return ""
    for key in ("maxres", "standard", "high", "medium", "default"):
        item = thumbnails_dict.get(key)
        if isinstance(item, dict) and item.get("url"):
            return item["url"]
    return ""


class YouTubeAPIClient:
    """Official YouTube Data API v3 HTTP client."""

    BASE_URL = "https://www.googleapis.com/youtube/v3"

    def __init__(self, api_key, timeout=12, max_playlist_videos=250, http_pool=None):
        self.api_key = (api_key or "").strip()
        self.timeout = timeout
        self.max_playlist_videos = max_playlist_videos
        self.deadline = None
        self.http = http_pool or urllib3.PoolManager(
            cert_reqs="CERT_REQUIRED", ca_certs=certifi.where()
        )

    def _get(self, endpoint, params):
        if not self.api_key:
            raise YouTubeServiceError(
                "Live YouTube imports are not configured. Use Demo Mode or contact the site operator.",
                "API_KEY_MISSING",
                503,
            )

        query = dict(params)
        query["key"] = self.api_key
        url = f"{self.BASE_URL}/{endpoint}?{urlencode(query)}"

        try:
            remaining = self.deadline - monotonic() if self.deadline else self.timeout
            if remaining <= 0:
                raise urllib3.exceptions.TimeoutError()
            response = self.http.request(
                "GET", url, timeout=urllib3.Timeout(total=min(self.timeout, remaining)),
                retries=False, redirect=False,
            )
        except urllib3.exceptions.TimeoutError:
            raise YouTubeServiceError(
                "YouTube API request timed out. Please check your connection and try again.",
                "NETWORK_TIMEOUT",
                504,
            ) from None
        except urllib3.exceptions.HTTPError:
            raise YouTubeServiceError(
                "CourseFlow could not reach YouTube. Please try again shortly.",
                "NETWORK_ERROR",
                502,
            ) from None

        raw_body = response.data.decode("utf-8", errors="replace") if response.data else "{}"
        try:
            payload = json.loads(raw_body)
        except json.JSONDecodeError:
            payload = {}

        if response.status >= 300:
            self._handle_api_error(response.status, payload)

        return payload

    @staticmethod
    def _handle_api_error(status, payload):
        error_obj = payload.get("error", {})
        reasons = [
            err.get("reason", "")
            for err in (error_obj.get("errors") or [])
            if isinstance(err, dict)
        ]
        if any(r in {"quotaExceeded", "dailyLimitExceeded", "rateLimitExceeded"} for r in reasons):
            raise YouTubeServiceError(
                "YouTube Data API quota exceeded. Please try again later or use Demo Mode.",
                "QUOTA_EXCEEDED",
                429,
            )
        if any(r in {"keyInvalid", "accessNotConfigured", "ipRefererBlocked"} for r in reasons):
            raise YouTubeServiceError(
                "YouTube rejected the server configuration. Contact the site operator.",
                "API_KEY_INVALID",
                403,
            )
        if status == 403 or any("playlist" in r.lower() and "forbidden" in r.lower() for r in reasons):
            raise YouTubeServiceError(
                "This YouTube playlist or video is private or restricted and cannot be accessed.",
                "PRIVATE_RESOURCE",
                403,
            )
        if status == 404:
            raise YouTubeServiceError(
                "The requested YouTube playlist or video was not found.",
                "NOT_FOUND",
                404,
            )
        raise YouTubeServiceError(f"YouTube returned an unexpected response ({status}). Try again shortly.", "YOUTUBE_API_ERROR", 502)

    def fetch_course(self, raw_url, *, paged=False, page_token=""):
        """Validate URL and fetch full playlist or video metadata from YouTube Data API v3."""
        self.deadline = monotonic() + 18
        parsed = parse_youtube_url(raw_url)
        if parsed["source_type"] == "playlist":
            if paged:
                return self._fetch_playlist_page(parsed["source_id"], parsed["normalized_url"], page_token)
            return self._fetch_playlist_course(parsed["source_id"], parsed["normalized_url"])
        return self._fetch_single_video_course(parsed["source_id"], parsed["normalized_url"])

    def _playlist_metadata(self, playlist_id, normalized_url):
        pl_data = self._get(
            "playlists",
            {
                "part": "snippet,status,contentDetails",
                "id": playlist_id,
            },
        )
        items = pl_data.get("items") or []
        if not items:
            raise YouTubeServiceError(
                "Playlist not found or it is set to private.",
                "PLAYLIST_NOT_FOUND_OR_PRIVATE",
                404,
            )

        playlist = items[0]
        privacy = (playlist.get("status") or {}).get("privacyStatus", "")
        if privacy == "private":
            raise YouTubeServiceError(
                "This playlist is private. Make it Unlisted or Public on YouTube to import it.",
                "PRIVATE_PLAYLIST",
                403,
            )

        snippet = playlist.get("snippet") or {}
        return {
            "source_type": "playlist", "source_id": playlist_id,
            "source_url": normalized_url, "is_demo": False,
            "title": snippet.get("title") or "Untitled YouTube Playlist",
            "channel_title": snippet.get("channelTitle") or "",
            "thumbnail_url": _pick_best_thumbnail(snippet.get("thumbnails")),
        }

    def _playlist_references(self, playlist_id, page_token):
        params = {"part": "snippet,contentDetails,status", "playlistId": playlist_id, "maxResults": 50}
        if page_token:
            params["pageToken"] = page_token
        page = self._get("playlistItems", params)
        video_ids = []
        skipped = 0
        for item in page.get("items") or []:
            snippet = item.get("snippet") or {}
            privacy = (item.get("status") or {}).get("privacyStatus", "")
            video_id = (item.get("contentDetails") or {}).get("videoId") or (
                (snippet.get("resourceId") or {}).get("videoId")
            )
            if (not video_id or privacy in {"private", "privacyStatusUnspecified"}
                    or snippet.get("title") in {"Deleted video", "Private video"}):
                skipped += 1
                continue
            video_ids.append(video_id)
        return video_ids, skipped, page.get("nextPageToken")

    def _fetch_playlist_page(self, playlist_id, normalized_url, page_token):
        metadata = self._playlist_metadata(playlist_id, normalized_url) if not page_token else {}
        video_ids, skipped, next_page_token = self._playlist_references(playlist_id, page_token)
        details = self._fetch_videos_batch(video_ids)
        videos = [details[video_id] for video_id in video_ids if video_id in details]
        return {
            **metadata, "videos": videos, "next_page_token": next_page_token,
            "skipped_count": skipped + len(video_ids) - len(videos),
            "max_playlist_videos": self.max_playlist_videos,
        }

    def _fetch_playlist_course(self, playlist_id, normalized_url):
        metadata = self._playlist_metadata(playlist_id, normalized_url)

        ordered_refs = []
        skipped_unavailable = 0
        next_page_token = None
        truncated = False

        while True:
            video_ids, skipped, next_page_token = self._playlist_references(playlist_id, next_page_token)
            skipped_unavailable += skipped
            ordered_refs.extend(video_ids)
            if len(ordered_refs) >= self.max_playlist_videos:
                truncated = len(ordered_refs) > self.max_playlist_videos or bool(next_page_token)
                ordered_refs = ordered_refs[:self.max_playlist_videos]
                break
            if not next_page_token:
                break

        if not ordered_refs:
            if skipped_unavailable > 0:
                raise YouTubeServiceError(
                    "All videos in this playlist are deleted, private, or unavailable.",
                    "NO_AVAILABLE_VIDEOS",
                    400,
                )
            raise YouTubeServiceError(
                "This YouTube playlist is empty.",
                "EMPTY_PLAYLIST",
                400,
            )

        videos_by_id = self._fetch_videos_batch(ordered_refs)

        videos = []
        for vid in ordered_refs:
            vdata = videos_by_id.get(vid)
            if not vdata:
                skipped_unavailable += 1
                continue
            videos.append(vdata)

        if not videos:
            raise YouTubeServiceError(
                "No playable videos with valid durations were found in this playlist.",
                "NO_AVAILABLE_VIDEOS",
                400,
            )

        videos = [{**video, "position": idx} for idx, video in enumerate(videos)]

        warnings = []
        if skipped_unavailable > 0:
            warnings.append(
                f"{skipped_unavailable} deleted, private, or unavailable video(s) were automatically skipped."
            )
        if truncated:
            warnings.append(
                f"Playlist exceeded {self.max_playlist_videos} videos; imported the first {self.max_playlist_videos}."
            )

        total_duration = sum(v["duration_seconds"] for v in videos)
        return {
            **metadata,
            "thumbnail_url": metadata["thumbnail_url"] or videos[0]["thumbnail_url"],
            "total_duration_seconds": total_duration,
            "video_count": len(videos),
            "skipped_count": skipped_unavailable,
            "warnings": warnings,
            "videos": videos,
        }

    def _fetch_single_video_course(self, video_id, normalized_url):
        videos_by_id = self._fetch_videos_batch([video_id])
        vdata = videos_by_id.get(video_id)
        if not vdata:
            raise YouTubeServiceError(
                "This YouTube video was not found, is private, or has no playable duration (e.g., an upcoming stream).",
                "VIDEO_UNAVAILABLE",
                404,
            )

        vdata["position"] = 0
        return {
            "source_type": "video",
            "source_id": video_id,
            "source_url": normalized_url,
            "title": vdata["title"],
            "channel_title": vdata.get("channel_title", ""),
            "thumbnail_url": vdata["thumbnail_url"],
            "is_demo": False,
            "total_duration_seconds": vdata["duration_seconds"],
            "video_count": 1,
            "skipped_count": 0,
            "warnings": [],
            "videos": [vdata],
        }

    def _fetch_videos_batch(self, video_ids):
        """Fetch video details in batches of 50 (YouTube Data API limit)."""
        results = {}
        for i in range(0, len(video_ids), 50):
            batch = video_ids[i : i + 50]
            data = self._get(
                "videos",
                {
                    "part": "snippet,contentDetails,status",
                    "id": ",".join(batch),
                },
            )
            for item in data.get("items") or []:
                vid = item.get("id")
                status = item.get("status") or {}
                privacy = status.get("privacyStatus", "")
                if privacy in {"private", "privacyStatusUnspecified"} or status.get("embeddable") is False:
                    continue

                snippet = item.get("snippet") or {}
                content = item.get("contentDetails") or {}
                duration_seconds = parse_iso8601_duration(content.get("duration", ""))
                if duration_seconds <= 0:
                    # Skip upcoming livestreams / empty items
                    continue

                description = snippet.get("description") or ""
                chapters = extract_chapters_from_description(description, duration_seconds)
                results[vid] = {
                    "youtube_video_id": vid,
                    "title": snippet.get("title") or "Untitled Video",
                    "channel_title": snippet.get("channelTitle") or "",
                    "thumbnail_url": _pick_best_thumbnail(snippet.get("thumbnails")),
                    "duration_seconds": duration_seconds,
                    "chapters": chapters,
                }
        return results


def get_demo_courses():
    """Return clearly labelled sample courses ONLY for Demo Mode when API key is missing."""
    return [
        {
            "demo_id": "demo-python-chapters",
            "source_type": "video",
            "source_id": "nLRL_NcnK-4",
            "source_url": "https://www.youtube.com/watch?v=nLRL_NcnK-4",
            "title": "[DEMO] Python Fundamentals — Full Beginner Course",
            "channel_title": "CourseFlow Demo Sample",
            "thumbnail_url": "https://i.ytimg.com/vi/nLRL_NcnK-4/hqdefault.jpg",
            "is_demo": True,
            "total_duration_seconds": 5400,
            "video_count": 1,
            "skipped_count": 0,
            "warnings": [
                "Demo Mode: Sample dataset loaded locally because YOUTUBE_API_KEY is not configured."
            ],
            "videos": [
                {
                    "youtube_video_id": "nLRL_NcnK-4",
                    "position": 0,
                    "title": "Python Fundamentals — Complete Lecture",
                    "thumbnail_url": "https://i.ytimg.com/vi/nLRL_NcnK-4/hqdefault.jpg",
                    "duration_seconds": 5400,
                    "chapters": [
                        {"title": "Course Introduction & Setup", "start_seconds": 0, "end_seconds": 720},
                        {"title": "Variables, Strings & Numbers", "start_seconds": 720, "end_seconds": 1800},
                        {"title": "Functions & Scope", "start_seconds": 1800, "end_seconds": 3000},
                        {"title": "Conditionals & Loops", "start_seconds": 3000, "end_seconds": 4200},
                        {"title": "Lists, Dictionaries & Practice", "start_seconds": 4200, "end_seconds": 5400},
                    ],
                }
            ],
        },
        {
            "demo_id": "demo-web-playlist",
            "source_type": "playlist",
            "source_id": "PLdemoCourseFlowWeb001",
            "source_url": "https://www.youtube.com/playlist?list=PLdemoCourseFlowWeb001",
            "title": "[DEMO] Modern Web & SQLite Backend Bootcamp",
            "channel_title": "CourseFlow Demo Sample",
            "thumbnail_url": "https://i.ytimg.com/vi/rfscVS0vtbw/hqdefault.jpg",
            "is_demo": True,
            "total_duration_seconds": 6300,
            "video_count": 4,
            "skipped_count": 0,
            "warnings": [
                "Demo Mode: Sample playlist loaded locally because YOUTUBE_API_KEY is not configured."
            ],
            "videos": [
                {
                    "youtube_video_id": "rfscVS0vtbw",
                    "position": 0,
                    "title": "1. Semantic HTML & Responsive Layouts",
                    "thumbnail_url": "https://i.ytimg.com/vi/rfscVS0vtbw/hqdefault.jpg",
                    "duration_seconds": 2700,
                    "chapters": [],
                },
                {
                    "youtube_video_id": "kqtD5dpn9C8",
                    "position": 1,
                    "title": "2. Modern CSS Architecture & Dark Mode",
                    "thumbnail_url": "https://i.ytimg.com/vi/kqtD5dpn9C8/hqdefault.jpg",
                    "duration_seconds": 1800,
                    "chapters": [],
                },
                {
                    "youtube_video_id": "Z1Yd7upQsXY",
                    "position": 2,
                    "title": "3. REST APIs with Flask & SQLite",
                    "thumbnail_url": "https://i.ytimg.com/vi/Z1Yd7upQsXY/hqdefault.jpg",
                    "duration_seconds": 1200,
                    "chapters": [],
                },
                {
                    "youtube_video_id": "eWRfhZUzrAc",
                    "position": 3,
                    "title": "4. Testing & Deploying Your App",
                    "thumbnail_url": "https://i.ytimg.com/vi/eWRfhZUzrAc/hqdefault.jpg",
                    "duration_seconds": 600,
                    "chapters": [],
                },
            ],
        },
    ]


def get_demo_course_by_id(demo_id):
    """Find a specific demo course payload by demo_id."""
    for course in get_demo_courses():
        if course["demo_id"] == demo_id:
            return course
    return None
