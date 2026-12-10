"""Database models for CourseFlow courses, videos, and learning sessions."""

import json
import uuid
from datetime import date, datetime, timezone
from database import db
from flask_login import UserMixin


def utcnow():
    """Return timezone-naive UTC datetime for consistent SQLite storage."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Course(db.Model):
    """Represents an enrolled YouTube playlist or video course."""

    __tablename__ = "courses"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.String(36), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True
    )
    source_type = db.Column(db.String(20), nullable=False)  # 'playlist' | 'video'
    source_id = db.Column(db.String(128), nullable=False)
    source_url = db.Column(db.String(512), nullable=False)
    title = db.Column(db.String(300), nullable=False)
    channel_title = db.Column(db.String(200), nullable=False, default="")
    thumbnail_url = db.Column(db.String(512), nullable=False, default="")
    is_demo = db.Column(db.Boolean, nullable=False, default=False)
    daily_minutes = db.Column(db.Integer, nullable=False, default=30)
    total_duration_seconds = db.Column(db.Integer, nullable=False, default=0)
    status = db.Column(db.String(20), nullable=False, default="active")  # active | paused | completed
    start_date = db.Column(db.Date, nullable=False, default=date.today)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)
    updated_at = db.Column(db.DateTime, nullable=False, default=utcnow, onupdate=utcnow)

    videos = db.relationship(
        "Video",
        back_populates="course",
        cascade="all, delete-orphan",
        order_by="Video.position",
    )
    user = db.relationship("User", back_populates="courses")
    sessions = db.relationship(
        "LearningSession",
        back_populates="course",
        cascade="all, delete-orphan",
        order_by="(LearningSession.day_number, LearningSession.session_order, LearningSession.id)",
    )

    def to_dict(self, include_details=False):
        """Serialize course metadata and optionally videos/sessions."""
        data = {
            "id": self.id,
            "source_type": self.source_type,
            "source_id": self.source_id,
            "source_url": self.source_url,
            "title": self.title,
            "channel_title": self.channel_title,
            "thumbnail_url": self.thumbnail_url,
            "is_demo": self.is_demo,
            "daily_minutes": self.daily_minutes,
            "total_duration_seconds": self.total_duration_seconds,
            "status": self.status,
            "start_date": self.start_date.isoformat() if self.start_date else None,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
            "video_count": len(self.videos),
        }
        if include_details:
            data["videos"] = [v.to_dict() for v in self.videos]
            data["sessions"] = [s.to_dict() for s in self.sessions]
        return data


class User(UserMixin, db.Model):
    """A CourseFlow account and its personal preferences."""

    __tablename__ = "users"

    id = db.Column(db.String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    full_name = db.Column(db.String(100), nullable=False)
    email = db.Column(db.String(254), nullable=False, unique=True, index=True)
    password_hash = db.Column(db.String(256), nullable=False)
    theme = db.Column(db.String(10), nullable=False, default="light")
    daily_minutes = db.Column(db.Integer, nullable=False, default=30)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)
    updated_at = db.Column(db.DateTime, nullable=False, default=utcnow, onupdate=utcnow)

    courses = db.relationship("Course", back_populates="user", cascade="all, delete-orphan")


class PasswordResetToken(db.Model):
    """Hashed, single-use password recovery token."""

    __tablename__ = "password_reset_tokens"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.String(36), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash = db.Column(db.String(64), nullable=False, unique=True, index=True)
    expires_at = db.Column(db.DateTime, nullable=False)
    used_at = db.Column(db.DateTime, nullable=True)

    user = db.relationship("User")


class Video(db.Model):
    """Represents a YouTube video belonging to a course in original order."""

    __tablename__ = "videos"

    id = db.Column(db.Integer, primary_key=True)
    course_id = db.Column(
        db.Integer, db.ForeignKey("courses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    youtube_video_id = db.Column(db.String(32), nullable=False)
    position = db.Column(db.Integer, nullable=False, default=0)
    title = db.Column(db.String(300), nullable=False)
    thumbnail_url = db.Column(db.String(512), nullable=False, default="")
    duration_seconds = db.Column(db.Integer, nullable=False, default=0)
    chapters_json = db.Column(db.Text, nullable=False, default="[]")

    course = db.relationship("Course", back_populates="videos")
    sessions = db.relationship(
        "LearningSession", back_populates="video", cascade="all, delete-orphan"
    )

    @property
    def chapters(self):
        """Return parsed YouTube chapters list."""
        try:
            parsed = json.loads(self.chapters_json or "[]")
            return parsed if isinstance(parsed, list) else []
        except json.JSONDecodeError:
            return []

    @chapters.setter
    def chapters(self, value):
        self.chapters_json = json.dumps(value or [])

    def to_dict(self):
        return {
            "id": self.id,
            "course_id": self.course_id,
            "youtube_video_id": self.youtube_video_id,
            "position": self.position,
            "title": self.title,
            "thumbnail_url": self.thumbnail_url,
            "duration_seconds": self.duration_seconds,
            "chapters": self.chapters,
        }


class LearningSession(db.Model):
    """Represents a scheduled study slice on a specific day."""

    __tablename__ = "learning_sessions"

    id = db.Column(db.Integer, primary_key=True)
    course_id = db.Column(
        db.Integer, db.ForeignKey("courses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    video_id = db.Column(
        db.Integer, db.ForeignKey("videos.id", ondelete="CASCADE"), nullable=False, index=True
    )
    youtube_video_id = db.Column(db.String(32), nullable=False)
    day_number = db.Column(db.Integer, nullable=False, index=True)
    session_order = db.Column(db.Integer, nullable=False, default=0)
    video_title = db.Column(db.String(300), nullable=False)
    chapter_title = db.Column(db.String(300), nullable=True)
    start_seconds = db.Column(db.Integer, nullable=False, default=0)
    end_seconds = db.Column(db.Integer, nullable=False, default=0)
    duration_seconds = db.Column(db.Integer, nullable=False, default=0)
    is_completed = db.Column(db.Boolean, nullable=False, default=False)
    completed_at = db.Column(db.DateTime, nullable=True)
    completed_date = db.Column(db.String(10), nullable=True, index=True)  # YYYY-MM-DD local date
    notes = db.Column(db.String(500), nullable=False, default="")

    course = db.relationship("Course", back_populates="sessions")
    video = db.relationship("Video", back_populates="sessions")

    def youtube_watch_url(self):
        """Return YouTube watch URL anchored at the session's start timestamp."""
        start = max(0, int(self.start_seconds or 0))
        return f"https://www.youtube.com/watch?v={self.youtube_video_id}&t={start}s"

    def to_dict(self):
        thumb = (
            self.video.thumbnail_url
            if self.video and self.video.thumbnail_url
            else f"https://i.ytimg.com/vi/{self.youtube_video_id}/mqdefault.jpg"
        )
        return {
            "id": self.id,
            "course_id": self.course_id,
            "video_id": self.video_id,
            "youtube_video_id": self.youtube_video_id,
            "video_thumbnail": thumb,
            "day_number": self.day_number,
            "session_order": self.session_order,
            "video_title": self.video_title,
            "chapter_title": self.chapter_title,
            "start_seconds": self.start_seconds,
            "end_seconds": self.end_seconds,
            "duration_seconds": self.duration_seconds,
            "is_completed": self.is_completed,
            "completed_at": self.completed_at.isoformat() if self.completed_at else None,
            "completed_date": self.completed_date,
            "notes": self.notes,
            "watch_url": self.youtube_watch_url(),
        }
