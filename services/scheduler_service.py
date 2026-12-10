"""Smart learning schedule generation, regeneration, and task rollover logic."""


def subtract_completed_intervals(total_duration, completed_intervals):
    """Return sorted uncompleted [start, end) intervals within [0, total_duration)."""
    if total_duration <= 0:
        return []
    if not completed_intervals:
        return [(0, total_duration)]

    # Merge overlapping or adjacent completed intervals
    cleaned = sorted(
        (max(0, int(s)), min(total_duration, int(e)))
        for s, e in completed_intervals
        if int(e) > int(s)
    )
    merged = []
    for start, end in cleaned:
        if not merged or start > merged[-1][1]:
            merged.append([start, end])
        else:
            merged[-1][1] = max(merged[-1][1], end)

    remaining = []
    cursor = 0
    for start, end in merged:
        if start > cursor:
            remaining.append((cursor, start))
        cursor = max(cursor, end)
    if cursor < total_duration:
        remaining.append((cursor, total_duration))
    return remaining


def _intersect_intervals(interval_a, interval_b):
    """Return intersection (start, end) of two intervals or None."""
    start = max(interval_a[0], interval_b[0])
    end = min(interval_a[1], interval_b[1])
    return (start, end) if end > start else None


def _build_uncompleted_segments(videos, completed_sessions):
    """Build ordered atomic segments for scheduling from videos minus completed work."""
    completed_by_video = {}
    for sess in completed_sessions or []:
        vid_key = sess.get("video_id") or sess.get("youtube_video_id")
        completed_by_video.setdefault(vid_key, []).append(
            (sess["start_seconds"], sess["end_seconds"])
        )

    ordered_videos = sorted(videos, key=lambda v: v.get("position", 0))
    segments = []

    for video in ordered_videos:
        vid_key = video.get("id") or video.get("youtube_video_id")
        duration = int(video.get("duration_seconds") or 0)
        if duration <= 0:
            continue

        completed_intervals = (
            completed_by_video.get(video.get("id"), [])
            or completed_by_video.get(video.get("youtube_video_id"), [])
        )
        uncompleted_ranges = subtract_completed_intervals(duration, completed_intervals)
        if not uncompleted_ranges:
            continue

        chapters = video.get("chapters") or []
        if chapters:
            for chapter in chapters:
                c_start = int(chapter["start_seconds"])
                c_end = int(chapter["end_seconds"])
                c_title = chapter["title"]
                for u_range in uncompleted_ranges:
                    hit = _intersect_intervals((c_start, c_end), u_range)
                    if hit:
                        segments.append(
                            {
                                "video": video,
                                "chapter_title": c_title,
                                "start_seconds": hit[0],
                                "end_seconds": hit[1],
                            }
                        )
        else:
            for u_start, u_end in uncompleted_ranges:
                segments.append(
                    {
                        "video": video,
                        "chapter_title": None,
                        "start_seconds": u_start,
                        "end_seconds": u_end,
                    }
                )

    return segments


def _split_chapterless_slice(start_sec, end_sec, section_target, force_split=False):
    """Divide a long chapterless slice into watchable timestamped sub-sections."""
    total = end_sec - start_sec
    if total <= 0:
        return []

    # Keep short/moderate videos as a single session unless they exceed daily budget or ~30m
    if not force_split and total < max(1800, int(section_target * 1.5)):
        return [(start_sec, end_sec)]

    if total <= section_target + 300:
        return [(start_sec, end_sec)]

    chunks = []
    cursor = start_sec
    while cursor < end_sec:
        remaining = end_sec - cursor
        if remaining <= section_target + 240:
            chunks.append((cursor, end_sec))
            break
        chunks.append((cursor, cursor + section_target))
        cursor += section_target
    return chunks


