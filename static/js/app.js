/** CourseFlow SPA router, sidebar sync, theme manager, and bootstrap. */

import { api } from './api.js';
import { renderAddCourse } from './components/addCourse.js';
import { renderAnalytics } from './components/analytics.js';
import { renderCourseDetails } from './components/courseDetails.js';
import { renderDailyLearning } from './components/dailyLearning.js';
import { renderDashboard } from './components/dashboard.js';
import { renderMyCourses } from './components/myCourses.js';
import { renderSettings } from './components/settings.js';
import { renderVideoPlayer } from './components/videoPlayer.js';
import { closeModal, escapeHtml, setDefaultStudyMinutes, showToast } from './utils.js';

const appRoot = document.getElementById('appRoot');
const topbarTitle = document.getElementById('topbarTitle');
const sidebarCourses = document.getElementById('sidebarCourses');
const sidebar = document.getElementById('sidebar');
const sidebarBackdrop = document.getElementById('sidebarBackdrop');
const apiStatusCard = document.getElementById('apiStatusCard');

const ctx = {
  serverStatus: {
    youtube_api_configured: false,
    demo_mode_available: true,
  },
  navigate,
  syncSidebarCourses,
};

function closeMobileSidebar() {
  sidebar?.classList.remove('open');
  sidebarBackdrop?.classList.remove('open');
}

function syncSidebarCourses(courses) {
  if (!sidebarCourses) return;
  if (!courses || !courses.length) {
    sidebarCourses.innerHTML = '<div class="sidebar-empty">No courses yet</div>';
    return;
  }
  const currentPath = window.location.pathname;
  sidebarCourses.innerHTML = courses
    .map((c) => {
      const href = `/courses/${c.id}`;
      const isActive = currentPath === href;
      return `
        <a href="${href}" data-link="${href}" class="sidebar-course-link ${isActive ? 'active' : ''}" title="${escapeHtml(c.title)}">
          <span class="sidebar-course-title">${escapeHtml(c.title)}</span>
          <span class="sidebar-course-pct">${c.progress_percentage}%</span>
        </a>
      `;
    })
    .join('');
}

function setActiveNav(routeName) {
  document.querySelectorAll('.nav-item').forEach((el) => {
    el.classList.toggle('active', el.dataset.route === routeName);
  });
}

let activeCleanup = null;

async function route() {
  if (typeof activeCleanup === 'function') {
    activeCleanup();
    activeCleanup = null;
  }
  closeMobileSidebar();
  const path = window.location.pathname;

  let match;
  if (path === '/courses') {
    setActiveNav('courses');
    topbarTitle.textContent = 'My Courses';
    await renderMyCourses(appRoot, ctx);
  } else if (path === '/add') {
    setActiveNav('courses');
    topbarTitle.textContent = 'Add Course';
    await renderAddCourse(appRoot, ctx);
  } else if ((match = path.match(/^\/watch\/(\d+)(?:\/(\d+))?$/))) {
    setActiveNav('learn');
    topbarTitle.textContent = 'Course Player';
    activeCleanup = await renderVideoPlayer(appRoot, ctx, Number(match[1]), match[2] ? Number(match[2]) : null);
  } else if (path === '/learn') {
    setActiveNav('learn');
    topbarTitle.textContent = "Today's Learning";
    await renderDailyLearning(appRoot, ctx, null);
  } else if ((match = path.match(/^\/learn\/(\d+)$/))) {
    setActiveNav('learn');
    topbarTitle.textContent = "Today's Learning";
    await renderDailyLearning(appRoot, ctx, Number(match[1]));
  } else if ((match = path.match(/^\/courses\/(\d+)$/))) {
    setActiveNav('courses');
    topbarTitle.textContent = 'Course Details';
    await renderCourseDetails(appRoot, ctx, Number(match[1]));
  } else if (path === '/analytics') {
    setActiveNav('analytics');
    topbarTitle.textContent = 'Progress & Analytics';
    await renderAnalytics(appRoot, ctx);
  } else if (path === '/settings') {
    setActiveNav('settings');
    topbarTitle.textContent = 'Settings';
    await renderSettings(appRoot, ctx);
  } else {
    setActiveNav('dashboard');
    topbarTitle.textContent = 'Overview';
    await renderDashboard(appRoot, ctx);
  }
}

function navigate(path) {
  if (window.location.pathname !== path) {
    window.history.pushState({}, '', path);
  }
  route();
}

function initTheme() {
  const toggleBtn = document.getElementById('themeToggleBtn');
  toggleBtn?.addEventListener('click', async () => {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    try {
      await api.updateProfile({ theme: next });
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('courseflow_theme', next);
    } catch (error) {
      showToast(error.message, 'error');
    }
  });
}

function initGlobalListeners() {
  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[data-link]');
    if (link) {
      e.preventDefault();
      navigate(link.dataset.link);
    }
  });

  window.addEventListener('popstate', route);

  document.getElementById('openSidebarBtn')?.addEventListener('click', () => {
    sidebar?.classList.add('open');
    sidebarBackdrop?.classList.add('open');
  });

  document.getElementById('closeSidebarBtn')?.addEventListener('click', closeMobileSidebar);
  sidebarBackdrop?.addEventListener('click', closeMobileSidebar);

  document.getElementById('modalCloseBtn')?.addEventListener('click', closeModal);
  document.getElementById('modalOverlay')?.addEventListener('click', (e) => {
    if (e.target.id === 'modalOverlay') closeModal();
  });
}

async function bootstrap() {
  initTheme();
  initGlobalListeners();

  const flash = document.querySelector('.server-flash');
  if (flash) {
    showToast(flash.dataset.message, flash.dataset.type || 'success');
    flash.remove();
  }

  try {
    const status = await api.getStatus();
    ctx.serverStatus = status;
    if (apiStatusCard) {
      apiStatusCard.classList.toggle('connected', Boolean(status.youtube_api_configured));
      apiStatusCard.querySelector('.api-status-text').textContent = status.youtube_api_configured
        ? 'YouTube API Connected'
        : 'Demo Mode (No API Key)';
    }
  } catch {
    if (apiStatusCard) {
      apiStatusCard.querySelector('.api-status-text').textContent = 'Server status unavailable';
    }
  }

  try {
    const profile = await api.getProfile();
    document.documentElement.setAttribute('data-theme', profile.theme);
    localStorage.setItem('courseflow_theme', profile.theme);
    setDefaultStudyMinutes(profile.daily_minutes);
  } catch (error) {
    showToast(error.message, 'error');
  }

  try {
    const coursesRes = await api.listCourses();
    syncSidebarCourses(coursesRes.courses || []);
  } catch {}

  try {
    await route();
  } finally {
    document.documentElement.dataset.courseflowAppReady = 'true';
    document.dispatchEvent(new Event('courseflow:app-ready'));
  }
}

bootstrap();
