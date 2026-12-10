/** Focused Daily Learning Interface with vertical timeline, thumbnails, and timestamped links. */

import { api } from '../api.js';
import { emptyNoCoursesIllustration } from '../illustrations.js';
import {
  escapeHtml,
  formatDurationHuman,
  formatFriendlyDate,
  formatTimestamp,
  getLocalDateStr,
  openModal,
  parseTimestampInput,
  showToast,
} from '../utils.js';

export async function renderDailyLearning(container, ctx, initialCourseId = null) {
  let courses = [];
  let selectedCourseId = initialCourseId ? Number(initialCourseId) : null;
  let courseData = null;
  let selectedDayNumber = null;

  async function init() {
    try {
      const listRes = await api.listCourses();
      courses = listRes.courses || [];
      ctx.syncSidebarCourses(courses);

      if (!courses.length) {
        drawEmpty();
        return;
      }

      if (!selectedCourseId || !courses.some((c) => c.id === selectedCourseId)) {
        const firstActive = courses.find((c) => c.status === 'active') || courses[0];
        selectedCourseId = firstActive.id;
      }

      await loadCourse(selectedCourseId, true);
    } catch (err) {
      container.innerHTML = `<div class="banner banner-danger">${escapeHtml(err.message)}</div>`;
    }
  }

  async function loadCourse(courseId, resetToCurrentDay = false) {
    selectedCourseId = courseId;
    courseData = await api.getCourse(courseId);
    const days = courseData.progress.days || [];
    if (resetToCurrentDay || selectedDayNumber === null || !days.some((d) => d.day_number === selectedDayNumber)) {
      selectedDayNumber = courseData.progress.current_day_number || (days[0] ? days[0].day_number : 1);
    }
    draw();
  }

  function drawEmpty() {
    container.innerHTML = `
      <div class="view-enter">
        <div class="page-header">
          <div>
            <h1 class="page-title">Today's Learning</h1>
            <p class="page-subtitle">${escapeHtml(formatFriendlyDate(getLocalDateStr()))}</p>
          </div>
        </div>
        <div class="card empty-state">
          ${emptyNoCoursesIllustration()}
          <h3>No courses scheduled yet</h3>
          <p>Add a YouTube playlist or lecture to generate your focused daily learning timeline.</p>
          <a href="/add" data-link="/add" class="btn btn-primary btn-lg">Add a YouTube Course</a>
        </div>
      </div>
    `;
  }

  function openEditSessionModal(sess) {
    const video = courseData.videos.find((v) => v.id === sess.video_id);
    const maxSec = video ? video.duration_seconds : 999999;

    openModal({
      title: 'Edit Learning Session',
      html: `
        <form id="editDailySessionForm">
          <div class="form-group">
            <label class="form-label">Video Title</label>
            <input class="input" name="video_title" value="${escapeHtml(sess.video_title)}" required>
          </div>
          <div class="form-group">
            <label class="form-label">Chapter / Section Label (optional)</label>
            <input class="input" name="chapter_title" value="${escapeHtml(sess.chapter_title || '')}">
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
            <label class="form-label">Day Number</label>
            <input class="input mono" type="number" min="1" name="day_number" value="${sess.day_number}" required>
          </div>
          <div class="form-group">
            <label class="form-label">Study Notes (optional)</label>
            <textarea class="textarea" rows="2" name="notes" placeholder="Key takeaways or reminders...">${escapeHtml(sess.notes || '')}</textarea>
          </div>
          <div class="modal-actions">
            <button type="button" class="btn btn-secondary" id="cancelDailyEdit">Cancel</button>
            <button type="submit" class="btn btn-primary">Save Changes</button>
          </div>
        </form>
      `,
      onMount: (body, close) => {
        body.querySelector('#cancelDailyEdit').addEventListener('click', close);
        body.querySelector('#editDailySessionForm').addEventListener('submit', async (e) => {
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
            showToast('Learning session updated', 'success');
            await loadCourse(selectedCourseId, false);
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      },
    });
  }

  function draw() {
    const progress = courseData.progress;
    const days = progress.days || [];
    const currentDayObj =
      days.find((d) => d.day_number === selectedDayNumber) || days[0] || null;
    const todayDateLabel = formatFriendlyDate(getLocalDateStr());
    const currentIdx = currentDayObj ? days.findIndex((d) => d.day_number === currentDayObj.day_number) : -1;
    const hasPrev = currentIdx > 0;
    const hasNext = currentIdx >= 0 && currentIdx < days.length - 1;

    const dayPct =
      currentDayObj && currentDayObj.total_seconds > 0
        ? Math.round((currentDayObj.completed_seconds / currentDayObj.total_seconds) * 100)
        : 0;
    const hasUnfinished = currentDayObj && currentDayObj.sessions.some((s) => !s.is_completed);
    const firstIncompleteId = currentDayObj?.sessions.find((s) => !s.is_completed)?.id || null;

    container.innerHTML = `
      <div class="view-enter">
        <div class="page-header">
          <div>
            <h1 class="page-title">Today's Learning</h1>
            <p class="page-subtitle">${escapeHtml(todayDateLabel)} · Small daily sessions build lasting mastery</p>
          </div>
          <a href="/courses/${courseData.id}" data-link="/courses/${courseData.id}" class="btn btn-secondary">
            Full Course Schedule
          </a>
        </div>

        ${courses.length > 1 ? `
          <div class="card card-padded" style="padding:12px 16px;margin-bottom:18px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
            <span style="font-size:13px;font-weight:600;color:var(--text-secondary);">Active Course</span>
            <select id="courseSwitchSelect" class="select" style="max-width:460px;">
              ${courses
                .map(
                  (c) => `
                <option value="${c.id}" ${c.id === courseData.id ? 'selected' : ''}>
                  ${escapeHtml(c.title)} (${c.progress_percentage}% · ${c.status})
                </option>
              `
                )
                .join('')}
            </select>
          </div>
        ` : ''}

        ${courseData.status === 'paused' ? `
          <div class="banner banner-warning">
            <div><strong>This course is paused.</strong> Resume it to keep it in your active daily learning queue.</div>
            <button type="button" class="btn btn-primary btn-sm" id="resumeInLearnBtn">Resume Course</button>
          </div>
        ` : ''}

        ${currentDayObj ? `
          <section class="card card-padded" style="margin-bottom:24px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-bottom:16px;">
              <div>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
                  <span class="badge ${currentDayObj.is_completed ? 'badge-success' : currentDayObj.day_number === progress.current_day_number ? 'badge-primary' : ''}">
                    ${currentDayObj.is_completed ? 'Day Completed' : currentDayObj.day_number === progress.current_day_number ? 'Current Day' : 'Scheduled Day'}
                  </span>
                  ${courseData.is_demo ? '<span class="badge badge-demo">DEMO</span>' : ''}
                  <span class="mono" style="font-size:12px;color:var(--text-muted);">
                    Total scheduled: ${escapeHtml(formatDurationHuman(currentDayObj.total_seconds))}
                  </span>
                </div>
                <h2 style="margin:0;font-size:21px;font-weight:700;letter-spacing:-0.02em;">
                  Day ${currentDayObj.day_number} of ${progress.total_days}
                  <span style="font-weight:500;font-size:15px;color:var(--text-muted);">— ${escapeHtml(courseData.title)}</span>
                </h2>
              </div>

              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <button type="button" class="btn btn-secondary btn-sm" id="prevDayBtn" ${!hasPrev ? 'disabled' : ''}>← Prev Day</button>
                ${currentDayObj.day_number !== progress.current_day_number ? `
                  <button type="button" class="btn btn-ghost btn-sm" id="jumpCurrentDayBtn">Jump to Day ${progress.current_day_number}</button>
                ` : ''}
                <button type="button" class="btn btn-secondary btn-sm" id="nextDayBtn" ${!hasNext ? 'disabled' : ''}>Next Day →</button>
              </div>
            </div>

            <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;margin-bottom:7px;">
              <span style="color:var(--text-secondary);">
                <strong class="mono">${currentDayObj.completed_count} / ${currentDayObj.session_count}</strong> sessions completed
                (${escapeHtml(formatDurationHuman(currentDayObj.completed_seconds))} of ${escapeHtml(formatDurationHuman(currentDayObj.total_seconds))})
              </span>
              <span class="mono" style="font-weight:700;">${dayPct}%</span>
            </div>
            <div class="progress-track progress-track-lg">
              <div class="progress-fill ${currentDayObj.is_completed ? 'complete' : ''}" style="width:${dayPct}%"></div>
            </div>
          </section>

          ${currentDayObj.is_completed ? `
            <div class="banner banner-success">
              <div>
                <strong>Day ${currentDayObj.day_number} complete.</strong>
                ${hasNext ? `Well done — you can move ahead to Day ${days[currentIdx + 1].day_number} whenever you're ready.` : 'You have finished every scheduled session in this course.'}
              </div>
              ${hasNext ? `<button type="button" class="btn btn-primary btn-sm" id="goNextDayBannerBtn">Go to Day ${days[currentIdx + 1].day_number} →</button>` : ''}
            </div>
          ` : ''}

          <!-- Vertical Learning Timeline -->
          <section class="timeline" aria-label="Daily learning timeline">
            ${currentDayObj.sessions
              .map((sess) => {
                const done = sess.is_completed;
                const isNextFocus = sess.id === firstIncompleteId;
                const range = `${formatTimestamp(sess.start_seconds)} – ${formatTimestamp(sess.end_seconds)}`;
                return `
                  <div class="timeline-item ${done ? 'done' : ''} ${isNextFocus ? 'active-next' : ''}">
                    <span class="timeline-node" aria-hidden="true"></span>
                    <div class="session-row ${done ? 'completed' : ''} ${isNextFocus ? 'is-current-focus' : ''}">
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
                          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                            <div class="session-title">${escapeHtml(sess.video_title)}</div>
                            ${isNextFocus ? '<span class="badge badge-primary">Up Next</span>' : ''}
                          </div>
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
                        <a
                          href="/watch/${courseData.id}/${sess.id}"
                          data-link="/watch/${courseData.id}/${sess.id}"
                          class="btn btn-secondary btn-sm"
                        >
                          ${isNextFocus ? 'Start Learning' : 'Watch Lesson'}
                        </a>
                        <button
                          type="button"
                          class="btn ${done ? 'btn-success-soft' : 'btn-primary'} btn-sm"
                          data-toggle-session="${sess.id}"
                          data-next-state="${!done}"
                        >
                          ${done ? 'Completed ✓' : 'Mark as Completed'}
                        </button>
                      </div>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </section>

          <div style="margin-top:20px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
            <span style="font-size:13px;color:var(--text-muted);">
              Tip: Sessions stay unchecked until you explicitly mark them completed.
            </span>
            ${hasUnfinished ? `
              <button type="button" class="btn btn-secondary" id="rolloverDayBtn">
                Continue Unfinished Tasks Next Day →
              </button>
            ` : ''}
          </div>
        ` : '<div class="card card-padded">No sessions found for this course.</div>'}
      </div>
    `;

    container.querySelector('#courseSwitchSelect')?.addEventListener('change', (e) => {
      ctx.navigate(`/learn/${Number(e.target.value)}`);
    });

    container.querySelector('#resumeInLearnBtn')?.addEventListener('click', async () => {
      await api.resumeCourse(courseData.id);
      showToast('Course resumed', 'success');
      await loadCourse(courseData.id, false);
    });

    container.querySelector('#prevDayBtn')?.addEventListener('click', () => {
      if (hasPrev) {
        selectedDayNumber = days[currentIdx - 1].day_number;
        draw();
      }
    });

    container.querySelector('#nextDayBtn')?.addEventListener('click', () => {
      if (hasNext) {
        selectedDayNumber = days[currentIdx + 1].day_number;
        draw();
      }
    });

    container.querySelector('#goNextDayBannerBtn')?.addEventListener('click', () => {
      if (hasNext) {
        selectedDayNumber = days[currentIdx + 1].day_number;
        draw();
      }
    });

    container.querySelector('#jumpCurrentDayBtn')?.addEventListener('click', () => {
      selectedDayNumber = progress.current_day_number;
      draw();
    });

    container.querySelectorAll('[data-toggle-session]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const sid = Number(btn.dataset.toggleSession);
        const nextState = btn.dataset.nextState === 'true';
        btn.disabled = true;
        try {
          await api.toggleSession(sid, nextState);
          showToast(
            nextState ? 'Session completed — keep the momentum going!' : 'Session unmarked',
            nextState ? 'success' : 'default'
          );
          await loadCourse(courseData.id, false);
        } catch (err) {
          showToast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });

    container.querySelectorAll('[data-edit-session]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = Number(btn.dataset.editSession);
        const sess = currentDayObj.sessions.find((s) => s.id === sid);
        if (sess) openEditSessionModal(sess);
      });
    });

    container.querySelector('#rolloverDayBtn')?.addEventListener('click', async () => {
      try {
        await api.rolloverCourseDay(courseData.id, currentDayObj.day_number);
        showToast('Unfinished tasks moved to the next day', 'success');
        await loadCourse(courseData.id, true);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  await init();
}
