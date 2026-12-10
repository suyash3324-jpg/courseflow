/** Course Details & Expandable Day-Wise Schedule Explorer. */

import { api } from '../api.js';
import {
  escapeHtml,
  formatDurationHuman,
  formatFriendlyDate,
  formatTimestamp,
  openModal,
  parseTimestampInput,
  showToast,
} from '../utils.js';

const PRESET_MINUTES = [15, 20, 30, 45, 60];

export async function renderCourseDetails(container, ctx, courseId) {
  let courseData = null;
  let dayFilter = 'all';
  let newDailyMinutes = 30;
  let busy = false;
  const expandedDays = new Set();
  let initializedExpand = false;

  async function load(refreshSidebar = true) {
    try {
      courseData = await api.getCourse(courseId);
      newDailyMinutes = courseData.daily_minutes;
      if (!initializedExpand && courseData.progress.current_day_number) {
        expandedDays.add(courseData.progress.current_day_number);
        initializedExpand = true;
      }
      if (refreshSidebar) {
        const listRes = await api.listCourses();
        ctx.syncSidebarCourses(listRes.courses || []);
      }
      draw();
    } catch (err) {
      container.innerHTML = `
        <div class="banner banner-danger">
          <div>${escapeHtml(err.message)}</div>
          <a href="/courses" data-link="/courses" class="btn btn-secondary btn-sm">Back to My Courses</a>
        </div>
      `;
    }
  }

  function openEditSessionModal(sess) {
    const video = courseData.videos.find((v) => v.id === sess.video_id);
    const maxSec = video ? video.duration_seconds : 999999;

    openModal({
      title: 'Edit Scheduled Task',
      html: `
        <form id="editDetailsSessionForm">
          <div class="form-group">
            <label class="form-label">Video Title</label>
            <input class="input" name="video_title" value="${escapeHtml(sess.video_title)}" required>
          </div>
          <div class="form-group">
            <label class="form-label">Chapter / Section Title (optional)</label>
            <input class="input" name="chapter_title" value="${escapeHtml(sess.chapter_title || '')}">
          </div>
          <div class="form-grid-2">
            <div class="form-group">
              <label class="form-label">Day Number</label>
              <input class="input mono" type="number" min="1" name="day_number" value="${sess.day_number}" required>
            </div>
            <div class="form-group">
              <label class="form-label">Max Video Length</label>
              <input class="input mono" value="${formatTimestamp(maxSec)}" disabled>
            </div>
          </div>
          <div class="form-grid-2">
            <div class="form-group">
              <label class="form-label">Start (MM:SS)</label>
              <input class="input mono" name="start_ts" value="${formatTimestamp(sess.start_seconds)}" required>
            </div>
            <div class="form-group">
              <label class="form-label">End (MM:SS)</label>
              <input class="input mono" name="end_ts" value="${formatTimestamp(sess.end_seconds)}" required>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Notes</label>
            <textarea class="textarea" rows="2" name="notes">${escapeHtml(sess.notes || '')}</textarea>
          </div>
          <div class="modal-actions">
            <button type="button" class="btn btn-secondary" id="cancelDetailsEdit">Cancel</button>
            <button type="submit" class="btn btn-primary">Save Task</button>
          </div>
        </form>
      `,
      onMount: (body, close) => {
        body.querySelector('#cancelDetailsEdit').addEventListener('click', close);
        body.querySelector('#editDetailsSessionForm').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const startSec = parseTimestampInput(fd.get('start_ts'));
          const endSec = parseTimestampInput(fd.get('end_ts'));
          const dayNum = parseInt(fd.get('day_number'), 10);

          if (startSec === null || endSec === null || endSec <= startSec || endSec > maxSec) {
            showToast(`Enter valid timestamps within 00:00 – ${formatTimestamp(maxSec)}.`, 'error');
            return;
          }
          try {
            await api.editSession(sess.id, {
              video_title: fd.get('video_title'),
              chapter_title: fd.get('chapter_title'),
              start_seconds: startSec,
              end_seconds: endSec,
              day_number: dayNum,
              notes: fd.get('notes'),
            });
            close();
            showToast('Task updated', 'success');
            await load();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      },
    });
  }

  function openResetConfirmModal() {
    openModal({
      title: 'Reset Course Progress?',
      html: `
        <p style="margin-top:0;color:var(--text-secondary);font-size:14px;">
          This will clear all completed sessions for <strong>${escapeHtml(courseData.title)}</strong>. This action cannot be undone.
        </p>
        <label style="display:flex;align-items:center;gap:8px;font-size:13.5px;margin:14px 0;">
          <input type="checkbox" id="resetRegenCheck">
          <span>Also regenerate a fresh schedule at ${courseData.daily_minutes} min/day</span>
        </label>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" id="cancelResetBtn">Cancel</button>
          <button type="button" class="btn btn-danger-soft" id="confirmResetBtn">Reset Progress</button>
        </div>
      `,
      onMount: (body, close) => {
        body.querySelector('#cancelResetBtn').addEventListener('click', close);
        body.querySelector('#confirmResetBtn').addEventListener('click', async () => {
          const regen = body.querySelector('#resetRegenCheck').checked;
          try {
            await api.resetCourse(courseData.id, regen);
            close();
            showToast('Course progress reset', 'success');
            await load();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      },
    });
  }

  function openDeleteConfirmModal() {
    openModal({
      title: 'Delete Course?',
      html: `
        <p style="margin-top:0;color:var(--text-secondary);font-size:14px;">
          Remove <strong>${escapeHtml(courseData.title)}</strong> and all its scheduled sessions permanently?
        </p>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" id="cancelDeleteBtn">Cancel</button>
          <button type="button" class="btn btn-danger-soft" id="confirmDeleteBtn">Delete Course</button>
        </div>
      `,
      onMount: (body, close) => {
        body.querySelector('#cancelDeleteBtn').addEventListener('click', close);
        body.querySelector('#confirmDeleteBtn').addEventListener('click', async () => {
          try {
            await api.deleteCourse(courseData.id);
            close();
            showToast('Course deleted');
            ctx.navigate('/courses');
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      },
    });
  }

  function draw() {
    const p = courseData.progress;
    const allDays = p.days || [];
    const filteredDays =
      dayFilter === 'all' ? allDays : allDays.filter((d) => d.status === dayFilter);

    const statusBadge =
      courseData.status === 'completed'
        ? '<span class="badge badge-success">Completed</span>'
        : courseData.status === 'paused'
          ? '<span class="badge badge-warning">Paused</span>'
          : '<span class="badge badge-primary">In Progress</span>';

    const estCompletion =
      courseData.status === 'paused'
        ? 'Paused'
        : p.estimated_completion_date
          ? formatFriendlyDate(p.estimated_completion_date)
          : '—';

    container.innerHTML = `
      <div class="view-enter">
        <div style="margin-bottom:14px;">
          <a href="/courses" data-link="/courses" class="btn btn-ghost btn-sm" style="padding-left:0;">← Back to My Courses</a>
        </div>

        <!-- Course Hero -->
        <section class="card card-padded" style="margin-bottom:20px;">
          <div class="details-hero">
            <img class="details-hero-thumb" src="${escapeHtml(courseData.thumbnail_url || '')}" alt="${escapeHtml(courseData.title)}">
            <div class="details-hero-info">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                ${statusBadge}
                ${courseData.is_demo ? '<span class="badge badge-demo">DEMO COURSE</span>' : ''}
                <span class="badge">${courseData.video_count} ${courseData.video_count === 1 ? 'video' : 'videos'}</span>
              </div>
              <h1 style="margin:0 0 6px;font-size:22px;font-weight:700;letter-spacing:-0.025em;">${escapeHtml(courseData.title)}</h1>
              <p style="margin:0 0 14px;font-size:13.5px;color:var(--text-muted);">
                ${courseData.channel_title ? `${escapeHtml(courseData.channel_title)} · ` : ''}
                Total duration: <strong class="mono">${escapeHtml(formatDurationHuman(courseData.total_duration_seconds))}</strong>
                · Daily target: <strong class="mono">${courseData.daily_minutes} min/day</strong>
              </p>

              <div style="margin-bottom:16px;">
                <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:6px;">
                  <span style="color:var(--text-secondary);">
                    <strong class="mono">${p.completed_sessions} / ${p.total_sessions}</strong> sessions
                    · <strong class="mono">${p.completed_days} / ${p.total_days}</strong> days completed
                  </span>
                  <span class="mono" style="font-weight:700;">${p.progress_percentage}%</span>
                </div>
                <div class="progress-track progress-track-lg">
                  <div class="progress-fill ${p.progress_percentage >= 100 ? 'complete' : ''}" style="width:${Math.min(100, p.progress_percentage)}%"></div>
                </div>
              </div>

              <div style="display:flex;flex-wrap:wrap;gap:8px;">
                <a href="/watch/${courseData.id}" data-link="/watch/${courseData.id}" class="btn btn-primary">
                  ${courseData.status === 'completed' ? 'Review in Player' : `Start Learning (Day ${p.current_day_number})`}
                </a>
                <a href="/learn/${courseData.id}" data-link="/learn/${courseData.id}" class="btn btn-secondary">
                  Daily Timeline
                </a>
                <a href="${escapeHtml(courseData.source_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost">
                  YouTube Source ↗
                </a>
                ${courseData.status === 'paused'
                  ? `<button type="button" class="btn btn-secondary" id="resumeCourseBtn">Resume</button>`
                  : courseData.status === 'active'
                    ? `<button type="button" class="btn btn-secondary" id="pauseCourseBtn">Pause</button>`
                    : ''}
                <button type="button" class="btn btn-secondary" id="resetCourseBtn">Reset Progress</button>
                <button type="button" class="btn btn-danger-soft" id="deleteCourseBtn">Delete</button>
              </div>
            </div>
          </div>
        </section>

        <!-- Key Metrics -->
        <section class="stats-grid-4">
          <div class="card stat-card">
            <div class="stat-label">Completed Sessions</div>
            <div class="stat-value mono">${p.completed_sessions}/${p.total_sessions}</div>
            <div class="stat-meta">${p.progress_percentage}% overall</div>
          </div>
          <div class="card stat-card">
            <div class="stat-label">Daily Study Target</div>
            <div class="stat-value mono">${courseData.daily_minutes}m</div>
            <div class="stat-meta">${p.total_days} total days</div>
          </div>
          <div class="card stat-card">
            <div class="stat-label">Time Completed</div>
            <div class="stat-value mono">${escapeHtml(formatDurationHuman(p.completed_duration_seconds))}</div>
            <div class="stat-meta">${escapeHtml(formatDurationHuman(p.remaining_duration_seconds))} remaining</div>
          </div>
          <div class="card stat-card">
            <div class="stat-label">Est. Completion</div>
            <div class="stat-value" style="font-size:17px;padding-top:4px;">${escapeHtml(estCompletion)}</div>
            <div class="stat-meta">At current pace</div>
          </div>
        </section>

        <!-- Smart Schedule Controls -->
        <section class="card card-padded" style="margin-bottom:24px;">
          <div class="section-header" style="margin-bottom:10px;">
            <div>
              <h2 class="section-title">Adjust Daily Pace</h2>
              <p class="page-subtitle" style="margin-top:2px;">Regenerate remaining uncompleted sessions while preserving everything you've already completed.</p>
            </div>
          </div>
          <form id="regenerateForm" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <div class="tabs">
              ${PRESET_MINUTES.map(
                (m) => `
                <button type="button" class="tab-btn ${newDailyMinutes === m ? 'active' : ''}" data-regen-preset="${m}">${m}m</button>
              `
              ).join('')}
            </div>
            <input
              type="number"
              min="5"
              max="480"
              id="regenMinutesInput"
              class="input mono"
              style="width:100px;"
              value="${newDailyMinutes}"
            >
            <button type="submit" class="btn btn-primary" ${busy ? 'disabled' : ''}>
              ${busy ? 'Regenerating...' : 'Regenerate Remaining Schedule'}
            </button>
          </form>
        </section>

        <!-- Expandable Day-Wise Schedule -->
        <section>
          <div class="section-header">
            <h2 class="section-title">Day-Wise Learning Schedule</h2>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-ghost btn-sm" id="expandAllDaysBtn">Expand All</button>
              <button type="button" class="btn btn-ghost btn-sm" id="collapseAllDaysBtn">Collapse All</button>
              <div class="tabs" role="tablist">
                ${[
                  ['all', `All (${allDays.length})`],
                  ['completed', `Completed (${allDays.filter((d) => d.status === 'completed').length})`],
                  ['current', `Current (${allDays.filter((d) => d.status === 'current').length})`],
                  ['upcoming', `Upcoming (${allDays.filter((d) => d.status === 'upcoming').length})`],
                ]
                  .map(
                    ([key, label]) => `
                  <button type="button" class="tab-btn ${dayFilter === key ? 'active' : ''}" data-day-filter="${key}">${label}</button>
                `
                  )
                  .join('')}
              </div>
            </div>
          </div>

          ${filteredDays.length ? filteredDays.map(renderDayAccordion).join('') : `
            <div class="card card-padded" style="color:var(--text-muted);font-size:14px;">
              No days match this filter.
            </div>
          `}
        </section>
      </div>
    `;

    container.querySelector('#pauseCourseBtn')?.addEventListener('click', async () => {
      await api.pauseCourse(courseData.id);
      showToast('Course paused');
      await load();
    });

    container.querySelector('#resumeCourseBtn')?.addEventListener('click', async () => {
      await api.resumeCourse(courseData.id);
      showToast('Course resumed', 'success');
      await load();
    });

    container.querySelector('#resetCourseBtn')?.addEventListener('click', openResetConfirmModal);
    container.querySelector('#deleteCourseBtn')?.addEventListener('click', openDeleteConfirmModal);

    container.querySelectorAll('[data-regen-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        newDailyMinutes = Number(btn.dataset.regenPreset);
        container.querySelector('#regenMinutesInput').value = newDailyMinutes;
        container.querySelectorAll('[data-regen-preset]').forEach((b) => {
          b.classList.toggle('active', Number(b.dataset.regenPreset) === newDailyMinutes);
        });
      });
    });

    container.querySelector('#regenMinutesInput')?.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      if (!Number.isNaN(val)) newDailyMinutes = val;
    });

    container.querySelector('#regenerateForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = parseInt(container.querySelector('#regenMinutesInput').value, 10);
      if (Number.isNaN(val) || val < 5 || val > 480) {
        showToast('Enter a daily study time between 5 and 480 minutes.', 'error');
        return;
      }
      busy = true;
      draw();
      try {
        await api.regenerateSchedule(courseData.id, val);
        showToast('Remaining schedule regenerated (completed sessions preserved)', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        busy = false;
        await load();
      }
    });

    container.querySelector('#expandAllDaysBtn')?.addEventListener('click', () => {
      filteredDays.forEach((d) => expandedDays.add(d.day_number));
      draw();
    });

    container.querySelector('#collapseAllDaysBtn')?.addEventListener('click', () => {
      expandedDays.clear();
      draw();
    });

    container.querySelectorAll('[data-toggle-day]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dnum = Number(btn.dataset.toggleDay);
        if (expandedDays.has(dnum)) expandedDays.delete(dnum);
        else expandedDays.add(dnum);
        draw();
      });
    });

    container.querySelectorAll('[data-day-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        dayFilter = btn.dataset.dayFilter;
        draw();
      });
    });

    container.querySelectorAll('[data-toggle-session]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const sid = Number(btn.dataset.toggleSession);
        const nextState = btn.dataset.nextState === 'true';
        btn.disabled = true;
        try {
          await api.toggleSession(sid, nextState);
          showToast(nextState ? 'Session completed' : 'Session unmarked', nextState ? 'success' : 'default');
          await load();
        } catch (err) {
          showToast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });

    container.querySelectorAll('[data-edit-session]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = Number(btn.dataset.editSession);
        for (const d of allDays) {
          const hit = d.sessions.find((s) => s.id === sid);
          if (hit) {
            openEditSessionModal(hit);
            break;
          }
        }
      });
    });

    container.querySelectorAll('[data-rollover-day]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const dayNum = Number(btn.dataset.rolloverDay);
        try {
          await api.rolloverCourseDay(courseData.id, dayNum);
          showToast(`Unfinished tasks from Day ${dayNum} moved to next day`, 'success');
          await load();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  function renderDayAccordion(day) {
    const isOpen = expandedDays.has(day.day_number);
    const statusBadge =
      day.status === 'completed'
        ? '<span class="badge badge-success">Completed</span>'
        : day.status === 'current'
          ? '<span class="badge badge-primary">Current Day</span>'
          : '<span class="badge">Upcoming</span>';
    const hasUnfinished = day.sessions.some((s) => !s.is_completed);

    return `
      <div class="card day-card">
        <button type="button" class="day-card-header" data-toggle-day="${day.day_number}" aria-expanded="${isOpen}">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <span class="mono" style="font-size:12px;color:var(--text-muted);">${isOpen ? '▾' : '▸'}</span>
            <strong>Day ${day.day_number}</strong>
            ${statusBadge}
            ${day.estimated_date ? `<span style="font-size:12.5px;color:var(--text-muted);">${escapeHtml(formatFriendlyDate(day.estimated_date))}</span>` : ''}
          </div>
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <span class="mono" style="font-size:12.5px;color:var(--text-muted);">
              ${day.completed_count}/${day.session_count} done · ${escapeHtml(formatDurationHuman(day.total_seconds))}
            </span>
          </div>
        </button>
        <div class="day-card-body" ${isOpen ? '' : 'hidden'}>
          ${day.status === 'current' && hasUnfinished ? `
            <div style="display:flex;justify-content:flex-end;margin-bottom:4px;">
              <button type="button" class="btn btn-secondary btn-sm" data-rollover-day="${day.day_number}">
                Move Unfinished → Next Day
              </button>
            </div>
          ` : ''}
          ${day.sessions
            .map((sess) => {
              const done = sess.is_completed;
              const range = `${formatTimestamp(sess.start_seconds)} – ${formatTimestamp(sess.end_seconds)}`;
              return `
                <div class="session-row ${done ? 'completed' : ''}" style="padding:10px 12px;">
                  <div class="session-main">
                    <button
                      class="session-check ${done ? 'checked' : ''}"
                      data-toggle-session="${sess.id}"
                      data-next-state="${!done}"
                      aria-label="${done ? 'Mark incomplete' : 'Mark as completed'}"
                    >
                      ${done ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"></polyline></svg>' : ''}
                    </button>
                    <img class="session-thumb" src="${escapeHtml(sess.video_thumbnail || '')}" alt="" loading="lazy">
                    <div class="session-info">
                      <div class="session-title">${escapeHtml(sess.video_title)}</div>
                      ${sess.chapter_title ? `<div class="session-subtitle">Chapter: ${escapeHtml(sess.chapter_title)}</div>` : ''}
                      <div class="session-meta">
                        <span class="timestamp-pill">${range}</span>
                        <span>${escapeHtml(formatDurationHuman(sess.duration_seconds))}</span>
                        ${sess.notes ? `<span>· ${escapeHtml(sess.notes)}</span>` : ''}
                      </div>
                    </div>
                  </div>
                  <div class="session-actions">
                    <button type="button" class="btn btn-ghost btn-sm" data-edit-session="${sess.id}">Edit</button>
                    <a href="/watch/${courseData.id}/${sess.id}" data-link="/watch/${courseData.id}/${sess.id}" class="btn btn-secondary btn-sm">
                      Watch Lesson
                    </a>
                    <button
                      type="button"
                      class="btn ${done ? 'btn-success-soft' : 'btn-primary'} btn-sm"
                      data-toggle-session="${sess.id}"
                      data-next-state="${!done}"
                    >
                      ${done ? 'Completed' : 'Mark Done'}
                    </button>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `;
  }

  await load(true);
}
