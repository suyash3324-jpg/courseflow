"""Account registration, login, password recovery, and personal settings."""

import hashlib
import logging
import re
import secrets
import smtplib
from datetime import timedelta
from email.message import EmailMessage
from urllib.parse import urljoin, urlparse

from flask import Blueprint, current_app, flash, jsonify, redirect, render_template, request, session, url_for
from flask_login import current_user, login_user, logout_user, login_required
from sqlalchemy.exc import IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash

from database import db
from extensions import limiter
from models import PasswordResetToken, User, utcnow

auth = Blueprint("auth", __name__)
logger = logging.getLogger(__name__)
EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _safe_next_url(target):
    """Only allow redirects back to this application."""
    if not target:
        return "/"
    candidate = urlparse(urljoin(request.host_url, target))
    if candidate.scheme in {"http", "https"} and candidate.netloc == request.host:
        return "/" + candidate.path.lstrip("/") + (f"?{candidate.query}" if candidate.query else "")
    return "/"


def _password_error(password):
    if len(password) < 12:
        return "Use at least 12 characters for your password."
    if not any(char.islower() for char in password):
        return "Include at least one lowercase letter."
    if not any(char.isupper() for char in password):
        return "Include at least one uppercase letter."
    if not any(char.isdigit() for char in password):
        return "Include at least one number."
    if not any(not char.isalnum() for char in password):
        return "Include at least one symbol."
    return None


def _auth_page(mode, **context):
    return render_template("auth.html", mode=mode, **context)


def _smtp_configured():
    return bool(
        current_app.config.get("SMTP_HOST")
        and current_app.config.get("SMTP_FROM")
        and current_app.config.get("PASSWORD_RESET_BASE_URL")
    )


def _send_reset_email(user, token):
    base_url = f"{current_app.config['PASSWORD_RESET_BASE_URL'].rstrip('/')}/{token}"
    message = EmailMessage()
    message["Subject"] = "Reset your CourseFlow password"
    message["From"] = current_app.config["SMTP_FROM"]
    message["To"] = user.email
    message.set_content(
        "A password reset was requested for your CourseFlow account.\n\n"
        f"Use this link within one hour: {base_url}\n\n"
        "If you did not request this, you can ignore this message."
    )
    host = current_app.config["SMTP_HOST"]
    port = current_app.config.get("SMTP_PORT", 587)
    with smtplib.SMTP(host, port, timeout=10) as smtp:
        if current_app.config.get("SMTP_USE_TLS", True):
            smtp.starttls()
        username = current_app.config.get("SMTP_USERNAME")
        if username:
            smtp.login(username, current_app.config.get("SMTP_PASSWORD", ""))
        smtp.send_message(message)


@auth.route("/register", methods=["GET", "POST"])
def register():
    if current_user.is_authenticated:
        return redirect("/")
    errors = []
    values = {"full_name": "", "email": ""}
    if request.method == "POST":
        name = request.form.get("full_name", "").strip()
        email = request.form.get("email", "").strip().lower()
        password = request.form.get("password", "")
        confirmation = request.form.get("confirm_password", "")
        values = {"full_name": name, "email": email}
        if not name or len(name) > 100:
            errors.append("Enter your full name (up to 100 characters).")
        if len(email) > 254 or not EMAIL_PATTERN.fullmatch(email):
            errors.append("Enter a valid email address.")
        if User.query.filter_by(email=email).first():
            errors.append("An account with that email address already exists.")
        password_error = _password_error(password)
        if password_error:
            errors.append(password_error)
        if password != confirmation:
            errors.append("The passwords do not match.")
        if not errors:
            user = User(
                full_name=name,
                email=email,
                password_hash=generate_password_hash(password),
            )
            db.session.add(user)
            try:
                db.session.commit()
            except IntegrityError:
                db.session.rollback()
                if User.query.filter_by(email=email).first():
                    errors.append("An account with that email address already exists.")
                else:
                    raise
            else:
                login_user(user, fresh=True)
                session.permanent = True
                flash("Your account is ready. Let’s start learning.", "success")
                return redirect("/")
    return _auth_page("register", errors=errors, values=values)


@auth.route("/login", methods=["GET", "POST"])
@limiter.limit("5 per minute", methods=["POST"])
def login():
    if current_user.is_authenticated:
        return redirect("/")
    errors = []
    email = request.form.get("email", "").strip().lower()
    if request.method == "POST":
        user = User.query.filter_by(email=email).first()
        password = request.form.get("password", "")
        if not user or not check_password_hash(user.password_hash, password):
            errors.append("Email or password is incorrect.")
        else:
            login_user(user, remember=request.form.get("remember") == "on", fresh=True)
            session.permanent = True
            return redirect(_safe_next_url(request.args.get("next")))
    return _auth_page("login", errors=errors, values={"email": email})


