# CourseFlow — YouTube Course Planner & Smart Learning Tracker

CourseFlow helps learners complete long YouTube courses and playlists by breaking them into manageable daily study sessions based on how much time they can dedicate each day.

## Features

- **YouTube Data API v3 Integration**: Fetches real playlist and video titles, thumbnails, durations, and video chapters (parsed from descriptions when present). Handles invalid URLs, private/empty playlists, deleted/unavailable videos, quota limits, and network errors.
- **Smart Scheduling Engine**:
  - Preserves original video order.
  - Uses genuine YouTube chapters when available, or clean timestamp-based segmentation when chapters are absent (never invents chapter titles).
  - Keeps daily study load within your chosen daily budget (15, 20, 30, 45, 60 min, or custom).
  - Supports inline schedule editing before and after saving.
  - Preserves completed sessions when regenerating remaining schedules.
- **Daily Learning Interface**: Direct `Watch on YouTube` links anchored to the exact scheduled starting timestamp (`&t=...s`), manual completion controls, daily completion progress, and unfinished-task rollover to the next day.
- **Progress & Streak Tracking**: Persists courses, videos, sessions, total study time, and consecutive learning streaks in SQLite.
- **Clearly Labelled Demo Mode**: When `YOUTUBE_API_KEY` is not configured, CourseFlow provides clearly marked `[DEMO]` courses so you can test the complete workflow without pretending live YouTube data was retrieved.
- **Private student accounts**: Registration, secure login, account preferences, and account-scoped courses, schedules, progress, and analytics.
- **Account security**: Hashed passwords, CSRF checks, HTTP-only/SameSite session cookies, login rate limiting, and single-use password recovery links.

## Accounts and Existing Data

The first visit redirects to account creation or login. Registration requires a valid email address and a password of at least 12 characters with uppercase and lowercase letters, a number, and a symbol. Each newly created course is assigned to the signed-in account; course, session, dashboard, and analytics APIs enforce ownership on the server.

Database tables are created and migrated automatically at startup. Existing courses tagged with the old `local` owner are retained with a null owner, along with their videos, schedules, and progress. They are intentionally not assigned to the first account or exposed in any student's dashboard. This avoids transferring legacy data to an arbitrary person.

## Password Recovery and Production

Forgot-password requests always return the same response regardless of whether an email is registered. CourseFlow does not claim to send mail unless SMTP is configured. To enable recovery email, set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, and `SMTP_FROM` in `.env`; `SMTP_USE_TLS` defaults to `true`. Also set `PASSWORD_RESET_BASE_URL` to the canonical public `/reset-password` URL prefix (CourseFlow appends the token); this avoids building recovery links from an untrusted request host.

Before deploying, set `SECRET_KEY` to a long, random secret, serve the app only over HTTPS, and set `COOKIE_SECURE=true` so session and remember-me cookies use the Secure flag. Keep `.env` private.

## Setup

1. Install dependencies (Python 3.10+ recommended):

```bash
pip install -r requirements.txt
```

2. Configure environment variables:

```bash
cp .env.example .env
```

Edit `.env`, replace `SECRET_KEY` with a long random value, and set `YOUTUBE_API_KEY` to your Google Cloud YouTube Data API v3 key if live imports are needed.

3. Run the application:

```bash
python app.py
```

Open `http://127.0.0.1:5000` in your browser.

## Running Tests

```bash
python -m unittest discover -s tests -v
```

## Deploying

CourseFlow is a Python Flask server, so it needs a host that runs Python (Netlify serves static sites and JavaScript/TypeScript functions and cannot run Flask). The repository is ready for [Render](https://render.com):

1. In Render, choose **New > Blueprint** and select this repository. `render.yaml` sets the build and start commands (`gunicorn app:app`), generates `SECRET_KEY`, and turns on `COOKIE_SECURE`.
2. Enter your `YOUTUBE_API_KEY` when prompted (optional; demo mode works without it).
3. Optional: set the SMTP variables and `PASSWORD_RESET_BASE_URL` for password recovery email.

Other Python hosts (Railway, Heroku, Fly.io) can use the included `Procfile`.

Note: the default SQLite database lives on the server's disk. On Render's free plan that disk is wiped on every deploy or restart. To keep data, attach a persistent disk and point `DATABASE_URL` at it (for example `sqlite:////var/data/courseflow.db`).

The Netlify site serves only the small landing page in `netlify-site/`. Once the Flask app is live, uncomment the redirect in `netlify.toml` and set your app URL so the Netlify address forwards visitors to it.
