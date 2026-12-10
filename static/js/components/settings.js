/** Settings view: account profile, password, theme, and study preferences. */

import { api } from '../api.js';
import { escapeHtml, setDefaultStudyMinutes, showToast } from '../utils.js';

export async function renderSettings(container, ctx) {
  const profile = await api.getProfile();
  let currentTheme = profile.theme;
  let defaultMinutes = profile.daily_minutes;

  function draw() {
    const apiConnected = Boolean(ctx.serverStatus.youtube_api_configured);

    container.innerHTML = `
      <div class="view-enter">
        <div class="page-header">
          <div>
            <h1 class="page-title">Settings</h1>
            <p class="page-subtitle">Manage your account and personal study preferences</p>
          </div>
        </div>

        <div class="wizard-stack" style="max-width:720px;">
          <section class="card card-padded">
            <h2 class="section-title" style="margin-bottom:14px;">Your account</h2>
            <div class="settings-account-meta">
              <span>${escapeHtml(profile.email)}</span>
              <span>Member since ${escapeHtml(new Date(profile.created_at).toLocaleDateString())}</span>
            </div>
            <form id="profileForm" class="settings-profile-form">
              <label for="profileName">Full name</label>
              <div class="settings-inline-form">
                <input class="input" type="text" id="profileName" maxlength="100" required value="${escapeHtml(profile.full_name)}">
                <button type="submit" class="btn btn-primary btn-sm">Save name</button>
              </div>
            </form>
          </section>

          <section class="card card-padded">
            <h2 class="section-title" style="margin-bottom:14px;">Change password</h2>
            <form id="passwordForm" class="settings-password-form">
              <label for="currentPassword">Current password</label>
              <input class="input" id="currentPassword" type="password" autocomplete="current-password" required>
              <label for="newPassword">New password</label>
              <input class="input" id="newPassword" type="password" autocomplete="new-password" required>
              <p class="auth-hint">At least 12 characters with uppercase and lowercase letters, a number, and a symbol.</p>
              <label for="confirmNewPassword">Confirm new password</label>
              <input class="input" id="confirmNewPassword" type="password" autocomplete="new-password" required>
              <button type="submit" class="btn btn-primary btn-sm">Update password</button>
            </form>
          </section>

          <section class="card card-padded">
            <h2 class="section-title" style="margin-bottom:4px;">Appearance</h2>
            <p class="page-subtitle" style="margin-bottom:16px;">Choose between daylight and dark mode.</p>
            <div class="tabs">
              <button type="button" class="tab-btn ${currentTheme === 'light' ? 'active' : ''}" data-set-theme="light">Light Mode</button>
              <button type="button" class="tab-btn ${currentTheme === 'dark' ? 'active' : ''}" data-set-theme="dark">Dark Mode</button>
            </div>
          </section>

          <section class="card card-padded">
            <h2 class="section-title" style="margin-bottom:4px;">Default Daily Study Time</h2>
            <p class="page-subtitle" style="margin-bottom:16px;">Pre-selected when adding new YouTube courses.</p>
            <form id="defaultMinutesForm" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              <input type="number" min="5" max="480" id="defaultMinutesInput" class="input mono" style="width:120px;" value="${defaultMinutes}">
              <span style="font-size:13.5px;color:var(--text-muted);">minutes / day</span>
              <button type="submit" class="btn btn-primary btn-sm">Save Preference</button>
            </form>
          </section>

          <section class="card card-padded">
            <h2 class="section-title" style="margin-bottom:4px;">YouTube Data API v3 Integration</h2>
            <p class="page-subtitle" style="margin-bottom:14px;">API keys are stored securely on the backend in <code>.env</code> and never exposed to the browser.</p>
            <div class="banner ${apiConnected ? 'banner-success' : 'banner-warning'}" style="margin-bottom:0;">
              <div>
                <strong>${apiConnected ? 'Connected' : 'Demo Mode Active'}</strong>
                <div style="font-size:13px;margin-top:2px;">
                  ${apiConnected
                    ? 'CourseFlow is actively fetching real YouTube playlists, video durations, thumbnails, and chapters.'
                    : 'Add YOUTUBE_API_KEY to your server .env file and restart Flask to enable live YouTube imports.'}
                </div>
              </div>
              <span class="badge ${apiConnected ? 'badge-success' : 'badge-demo'}">${apiConnected ? 'Live API' : 'Demo Fallback'}</span>
            </div>
          </section>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-set-theme]').forEach((button) => {
      button.addEventListener('click', async () => {
        const nextTheme = button.dataset.setTheme;
        try {
          await api.updateProfile({ theme: nextTheme });
          currentTheme = nextTheme;
          document.documentElement.setAttribute('data-theme', currentTheme);
          localStorage.setItem('courseflow_theme', currentTheme);
          draw();
        } catch (error) {
          showToast(error.message, 'error');
        }
      });
    });

    container.querySelector('#profileForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      try {
        const updated = await api.updateProfile({
          full_name: container.querySelector('#profileName').value,
        });
        profile.full_name = updated.full_name;
        const userChip = document.querySelector('.user-chip');
        if (userChip) userChip.textContent = updated.full_name;
        showToast('Name updated', 'success');
      } catch (error) {
        showToast(error.message, 'error');
      }
    });

    container.querySelector('#passwordForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      try {
        await api.changePassword({
          current_password: form.querySelector('#currentPassword').value,
          new_password: form.querySelector('#newPassword').value,
          confirm_password: form.querySelector('#confirmNewPassword').value,
        });
        form.reset();
        showToast('Password updated', 'success');
      } catch (error) {
        showToast(error.message, 'error');
      }
    });

    container.querySelector('#defaultMinutesForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const val = Number.parseInt(container.querySelector('#defaultMinutesInput').value, 10);
      if (Number.isNaN(val) || val < 5 || val > 480) {
        showToast('Enter a value between 5 and 480 minutes.', 'error');
        return;
      }
      try {
        const updated = await api.updateProfile({ daily_minutes: val });
        defaultMinutes = updated.daily_minutes;
        setDefaultStudyMinutes(defaultMinutes);
        showToast('Default study time saved', 'success');
      } catch (error) {
        showToast(error.message, 'error');
      }
    });
  }

  draw();
}
