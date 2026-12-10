"""YouTube inspection, Demo Mode, and schedule preview endpoints."""

from flask import Blueprint, current_app, jsonify, request
from flask_login import current_user
from sqlalchemy import text

from database import db
from services.scheduler_service import generate_schedule
from services.youtube_service import (
    YouTubeAPIClient,
    YouTubeServiceError,
    get_demo_course_by_id,
    get_demo_courses,
)

api_youtube = Blueprint("api_youtube", __name__, url_prefix="/api")


@api_youtube.get("/status")
def api_status():
    """Report server capability status without ever exposing secrets."""
    if current_app.config["PRODUCTION"]:
        db.session.execute(text("SELECT 1"))
    api_key = current_app.config.get("YOUTUBE_API_KEY", "")
    return jsonify(
        {
            "status": "ok",
            "youtube_api_configured": bool(api_key),
            "demo_mode_available": True,
        }
    )


@api_youtube.post("/youtube/inspect")
def inspect_youtube_url():
    """Validate a YouTube URL and retrieve real playlist/video metadata."""
    if current_app.config["PRODUCTION"] and not current_user.is_authenticated:
        return jsonify({"error": "Authentication required."}), 401
    data = request.get_json(silent=True) or {}
    raw_url = data.get("url", "")
    page_token = data.get("page_token", "")
    if not isinstance(page_token, str) or len(page_token) > 512:
        return jsonify({"error": "Invalid playlist page token."}), 400

    client = YouTubeAPIClient(
        api_key=current_app.config.get("YOUTUBE_API_KEY", ""),
        timeout=current_app.config.get("YOUTUBE_API_TIMEOUT", 12),
        max_playlist_videos=current_app.config.get("MAX_PLAYLIST_VIDEOS", 250),
    )

    try:
        course_data = client.fetch_course(raw_url, paged=data.get("paged") is True, page_token=page_token)
    except YouTubeServiceError as exc:
        return jsonify({"error": exc.message, "code": exc.code}), exc.status_code

    return jsonify(course_data)


@api_youtube.get("/youtube/demo-courses")
def list_demo_courses():
    """Return clearly labelled sample courses for Demo Mode."""
    return jsonify({"demo_courses": get_demo_courses()})


@api_youtube.post("/youtube/demo-courses/<demo_id>/inspect")
def inspect_demo_course(demo_id):
    """Load a specific clearly labelled Demo Mode sample course."""
    demo = get_demo_course_by_id(demo_id)
    if not demo:
        return jsonify({"error": "Demo course not found.", "code": "NOT_FOUND"}), 404
    return jsonify(demo)


@api_youtube.post("/youtube/preview-schedule")
def preview_schedule():
    """Generate a non-persisted smart learning schedule preview."""
    data = request.get_json(silent=True) or {}
    videos = data.get("videos")
    daily_minutes = data.get("daily_minutes", 30)

    if not isinstance(videos, list) or not videos or any(not isinstance(video, dict) for video in videos):
        return jsonify({"error": "Videos list is required to preview a schedule."}), 400

    try:
        plan = generate_schedule(videos, daily_minutes)
    except (ValueError, TypeError, KeyError, OverflowError):
        return jsonify({"error": "Check the video details and enter a daily study time between 5 and 480 minutes."}), 400

    # Group by day for clean UI rendering
    days_map = {}
    for sess in plan["sessions"]:
        days_map.setdefault(sess["day_number"], []).append(sess)

    days = [
        {
            "day_number": dnum,
            "total_seconds": sum(s["duration_seconds"] for s in days_map[dnum]),
            "sessions": days_map[dnum],
        }
        for dnum in sorted(days_map.keys())
    ]

    return jsonify(
        {
            "daily_minutes": int(daily_minutes),
            "total_days": plan["total_days"],
            "total_duration_seconds": plan["total_duration_seconds"],
            "total_sessions": len(plan["sessions"]),
            "days": days,
        }
    )
