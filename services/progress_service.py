"""Progress tracking, streak calculation, and schedule projection services."""

from datetime import date, timedelta


def _parse_local_date(date_str):
    """Parse YYYY-MM-DD into date object, defaulting to server today."""
    if date_str:
        try:
            return date.fromisoformat(str(date_str)[:10])
        except ValueError:
            pass
    return date.today()


def calculate_streak(completed_dates, today=None):
    """Calculate current consecutive learning streak in days.

    A streak stays alive if the user studied today or yesterday, counting
    backwards consecutively through distinct YYYY-MM-DD study dates.
    """
    if not completed_dates:
        return 0

    today = today or date.today()
    parsed = set()
    for d in completed_dates:
        if d:
            try:
                parsed.add(date.fromisoformat(str(d)[:10]))
            except ValueError:
                continue

    if not parsed:
        return 0

    if today in parsed:
        cursor = today
    elif (today - timedelta(days=1)) in parsed:
        cursor = today - timedelta(days=1)
    else:
        return 0

    streak = 0
    while cursor in parsed:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


def build_course_progress(course, today=None):
    """Compute detailed progress metrics and day-wise schedule breakdown for a course."""
    today = today or date.today()
    sessions = sorted(
        course.sessions,
        key=lambda s: (s.day_number, s.session_order, s.id),
    )

    days_map = {}
    for sess in sessions:
        days_map.setdefault(sess.day_number, []).append(sess)

    day_numbers = sorted(days_map.keys())
    total_days = len(day_numbers)
    total_sessions = len(sessions)
    completed_sessions = sum(1 for s in sessions if s.is_completed)
    completed_seconds = sum(s.duration_seconds for s in sessions if s.is_completed)
    scheduled_seconds = sum(s.duration_seconds for s in sessions)
    total_seconds = course.total_duration_seconds or scheduled_seconds

    progress_pct = (
        round((completed_seconds / scheduled_seconds) * 100, 1)
        if scheduled_seconds > 0
        else 0.0
    )
    if total_sessions > 0 and completed_sessions == total_sessions:
        progress_pct = 100.0

    # Determine first day with incomplete sessions
    current_day_number = None
    completed_days = 0
    for dnum in day_numbers:
        day_sess = days_map[dnum]
        if day_sess and all(s.is_completed for s in day_sess):
            completed_days += 1
        elif current_day_number is None:
            current_day_number = dnum

    if current_day_number is None and day_numbers:
        current_day_number = day_numbers[-1]

    # Build day-wise breakdown with relative calendar date estimates
    days_breakdown = []
    remaining_incomplete_days = max(0, total_days - completed_days)
    offset_from_current = 0
    for dnum in day_numbers:
        day_sess = days_map[dnum]
        day_total = sum(s.duration_seconds for s in day_sess)
        day_completed = sum(s.duration_seconds for s in day_sess if s.is_completed)
        all_done = bool(day_sess) and all(s.is_completed for s in day_sess)

        if all_done:
            day_status = "completed"
            est_date = None
            completed_dates_in_day = [s.completed_date for s in day_sess if s.completed_date]
            if completed_dates_in_day:
                est_date = max(completed_dates_in_day)
        elif dnum == current_day_number:
            day_status = "current"
            est_date = today.isoformat()
            offset_from_current = 1
        else:
            day_status = "upcoming"
            est_date = (today + timedelta(days=offset_from_current)).isoformat()
            offset_from_current += 1

        days_breakdown.append(
            {
                "day_number": dnum,
                "status": day_status,
                "is_completed": all_done,
                "estimated_date": est_date,
                "total_seconds": day_total,
                "completed_seconds": day_completed,
                "session_count": len(day_sess),
                "completed_count": sum(1 for s in day_sess if s.is_completed),
                "sessions": [s.to_dict() for s in day_sess],
            }
        )

    if course.status == "completed" or (total_sessions > 0 and completed_sessions == total_sessions):
        dates = [s.completed_date for s in sessions if s.completed_date]
        estimated_completion_date = max(dates) if dates else today.isoformat()
    elif course.status == "paused":
        estimated_completion_date = None
    else:
        estimated_completion_date = (
            today + timedelta(days=max(0, remaining_incomplete_days - 1))
        ).isoformat()

    return {
        "total_sessions": total_sessions,
        "completed_sessions": completed_sessions,
        "total_days": total_days,
        "completed_days": completed_days,
        "current_day_number": current_day_number,
        "completed_duration_seconds": completed_seconds,
        "remaining_duration_seconds": max(0, scheduled_seconds - completed_seconds),
        "total_duration_seconds": total_seconds,
        "progress_percentage": progress_pct,
        "estimated_completion_date": estimated_completion_date,
        "days": days_breakdown,
    }


