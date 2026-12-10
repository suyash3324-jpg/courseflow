/** Overview Dashboard: greeting, hero/featured course, 5 stats, today's tasks, activity heatmap. */

import { api } from '../api.js';
import {
  emptyNoCoursesIllustration,
  emptyNoTasksIllustration,
  heroDeskIllustration,
} from '../illustrations.js';
import {
  escapeHtml,
  formatDurationHuman,
  formatFriendlyDate,
  formatTimestamp,
  getGreeting,
  getLocalDateStr,
  showToast,
} from '../utils.js';

export async function renderDashboard(container, ctx) {
  async function loadAndRender() {
    try {
      const data = await api.getDashboard();
      ctx.syncSidebarCourses(data.courses);
      draw(data);
    } catch (err) {
      container.innerHTML = `
        <div class="banner banner-danger">
          <div><strong>Failed to load dashboard:</strong> ${escapeHtml(err.message)}</div>
          <button class="btn btn-secondary btn-sm" id="retryDashBtn">Retry</button>
        </div>
      `;
      container.querySelector('#retryDashBtn')?.addEventListener('click', loadAndRender);
    }
  }

  function renderHeatmap(activityMap, todayStr) {
    const today = new Date(`${todayStr}T00:00:00`);
    const totalDays = 84; // 12 weeks
    const cells = [];
    for (let i = totalDays - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const iso = getLocalDateStr(d);
      const entry = activityMap[iso] || { seconds: 0, sessions: 0 };
      const mins = Math.round(entry.seconds / 60);
      let lvl = '';
      if (mins > 0 && mins < 15) lvl = 'lvl-1';
      else if (mins >= 15 && mins < 30) lvl = 'lvl-2';
      else if (mins >= 30 && mins < 50) lvl = 'lvl-3';
      else if (mins >= 50) lvl = 'lvl-4';
      cells.push({ iso, mins, sessions: entry.sessions, lvl });
    }

    const weeks = [];
    for (let w = 0; w < 12; w++) {
      weeks.push(cells.slice(w * 7, w * 7 + 7));
    }

    return `
      <div class="heatmap-grid" aria-label="12-week learning activity calendar">
        ${weeks
          .map(
            (week) => `
          <div class="heatmap-col">
            ${week
              .map(
                (c) => `
              <div
                class="heatmap-cell ${c.lvl}"
                title="${c.iso}: ${c.mins} min (${c.sessions} ${c.sessions === 1 ? 'session' : 'sessions'})"
              ></div>
            `
              )
              .join('')}
          </div>
        `
          )
          .join('')}
      </div>
    `;
  }

  function draw(data) {
    const { stats, today_tasks: todayTasks, courses, activity_by_date: activityMap = {} } = data;
    const todayLabel = formatFriendlyDate(stats.today_date || getLocalDateStr());
    const totalHours = (stats.total_learning_seconds / 3600).toFixed(1);

    const featuredCourse =
      courses.find((c) => c.status === 'active') || courses[0] || null;

    const nextTaskForFeatured = featuredCourse
      ? todayTasks.find((t) => t.course_id === featuredCourse.id && !t.is_completed) ||
        todayTasks.find((t) => t.course_id === featuredCourse.id) ||
        null
      : null;

    const apiNotice = !ctx.serverStatus.youtube_api_configured
      ? `
        <div class="banner banner-warning">
          <div>
            <strong>Demo Mode Active:</strong> <code>YOUTUBE_API_KEY</code> is not configured on the server. Add your key to <code>.env</code> for live YouTube playlists, or try Demo Courses in <a href="/add" data-link="/add" style="text-decoration:underline;font-weight:600;">Add Course</a>.
          </div>
          <a href="/add" data-link="/add" class="btn btn-secondary btn-sm">Open Add Course</a>
        </div>
      `
      : '';

    const heroOrFeatured =
      courses.length === 0
        ? `
          <section class="card hero-card">
            <div>
              <div class="hero-eyebrow">Structured YouTube Learning</div>
              <h2 class="hero-heading">Turn long YouTube courses into calm, daily progress.</h2>
              <p class="hero-copy">
                Paste any educational YouTube playlist, set how many minutes you can study each day, and follow a clean daily timeline from start to finish.
              </p>
              <div style="display:flex;gap:10px;flex-wrap:wrap;">
                <a href="/add" data-link="/add" class="btn btn-primary btn-lg">Add Your First Course</a>
                <a href="/learn" data-link="/learn" class="btn btn-secondary btn-lg">Today's Learning</a>
              </div>
            </div>
            <div>${heroDeskIllustration()}</div>
          </section>
        `
        : featuredCourse
          ? `
            <section class="card featured-course-card" aria-label="Continue Learning">
              <a href="/courses/${featuredCourse.id}" data-link="/courses/${featuredCourse.id}" class="featured-thumb-wrap">
                <img src="${escapeHtml(featuredCourse.thumbnail_url || '')}" alt="${escapeHtml(featuredCourse.title)}">
                ${featuredCourse.is_demo ? '<span class="badge badge-demo thumb-top-badge">DEMO</span>' : ''}
                <span class="thumb-overlay-badge">${escapeHtml(formatDurationHuman(featuredCourse.total_duration_seconds))}</span>
              </a>
              <div class="featured-body">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
                  <span class="badge badge-primary">Continue Learning</span>
                  <span class="mono" style="font-size:12.5px;color:var(--text-muted);">
                    Day ${featuredCourse.current_day_number || 1} of ${featuredCourse.total_days} · ${featuredCourse.daily_minutes}m/day
                  </span>
                </div>
                <h2 style="margin:0 0 10px;font-size:19px;font-weight:700;letter-spacing:-0.02em;">
                  <a href="/courses/${featuredCourse.id}" data-link="/courses/${featuredCourse.id}">${escapeHtml(featuredCourse.title)}</a>
                </h2>
                <div style="display:flex;justify-content:space-between;font-size:12.5px;color:var(--text-secondary);margin-bottom:6px;">
                  <span>${featuredCourse.completed_sessions} of ${featuredCourse.total_sessions} sessions completed</span>
                  <span class="mono" style="font-weight:600;">${featuredCourse.progress_percentage}%</span>
                </div>
                <div class="progress-track progress-track-lg">
                  <div class="progress-fill ${featuredCourse.progress_percentage >= 100 ? 'complete' : ''}" style="width:${Math.min(100, featuredCourse.progress_percentage)}%"></div>
                </div>
                ${
                  nextTaskForFeatured
                    ? `
                      <div class="featured-next-box">
                        <div style="min-width:0;flex:1;">
                          <div style="font-size:11.5px;color:var(--text-muted);font-weight:600;text-transform:uppercase;letter-spacing:0.04em;">Next Scheduled Session</div>
                          <div style="font-size:13.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                            ${escapeHtml(nextTaskForFeatured.chapter_title || nextTaskForFeatured.video_title)}
                          </div>
                        </div>
                        <span class="timestamp-pill">${formatTimestamp(nextTaskForFeatured.start_seconds)} – ${formatTimestamp(nextTaskForFeatured.end_seconds)}</span>
                      </div>
                    `
                    : '<div style="height:14px;"></div>'
                }
                <div style="display:flex;gap:10px;flex-wrap:wrap;">
                  <a href="${nextTaskForFeatured ? `/watch/${featuredCourse.id}/${nextTaskForFeatured.id}` : `/watch/${featuredCourse.id}`}" data-link="${nextTaskForFeatured ? `/watch/${featuredCourse.id}/${nextTaskForFeatured.id}` : `/watch/${featuredCourse.id}`}" class="btn btn-primary">
                    Start Learning →
                  </a>
                  <a href="/learn/${featuredCourse.id}" data-link="/learn/${featuredCourse.id}" class="btn btn-secondary">
                    Today's Plan
                  </a>
                  <a href="/courses/${featuredCourse.id}" data-link="/courses/${featuredCourse.id}" class="btn btn-ghost">
                    Schedule
                  </a>
                </div>
              </div>
            </section>
          `
          : '';

    const todayDoneCount = todayTasks.filter((t) => t.is_completed).length;

    container.innerHTML = `
      <div class="view-enter">
        <div class="page-header">
          <div>
            <h1 class="page-title">${getGreeting()}, Learner</h1>
            <p class="page-subtitle">${escapeHtml(todayLabel)} · Consistency compounds faster than intensity</p>
          </div>
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <span class="profile-pill">
              <span class="profile-avatar">CF</span>
              <span>Local Workspace</span>
            </span>
            <a href="/add" data-link="/add" class="btn btn-primary">+ Add New Course</a>
          </div>
        </div>

        ${apiNotice}
        ${heroOrFeatured}

        <!-- 5 Key Metrics -->
        <section class="stats-grid-5" aria-label="Learning statistics">
          <div class="card stat-card">
            <div class="stat-label">Total Courses</div>
            <div class="stat-value mono">${stats.total_courses}</div>
            <div class="stat-meta">Enrolled playlists</div>
          </div>
          <div class="card stat-card">
            <div class="stat-label">In Progress</div>
            <div class="stat-value mono">${stats.in_progress_courses}</div>
            <div class="stat-meta">Active schedules</div>
          </div>
          <div class="card stat-card">
            <div class="stat-label">Completed</div>
            <div class="stat-value mono">${stats.completed_courses}</div>
            <div class="stat-meta">Courses finished</div>
          </div>
          <div class="card stat-card">
            <div class="stat-label">Learning Hours</div>
            <div class="stat-value mono">${totalHours}h</div>
            <div class="stat-meta">${escapeHtml(formatDurationHuman(stats.total_learning_seconds))} total</div>
          </div>
          <div class="card stat-card">
            <div class="stat-label">Current Streak</div>
            <div class="stat-value mono">${stats.current_streak}d</div>
            <div class="stat-meta">Best: ${stats.longest_streak || 0}d</div>
          </div>
        </section>

        <!-- Today's Learning & Activity Calendar -->
        <div class="overview-split">
          <section>
            <div class="section-header">
              <div>
                <h2 class="section-title">Today's Learning</h2>
                <p class="page-subtitle" style="margin-top:2px;">
                  ${todayTasks.length ? `${todayDoneCount} of ${todayTasks.length} sessions completed` : 'All caught up for today'}
                </p>
              </div>
              <a href="/learn" data-link="/learn" class="btn btn-ghost btn-sm">Open Focus View →</a>
            </div>
            ${renderTodayTasks(todayTasks)}
          </section>

          <section>
            <div class="section-header">
              <div>
                <h2 class="section-title">Learning Activity</h2>
                <p class="page-subtitle" style="margin-top:2px;">Last 12 weeks · ${escapeHtml(formatDurationHuman(stats.weekly_learning_seconds || 0))} this week</p>
              </div>
              <a href="/analytics" data-link="/analytics" class="btn btn-ghost btn-sm">Analytics →</a>
            </div>
            <div class="card card-padded">
              ${renderHeatmap(activityMap, stats.today_date || getLocalDateStr())}
              <div style="display:flex;align-items:center;justify-content:space-between;margin-top:12px;font-size:11.5px;color:var(--text-muted);">
                <span>12 weeks ago</span>
                <div style="display:flex;align-items:center;gap:4px;">
                  <span>Less</span>
                  <span class="heatmap-cell" style="width:11px;height:11px;"></span>
                  <span class="heatmap-cell lvl-1" style="width:11px;height:11px;"></span>
                  <span class="heatmap-cell lvl-2" style="width:11px;height:11px;"></span>
                  <span class="heatmap-cell lvl-3" style="width:11px;height:11px;"></span>
                  <span class="heatmap-cell lvl-4" style="width:11px;height:11px;"></span>
                  <span>More</span>
                </div>
                <span>Today</span>
              </div>
            </div>
          </section>
        </div>

        <!-- Recent Courses Strip -->
        ${
          courses.length > 0
            ? `
              <section>
                <div class="section-header">
                  <h2 class="section-title">My Courses</h2>
                  <a href="/courses" data-link="/courses" class="btn btn-ghost btn-sm">View All (${courses.length}) →</a>
                </div>
                <div class="courses-grid">
                  ${courses.slice(0, 3).map(renderCourseCard).join('')}
                </div>
              </section>
            `
            : `
              <section class="card empty-state">
                ${emptyNoCoursesIllustration()}
                <h3>No courses added yet</h3>
                <p>Import a YouTube playlist or lecture to create your personalized daily study schedule.</p>
                <a href="/add" data-link="/add" class="btn btn-primary">Add a YouTube Course</a>
              </section>
            `
        }
      </div>
    `;

    container.querySelectorAll('[data-toggle-session]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const sessionId = Number(btn.dataset.toggleSession);
        const targetState = btn.dataset.nextState === 'true';
        btn.disabled = true;
        try {
          await api.toggleSession(sessionId, targetState);
          showToast(
            targetState ? 'Session completed — great consistency!' : 'Session marked incomplete',
            targetState ? 'success' : 'default'
          );
          await loadAndRender();
        } catch (err) {
          showToast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });
  }

  function renderTodayTasks(tasks) {
    if (!tasks.length) {
      return `
        <div class="card empty-state" style="padding:28px 20px;">
          ${emptyNoTasksIllustration()}
          <h3>No learning tasks scheduled</h3>
          <p>Add a course or resume a paused schedule to populate today's study queue.</p>
        </div>
      `;
    }

    return `
      <div class="session-list">
        ${tasks
          .slice(0, 5)
          .map((task) => {
            const done = task.is_completed;
            const range = `${formatTimestamp(task.start_seconds)} – ${formatTimestamp(task.end_seconds)}`;
            return `
              <div class="session-row ${done ? 'completed' : ''}">
                <div class="session-main">
                  <button
                    class="session-check ${done ? 'checked' : ''}"
                    data-toggle-session="${task.id}"
                    data-next-state="${!done}"
                    aria-label="${done ? 'Mark incomplete' : 'Mark completed'}"
                  >
                    ${done ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"></polyline></svg>' : ''}
                  </button>
                  <img class="session-thumb" src="${escapeHtml(task.video_thumbnail || '')}" alt="" loading="lazy">
                  <div class="session-info">
                    <div class="session-title">${escapeHtml(task.video_title)}</div>
                    ${task.chapter_title ? `<div class="session-subtitle">${escapeHtml(task.chapter_title)}</div>` : ''}
                    <div class="session-meta">
                      <span class="timestamp-pill">${range}</span>
                      <span>${escapeHtml(formatDurationHuman(task.duration_seconds))}</span>
                    </div>
                  </div>
                </div>
                <div class="session-actions">
                  <a href="/watch/${task.course_id}/${task.id}" data-link="/watch/${task.course_id}/${task.id}" class="btn btn-secondary btn-sm">
                    Watch Now
                  </a>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  function renderCourseCard(course) {
    const statusBadge =
      course.status === 'completed'
        ? '<span class="badge badge-success">Completed</span>'
        : course.status === 'paused'
          ? '<span class="badge badge-warning">Paused</span>'
          : '<span class="badge badge-primary">In Progress</span>';
    const demoBadge = course.is_demo
      ? '<span class="badge badge-demo thumb-top-badge">DEMO</span>'
      : '';

    return `
      <article class="card course-card">
        <a href="/courses/${course.id}" data-link="/courses/${course.id}" class="course-thumb-wrap">
          <img src="${escapeHtml(course.thumbnail_url || '')}" alt="${escapeHtml(course.title)}" loading="lazy">
          ${demoBadge}
          <span class="thumb-overlay-badge">${escapeHtml(formatDurationHuman(course.total_duration_seconds))}</span>
        </a>
        <div class="course-card-body">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            ${statusBadge}
            <span class="mono" style="font-size:11.75px;color:var(--text-muted);">${course.daily_minutes}m/day</span>
          </div>
          <h3 class="course-card-title">
            <a href="/courses/${course.id}" data-link="/courses/${course.id}">${escapeHtml(course.title)}</a>
          </h3>
          <div class="course-card-meta">
            <span>${course.video_count} ${course.video_count === 1 ? 'video' : 'videos'}</span>
            <span class="mono">${course.completed_days}/${course.total_days} days</span>
          </div>
          <div class="course-card-progress">
            <div class="course-card-progress-row">
              <span>Progress</span>
              <span class="mono">${course.progress_percentage}%</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill ${course.progress_percentage >= 100 ? 'complete' : ''}" style="width:${Math.min(100, course.progress_percentage)}%"></div>
            </div>
          </div>
          <div class="course-card-actions">
            <a href="/learn/${course.id}" data-link="/learn/${course.id}" class="btn btn-primary btn-sm">
              ${course.status === 'completed' ? 'Review' : 'Continue Learning'}
            </a>
            <a href="/courses/${course.id}" data-link="/courses/${course.id}" class="btn btn-secondary btn-sm">
              Details
            </a>
          </div>
        </div>
      </article>
    `;
  }

  await loadAndRender();
}
