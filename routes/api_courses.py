"""Course CRUD and smart schedule management API routes."""

from datetime import date
from flask import Blueprint, jsonify, request
from flask_login import current_user

from database import db
from models import Course, LearningSession, Video
from services.progress_service import _parse_local_date, build_course_progress
from services.scheduler_service import generate_schedule

api_courses = Blueprint("api_courses", __name__, url_prefix="/api/courses")


@api_courses.before_request
def require_course_api_login():
    if not current_user.is_authenticated:
        return jsonify({"error": "Authentication required."}), 401


def _owned_course(course_id):
    return Course.query.filter_by(id=course_id, user_id=current_user.id).first()


def _course_response(course, today_str=None):
    """Return full serialized course with progress breakdown."""
    today = _parse_local_date(today_str)
    data = course.to_dict(include_details=False)
    data["videos"] = [v.to_dict() for v in course.videos]
    data["progress"] = build_course_progress(course, today=today)
    return data


@api_courses.get("")
def list_courses():
    """List all enrolled courses with summary progress."""
    today = _parse_local_date(request.args.get("today"))
    status_filter = request.args.get("status")
    query = Course.query.filter_by(user_id=current_user.id).order_by(
        Course.updated_at.desc(), Course.id.desc()
    )
    if status_filter in {"active", "paused", "completed"}:
        query = query.filter_by(status=status_filter)

    courses = query.all()
    items = []
    for course in courses:
        progress = build_course_progress(course, today=today)
        item = course.to_dict(include_details=False)
        item.update(
            {
                "total_sessions": progress["total_sessions"],
                "completed_sessions": progress["completed_sessions"],
                "total_days": progress["total_days"],
                "completed_days": progress["completed_days"],
                "current_day_number": progress["current_day_number"],
                "completed_duration_seconds": progress["completed_duration_seconds"],
                "progress_percentage": progress["progress_percentage"],
                "estimated_completion_date": progress["estimated_completion_date"],
            }
        )
        items.append(item)

    return jsonify({"courses": items})