def generate_schedule(videos, daily_minutes, completed_sessions=None):
    """Generate a day-wise learning schedule preserving order and completed history.

    Args:
        videos: list of video dicts with id/youtube_video_id, position, title,
                duration_seconds, and optional chapters.
        daily_minutes: integer minutes available per day (5..480).
        completed_sessions: optional list of already-completed session dicts to preserve.

    Returns:
        dict with 'sessions' (all scheduled session dicts including preserved completed ones),
        'total_days', 'estimated_new_days', and 'total_duration_seconds'.
    """
    daily_minutes = int(daily_minutes)
    if daily_minutes < 5 or daily_minutes > 480:
        raise ValueError("Daily study time must be between 5 and 480 minutes.")

    daily_seconds = daily_minutes * 60
    section_target = 900 if daily_seconds <= 2700 else 1200  # 15m chunks for <=45m, 20m for >=60m
    min_split_chunk = min(180, max(60, daily_seconds // 4))
    overage_tolerance = min(120, int(daily_seconds * 0.10))

    preserved = []
    max_completed_day = 0
    for sess in completed_sessions or []:
        if sess.get("is_completed"):
            preserved.append(dict(sess))
            max_completed_day = max(max_completed_day, int(sess["day_number"]))

    segments = _build_uncompleted_segments(videos, preserved)

    new_sessions = []
    current_day = max_completed_day + 1
    remaining_in_day = daily_seconds
    day_order = 0

    def advance_day():
        nonlocal current_day, remaining_in_day, day_order
        current_day += 1
        remaining_in_day = daily_seconds
        day_order = 0

    def emit_session(video, chapter_title, start_sec, end_sec):
        nonlocal day_order, remaining_in_day
        dur = end_sec - start_sec
        if dur <= 0:
            return
        day_order += 1
        new_sessions.append(
            {
                "video_id": video.get("id"),
                "youtube_video_id": video["youtube_video_id"],
                "day_number": current_day,
                "session_order": day_order,
                "video_title": video["title"],
                "chapter_title": chapter_title,
                "start_seconds": start_sec,
                "end_seconds": end_sec,
                "duration_seconds": dur,
                "is_completed": False,
                "completed_at": None,
                "completed_date": None,
                "notes": "",
            }
        )
        remaining_in_day = max(0, remaining_in_day - dur)

    for seg in segments:
        video = seg["video"]
        chapter_title = seg["chapter_title"]
        cursor = seg["start_seconds"]
        seg_end = seg["end_seconds"]

        while cursor < seg_end:
            seg_remaining = seg_end - cursor

            # Avoid starting a tiny fragment at the tail end of an already busy day
            if (
                remaining_in_day < daily_seconds
                and remaining_in_day < min_split_chunk
                and seg_remaining > remaining_in_day + overage_tolerance
            ):
                advance_day()

            if remaining_in_day <= 0:
                advance_day()

            if seg_remaining <= remaining_in_day + overage_tolerance:
                take_end = seg_end
            else:
                # Don't leave a tiny <2m stub on the next day if we can stop slightly earlier
                take = remaining_in_day
                leftover = seg_remaining - take
                if leftover < min(120, min_split_chunk) and take > min_split_chunk + leftover:
                    take -= min(120, min_split_chunk)
                take_end = cursor + take

            if chapter_title:
                emit_session(video, chapter_title, cursor, take_end)
            else:
                should_split = (seg_end - seg["start_seconds"]) > daily_seconds or (
                    take_end - cursor
                ) >= 1800
                slices = _split_chapterless_slice(
                    cursor, take_end, section_target, force_split=should_split
                )
                for s_start, s_end in slices:
                    emit_session(video, None, s_start, s_end)

            cursor = take_end
            if cursor < seg_end or remaining_in_day == 0:
                # Only advance immediately when more segments/work remain in loop;
                # if cursor == seg_end and remaining_in_day == 0, next segment will advance.
                if cursor < seg_end:
                    advance_day()

    all_sessions = preserved + new_sessions
    total_days = max((s["day_number"] for s in all_sessions), default=0)
    total_duration_seconds = sum(int(v.get("duration_seconds") or 0) for v in videos)

    return {
        "sessions": all_sessions,
        "total_days": total_days,
        "estimated_new_days": max(0, total_days - max_completed_day),
        "total_duration_seconds": total_duration_seconds,
    }
