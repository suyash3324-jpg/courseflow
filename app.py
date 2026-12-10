"""CourseFlow Flask application factory and entry point."""

import os
from flask import Flask, jsonify, redirect, render_template, request, url_for
from flask_login import current_user, login_required
from flask_wtf.csrf import CSRFError
from sqlalchemy.exc import InterfaceError, OperationalError

from config import Config, validate_production
from database import db, init_db
from extensions import csrf, limiter, login_manager
from models import User
from routes.auth import auth
from routes.api_courses import api_courses
from routes.api_sessions import api_sessions
from routes.api_youtube import api_youtube


def create_app(config_class=Config):
    """Create and configure the CourseFlow Flask application."""
    app = Flask(__name__)
    app.config.from_object(config_class)
    validate_production(app.config)

    login_manager.init_app(app)
    login_manager.login_view = "auth.login"
    csrf.init_app(app)
    limiter.init_app(app)

    @login_manager.user_loader
    def load_user(user_id):
        return db.session.get(User, user_id)

    init_db(app)

    app.register_blueprint(auth)
    app.register_blueprint(api_youtube)
    app.register_blueprint(api_courses)
    app.register_blueprint(api_sessions)

    @app.before_request
    def require_api_json_objects():
        if request.path.startswith("/api/") and request.is_json:
            if not isinstance(request.get_json(silent=True), dict):
                return jsonify({"error": "Send a valid JSON object."}), 400

    @login_manager.unauthorized_handler
    def unauthorized():
        if request.path.startswith("/api/"):
            return jsonify({"error": "Authentication required."}), 401
        return redirect(url_for("auth.login", next=request.full_path.rstrip("?")))

    @app.errorhandler(CSRFError)
    def handle_csrf_error(error):
        if request.path.startswith("/api/"):
            return jsonify({"error": "Your form security token expired or is invalid. Refresh and try again.", "code": "CSRF_INVALID"}), 400
        return render_template("error.html", message="Your session expired. Please try again."), 400

    @app.errorhandler(OperationalError)
    @app.errorhandler(InterfaceError)
    def handle_unavailable_database(error):
        app.logger.warning("Database operation unavailable (%s)", type(error).__name__)
        db.session.remove()
        message = "CourseFlow could not reach the database. Please try again shortly."
        if request.path.startswith("/api/") or request.path == "/healthz":
            return jsonify({"error": message, "code": "DATABASE_UNAVAILABLE"}), 503
        return render_template("error.html", message=message), 503

    @app.get("/")
    @app.get("/courses")
    @app.get("/add")
    @app.get("/learn")
    @app.get("/learn/<int:course_id>")
    @app.get("/watch/<int:course_id>")
    @app.get("/watch/<int:course_id>/<int:session_id>")
    @app.get("/courses/<int:course_id>")
    @app.get("/analytics")
    @app.get("/settings")
    @login_required
    def index(**kwargs):
        return render_template("index.html", user=current_user)

    return app


app = create_app()

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host="127.0.0.1", port=port, debug=False)
