/** In-App YouTube Video Learning Page using the official YouTube IFrame Player API. */

import { api } from '../api.js';
import {
  escapeHtml,
  formatDurationHuman,
  formatTimestamp,
  showToast,
} from '../utils.js';

let ytApiPromise = null;

function ensureYouTubeIFrameAPI() {
  if (window.YT && window.YT.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve, reject) => {
    const existing = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof existing === 'function') existing();
      resolve(window.YT);
    };

    if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => reject(new Error('Failed to load YouTube IFrame Player API.'));
      document.head.appendChild(tag);
    }

    setTimeout(() => {
      if (window.YT && window.YT.Player) resolve(window.YT);
    }, 4000);
  });

  return ytApiPromise;
}

function getSavedPlaybackPosition(sessionId) {
  try {
    const raw = localStorage.getItem(`courseflow_playback_${sessionId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return typeof parsed.position === 'number' ? parsed.position : null;
  } catch {
    return null;
  }
}

function savePlaybackPosition(sessionId, seconds) {
  try {
    localStorage.setItem(
      `courseflow_playback_${sessionId}`,
      JSON.stringify({ position: Math.floor(seconds), updated_at: Date.now() })
    );
  } catch {}
}

function describePlayerError(code) {
  if (code === 101 || code === 150) {
    return {
      title: 'Embedding Disabled by Video Owner',
      detail:
        'The creator of this YouTube video has disabled playback on external websites. You can still open this segment directly on YouTube or skip to the next session.',
    };
  }
  if (code === 100) {
    return {
      title: 'Video Unavailable',
      detail: 'This YouTube video has been removed, deleted, or set to private.',
    };
  }
  return {
    title: 'Unable to Play Video Here',
    detail: 'YouTube could not play this video inside the embedded player.',
  };
}

export async function renderVideoPlayer(container, ctx, courseId, initialSessionId = null) {
  let courseData = null;
  let flatSessions = [];
  let activeSessionId = initialSessionId ? Number(initialSessionId) : null;
  let player = null;
  let pollTimer = null;
  let playerError = null;
  let segmentEndedNotice = false;

  function cleanupPlayer() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (player && typeof player.destroy === 'function') {
      try {
        player.destroy();
      } catch {}
    }
    player = null;
  }

  async function loadCourseData() {
    try {
      courseData = await api.getCourse(courseId);
      flatSessions = [];
      (courseData.progress.days || []).forEach((d) => {
        (d.sessions || []).forEach((s) => flatSessions.push(s));
      });

      const listRes = await api.listCourses();
      ctx.syncSidebarCourses(listRes.courses || []);

      if (!flatSessions.length) {
        container.innerHTML = `
          <div class="banner banner-warning">
            <div>This course has no scheduled learning sessions yet.</div>
            <a href="/courses/${courseId}" data-link="/courses/${courseId}" class="btn btn-secondary btn-sm">Back to Course</a>
          </div>
        `;
        return;
      }

      if (!activeSessionId || !flatSessions.some((s) => s.id === activeSessionId)) {
        const nextIncomplete = flatSessions.find((s) => !s.is_completed);
        activeSessionId = nextIncomplete ? nextIncomplete.id : flatSessions[0].id;
      }

      draw();
      await mountOrLoadPlayer();
    } catch (err) {
      container.innerHTML = `
        <div class="banner banner-danger">
          <div>${escapeHtml(err.message)}</div>
          <a href="/courses" data-link="/courses" class="btn btn-secondary btn-sm">Back to My Courses</a>
        </div>
      `;
    }
  }

  function getActiveIndex() {
    return flatSessions.findIndex((s) => s.id === activeSessionId);
  }

  function getActiveSession() {
    return flatSessions[getActiveIndex()] || flatSessions[0];
  }

  function updateLiveSegmentUI(currentTime) {
    const sess = getActiveSession();
    if (!sess) return;
    const elapsed = Math.max(0, Math.min(sess.duration_seconds, currentTime - sess.start_seconds));
    const pct =
      sess.duration_seconds > 0
        ? Math.min(100, Math.round((elapsed / sess.duration_seconds) * 100))
        : 0;

    const timeEl = container.querySelector('#liveSegmentTime');
    const barEl = container.querySelector('#liveSegmentBar');
    if (timeEl) {
      timeEl.textContent = `${formatTimestamp(sess.start_seconds + elapsed)} / ${formatTimestamp(sess.end_seconds)}`;
    }
    if (barEl) {
      barEl.style.width = `${pct}%`;
    }

    if (currentTime > sess.start_seconds + 2 && currentTime < sess.end_seconds - 2) {
      savePlaybackPosition(sess.id, currentTime);
    }

    if (sess.end_seconds > sess.start_seconds && currentTime >= sess.end_seconds) {
      if (!segmentEndedNotice) {
        segmentEndedNotice = true;
        try {
          player?.pauseVideo();
        } catch {}
        const noticeEl = container.querySelector('#segmentEndNotice');
        if (noticeEl) noticeEl.hidden = false;
      }
    }
  }

  async function mountOrLoadPlayer() {
    const sess = getActiveSession();
    if (!sess) return;
    playerError = null;
    segmentEndedNotice = false;

    const mountHost = container.querySelector('#ytPlayerHost');
    if (!mountHost) return;

    try {
      const YT = await ensureYouTubeIFrameAPI();
      cleanupPlayer();
      mountHost.innerHTML = '<div id="ytPlayerMount" class="player-mount"></div>';

      const playerVars = {
        start: Math.max(0, sess.start_seconds),
        rel: 0,
        modestbranding: 1,
        playsinline: 1,
        enablejsapi: 1,
        origin: window.location.origin,
      };
      if (sess.end_seconds > sess.start_seconds) {
        playerVars.end = sess.end_seconds;
      }

      player = new YT.Player('ytPlayerMount', {
        videoId: sess.youtube_video_id,
        playerVars,
        events: {
          onReady: () => {
            if (pollTimer) clearInterval(pollTimer);
            pollTimer = setInterval(() => {
              if (!player || typeof player.getCurrentTime !== 'function') return;
              try {
                const state = player.getPlayerState();
                if (state === YT.PlayerState.PLAYING) {
                  updateLiveSegmentUI(player.getCurrentTime());
                }
              } catch {}
            }, 1000);
          },
          onStateChange: (ev) => {
            if (ev.data === YT.PlayerState.ENDED) {
              segmentEndedNotice = true;
              const noticeEl = container.querySelector('#segmentEndNotice');
              if (noticeEl) noticeEl.hidden = false;
            }
          },
          onError: (ev) => {
            playerError = describePlayerError(ev.data);
            renderPlayerErrorOverlay();
          },
        },
      });
    } catch {
      playerError = {
        title: 'YouTube Player Unavailable',
        detail: 'Could not initialize the embedded YouTube player. Check your network connection or open the video directly on YouTube.',
      };
      renderPlayerErrorOverlay();
    }
  }

  function renderPlayerErrorOverlay() {
    const sess = getActiveSession();
    const mountHost = container.querySelector('#ytPlayerHost');
    if (!mountHost || !playerError || !sess) return;
    const idx = getActiveIndex();
    const hasNext = idx < flatSessions.length - 1;

    mountHost.innerHTML = `
      <div class="player-error-overlay">
        <div class="badge badge-warning">Playback Notice</div>
        <h3 style="margin:4px 0 0;font-size:18px;">${escapeHtml(playerError.title)}</h3>
        <p style="margin:0;max-width:440px;font-size:13.5px;color:var(--text-secondary);">
          ${escapeHtml(playerError.detail)}
        </p>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px;">
          <a href="${escapeHtml(sess.watch_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">
            Open Video on YouTube ↗
          </a>
          ${hasNext ? `<button type="button" class="btn btn-secondary btn-sm" id="errorNextSessionBtn">Next Session →</button>` : ''}
        </div>
      </div>
    `;

    mountHost.querySelector('#errorNextSessionBtn')?.addEventListener('click', () => {
      switchSession(flatSessions[idx + 1].id);
    });
  }

  async function switchSession(nextSessionId) {
    activeSessionId = Number(nextSessionId);
    const targetUrl = `/watch/${courseData.id}/${activeSessionId}`;
    if (window.location.pathname !== targetUrl) {
      window.history.pushState({}, '', targetUrl);
    }
    draw();
    await mountOrLoadPlayer();
  }

  function draw() {
    const p = courseData.progress;
    const sess = getActiveSession();
    const idx = getActiveIndex();
    const hasPrev = idx > 0;
    const hasNext = idx >= 0 && idx < flatSessions.length - 1;
    const savedPos = getSavedPlaybackPosition(sess.id);
    const showContinuePos =
      savedPos !== null &&
      savedPos > sess.start_seconds + 5 &&
      savedPos < sess.end_seconds - 5;

    const range = `${formatTimestamp(sess.start_seconds)} – ${formatTimestamp(sess.end_seconds)}`;

    container.innerHTML = `
      <div class="view-enter">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <a href="/courses/${courseData.id}" data-link="/courses/${courseData.id}" class="btn btn-ghost btn-sm" style="padding-left:0;">
              ← ${escapeHtml(courseData.title)}
            </a>
            <span style="color:var(--text-muted);">·</span>
            <a href="/learn/${courseData.id}" data-link="/learn/${courseData.id}" class="btn btn-ghost btn-sm">
              Today's Learning
            </a>
          </div>
          <span class="mono" style="font-size:12.5px;color:var(--text-muted);">
            Course Progress: <strong>${p.progress_percentage}%</strong> (${p.completed_sessions}/${p.total_sessions} sessions)
          </span>
        </div>

        <div class="watch-layout">
          <!-- Main Video + Controls Column -->
          <div class="watch-main">
            <div class="player-frame-card">
              <div class="player-aspect" id="ytPlayerHost">
                <div class="loading-state" style="height:100%;color:#CBD5E1;">
                  <div class="spinner"></div>
                  <p>Loading YouTube player...</p>
                </div>
              </div>
            </div>

            <div class="card watch-controls-card">
              <!-- Live Segment Bar -->
              <div class="watch-segment-bar">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:6px;">
                  <span style="font-size:12.5px;font-weight:600;color:var(--text-secondary);">
                    Assigned Learning Segment: <span class="mono" style="color:var(--text-primary);">${range}</span>
                  </span>
                  <div style="display:flex;align-items:center;gap:10px;">
                    ${showContinuePos ? `
                      <button type="button" class="btn btn-secondary btn-sm" id="continuePosBtn">
                        Continue Watching from ${formatTimestamp(savedPos)}
                      </button>
                    ` : ''}
                    <span class="mono" id="liveSegmentTime" style="font-size:12px;color:var(--text-muted);">
                      ${formatTimestamp(sess.start_seconds)} / ${formatTimestamp(sess.end_seconds)}
                    </span>
                  </div>
                </div>
                <div class="progress-track">
                  <div class="progress-fill" id="liveSegmentBar" style="width:0%"></div>
                </div>
              </div>

              <div id="segmentEndNotice" class="banner banner-success" style="margin-bottom:14px;" hidden>
                <div><strong>Segment complete.</strong> Click "Mark as Completed" below whenever you are ready to record this session.</div>
              </div>

              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                <span class="badge badge-primary">Day ${sess.day_number} of ${p.total_days}</span>
                <span class="badge">Session ${idx + 1} of ${flatSessions.length}</span>
                <span class="badge mono">${escapeHtml(formatDurationHuman(sess.duration_seconds))}</span>
                ${sess.is_completed ? '<span class="badge badge-success">Completed ✓</span>' : ''}
              </div>

              <h1 style="margin:0 0 4px;font-size:20px;font-weight:700;letter-spacing:-0.02em;">
                ${escapeHtml(sess.video_title)}
              </h1>
              ${sess.chapter_title ? `<p style="margin:0 0 12px;font-size:14px;color:var(--text-secondary);">Chapter: ${escapeHtml(sess.chapter_title)}</p>` : '<div style="height:8px;"></div>'}

              <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-top:14px;border-top:1px solid var(--border-color);">
                <div style="display:flex;align-items:center;gap:8px;">
                  <button type="button" class="btn btn-secondary" id="prevSessionBtn" ${!hasPrev ? 'disabled' : ''}>
                    ← Previous Session
                  </button>
                  <button type="button" class="btn btn-secondary" id="nextSessionBtn" ${!hasNext ? 'disabled' : ''}>
                    Next Session →
                  </button>
                </div>

                <button
                  type="button"
                  class="btn ${sess.is_completed ? 'btn-success-soft' : 'btn-primary'} btn-lg"
                  id="toggleWatchCompleteBtn"
                >
                  ${sess.is_completed ? 'Completed ✓' : 'Mark as Completed'}
                </button>
              </div>
            </div>
          </div>

          <!-- Curriculum Sidebar -->
          <aside class="card watch-sidebar" aria-label="Course curriculum">
            <div class="watch-sidebar-head">
              <div style="font-weight:700;font-size:14.5px;margin-bottom:6px;">Course Schedule</div>
              <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--text-muted);margin-bottom:6px;">
                <span>${p.completed_sessions} / ${p.total_sessions} sessions</span>
                <span class="mono" style="font-weight:600;">${p.progress_percentage}%</span>
              </div>
              <div class="progress-track">
                <div class="progress-fill ${p.progress_percentage >= 100 ? 'complete' : ''}" style="width:${Math.min(100, p.progress_percentage)}%"></div>
              </div>
            </div>

            <div class="watch-curriculum-scroll">
              ${(p.days || [])
                .map(
                  (day) => `
                <div>
                  <div class="curriculum-day-label">
                    <span>Day ${day.day_number}</span>
                    <span>${day.completed_count}/${day.session_count}</span>
                  </div>
                  <div style="display:flex;flex-direction:column;gap:4px;">
                    ${day.sessions
                      .map((item) => {
                        const isActive = item.id === sess.id;
                        const label = item.chapter_title || item.video_title;
                        return `
                          <button
                            type="button"
                            class="curriculum-item ${isActive ? 'active' : ''} ${item.is_completed ? 'done' : ''}"
                            data-select-session="${item.id}"
                          >
                            <span class="curriculum-status-icon">
                              ${item.is_completed ? '✓' : isActive ? '▶' : ''}
                            </span>
                            <div style="min-width:0;flex:1;">
                              <div class="curriculum-item-title">${escapeHtml(label)}</div>
                              <div class="curriculum-item-meta">
                                ${formatTimestamp(item.start_seconds)} – ${formatTimestamp(item.end_seconds)} · ${escapeHtml(formatDurationHuman(item.duration_seconds))}
                              </div>
                            </div>
                          </button>
                        `;
                      })
                      .join('')}
                  </div>
                </div>
              `
                )
                .join('')}
            </div>
          </aside>
        </div>
      </div>
    `;

    container.querySelector('#continuePosBtn')?.addEventListener('click', () => {
      if (player && typeof player.seekTo === 'function') {
        player.seekTo(savedPos, true);
        player.playVideo();
        showToast(`Resumed from ${formatTimestamp(savedPos)}`);
      }
    });

    container.querySelector('#prevSessionBtn')?.addEventListener('click', () => {
      if (hasPrev) switchSession(flatSessions[idx - 1].id);
    });

    container.querySelector('#nextSessionBtn')?.addEventListener('click', () => {
      if (hasNext) switchSession(flatSessions[idx + 1].id);
    });

    container.querySelector('#toggleWatchCompleteBtn')?.addEventListener('click', async () => {
      const targetState = !sess.is_completed;
      const btn = container.querySelector('#toggleWatchCompleteBtn');
      btn.disabled = true;
      try {
        await api.toggleSession(sess.id, targetState);
        showToast(
          targetState ? 'Session marked as completed!' : 'Session marked incomplete',
          targetState ? 'success' : 'default'
        );
        // Refresh course data in-place without interrupting video playback
        courseData = await api.getCourse(courseId);
        flatSessions = [];
        (courseData.progress.days || []).forEach((d) => {
          (d.sessions || []).forEach((s) => flatSessions.push(s));
        });
        const listRes = await api.listCourses();
        ctx.syncSidebarCourses(listRes.courses || []);
        updateCompletionUIWithoutReloadingPlayer();
      } catch (err) {
        showToast(err.message, 'error');
        btn.disabled = false;
      }
    });

    container.querySelectorAll('[data-select-session]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextId = Number(btn.dataset.selectSession);
        if (nextId !== activeSessionId) {
          switchSession(nextId);
        }
      });
    });
  }

  function updateCompletionUIWithoutReloadingPlayer() {
    const sess = getActiveSession();
    const p = courseData.progress;
    const btn = container.querySelector('#toggleWatchCompleteBtn');
    if (btn) {
      btn.disabled = false;
      btn.className = `btn ${sess.is_completed ? 'btn-success-soft' : 'btn-primary'} btn-lg`;
      btn.textContent = sess.is_completed ? 'Completed ✓' : 'Mark as Completed';
    }
    // Re-sync sidebar curriculum checkmarks & progress cleanly
    const sidebarScroll = container.querySelector('.watch-curriculum-scroll');
    const sidebarHead = container.querySelector('.watch-sidebar-head');
    if (sidebarHead) {
      sidebarHead.innerHTML = `
        <div style="font-weight:700;font-size:14.5px;margin-bottom:6px;">Course Schedule</div>
        <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--text-muted);margin-bottom:6px;">
          <span>${p.completed_sessions} / ${p.total_sessions} sessions</span>
          <span class="mono" style="font-weight:600;">${p.progress_percentage}%</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill ${p.progress_percentage >= 100 ? 'complete' : ''}" style="width:${Math.min(100, p.progress_percentage)}%"></div>
        </div>
      `;
    }
    if (sidebarScroll) {
      sidebarScroll.querySelectorAll('[data-select-session]').forEach((el) => {
        const id = Number(el.dataset.selectSession);
        const item = flatSessions.find((s) => s.id === id);
        if (!item) return;
        el.classList.toggle('done', item.is_completed);
        const icon = el.querySelector('.curriculum-status-icon');
        if (icon) {
          icon.textContent = item.is_completed ? '✓' : id === sess.id ? '▶' : '';
        }
      });
    }
  }

  await loadCourseData();
  return cleanupPlayer;
}
