/** Progress & Analytics view: weekly & monthly charts, streak, and course completion. */

import { api } from '../api.js';
import { emptyNoCompletedIllustration } from '../illustrations.js';
import { escapeHtml, formatDurationHuman, formatFriendlyDate, getLocalDateStr } from '../utils.js';

export async function renderAnalytics(container, ctx) {
  try {
    const data = await api.getDashboard();
    ctx.syncSidebarCourses(data.courses);
    draw(data);
  } catch (err) {
    container.innerHTML = `<div class="banner banner-danger">${escapeHtml(err.message)}</div>`;
  }

  function buildDailySeries(activityMap, todayStr, numDays) {
    const today = new Date(`${todayStr}T00:00:00`);
    const series = [];
    for (let i = numDays - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const iso = getLocalDateStr(d);
      const entry = activityMap[iso] || { seconds: 0, sessions: 0 };
      const shortDay = d.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 2);
      series.push({
        iso,
        label: numDays <= 7 ? shortDay : String(d.getDate()),
        minutes: Math.round(entry.seconds / 60),
        sessions: entry.sessions,
      });
    }
    return series;
  }

  function renderBarChart(series, showEveryLabel = 1) {
    const maxMin = Math.max(30, ...series.map((s) => s.minutes));
    return `
      <div class="bar-chart">
        ${series
          .map((item, idx) => {
            const pct = Math.round((item.minutes / maxMin) * 100);
            const showLabel = idx % showEveryLabel === 0;
            return `
              <div class="bar-col" title="${item.iso}: ${item.minutes} min (${item.sessions} sessions)">
                <div class="bar-track">
                  <div class="bar-fill" style="height:${item.minutes > 0 ? Math.max(6, pct) : 0}%"></div>
                </div>
                <span class="bar-label">${showLabel ? escapeHtml(item.label) : ''}</span>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  function draw(data) {
    const { stats, courses, activity_by_date: activityMap = {} } = data;
    const todayStr = stats.today_date || getLocalDateStr();
    const totalHours = (stats.total_learning_seconds / 3600).toFixed(1);

    const weeklySeries = buildDailySeries(activityMap, todayStr, 7);
    const monthlySeries = buildDailySeries(activityMap, todayStr, 30);

    container.innerHTML = `
      <div class="view-enter">
        <div class="page-header">
          <div>
            <h1 class="page-title">Progress &amp; Analytics</h1>
            <p class="page-subtitle">Accurate study time, consistency streaks, and course completion metrics</p>
          </div>
          <a href="/learn" data-link="/learn" class="btn btn-primary">Go to Today's Learning</a>
        </div>

        <section class="stats-grid-4">
          <div class="card stat-card">
            <div class="stat-label">Total Learning Hours</div>
            <div class="stat-value mono">${totalHours}h</div>
            <div class="stat-meta">${escapeHtml(formatDurationHuman(stats.total_learning_seconds))} total · ${stats.total_completed_sessions || 0} sessions</div>
          </div>
          <div class="card stat-card">
            <div class="stat-label">Overall Completion</div>
            <div class="stat-value mono">${stats.overall_progress_percentage}%</div>
            <div style="margin-top:8px;" class="progress-track">
              <div class="progress-fill ${stats.overall_progress_percentage >= 100 ? 'complete' : ''}" style="width:${Math.min(100, stats.overall_progress_percentage)}%"></div>
            </div>
          </div>
          <div class="card stat-card">
            <div class="stat-label">Current Streak</div>
            <div class="stat-value mono">${stats.current_streak} ${stats.current_streak === 1 ? 'day' : 'days'}</div>
            <div class="stat-meta">Longest: ${stats.longest_streak || 0} days</div>
          </div>
          <div class="card stat-card">
            <div class="stat-label">Completed Courses</div>
            <div class="stat-value mono">${stats.completed_courses}</div>
            <div class="stat-meta">Out of ${stats.total_courses} enrolled</div>
          </div>
        </section>

        <div class="overview-split">
          <section class="card card-padded">
            <div class="section-header">
              <div>
                <h2 class="section-title">Weekly Learning Activity</h2>
                <p class="page-subtitle" style="margin-top:2px;">Last 7 days · ${escapeHtml(formatDurationHuman(stats.weekly_learning_seconds || 0))} studied</p>
              </div>
            </div>
            ${renderBarChart(weeklySeries, 1)}
          </section>

          <section class="card card-padded">
            <div class="section-header">
              <div>
                <h2 class="section-title">Monthly Learning Activity</h2>
                <p class="page-subtitle" style="margin-top:2px;">Last 30 days · ${escapeHtml(formatDurationHuman(stats.monthly_learning_seconds || 0))} studied</p>
              </div>
            </div>
            ${renderBarChart(monthlySeries, 5)}
          </section>
        </div>

        <section class="card card-padded">
          <div class="section-header">
            <div>
              <h2 class="section-title">Course Completion Breakdown</h2>
              <p class="page-subtitle" style="margin-top:2px;">
                ${stats.last_learning_date ? `Last study session recorded ${formatFriendlyDate(stats.last_learning_date)}` : 'Complete a learning session to start tracking progress'}
              </p>
            </div>
          </div>

          ${
            courses.length
              ? `
                <div style="display:flex;flex-direction:column;gap:14px;">
                  ${courses
                    .map(
                      (c) => `
                    <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:10px 0;border-bottom:1px solid var(--border-color);">
                      <img src="${escapeHtml(c.thumbnail_url || '')}" alt="" style="width:72px;aspect-ratio:16/9;object-fit:cover;border-radius:6px;border:1px solid var(--border-color);flex-shrink:0;">
                      <div style="flex:1;min-width:200px;">
                        <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:6px;">
                          <a href="/courses/${c.id}" data-link="/courses/${c.id}" style="font-weight:600;font-size:14px;">${escapeHtml(c.title)}</a>
                          <span class="mono" style="font-size:13px;font-weight:600;">${c.progress_percentage}%</span>
                        </div>
                        <div class="progress-track">
                          <div class="progress-fill ${c.progress_percentage >= 100 ? 'complete' : ''}" style="width:${Math.min(100, c.progress_percentage)}%"></div>
                        </div>
                        <div style="margin-top:5px;font-size:12px;color:var(--text-muted);display:flex;justify-content:space-between;">
                          <span>${c.completed_sessions}/${c.total_sessions} sessions · ${c.completed_days}/${c.total_days} days</span>
                          <span>${escapeHtml(formatDurationHuman(c.completed_duration_seconds))} / ${escapeHtml(formatDurationHuman(c.total_duration_seconds))}</span>
                        </div>
                      </div>
                    </div>
                  `
                    )
                    .join('')}
                </div>
              `
              : `
                <div class="empty-state" style="padding:28px 16px;">
                  ${emptyNoCompletedIllustration()}
                  <h3>No analytics data yet</h3>
                  <p>Enroll in a course and complete your first session to see detailed progress charts.</p>
                </div>
              `
          }
        </section>
      </div>
    `;
  }
}