@api_courses.post("")
def create_course():
    """Persist a new course, its videos, and its generated or edited schedule."""
    data = request.get_json(silent=True) or {}
    videos_payload = data.get("videos")
    if not isinstance(videos_payload, list) or not videos_payload or not all(isinstance(video, dict) for video in videos_payload):
        return jsonify({"error": "Course must contain at least one video."}), 400

    try:
        daily_minutes = int(data.get("daily_minutes", 30))
        if daily_minutes < 5 or daily_minutes > 480:
            raise ValueError()
    except (ValueError, TypeError, OverflowError):
        return jsonify({"error": "Daily study time must be between 5 and 480 minutes."}), 400

    source_type = data.get("source_type", "playlist")
    if source_type not in ("playlist", "video") or any(
        data.get(field) is not None and not isinstance(data[field], str)
        for field in ("source_id", "source_url", "title", "channel_title", "thumbnail_url")
    ):
        return jsonify({"error": "Invalid course details."}), 400
    source_id = (data.get("source_id") or "").strip()
    source_url = (data.get("source_url") or "").strip()
    title = (data.get("title") or "Untitled Course").strip()

    if not 1 <= len(source_id) <= 128 or not 1 <= len(source_url) <= 512:
        return jsonify({"error": "Invalid source ID or URL."}), 400

    try:
        durations = [int(video.get("duration_seconds") or 0) for video in videos_payload]
    except (TypeError, ValueError, OverflowError):
        return jsonify({"error": "Invalid video duration."}), 400
    for video, duration in zip(videos_payload, durations):
        video_id = video.get("youtube_video_id")
        if not isinstance(video_id, str) or not 1 <= len(video_id) <= 32 or not 0 < duration <= 604800:
            return jsonify({"error": "Invalid video identifier or duration."}), 400
        if any(video.get(field) is not None and not isinstance(video[field], str) for field in ("title", "thumbnail_url")):
            return jsonify({"error": "Invalid video details."}), 400
        chapters = video.get("chapters")
        if chapters is not None and (not isinstance(chapters, list) or any(
            not isinstance(chapter, dict) or not isinstance(chapter.get("title"), str)
            or any(type(chapter.get(field)) is not int for field in ("start_seconds", "end_seconds"))
            for chapter in chapters
        )):
            return jsonify({"error": "Invalid video chapter details."}), 400

    total_duration = sum(durations)
    if total_duration > 2147483647:
        return jsonify({"error": "The course duration is too large."}), 400
    custom_sessions = data.get("sessions")
    if custom_sessions is not None and (not isinstance(custom_sessions, list) or any(
        not isinstance(session, dict)
        or not isinstance(session.get("youtube_video_id"), str)
        or any(field in session and (type(session[field]) is not int or abs(session[field]) > 2147483647)
               for field in ("start_seconds", "end_seconds", "day_number", "session_order"))
        or any(session.get(field) is not None and not isinstance(session[field], str)
               for field in ("video_title", "chapter_title", "notes"))
        for session in custom_sessions
    )):
        return jsonify({"error": "Invalid custom learning session details."}), 400
    today = _parse_local_date(data.get("today"))

    course = Course(
        user_id=current_user.id,
        source_type=source_type,
        source_id=source_id,
        source_url=source_url,
        title=title[:300],
        channel_title=(data.get("channel_title") or "")[:200],
        thumbnail_url=(data.get("thumbnail_url") or "")[:512],
        is_demo=bool(data.get("is_demo", False)),
        daily_minutes=daily_minutes,
        total_duration_seconds=total_duration,
        status="active",
        start_date=today if isinstance(today, date) else date.today(),
    )
    db.session.add(course)
    db.session.flush()

    video_records = []
    video_by_yt_id = {}
    for idx, (video, duration) in enumerate(zip(videos_payload, durations)):
        vid_model = Video(
            course_id=course.id,
            youtube_video_id=video["youtube_video_id"],
            position=idx,
            title=(video.get("title") or "Untitled Video")[:300],
            thumbnail_url=(video.get("thumbnail_url") or "")[:512],
            duration_seconds=duration,
        )
        vid_model.chapters = video.get("chapters") or []
        db.session.add(vid_model)
        db.session.flush()
        video_records.append(vid_model)
        video_by_yt_id[vid_model.youtube_video_id] = vid_model

    # Use user-edited sessions from preview if provided, otherwise generate smart schedule
    if isinstance(custom_sessions, list) and custom_sessions:
        for order_idx, sess in enumerate(custom_sessions, start=1):
            yt_id = sess.get("youtube_video_id")
            v_rec = video_by_yt_id.get(yt_id)
            if not v_rec:
                continue
            start_s = max(0, int(sess.get("start_seconds", 0)))
            end_s = min(v_rec.duration_seconds, int(sess.get("end_seconds", v_rec.duration_seconds)))
            if end_s <= start_s:
                continue
            day_num = max(1, int(sess.get("day_number", 1)))
            db.session.add(
                LearningSession(
                    course_id=course.id,
                    video_id=v_rec.id,
                    youtube_video_id=v_rec.youtube_video_id,
                    day_number=day_num,
                    session_order=int(sess.get("session_order") or order_idx),
                    video_title=(sess.get("video_title") or v_rec.title)[:300],
                    chapter_title=(sess.get("chapter_title") or "")[:300] or None,
                    start_seconds=start_s,
                    end_seconds=end_s,
                    duration_seconds=end_s - start_s,
                    notes=(sess.get("notes") or "")[:500],
                )
            )
    else:
        plan = generate_schedule([v.to_dict() for v in video_records], daily_minutes)
        for sess in plan["sessions"]:
            v_rec = video_by_yt_id.get(sess["youtube_video_id"])
            if not v_rec:
                continue
            db.session.add(
                LearningSession(
                    course_id=course.id,
                    video_id=v_rec.id,
                    youtube_video_id=v_rec.youtube_video_id,
                    day_number=sess["day_number"],
                    session_order=sess["session_order"],
                    video_title=sess["video_title"][:300],
                    chapter_title=(sess["chapter_title"] or "")[:300] or None,
                    start_seconds=sess["start_seconds"],
                    end_seconds=sess["end_seconds"],
                    duration_seconds=sess["duration_seconds"],
                )
            )

    db.session.commit()
    return jsonify(_course_response(course, today_str=data.get("today"))), 201


@api_courses.get("/<int:course_id>")
def get_course(course_id):
    """Get complete course details and day-wise learning schedule."""
    course = _owned_course(course_id)
    if not course:
        return jsonify({"error": "Course not found."}), 404
    return jsonify(_course_response(course, today_str=request.args.get("today")))


@api_courses.delete("/<int:course_id>")
def delete_course(course_id):
    """Permanently delete a course and its sessions."""
    course = _owned_course(course_id)
    if not course:
        return jsonify({"error": "Course not found."}), 404
    db.session.delete(course)
    db.session.commit()
    return jsonify({"deleted": True, "id": course_id})


