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

  const res = await fetch(path, config);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.code = data.code || 'API_ERROR';
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  getStatus: () => request('/api/status'),

  getDashboard: () => request(`/api/dashboard?today=${encodeURIComponent(getLocalDateStr())}`),

  getProfile: () => request('/api/profile'),

  updateProfile: (updates) =>
    request('/api/profile', { method: 'PATCH', body: JSON.stringify(updates) }),

  changePassword: (payload) =>
    request('/api/change-password', { method: 'POST', body: JSON.stringify(payload) }),

  inspectYouTubeUrl: (url) =>
    request('/api/youtube/inspect', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),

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
