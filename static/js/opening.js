/** First-load brand reveal; SPA route changes never reload or replay it. */

(() => {
  const intro = document.getElementById('openingIntro');
  const mainContent = document.querySelector('[data-opening-main]');
  if (!intro || !mainContent) return;

  const navigation = performance.getEntriesByType('navigation')[0];
  const isReload = navigation?.type === 'reload';
  const forced = document.body.dataset.openingForce === 'true';
  let sameOriginReferrer = false;
  try {
    sameOriginReferrer =
      Boolean(document.referrer) &&
      new URL(document.referrer).origin === window.location.origin;
  } catch {
    sameOriginReferrer = false;
  }

  if (!forced && !isReload && sameOriginReferrer) {
    intro.remove();
    return;
  }

  document.documentElement.classList.remove('opening-pending');
  mainContent.inert = true;
  mainContent.setAttribute('aria-busy', 'true');
  intro.classList.add('opening-intro--visible');

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const minimumDuration = reducedMotion ? 0 : 2100;
  const startedAt = performance.now();
  let appReady = document.body.dataset.openingWait !== 'app';
  let isClosing = false;

  function finishWhenReady() {
    if (!appReady || isClosing || performance.now() - startedAt < minimumDuration) return;
    isClosing = true;
    intro.classList.add('opening-intro--leaving');
    window.setTimeout(() => {
      intro.remove();
      mainContent.inert = false;
      mainContent.removeAttribute('aria-busy');
    }, reducedMotion ? 0 : 420);
  }

  document.addEventListener(
    'courseflow:app-ready',
    () => {
      appReady = true;
      finishWhenReady();
    },
    { once: true },
  );
  if (document.documentElement.dataset.courseflowAppReady === 'true') {
    appReady = true;
    finishWhenReady();
  }
  window.setTimeout(finishWhenReady, minimumDuration);
})();