@api_courses.post("/<int:course_id>/regenerate")
def regenerate_course_schedule(course_id):
    """Change daily study time and regenerate remaining uncompleted schedule.

    Preserves all previously completed sessions intact.
    """
    course = _owned_course(course_id)
    if not course:
        return jsonify({"error": "Course not found."}), 404

    data = request.get_json(silent=True) or {}
    try:
        daily_minutes = int(data.get("daily_minutes", course.daily_minutes))
        if daily_minutes < 5 or daily_minutes > 480:
            raise ValueError()
    except (ValueError, TypeError):
        return jsonify({"error": "Daily study time must be between 5 and 480 minutes."}), 400

    completed_sessions = [s.to_dict() for s in course.sessions if s.is_completed]
    videos = [v.to_dict() for v in sorted(course.videos, key=lambda v: v.position)]

    plan = generate_schedule(videos, daily_minutes, completed_sessions=completed_sessions)

    # Remove only incomplete sessions; completed sessions stay untouched in DB
    LearningSession.query.filter_by(course_id=course.id, is_completed=False).delete()

    video_by_id = {v.id: v for v in course.videos}
    video_by_yt = {v.youtube_video_id: v for v in course.videos}

    new_sessions_added = 0
    for sess in plan["sessions"]:
        if sess.get("is_completed"):
            continue
        v_rec = video_by_id.get(sess.get("video_id")) or video_by_yt.get(sess["youtube_video_id"])
        if not v_rec:
            continue
        db.session.add(
            LearningSession(
                course_id=course.id,
                video_id=v_rec.id,
                youtube_video_id=v_rec.youtube_video_id,
                day_number=sess["day_number"],
                session_order=sess["session_order"],
                video_title=sess["video_title"][:300],
                chapter_title=sess["chapter_title"],
                start_seconds=sess["start_seconds"],
                end_seconds=sess["end_seconds"],
                duration_seconds=sess["duration_seconds"],
            )
        )
        new_sessions_added += 1

    course.daily_minutes = daily_minutes
    if new_sessions_added == 0 and completed_sessions:
        course.status = "completed"
    elif course.status == "completed" and new_sessions_added > 0:
        course.status = "active"

    db.session.commit()
    db.session.refresh(course)
    return jsonify(_course_response(course, today_str=data.get("today")))


@api_courses.post("/<int:course_id>/pause")
def pause_course(course_id):
    """Pause an active course."""
    course = _owned_course(course_id)
    if not course:
        return jsonify({"error": "Course not found."}), 404
    course.status = "paused"
    db.session.commit()
    return jsonify(_course_response(course, today_str=request.args.get("today")))


@api_courses.post("/<int:course_id>/resume")
def resume_course(course_id):
    """Resume a paused course."""
    course = _owned_course(course_id)
    if not course:
        return jsonify({"error": "Course not found."}), 404

    all_done = bool(course.sessions) and all(s.is_completed for s in course.sessions)
    course.status = "completed" if all_done else "active"
    db.session.commit()
    return jsonify(_course_response(course, today_str=request.args.get("today")))


@api_courses.post("/<int:course_id>/reset")
def reset_course_progress(course_id):
    """Reset all learning progress for a course and optionally regenerate fresh plan."""
    course = _owned_course(course_id)
    if not course:
        return jsonify({"error": "Course not found."}), 404

    data = request.get_json(silent=True) or {}
    if data.get("regenerate"):
        LearningSession.query.filter_by(course_id=course.id).delete()
        videos = [v.to_dict() for v in sorted(course.videos, key=lambda v: v.position)]
        plan = generate_schedule(videos, course.daily_minutes)
        video_by_id = {v.id: v for v in course.videos}
        for sess in plan["sessions"]:
            v_rec = video_by_id.get(sess["video_id"])
            if not v_rec:
                continue
            db.session.add(
                LearningSession(
                    course_id=course.id,
                    video_id=v_rec.id,
                    youtube_video_id=v_rec.youtube_video_id,
                    day_number=sess["day_number"],
                    session_order=sess["session_order"],
                    video_title=sess["video_title"][:300],
                    chapter_title=sess["chapter_title"],
                    start_seconds=sess["start_seconds"],
                    end_seconds=sess["end_seconds"],
                    duration_seconds=sess["duration_seconds"],
                )
            )
    else:
        for sess in course.sessions:
            sess.is_completed = False
            sess.completed_at = None
            sess.completed_date = None

    course.status = "active"
    db.session.commit()
    db.session.refresh(course)
    return jsonify(_course_response(course, today_str=data.get("today")))


@api_courses.post("/<int:course_id>/rollover")
def rollover_unfinished_tasks(course_id):
    """Move unfinished tasks from a specified day onto the next day."""
    course = _owned_course(course_id)
    if not course:
        return jsonify({"error": "Course not found."}), 404

    data = request.get_json(silent=True) or {}
    day_number = data.get("day_number")
    if day_number is None:
        progress = build_course_progress(course)
        day_number = progress["current_day_number"]
    day_number = int(day_number)

    day_sessions = [s for s in course.sessions if s.day_number == day_number]
    incomplete = [s for s in day_sessions if not s.is_completed]
    if not incomplete:
        return jsonify({"error": "No unfinished tasks found on that day."}), 400

    completed_in_day = [s for s in day_sessions if s.is_completed]
    target_day = day_number + 1

    # Place carried-over tasks before existing target_day tasks
    existing_target = sorted(
        [s for s in course.sessions if s.day_number == target_day],
        key=lambda s: (s.session_order, s.id),
    )

    for idx, sess in enumerate(sorted(incomplete, key=lambda s: (s.session_order, s.id)), start=1):
        sess.day_number = target_day
        sess.session_order = idx

    offset = len(incomplete)
    for idx, sess in enumerate(existing_target, start=1):
        sess.session_order = offset + idx

    # If the source day has no completed tasks left, compact the empty day gap
    if not completed_in_day:
        for sess in course.sessions:
            if sess.day_number > day_number:
                sess.day_number -= 1

    db.session.commit()
    db.session.refresh(course)
    return jsonify(_course_response(course, today_str=data.get("today")))