def build_dashboard_summary(courses, today_str=None):
    """Aggregate global statistics, streak, today's tasks, and course cards."""
    today = _parse_local_date(today_str)

    all_completed_dates = []
    total_learning_seconds = 0
    total_scheduled_seconds = 0

    in_progress_count = 0
    completed_count = 0
    paused_count = 0

    course_cards = []
    today_tasks = []

    for course in courses:
        progress = build_course_progress(course, today=today)
        total_learning_seconds += progress["completed_duration_seconds"]
        total_scheduled_seconds += sum(s.duration_seconds for s in course.sessions)

        for sess in course.sessions:
            if sess.is_completed and sess.completed_date:
                all_completed_dates.append(sess.completed_date)

        if course.status == "completed":
            completed_count += 1
        elif course.status == "paused":
            paused_count += 1
        else:
            in_progress_count += 1

        card = course.to_dict(include_details=False)
        card.update(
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
        course_cards.append(card)

        # Collect today's tasks for active courses
        if course.status == "active" and progress["current_day_number"] is not None:
            current_day_obj = next(
                (d for d in progress["days"] if d["day_number"] == progress["current_day_number"]),
                None,
            )
            if current_day_obj:
                for sess in current_day_obj["sessions"]:
                    task = dict(sess)
                    task["course_title"] = course.title
                    task["course_thumbnail"] = course.thumbnail_url
                    task["course_is_demo"] = course.is_demo
                    task["total_days"] = progress["total_days"]
                    today_tasks.append(task)

    overall_progress = (
        round((total_learning_seconds / total_scheduled_seconds) * 100, 1)
        if total_scheduled_seconds > 0
        else 0.0
    )

    last_learning_date = max(all_completed_dates) if all_completed_dates else None
    current_streak = calculate_streak(all_completed_dates, today=today)

    # Aggregate daily activity for calendar heatmap & analytics
    activity_map = {}
    total_completed_sessions = 0
    for course in courses:
        for sess in course.sessions:
            if sess.is_completed:
                total_completed_sessions += 1
                dkey = sess.completed_date or today.isoformat()
                entry = activity_map.setdefault(dkey, {"seconds": 0, "sessions": 0})
                entry["seconds"] += int(sess.duration_seconds or 0)
                entry["sessions"] += 1

    # Calculate longest streak across all recorded dates
    longest_streak = 0
    if activity_map:
        sorted_days = sorted(date.fromisoformat(d) for d in activity_map.keys())
        run = 1
        longest_streak = 1
        for i in range(1, len(sorted_days)):
            if (sorted_days[i] - sorted_days[i - 1]).days == 1:
                run += 1
                longest_streak = max(longest_streak, run)
            else:
                run = 1

    weekly_seconds = sum(
        activity_map.get((today - timedelta(days=offset)).isoformat(), {}).get("seconds", 0)
        for offset in range(7)
    )
    monthly_seconds = sum(
        activity_map.get((today - timedelta(days=offset)).isoformat(), {}).get("seconds", 0)
        for offset in range(30)
    )

    return {
        "stats": {
            "total_courses": len(courses),
            "in_progress_courses": in_progress_count,
            "completed_courses": completed_count,
            "paused_courses": paused_count,
            "overall_progress_percentage": overall_progress,
            "total_learning_seconds": total_learning_seconds,
            "total_completed_sessions": total_completed_sessions,
            "weekly_learning_seconds": weekly_seconds,
            "monthly_learning_seconds": monthly_seconds,
            "current_streak": current_streak,
            "longest_streak": longest_streak,
            "last_learning_date": last_learning_date,
            "today_date": today.isoformat(),
        },
        "activity_by_date": activity_map,
        "today_tasks": today_tasks,
        "courses": course_cards,
    }
