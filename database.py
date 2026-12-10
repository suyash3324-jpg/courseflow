"""SQLAlchemy database instance and initialization helpers."""

from sqlalchemy import event
from sqlalchemy.engine import Engine
from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()


@event.listens_for(Engine, "connect")
def _enable_sqlite_foreign_keys(connection, _record):
    """Enable SQLite foreign-key enforcement on every pooled connection."""
    if connection.__class__.__module__ == "sqlite3":
        cursor = connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


def _migrate_course_ownership(connection):
    """Attach courses to real accounts, leaving legacy local data unowned."""
    cursor = connection.cursor()
    cursor.execute("PRAGMA foreign_key_list(courses)")
    if any(row[2] == "users" and row[3] == "user_id" for row in cursor.fetchall()):
        cursor.close()
        return

    cursor.execute("PRAGMA table_info(courses)")
    columns = {row[1] for row in cursor.fetchall()}
    if not columns:
        cursor.close()
        return

    course_fields = [
        "id", "user_id", "source_type", "source_id", "source_url", "title",
        "channel_title", "thumbnail_url", "is_demo", "daily_minutes",
        "total_duration_seconds", "status", "start_date", "created_at", "updated_at",
    ]
    defaults = {
        "user_id": "NULL",
        "source_type": "'playlist'",
        "source_id": "''",
        "source_url": "''",
        "title": "'Untitled Course'",
        "channel_title": "''",
        "thumbnail_url": "''",
        "is_demo": "0",
        "daily_minutes": "30",
        "total_duration_seconds": "0",
        "status": "'active'",
        "start_date": "CURRENT_DATE",
        "created_at": "CURRENT_TIMESTAMP",
        "updated_at": "CURRENT_TIMESTAMP",
    }
    select_fields = []
    for field in course_fields:
        if field == "user_id" and field in columns:
            select_fields.append(
                "CASE WHEN user_id IS NOT NULL AND EXISTS "
                "(SELECT 1 FROM users WHERE users.id = CAST(courses.user_id AS TEXT)) "
                "THEN user_id ELSE NULL END"
            )
        elif field in columns:
            select_fields.append(field)
        else:
            select_fields.append(defaults.get(field, "NULL"))

    try:
        cursor.execute("PRAGMA foreign_keys=OFF")
        cursor.execute("BEGIN IMMEDIATE")
        cursor.execute(
            """
            CREATE TABLE courses_new (
                id INTEGER NOT NULL PRIMARY KEY,
                user_id VARCHAR(36),
                source_type VARCHAR(20) NOT NULL,
                source_id VARCHAR(128) NOT NULL,
                source_url VARCHAR(512) NOT NULL,
                title VARCHAR(300) NOT NULL,
                channel_title VARCHAR(200) NOT NULL,
                thumbnail_url VARCHAR(512) NOT NULL,
                is_demo BOOLEAN NOT NULL,
                daily_minutes INTEGER NOT NULL,
                total_duration_seconds INTEGER NOT NULL,
                status VARCHAR(20) NOT NULL,
                start_date DATE NOT NULL,
                created_at DATETIME NOT NULL,
                updated_at DATETIME NOT NULL,
                FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
            )
            """
        )
        cursor.execute(
            "INSERT INTO courses_new ({}) SELECT {} FROM courses".format(
                ", ".join(course_fields), ", ".join(select_fields)
            )
        )
        cursor.execute("DROP TABLE courses")
        cursor.execute("ALTER TABLE courses_new RENAME TO courses")
        cursor.execute("CREATE INDEX ix_courses_user_id ON courses (user_id)")
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


def init_db(app):
    """Bind SQLAlchemy, create missing tables, and safely migrate legacy ownership."""
    db.init_app(app)
    with app.app_context():
        import models  # noqa: F401
        db.create_all()
        if db.engine.dialect.name == "sqlite":
            raw_connection = db.engine.raw_connection()
            try:
                _migrate_course_ownership(raw_connection)
            finally:
                raw_connection.close()
