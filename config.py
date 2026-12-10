"""Application configuration loaded from environment variables."""

import os
import secrets
from pathlib import Path
from datetime import timedelta
from dotenv import load_dotenv
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")


def database_uri(value):
    if value.startswith(("postgres://", "postgresql://", "postgresql+psycopg2://")):
        return "postgresql+psycopg://" + value.split("://", 1)[1]
    return value


class Config:
    """Base configuration for CourseFlow."""

    PRODUCTION = os.environ.get("FLASK_ENV", "").strip().lower() == "production"
    DEBUG = False
    SECRET_KEY = os.environ.get("SECRET_KEY") or (None if PRODUCTION else secrets.token_hex(32))
    DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
    SQLALCHEMY_DATABASE_URI = database_uri(DATABASE_URL) if DATABASE_URL else (
        None if PRODUCTION else f"sqlite:///{(BASE_DIR / 'courseflow.db').as_posix()}"
    )
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS = {"pool_pre_ping": True}
    FRONTEND_URL = os.environ.get("FRONTEND_URL", "").strip().rstrip("/")
    YOUTUBE_API_KEY = os.environ.get("YOUTUBE_API_KEY", "").strip()
    YOUTUBE_API_TIMEOUT = int(os.environ.get("YOUTUBE_API_TIMEOUT", "5"))
    MAX_PLAYLIST_VIDEOS = int(os.environ.get("MAX_PLAYLIST_VIDEOS", "250"))
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = "Lax"
    SESSION_COOKIE_SECURE = PRODUCTION or os.environ.get("COOKIE_SECURE", "false").lower() == "true"
    REMEMBER_COOKIE_HTTPONLY = True
    REMEMBER_COOKIE_SAMESITE = "Lax"
    REMEMBER_COOKIE_SECURE = SESSION_COOKIE_SECURE
    REMEMBER_COOKIE_DURATION = timedelta(days=30)
    PERMANENT_SESSION_LIFETIME = timedelta(hours=12)
    SESSION_REFRESH_EACH_REQUEST = False
    SMTP_HOST = os.environ.get("SMTP_HOST", "").strip()
    SMTP_PORT = int(os.environ.get("SMTP_PORT", "587"))
    SMTP_USERNAME = os.environ.get("SMTP_USERNAME", "").strip()
    SMTP_PASSWORD = os.environ.get("SMTP_PASSWORD", "")
    SMTP_FROM = os.environ.get("SMTP_FROM", "").strip()
    SMTP_USE_TLS = os.environ.get("SMTP_USE_TLS", "true").lower() == "true"
    PASSWORD_RESET_BASE_URL = os.environ.get("PASSWORD_RESET_BASE_URL", "").strip() or (
        f"{FRONTEND_URL}/reset-password" if FRONTEND_URL else ""
    )
    RATELIMIT_STORAGE_URI = os.environ.get("RATELIMIT_STORAGE_URI", "memory://")


class TestConfig(Config):
    """Configuration for automated tests."""

    TESTING = True
    PRODUCTION = False
    SQLALCHEMY_DATABASE_URI = "sqlite:///:memory:"
    YOUTUBE_API_KEY = ""
    WTF_CSRF_ENABLED = True


def validate_production(settings):
    if not settings.get("PRODUCTION"):
        return
    if len(settings.get("SECRET_KEY") or "") < 32:
        raise RuntimeError("Set a stable production SECRET_KEY of at least 32 characters.")
    try:
        uri = make_url(settings.get("SQLALCHEMY_DATABASE_URI") or "")
    except (ArgumentError, ValueError, TypeError):
        raise RuntimeError("Set DATABASE_URL to a valid PostgreSQL connection URL.") from None
    if uri.drivername != "postgresql+psycopg" or not uri.host or not uri.database:
        raise RuntimeError("Production requires a PostgreSQL DATABASE_URL; SQLite is not allowed.")
    settings["SQLALCHEMY_ENGINE_OPTIONS"] = {
        "pool_pre_ping": True,
        "connect_args": {"connect_timeout": 5},
    }
