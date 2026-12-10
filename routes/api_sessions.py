"""Dashboard summary and individual learning session interaction routes."""

from datetime import datetime, timezone
from flask import Blueprint, jsonify, request
from flask_login import current_user

from database import db
from models import Course, LearningSession
from services.progress_service import build_course_progress, build_dashboard_summary

api_sessions = Blueprint("api_sessions", __name__, url_prefix="/api")


@api_sessions.before_request
def require_session_api_login():
    if not current_user.is_authenticated:
        return jsonify({"error": "Authentication required."}), 401


def _owned_session(session_id):
    return (
        LearningSession.query.join(Course)
        .filter(LearningSession.id == session_id, Course.user_id == current_user.id)
        .first()
    )


def _sync_course_status(course):
    """Update course completion status based on its sessions."""
    if not course.sessions:
        return
    all_done = all(s.is_completed for s in course.sessions)
    if all_done:
        course.status = "completed"
    elif course.status == "completed":
        course.status = "active"


@api_sessions.get("/dashboard")
def get_dashboard():
    """Return global dashboard stats, streak, today's tasks, and course cards."""
    today_str = request.args.get("today")
    courses = (
        Course.query.filter_by(user_id=current_user.id)
        .order_by(Course.updated_at.desc(), Course.id.desc())
        .all()
    )
    return jsonify(build_dashboard_summary(courses, today_str=today_str))


@api_sessions.post("/sessions/<int:session_id>/toggle")
def toggle_session_completion(session_id):
    """Explicitly mark a learning session completed or incomplete."""
    sess = _owned_session(session_id)
    if not sess:
        return jsonify({"error": "Learning session not found."}), 404

    data = request.get_json(silent=True) or {}
    if "is_completed" in data:
        new_state = data["is_completed"]
        if not isinstance(new_state, bool):
            return jsonify({"error": "Completion status must be true or false."}), 400
    else:
        new_state = not sess.is_completed

    today_str = data.get("today")
    if new_state:
        sess.is_completed = True
        sess.completed_at = datetime.now(timezone.utc).replace(tzinfo=None)
        if today_str and len(str(today_str)) >= 10:
            sess.completed_date = str(today_str)[:10]
        else:
            sess.completed_date = datetime.now().date().isoformat()
    else:
        sess.is_completed = False
        sess.completed_at = None
        sess.completed_date = None

    course = sess.course
    _sync_course_status(course)
    db.session.commit()
    db.session.refresh(course)

    return jsonify(
        {
            "session": sess.to_dict(),
            "course_status": course.status,
            "progress": build_course_progress(course),
        }
    )


@api_sessions.patch("/sessions/<int:session_id>")
def edit_session(session_id):
    """Edit a scheduled session's day, timestamps, title, or notes."""
    sess = _owned_session(session_id)
    if not sess:
        return jsonify({"error": "Learning session not found."}), 404

    data = request.get_json(silent=True) or {}
    video_duration = sess.video.duration_seconds if sess.video else None

    try:
        start_sec = int(data.get("start_seconds", sess.start_seconds))
        end_sec = int(data.get("end_seconds", sess.end_seconds))
        day_num = int(data.get("day_number", sess.day_number))
        session_order = int(data.get("session_order", sess.session_order))
    except (TypeError, ValueError, OverflowError):
        return jsonify({"error": "Session timestamps, day and order must be numbers."}), 400

    if start_sec < 0 or end_sec <= start_sec:
        return jsonify({"error": "End timestamp must be greater than start timestamp."}), 400
    if video_duration and end_sec > video_duration:
        return jsonify(
            {"error": f"End timestamp cannot exceed video duration ({video_duration}s)."}
        ), 400

    if not 1 <= day_num <= 36500 or not 0 <= session_order <= 100000:
        return jsonify({"error": "Session day or order is out of range."}), 400
    sess.day_number = day_num
    sess.session_order = session_order

    if "video_title" in data and str(data["video_title"]).strip():
        sess.video_title = str(data["video_title"]).strip()[:300]

    if "chapter_title" in data:
        val = data["chapter_title"]
        sess.chapter_title = str(val).strip()[:300] if val else None

    if "notes" in data:
        sess.notes = str(data["notes"] or "")[:500]

    sess.start_seconds = start_sec
    sess.end_seconds = end_sec
    sess.duration_seconds = end_sec - start_sec

    db.session.commit()
    return jsonify(
        {
            "session": sess.to_dict(),
            "progress": build_course_progress(sess.course),
        }
    )


@api_sessions.delete("/sessions/<int:session_id>")
def delete_session(session_id):
    """Delete an individual session from a course schedule."""
    sess = _owned_session(session_id)
    if not sess:
        return jsonify({"error": "Learning session not found."}), 404

    course = sess.course
    db.session.delete(sess)
    db.session.flush()
    _sync_course_status(course)
    db.session.commit()
    return jsonify({"deleted": True, "progress": build_course_progress(course)})
