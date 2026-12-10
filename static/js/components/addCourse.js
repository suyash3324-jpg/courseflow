/** Add Course 3-step experience: URL + skeleton loader -> Study Time Cards -> Review & Edit Plan. */

import { api } from '../api.js';
import {
  escapeHtml,
  formatDurationHuman,
  formatFriendlyDate,
  formatTimestamp,
  getDefaultStudyMinutes,
  openModal,
  parseTimestampInput,
  showToast,
  validateYouTubeUrlClient,
} from '../utils.js';

const PRESET_MINUTES = [15, 20, 30, 45, 60];

export async function renderAddCourse(container, ctx) {
  const defaultMins = getDefaultStudyMinutes();
  const state = {
    urlInput: '',
    loadingCourse: false,
    loadingPlan: false,
    saving: false,
    error: '',
    coursePreview: null,
    dailyMinutes: defaultMins,
    isCustomTime: !PRESET_MINUTES.includes(defaultMins),
    planPreview: null,
    demoCourses: [],
    showVideos: false,
  };

  try {
    const demoRes = await api.getDemoCourses();
    state.demoCourses = demoRes.demo_courses || [];
  } catch {
    state.demoCourses = [];
  }

  async function inspectUrl() {
    state.error = '';
    const check = validateYouTubeUrlClient(state.urlInput);
    if (!check.valid) {
      state.error = check.message;
      draw();
      return;
    }

    state.loadingCourse = true;
    state.coursePreview = null;
    state.planPreview = null;
    draw();

    try {
      const courseData = await api.inspectYouTubeUrl(state.urlInput);
      state.coursePreview = courseData;
      state.loadingCourse = false;
      await refreshSchedulePreview();
    } catch (err) {
      state.loadingCourse = false;
      state.error = err.message;
      draw();
    }
  }

  async function loadDemoCourse(demoCourse) {
    state.error = '';
    state.coursePreview = JSON.parse(JSON.stringify(demoCourse));
    state.urlInput = demoCourse.source_url;
    await refreshSchedulePreview();
  }

  async function refreshSchedulePreview() {
    if (!state.coursePreview) return;
    state.loadingPlan = true;
    draw();
    try {
      state.planPreview = await api.previewSchedule(
        state.coursePreview.videos,
        state.dailyMinutes
      );
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      state.loadingPlan = false;
      draw();
    }
  }

  function getFlatSessions() {
    if (!state.planPreview) return [];
    return state.planPreview.days.flatMap((d) => d.sessions);
  }

  function rebuildPlanDays(flatSessions) {
    const daysMap = new Map();
    const sorted = [...flatSessions].sort(
      (a, b) => a.day_number - b.day_number || a.session_order - b.session_order
    );
    sorted.forEach((sess) => {
      if (!daysMap.has(sess.day_number)) daysMap.set(sess.day_number, []);
      daysMap.get(sess.day_number).push(sess);
    });
    const days = Array.from(daysMap.keys())
      .sort((a, b) => a - b)
      .map((dnum) => {
        const list = daysMap.get(dnum);
        list.forEach((s, idx) => { s.session_order = idx + 1; });
        return {
          day_number: dnum,
          total_seconds: list.reduce((acc, s) => acc + s.duration_seconds, 0),
          sessions: list,
        };
      });
    state.planPreview.days = days;
    state.planPreview.total_days = days.length;
    state.planPreview.total_sessions = sorted.length;
  }

  function openEditPreviewSessionModal(dayNum, sessionIdx) {
    const dayObj = state.planPreview.days.find((d) => d.day_number === dayNum);
    if (!dayObj) return;
    const sess = dayObj.sessions[sessionIdx];
    const video = state.coursePreview.videos.find(
      (v) => v.youtube_video_id === sess.youtube_video_id
    );
    const maxSec = video ? video.duration_seconds : 999999;

    openModal({
      title: 'Edit Scheduled Session',
      html: `
        <form id="editPreviewSessionForm">
          <div class="form-group">
            <label class="form-label">Video Title</label>
            <input class="input" name="video_title" value="${escapeHtml(sess.video_title)}" required>
          </div>
          <div class="form-group">
            <label class="form-label">Chapter / Section Label (optional)</label>
            <input class="input" name="chapter_title" value="${escapeHtml(sess.chapter_title || '')}" placeholder="Leave blank for timestamp section">
          </div>
          <div class="form-grid-2">
            <div class="form-group">
              <label class="form-label">Day Number</label>
              <input class="input mono" type="number" min="1" name="day_number" value="${sess.day_number}" required>
            </div>
            <div class="form-group">
              <label class="form-label">Video Max Duration</label>
              <input class="input mono" value="${formatTimestamp(maxSec)}" disabled>
            </div>
          </div>
          <div class="form-grid-2">
            <div class="form-group">
              <label class="form-label">Start Timestamp (MM:SS)</label>
              <input class="input mono" name="start_ts" value="${formatTimestamp(sess.start_seconds)}" required>
            </div>
            <div class="form-group">
              <label class="form-label">End Timestamp (MM:SS)</label>
              <input class="input mono" name="end_ts" value="${formatTimestamp(sess.end_seconds)}" required>
            </div>
          </div>
          <div class="modal-actions">
            <button type="button" class="btn btn-secondary" id="cancelPreviewEdit">Cancel</button>
            <button type="submit" class="btn btn-primary">Save Changes</button>
          </div>
        </form>
      `,
      onMount: (body, close) => {
        body.querySelector('#cancelPreviewEdit').addEventListener('click', close);
        body.querySelector('#editPreviewSessionForm').addEventListener('submit', (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const startSec = parseTimestampInput(fd.get('start_ts'));
          const endSec = parseTimestampInput(fd.get('end_ts'));
          const newDay = Math.max(1, parseInt(fd.get('day_number'), 10) || 1);

          if (startSec === null || endSec === null || endSec <= startSec) {
            showToast('Enter valid start and end timestamps (end > start).', 'error');
            return;
          }
          if (endSec > maxSec) {
            showToast(`End timestamp cannot exceed ${formatTimestamp(maxSec)}.`, 'error');
            return;
          }

          sess.video_title = String(fd.get('video_title')).trim() || sess.video_title;
          sess.chapter_title = String(fd.get('chapter_title')).trim() || null;
          sess.day_number = newDay;
          sess.start_seconds = startSec;
          sess.end_seconds = endSec;
          sess.duration_seconds = endSec - startSec;

          rebuildPlanDays(getFlatSessions());
          close();
          draw();
          showToast('Session updated in schedule preview', 'success');
        });
      },
    });
  }

  async function saveCourse() {
    if (!state.coursePreview || !state.planPreview) return;
    state.saving = true;
    draw();
    try {
      const created = await api.createCourse({
        source_type: state.coursePreview.source_type,
        source_id: state.coursePreview.source_id,
        source_url: state.coursePreview.source_url,
        title: state.coursePreview.title,
        channel_title: state.coursePreview.channel_title,
        thumbnail_url: state.coursePreview.thumbnail_url,
        is_demo: Boolean(state.coursePreview.is_demo),
        daily_minutes: state.dailyMinutes,
        videos: state.coursePreview.videos,
        sessions: getFlatSessions(),
      });
      showToast('Course created and learning plan saved!', 'success');
      ctx.navigate(`/courses/${created.id}`);
    } catch (err) {
      state.saving = false;
      showToast(err.message, 'error');
      draw();
    }
  }

  function renderSkeletonPreview() {
    return `
      <div style="margin-top:20px;padding-top:20px;border-top:1px solid var(--border-color);">
        <div class="course-preview-header">
          <div class="skeleton" style="width:220px;height:124px;flex-shrink:0;"></div>
          <div style="flex:1;display:flex;flex-direction:column;gap:10px;">
            <div class="skeleton" style="width:140px;height:20px;"></div>
            <div class="skeleton" style="width:75%;height:26px;"></div>
            <div class="skeleton" style="width:55%;height:18px;"></div>
            <div class="skeleton" style="width:150px;height:34px;"></div>
          </div>
        </div>
      </div>
    `;
  }

  function draw() {
    const apiMissing = !ctx.serverStatus.youtube_api_configured;
    const step1Done = Boolean(state.coursePreview);
    const step2Done = Boolean(state.coursePreview && state.planPreview);

    const estCompletionDate = (() => {
      if (!state.planPreview) return '';
      const d = new Date();
      d.setDate(d.getDate() + Math.max(0, state.planPreview.total_days - 1));
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      return formatFriendlyDate(iso);
    })();

    const thumbByYtId = {};
    if (state.coursePreview) {
      state.coursePreview.videos.forEach((v) => {
        thumbByYtId[v.youtube_video_id] =
          v.thumbnail_url || `https://i.ytimg.com/vi/${v.youtube_video_id}/mqdefault.jpg`;
      });
    }

    container.innerHTML = `
      <div class="view-enter">
        <div class="page-header">
          <div>
            <h1 class="page-title">Add a YouTube Course</h1>
            <p class="page-subtitle">Import a playlist or long lecture and convert it into daily study sessions</p>
          </div>
          <a href="/courses" data-link="/courses" class="btn btn-secondary">Back to My Courses</a>
        </div>

        <!-- 3-Step Indicator -->
        <div class="stepper" aria-label="Course setup steps">
          <div class="stepper-step ${step1Done ? 'done' : 'active'}">
            <span class="step-badge">${step1Done ? '✓' : '1'}</span>
            <span>Add YouTube URL</span>
          </div>
          <div class="stepper-step ${step1Done ? (step2Done ? 'done' : 'active') : ''}">
            <span class="step-badge">${step2Done ? '✓' : '2'}</span>
            <span>Set Daily Study Time</span>
          </div>
          <div class="stepper-step ${step2Done ? 'active' : ''}">
            <span class="step-badge">3</span>
            <span>Review Learning Schedule</span>
          </div>
        </div>

        <div class="wizard-stack">
          <!-- STEP 1 -->
          <section class="card card-padded">
            <div style="margin-bottom:14px;">
              <h2 class="section-title">Step 1: Paste YouTube Playlist or Video URL</h2>
              <p class="page-subtitle" style="margin-top:2px;">
                Supports public or unlisted YouTube playlists and single lectures. Real titles, thumbnails, durations, and chapters are retrieved automatically.
              </p>
            </div>

            <form id="inspectUrlForm" class="url-input-row">
              <div class="url-input-wrap">
                <span class="url-input-icon" aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31.4 31.4 0 0 0 0 12a31.4 31.4 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1A31.4 31.4 0 0 0 24 12a31.4 31.4 0 0 0-.5-5.8zM9.6 15.6V8.4l6.3 3.6-6.3 3.6z"/>
                  </svg>
                </span>
                <input
                  id="youtubeUrlInput"
                  type="url"
                  class="input input-lg"
                  placeholder="https://www.youtube.com/playlist?list=PL..."
                  value="${escapeHtml(state.urlInput)}"
                >
              </div>
              <button type="submit" class="btn btn-primary btn-lg" ${state.loadingCourse ? 'disabled' : ''}>
                ${state.loadingCourse ? 'Fetching Course...' : 'Fetch Course'}
              </button>
            </form>

            ${state.error ? `
              <div class="banner banner-danger" style="margin-top:14px;margin-bottom:0;">
                <div>${escapeHtml(state.error)}</div>
              </div>
            ` : ''}

            ${state.loadingCourse ? renderSkeletonPreview() : ''}

            ${apiMissing || state.demoCourses.length ? `
              <div style="margin-top:18px;padding-top:16px;border-top:1px solid var(--border-color);">
                <div style="font-size:13px;color:var(--text-secondary);">
                  <span class="badge badge-demo" style="margin-right:6px;">DEMO MODE</span>
                  ${apiMissing
                    ? 'Server <code>YOUTUBE_API_KEY</code> is not set. Load a labelled sample course below to test CourseFlow.'
                    : 'Want a quick preview without using API quota? Load a labelled sample course below.'}
                </div>
                <div class="demo-cards-grid">
                  ${state.demoCourses
                    .map(
                      (dc) => `
                    <div class="card card-padded" style="padding:14px;display:flex;flex-direction:column;gap:8px;">
                      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
                        <strong style="font-size:13.5px;">${escapeHtml(dc.title)}</strong>
                        <span class="badge">${dc.video_count} ${dc.video_count === 1 ? 'video' : 'videos'}</span>
                      </div>
                      <div style="font-size:12.5px;color:var(--text-muted);">
                        Total duration: <span class="mono">${escapeHtml(formatDurationHuman(dc.total_duration_seconds))}</span>
                      </div>
                      <button type="button" class="btn btn-secondary btn-sm" data-load-demo="${escapeHtml(dc.demo_id)}" style="align-self:flex-start;">
                        Load Demo Course
                      </button>
                    </div>
                  `
                    )
                    .join('')}
                </div>
              </div>
            ` : ''}

            ${state.coursePreview ? renderCoursePreview(state.coursePreview, state.showVideos) : ''}
          </section>

          <!-- STEP 2 -->
          ${state.coursePreview ? `
            <section class="card card-padded">
              <div style="margin-bottom:16px;">
                <h2 class="section-title">Step 2: How much time can you dedicate to learning every day?</h2>
                <p class="page-subtitle" style="margin-top:2px;">Choose a comfortable daily target. CourseFlow keeps each day's sessions within your limit whenever possible.</p>
              </div>

              <div class="time-cards-grid">
                ${PRESET_MINUTES.map(
                  (mins) => `
                    <button
                      type="button"
                      class="time-card ${!state.isCustomTime && state.dailyMinutes === mins ? 'active' : ''}"
                      data-preset-minutes="${mins}"
                    >
                      <span class="time-card-num mono">${mins}</span>
                      <span class="time-card-unit">minutes</span>
                    </button>
                  `
                ).join('')}
                <button
                  type="button"
                  class="time-card ${state.isCustomTime ? 'active' : ''}"
                  id="customTimeBtn"
                >
                  <span class="time-card-num">${state.isCustomTime ? state.dailyMinutes : '···'}</span>
                  <span class="time-card-unit">Custom</span>
                </button>
              </div>

              ${state.isCustomTime ? `
                <form id="customTimeForm" style="display:flex;align-items:center;gap:10px;margin-top:14px;max-width:340px;">
                  <input
                    id="customMinutesInput"
                    type="number"
                    min="5"
                    max="480"
                    class="input mono"
                    value="${state.dailyMinutes}"
                    placeholder="Minutes per day (5-480)"
                  >
                  <button type="submit" class="btn btn-secondary">Apply</button>
                </form>
              ` : ''}
            </section>
          ` : ''}

          <!-- STEP 3 -->
          ${state.coursePreview && state.planPreview ? renderPlanPreview(state.planPreview, state.loadingPlan, state.saving, estCompletionDate, thumbByYtId) : ''}
        </div>
      </div>
    `;

    const urlInput = container.querySelector('#youtubeUrlInput');
    urlInput?.addEventListener('input', (e) => {
      state.urlInput = e.target.value;
    });

    container.querySelector('#inspectUrlForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      inspectUrl();
    });

    container.querySelectorAll('[data-load-demo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dc = state.demoCourses.find((d) => d.demo_id === btn.dataset.loadDemo);
        if (dc) loadDemoCourse(dc);
      });
    });

    container.querySelector('#toggleVideoListBtn')?.addEventListener('click', () => {
      state.showVideos = !state.showVideos;
      draw();
    });

    container.querySelectorAll('[data-preset-minutes]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.isCustomTime = false;
        state.dailyMinutes = Number(btn.dataset.presetMinutes);
        refreshSchedulePreview();
      });
    });

    container.querySelector('#customTimeBtn')?.addEventListener('click', () => {
      state.isCustomTime = true;
      draw();
    });

    container.querySelector('#customTimeForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = parseInt(container.querySelector('#customMinutesInput').value, 10);
      if (Number.isNaN(val) || val < 5 || val > 480) {
        showToast('Enter a daily study time between 5 and 480 minutes.', 'error');
        return;
      }
      state.dailyMinutes = val;
      refreshSchedulePreview();
    });

    container.querySelectorAll('[data-edit-preview]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openEditPreviewSessionModal(Number(btn.dataset.day), Number(btn.dataset.idx));
      });
    });

    container.querySelectorAll('[data-move-preview]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dayNum = Number(btn.dataset.day);
        const idx = Number(btn.dataset.idx);
        const delta = Number(btn.dataset.delta);
        const dayObj = state.planPreview.days.find((d) => d.day_number === dayNum);
        if (!dayObj) return;
        dayObj.sessions[idx].day_number = Math.max(1, dayObj.sessions[idx].day_number + delta);
        rebuildPlanDays(getFlatSessions());
        draw();
      });
    });

    container.querySelectorAll('[data-delete-preview]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dayNum = Number(btn.dataset.day);
        const idx = Number(btn.dataset.idx);
        const dayObj = state.planPreview.days.find((d) => d.day_number === dayNum);
        if (!dayObj) return;
        if (getFlatSessions().length <= 1) {
          showToast('A course must have at least one learning session.', 'error');
          return;
        }
        dayObj.sessions.splice(idx, 1);
        rebuildPlanDays(getFlatSessions());
        draw();
      });
    });

    container.querySelector('#saveCourseBtn')?.addEventListener('click', saveCourse);
  }

  function renderCoursePreview(course, showVideos) {
    const chapterVideosCount = course.videos.filter((v) => v.chapters && v.chapters.length).length;
    return `
      <div style="margin-top:20px;padding-top:20px;border-top:1px solid var(--border-color);">
        ${course.warnings && course.warnings.length ? `
          <div class="banner banner-warning" style="margin-bottom:14px;">
            <div>${course.warnings.map((w) => escapeHtml(w)).join('<br>')}</div>
          </div>
        ` : ''}

        <div class="course-preview-header">
          <img class="course-preview-thumb" src="${escapeHtml(course.thumbnail_url || '')}" alt="${escapeHtml(course.title)}">
          <div style="flex:1;min-width:0;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
              ${course.is_demo ? '<span class="badge badge-demo">DEMO COURSE</span>' : '<span class="badge badge-success">Verified YouTube Data</span>'}
              <span class="badge">${course.source_type === 'playlist' ? 'Playlist' : 'Single Video'}</span>
              ${chapterVideosCount > 0 ? `<span class="badge badge-primary">${chapterVideosCount} video(s) with chapters</span>` : ''}
            </div>
            <h3 style="margin:0 0 4px;font-size:18px;">${escapeHtml(course.title)}</h3>
            <p style="margin:0 0 12px;font-size:13.5px;color:var(--text-muted);">
              ${course.channel_title ? `${escapeHtml(course.channel_title)} · ` : ''}${course.video_count} ${course.video_count === 1 ? 'video' : 'videos'} · Total duration: <strong class="mono">${escapeHtml(formatDurationHuman(course.total_duration_seconds))}</strong>
            </p>
            <button type="button" class="btn btn-secondary btn-sm" id="toggleVideoListBtn">
              ${showVideos ? 'Hide Video List' : `Inspect ${course.video_count} Video(s)`}
            </button>
          </div>
        </div>

        ${showVideos ? `
          <div class="video-preview-list">
            ${course.videos
              .map(
                (v, i) => `
              <div class="video-preview-item">
                <div style="min-width:0;display:flex;align-items:center;gap:10px;">
                  <img src="${escapeHtml(v.thumbnail_url || '')}" alt="" style="width:48px;aspect-ratio:16/9;object-fit:cover;border-radius:4px;flex-shrink:0;">
                  <span class="mono" style="color:var(--text-muted);">#${i + 1}</span>
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(v.title)}</span>
                  ${v.chapters && v.chapters.length ? `<span class="badge badge-primary">${v.chapters.length} chapters</span>` : ''}
                </div>
                <span class="mono" style="color:var(--text-muted);flex-shrink:0;">${formatTimestamp(v.duration_seconds)}</span>
              </div>
            `
              )
              .join('')}
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderPlanPreview(plan, loading, saving, estDate, thumbByYtId) {
    return `
      <section class="card card-padded">
        <div class="section-header" style="margin-bottom:16px;">
          <div>
            <h2 class="section-title">Step 3: Review Your Smart Learning Schedule</h2>
            <p class="page-subtitle" style="margin-top:2px;">
              <strong class="mono">${plan.total_days} ${plan.total_days === 1 ? 'day' : 'days'}</strong>
              · ${plan.total_sessions} sessions · ${plan.daily_minutes} min/day · Est. completion: <strong>${escapeHtml(estDate)}</strong>
            </p>
          </div>
          <button type="button" id="saveCourseBtn" class="btn btn-primary btn-lg" ${saving || loading ? 'disabled' : ''}>
            ${saving ? 'Saving Course...' : 'Create Course & Start Learning'}
          </button>
        </div>

        ${loading ? `
          <div class="loading-state" style="padding:32px;">
            <div class="spinner"></div>
            <p>Generating smart schedule...</p>
          </div>
        ` : `
          ${plan.days
            .map(
              (day) => `
            <div class="card day-card">
              <div class="day-card-header" style="cursor:default;">
                <div style="font-weight:600;font-size:14px;">Day ${day.day_number}</div>
                <div class="mono" style="font-size:12.5px;color:var(--text-muted);">
                  ${day.sessions.length} ${day.sessions.length === 1 ? 'session' : 'sessions'} · ${escapeHtml(formatDurationHuman(day.total_seconds))}
                </div>
              </div>
              <div class="day-card-body">
                ${day.sessions
                  .map(
                    (sess, idx) => `
                  <div class="session-row" style="padding:10px 12px;">
                    <div class="session-main">
                      <img class="session-thumb" src="${escapeHtml(thumbByYtId[sess.youtube_video_id] || '')}" alt="" loading="lazy">
                      <div class="session-info">
                        <div class="session-title">${escapeHtml(sess.video_title)}</div>
                        ${sess.chapter_title ? `<div class="session-subtitle">Chapter: ${escapeHtml(sess.chapter_title)}</div>` : ''}
                        <div class="session-meta">
                          <span class="timestamp-pill">${formatTimestamp(sess.start_seconds)} – ${formatTimestamp(sess.end_seconds)}</span>
                          <span>${escapeHtml(formatDurationHuman(sess.duration_seconds))}</span>
                        </div>
                      </div>
                    </div>
                    <div class="session-actions">
                      <button type="button" class="btn btn-ghost btn-sm" data-move-preview="1" data-day="${day.day_number}" data-idx="${idx}" data-delta="-1" ${day.day_number <= 1 ? 'disabled' : ''}>← Day</button>
                      <button type="button" class="btn btn-ghost btn-sm" data-move-preview="1" data-day="${day.day_number}" data-idx="${idx}" data-delta="1">Day →</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-edit-preview="1" data-day="${day.day_number}" data-idx="${idx}">Edit</button>
                      <button type="button" class="btn btn-ghost btn-sm" data-delete-preview="1" data-day="${day.day_number}" data-idx="${idx}" title="Remove session">✕</button>
                    </div>
                  </div>
                `
                  )
                  .join('')}
              </div>
            </div>
          `
            )
            .join('')}
        `}
      </section>
    `;
  }

  draw();
}
