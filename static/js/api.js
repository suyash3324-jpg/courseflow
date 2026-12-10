/** REST API client for CourseFlow backend. */

import { getLocalDateStr } from './utils.js';

async function request(path, options = {}) {
  const csrfToken = document.querySelector('meta[name="csrf-token"]')?.content;
  const config = {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(csrfToken ? { 'X-CSRFToken': csrfToken } : {}),
      ...(options.headers || {}),
    },
  };

  let res;
  try {
    res = await fetch(path, config);
  } catch {
    throw new Error('Connection interrupted. Check your internet connection and try again.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) {
      const next = `${window.location.pathname}${window.location.search}`;
      window.location.assign(`/login?next=${encodeURIComponent(next)}`);
    }
    const err = new Error(data?.error || (res.status >= 500
      ? 'CourseFlow is temporarily unavailable. Try again shortly.'
      : `Request failed (${res.status})`));
    err.code = data?.code || 'API_ERROR';
    err.status = res.status;
    throw err;
  }
  if (data === null) throw new Error('CourseFlow returned an unexpected response. Refresh and try again.');
  return data;
}

async function inspectYouTubeUrl(url) {
  const loadPage = (pageToken) => request('/api/youtube/inspect', {
    method: 'POST',
    body: JSON.stringify({ url, paged: true, page_token: pageToken }),
  });
  const course = await loadPage('');
  if (course.source_type !== 'playlist') return course;

  const videos = [...course.videos];
  const visited = new Set();
  const limit = course.max_playlist_videos;
  let skipped = course.skipped_count;
  let token = course.next_page_token;
  while (token && videos.length < limit && visited.size < 49 && !visited.has(token)) {
    visited.add(token);
    const page = await loadPage(token);
    videos.push(...page.videos);
    skipped += page.skipped_count;
    token = page.next_page_token;
  }
  if (!videos.length) {
    throw new Error('No playable videos were found in the scanned pages. Try a public playlist with embeddable videos.');
  }
  const warnings = [];
  if (skipped) warnings.push(`${skipped} deleted, private, or unavailable video(s) were skipped.`);
  if (videos.length > limit || (token && videos.length >= limit)) warnings.push(`Imported the first ${limit} playable videos.`);
  else if (token) warnings.push('Only part of this playlist could be scanned. The videos found are shown below.');
  const ordered = videos.slice(0, limit).map((video, position) => ({ ...video, position }));
  return {
    ...course,
    thumbnail_url: course.thumbnail_url || ordered[0].thumbnail_url,
    videos: ordered,
    video_count: ordered.length,
    skipped_count: skipped,
    total_duration_seconds: ordered.reduce((total, video) => total + video.duration_seconds, 0),
    warnings,
  };
}

export const api = {
  getStatus: () => request('/api/status'),

  getDashboard: () => request(`/api/dashboard?today=${encodeURIComponent(getLocalDateStr())}`),

  getProfile: () => request('/api/profile'),

  updateProfile: (updates) =>
    request('/api/profile', { method: 'PATCH', body: JSON.stringify(updates) }),

  changePassword: (payload) =>
    request('/api/change-password', { method: 'POST', body: JSON.stringify(payload) }),

  inspectYouTubeUrl,

  getDemoCourses: () => request('/api/youtube/demo-courses'),

  previewSchedule: (videos, dailyMinutes) =>
    request('/api/youtube/preview-schedule', {
      method: 'POST',
      body: JSON.stringify({ videos, daily_minutes: dailyMinutes }),
    }),

  listCourses: () => request(`/api/courses?today=${encodeURIComponent(getLocalDateStr())}`),

  createCourse: (payload) =>
    request('/api/courses', {
      method: 'POST',
      body: JSON.stringify({ ...payload, today: getLocalDateStr() }),
    }),

  getCourse: (courseId) =>
    request(`/api/courses/${courseId}?today=${encodeURIComponent(getLocalDateStr())}`),

  deleteCourse: (courseId) =>
    request(`/api/courses/${courseId}`, { method: 'DELETE' }),

  regenerateSchedule: (courseId, dailyMinutes) =>
    request(`/api/courses/${courseId}/regenerate`, {
      method: 'POST',
      body: JSON.stringify({ daily_minutes: dailyMinutes, today: getLocalDateStr() }),
    }),

  pauseCourse: (courseId) =>
    request(`/api/courses/${courseId}/pause?today=${encodeURIComponent(getLocalDateStr())}`, {
      method: 'POST',
    }),

  resumeCourse: (courseId) =>
    request(`/api/courses/${courseId}/resume?today=${encodeURIComponent(getLocalDateStr())}`, {
      method: 'POST',
    }),

  resetCourse: (courseId, regenerate = false) =>
    request(`/api/courses/${courseId}/reset`, {
      method: 'POST',
      body: JSON.stringify({ regenerate, today: getLocalDateStr() }),
    }),

  rolloverCourseDay: (courseId, dayNumber) =>
    request(`/api/courses/${courseId}/rollover`, {
      method: 'POST',
      body: JSON.stringify({ day_number: dayNumber, today: getLocalDateStr() }),
    }),

  toggleSession: (sessionId, isCompleted) =>
    request(`/api/sessions/${sessionId}/toggle`, {
      method: 'POST',
      body: JSON.stringify({ is_completed: isCompleted, today: getLocalDateStr() }),
    }),

  editSession: (sessionId, updates) =>
    request(`/api/sessions/${sessionId}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),

  deleteSession: (sessionId) =>
    request(`/api/sessions/${sessionId}`, { method: 'DELETE' }),
};
