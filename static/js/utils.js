/** Shared formatting, validation, toast, and modal helpers for CourseFlow. */

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function getDefaultStudyMinutes() {
  try {
    const val = parseInt(localStorage.getItem('courseflow_default_minutes'), 10);
    if (!Number.isNaN(val) && val >= 5 && val <= 480) return val;
  } catch {}
  return 30;
}

export function setDefaultStudyMinutes(minutes) {
  try {
    localStorage.setItem('courseflow_default_minutes', String(minutes));
  } catch {}
}

export function getLocalDateStr(dateObj = new Date()) {
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatFriendlyDate(isoDateStr) {
  if (!isoDateStr) return '—';
  const parts = isoDateStr.split('-').map(Number);
  if (parts.length !== 3) return isoDateStr;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatDurationHuman(totalSeconds) {
  const sec = Math.max(0, Math.round(totalSeconds || 0));
  const hours = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const secs = sec % 60;
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  if (mins > 0) {
    return `${mins} min`;
  }
  return `${secs}s`;
}

export function formatTimestamp(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds || 0));
  const hours = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const secs = sec % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function parseTimestampInput(value) {
  if (typeof value === 'number' && !Number.isNaN(value)) return Math.max(0, Math.floor(value));
  const str = String(value || '').trim();
  if (!str) return null;
  if (/^\d+$/.test(str)) return parseInt(str, 10);
  const parts = str.split(':').map((p) => p.trim());
  if (parts.some((p) => !/^\d+$/.test(p))) return null;
  const nums = parts.map(Number);
  if (nums.length === 2) {
    if (nums[1] >= 60) return null;
    return nums[0] * 60 + nums[1];
  }
  if (nums.length === 3) {
    if (nums[1] >= 60 || nums[2] >= 60) return null;
    return nums[0] * 3600 + nums[1] * 60 + nums[2];
  }
  return null;
}

export function validateYouTubeUrlClient(rawUrl) {
  const val = String(rawUrl || '').trim();
  if (!val) {
    return { valid: false, message: 'Please paste a YouTube playlist or video URL.' };
  }
  try {
    const normalized = /^https?:\/\//i.test(val) ? val : `https://${val}`;
    const parsed = new URL(normalized);
    const host = parsed.hostname.toLowerCase();
    const allowed = [
      'youtube.com',
      'www.youtube.com',
      'm.youtube.com',
      'music.youtube.com',
      'youtu.be',
      'www.youtu.be',
    ];
    if (!allowed.includes(host)) {
      return { valid: false, message: 'URL must be from youtube.com or youtu.be.' };
    }
    const listId = parsed.searchParams.get('list');
    const videoId = parsed.searchParams.get('v');
    const isShortOrLive = /^\/(shorts|live|embed)\/[^/]+/.test(parsed.pathname);
    const isYoutuBe = host.includes('youtu.be') && parsed.pathname.length > 1;
    if (!listId && !videoId && !isShortOrLive && !isYoutuBe) {
      return { valid: false, message: 'No playlist ID (list=) or video ID (v=) detected in URL.' };
    }
    return { valid: true };
  } catch {
    return { valid: false, message: 'Please enter a valid URL.' };
  }
}

export function showToast(message, type = 'default') {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3600);
}

export function openModal({ title, html, onMount }) {
  const overlay = document.getElementById('modalOverlay');
  const titleEl = document.getElementById('modalTitle');
  const bodyEl = document.getElementById('modalBody');
  if (!overlay || !titleEl || !bodyEl) return;
  titleEl.textContent = title;
  bodyEl.innerHTML = html;
  overlay.hidden = false;
  if (typeof onMount === 'function') {
    onMount(bodyEl, closeModal);
  }
}

export function closeModal() {
  const overlay = document.getElementById('modalOverlay');
  if (overlay) overlay.hidden = true;
}