@auth.post("/logout")
@login_required
def logout():
    logout_user()
    return redirect(url_for("auth.login"))


@auth.route("/forgot-password", methods=["GET", "POST"])
@limiter.limit("3 per hour", methods=["POST"])
def forgot_password():
    notice = None
    if request.method == "POST":
        email = request.form.get("email", "").strip().lower()
        user = User.query.filter_by(email=email).first() if EMAIL_PATTERN.fullmatch(email) else None
        if user and _smtp_configured():
            token = secrets.token_urlsafe(32)
            reset_record = PasswordResetToken(
                user_id=user.id,
                token_hash=hashlib.sha256(token.encode("utf-8")).hexdigest(),
                expires_at=utcnow() + timedelta(hours=1),
            )
            PasswordResetToken.query.filter_by(user_id=user.id, used_at=None).delete()
            db.session.add(reset_record)
            db.session.commit()
            try:
                _send_reset_email(user, token)
            except (OSError, smtplib.SMTPException):
                db.session.delete(reset_record)
                db.session.commit()
                logger.exception("Could not send CourseFlow password reset email.")
        notice = (
            "If an account matches that email, reset instructions will be sent when email delivery is configured and available. "
            "Email delivery requires SMTP and a public password-reset URL configured by the site administrator."
        )
    return _auth_page("forgot", notice=notice)


@auth.route("/reset-password/<token>", methods=["GET", "POST"])
def reset_password(token):
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    reset_record = PasswordResetToken.query.filter_by(token_hash=token_hash).first()
    valid = bool(
        reset_record and reset_record.used_at is None and reset_record.expires_at > utcnow()
    )
    errors = []
    if request.method == "POST":
        if not valid:
            errors.append("This reset link is invalid or has expired.")
        else:
            password = request.form.get("password", "")
            confirmation = request.form.get("confirm_password", "")
            password_error = _password_error(password)
            if password_error:
                errors.append(password_error)
            if password != confirmation:
                errors.append("The passwords do not match.")
            if not errors:
                reset_record.user.password_hash = generate_password_hash(password)
                reset_record.used_at = utcnow()
                db.session.commit()
                return redirect(url_for("auth.login", password_reset=1))
    elif not valid:
        errors.append("This reset link is invalid or has expired.")
    return _auth_page("reset", errors=errors, token=token)


@auth.get("/api/profile")
@login_required
def get_profile():
    return jsonify(
        {
            "full_name": current_user.full_name,
            "email": current_user.email,
            "created_at": current_user.created_at.isoformat(),
            "theme": current_user.theme,
            "daily_minutes": current_user.daily_minutes,
        }
    )


@auth.patch("/api/profile")
@login_required
def update_profile():
    data = request.get_json(silent=True)
    if data is None:
        data = {}
    if not isinstance(data, dict):
        return jsonify({"error": "Profile updates must be a JSON object."}), 400
    if "full_name" in data:
        if not isinstance(data["full_name"], str):
            return jsonify({"error": "Enter your full name (up to 100 characters)."}), 400
        name = data["full_name"].strip()
        if not name or len(name) > 100:
            return jsonify({"error": "Enter your full name (up to 100 characters)."}), 400
        current_user.full_name = name
    if "theme" in data:
        if not isinstance(data["theme"], str) or data["theme"] not in {"light", "dark"}:
            return jsonify({"error": "Theme must be light or dark."}), 400
        current_user.theme = data["theme"]
    if "daily_minutes" in data:
        try:
            minutes = int(data["daily_minutes"])
        except (TypeError, ValueError):
            return jsonify({"error": "Daily study time must be between 5 and 480 minutes."}), 400
        if minutes < 5 or minutes > 480:
            return jsonify({"error": "Daily study time must be between 5 and 480 minutes."}), 400
        current_user.daily_minutes = minutes
    db.session.commit()
    return get_profile()


@auth.post("/api/change-password")
@login_required
def change_password():
    data = request.get_json(silent=True)
    if data is None:
        data = {}
    if not isinstance(data, dict):
        return jsonify({"error": "Password changes must be a JSON object."}), 400
    old_password = data.get("current_password", "")
    new_password = data.get("new_password", "")
    if not isinstance(old_password, str) or not isinstance(new_password, str):
        return jsonify({"error": "Enter valid password values."}), 400
    if not check_password_hash(current_user.password_hash, old_password):
        return jsonify({"error": "Current password is incorrect."}), 400
    password_error = _password_error(new_password)
    if password_error:
        return jsonify({"error": password_error}), 400
    if new_password != data.get("confirm_password", ""):
        return jsonify({"error": "The passwords do not match."}), 400
    current_user.password_hash = generate_password_hash(new_password)
    db.session.commit()
    return jsonify({"updated": True})
