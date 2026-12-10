/** My Courses view: search, status filters, custom empty states, and course grid. */

import { api } from '../api.js';
import {
  emptyNoCompletedIllustration,
  emptyNoCoursesIllustration,
  emptyNoSearchIllustration,
} from '../illustrations.js';
import { escapeHtml, formatDurationHuman } from '../utils.js';

export async function renderMyCourses(container, ctx) {
  let courses = [];
  let statusFilter = 'all';
  let searchQuery = '';

  async function load() {
    try {
      const res = await api.listCourses();
      courses = res.courses || [];
      ctx.syncSidebarCourses(courses);
      draw();
    } catch (err) {
      container.innerHTML = `<div class="banner banner-danger">${escapeHtml(err.message)}</div>`;
    }
  }

  function draw() {
    const q = searchQuery.trim().toLowerCase();
    const filtered = courses.filter((c) => {
      const matchesStatus = statusFilter === 'all' || c.status === statusFilter;
      const matchesSearch =
        !q ||
        c.title.toLowerCase().includes(q) ||
        (c.channel_title || '').toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });

    const activeCount = courses.filter((c) => c.status === 'active').length;
    const completedCount = courses.filter((c) => c.status === 'completed').length;
    const pausedCount = courses.filter((c) => c.status === 'paused').length;

    container.innerHTML = `
      <div class="view-enter">
        <div class="page-header">
          <div>
            <h1 class="page-title">My Courses</h1>
            <p class="page-subtitle">Manage your enrolled YouTube playlists and learning schedules</p>
          </div>
          <a href="/add" data-link="/add" class="btn btn-primary">+ Add New Course</a>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:20px;">
          <div class="tabs" role="tablist">
            <button class="tab-btn ${statusFilter === 'all' ? 'active' : ''}" data-filter="all">All (${courses.length})</button>
            <button class="tab-btn ${statusFilter === 'active' ? 'active' : ''}" data-filter="active">In Progress (${activeCount})</button>
            <button class="tab-btn ${statusFilter === 'completed' ? 'active' : ''}" data-filter="completed">Completed (${completedCount})</button>
            <button class="tab-btn ${statusFilter === 'paused' ? 'active' : ''}" data-filter="paused">Paused (${pausedCount})</button>
          </div>

          <div style="min-width:240px;max-width:320px;flex:1;">
            <input
              type="search"
              id="courseSearchInput"
              class="input"
              placeholder="Search courses or channels..."
              value="${escapeHtml(searchQuery)}"
            >
          </div>
        </div>

        ${renderBody(filtered)}
      </div>
    `;

    container.querySelectorAll('[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        statusFilter = btn.dataset.filter;
        draw();
      });
    });

    const searchInput = container.querySelector('#courseSearchInput');
    searchInput?.addEventListener('input', (e) => {
      searchQuery = e.target.value;
      draw();
      const restored = container.querySelector('#courseSearchInput');
      if (restored) {
        restored.focus();
        restored.setSelectionRange(searchQuery.length, searchQuery.length);
      }
    });
  }

  function renderBody(filtered) {
    if (courses.length === 0) {
      return `
        <div class="card empty-state">
          ${emptyNoCoursesIllustration()}
          <h3>No courses added yet</h3>
          <p>Paste a YouTube playlist or long video URL to generate your first daily learning plan.</p>
          <a href="/add" data-link="/add" class="btn btn-primary btn-lg">Add Your First Course</a>
        </div>
      `;
    }

    if (filtered.length === 0 && searchQuery.trim()) {
      return `
        <div class="card empty-state">
          ${emptyNoSearchIllustration()}
          <h3>No matching courses found</h3>
          <p>Try a different keyword or clear your search filter.</p>
          <button type="button" class="btn btn-secondary" id="clearSearchBtn">Clear Search</button>
        </div>
      `;
    }

    if (filtered.length === 0 && statusFilter === 'completed') {
      return `
        <div class="card empty-state">
          ${emptyNoCompletedIllustration()}
          <h3>No completed courses yet</h3>
          <p>Finish all scheduled sessions in any course to see your completed milestones here.</p>
          <a href="/learn" data-link="/learn" class="btn btn-primary">Go to Today's Learning</a>
        </div>
      `;
    }

    if (filtered.length === 0) {
      return `
        <div class="card empty-state">
          ${emptyNoCoursesIllustration()}
          <h3>No courses in this category</h3>
          <p>Switch filter tabs or add a new YouTube course.</p>
        </div>
      `;
    }

    return `
      <div class="courses-grid">
        ${filtered
          .map((course) => {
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
                    <span>${escapeHtml(course.channel_title || 'YouTube')}</span>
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
          })
          .join('')}
      </div>
    `;
  }

  container.addEventListener('click', (e) => {
    if (e.target.id === 'clearSearchBtn') {
      searchQuery = '';
      draw();
    }
  });

  await load();
}
