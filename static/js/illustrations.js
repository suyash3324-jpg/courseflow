/** Bespoke editorial SVG illustrations for CourseFlow (warm paper, navy, muted indigo). */

export function heroDeskIllustration() {
  return `
    <svg viewBox="0 0 360 220" fill="none" xmlns="http://www.w3.org/2000/svg" class="hero-svg" aria-hidden="true">
      <!-- Subtle architectural frame -->
      <rect x="16" y="18" width="328" height="184" rx="16" fill="var(--bg-subtle)" stroke="var(--border-color)" stroke-width="1.2"/>
      <!-- Desk surface -->
      <line x1="36" y1="164" x2="324" y2="164" stroke="var(--border-strong)" stroke-width="2" stroke-linecap="round"/>
      <!-- Laptop base & screen -->
      <rect x="82" y="78" width="136" height="82" rx="8" fill="var(--bg-surface)" stroke="var(--text-primary)" stroke-width="1.8"/>
      <rect x="92" y="88" width="116" height="62" rx="4" fill="var(--primary-soft)"/>
      <!-- Video player UI inside laptop -->
      <circle cx="150" cy="116" r="14" fill="var(--primary)"/>
      <polygon points="146,110 157,116 146,122" fill="#FFFFFF"/>
      <rect x="104" y="138" width="92" height="4" rx="2" fill="var(--border-strong)"/>
      <rect x="104" y="138" width="54" height="4" rx="2" fill="var(--primary)"/>
      <path d="M68 164H232L224 169H76L68 164Z" fill="var(--text-primary)"/>
      <!-- Notebook & pen -->
      <rect x="238" y="128" width="52" height="36" rx="4" fill="var(--bg-surface)" stroke="var(--border-strong)" stroke-width="1.5"/>
      <line x1="246" y1="138" x2="280" y2="138" stroke="var(--primary)" stroke-width="2" stroke-linecap="round"/>
      <line x1="246" y1="146" x2="274" y2="146" stroke="var(--border-strong)" stroke-width="1.8" stroke-linecap="round"/>
      <line x1="246" y1="154" x2="268" y2="154" stroke="var(--border-strong)" stroke-width="1.8" stroke-linecap="round"/>
      <!-- Coffee mug -->
      <rect x="44" y="134" width="22" height="30" rx="4" fill="var(--bg-surface)" stroke="var(--border-strong)" stroke-width="1.5"/>
      <path d="M66 141C71 141 73 144 73 148C73 152 71 155 66 155" stroke="var(--border-strong)" stroke-width="1.5"/>
      <!-- Floating daily checklist card -->
      <rect x="218" y="34" width="112" height="68" rx="10" fill="var(--bg-surface)" stroke="var(--border-color)" stroke-width="1.3"/>
      <circle cx="234" cy="52" r="6" fill="var(--success)"/>
      <path d="M231.5 52L233.3 53.8L236.8 50.2" stroke="#FFFFFF" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="246" y="49" width="66" height="6" rx="3" fill="var(--text-primary)" opacity="0.75"/>
      <circle cx="234" cy="70" r="6" fill="var(--success)"/>
      <path d="M231.5 70L233.3 71.8L236.8 68.2" stroke="#FFFFFF" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="246" y="67" width="54" height="6" rx="3" fill="var(--text-primary)" opacity="0.45"/>
      <circle cx="234" cy="88" r="5.5" stroke="var(--primary)" stroke-width="1.6"/>
      <rect x="246" y="85" width="44" height="6" rx="3" fill="var(--primary)" opacity="0.35"/>
      <!-- Subtle plant / calm studio touch -->
      <rect x="44" y="40" width="62" height="28" rx="8" fill="var(--bg-surface)" stroke="var(--border-color)" stroke-width="1.2"/>
      <rect x="54" y="49" width="24" height="4" rx="2" fill="var(--primary)"/>
      <rect x="54" y="57" width="42" height="4" rx="2" fill="var(--border-strong)"/>
    </svg>
  `;
}

export function emptyNoCoursesIllustration() {
  return `
    <svg viewBox="0 0 180 120" fill="none" xmlns="http://www.w3.org/2000/svg" class="empty-svg" aria-hidden="true">
      <rect x="28" y="22" width="124" height="76" rx="10" fill="var(--bg-subtle)" stroke="var(--border-color)" stroke-width="1.4"/>
      <rect x="42" y="36" width="96" height="48" rx="6" fill="var(--bg-surface)" stroke="var(--border-strong)" stroke-width="1.4"/>
      <circle cx="90" cy="60" r="14" fill="var(--primary-soft)" stroke="var(--primary)" stroke-width="1.6"/>
      <polygon points="86,54 97,60 86,66" fill="var(--primary)"/>
    </svg>
  `;
}

export function emptyNoTasksIllustration() {
  return `
    <svg viewBox="0 0 180 120" fill="none" xmlns="http://www.w3.org/2000/svg" class="empty-svg" aria-hidden="true">
      <rect x="34" y="20" width="112" height="80" rx="10" fill="var(--bg-subtle)" stroke="var(--border-color)" stroke-width="1.4"/>
      <circle cx="90" cy="54" r="16" fill="var(--success-soft)" stroke="var(--success)" stroke-width="1.6"/>
      <path d="M83 54L88 59L98 49" stroke="var(--success)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="58" y="78" width="64" height="6" rx="3" fill="var(--border-strong)"/>
    </svg>
  `;
}

export function emptyNoCompletedIllustration() {
  return `
    <svg viewBox="0 0 180 120" fill="none" xmlns="http://www.w3.org/2000/svg" class="empty-svg" aria-hidden="true">
      <rect x="34" y="24" width="112" height="72" rx="10" fill="var(--bg-subtle)" stroke="var(--border-color)" stroke-width="1.4"/>
      <rect x="50" y="68" width="18" height="16" rx="3" fill="var(--border-strong)"/>
      <rect x="78" y="54" width="18" height="30" rx="3" fill="var(--primary-soft)" stroke="var(--primary)" stroke-width="1.3"/>
      <rect x="106" y="40" width="18" height="44" rx="3" fill="var(--primary)"/>
    </svg>
  `;
}

export function emptyNoSearchIllustration() {
  return `
    <svg viewBox="0 0 180 120" fill="none" xmlns="http://www.w3.org/2000/svg" class="empty-svg" aria-hidden="true">
      <circle cx="82" cy="54" r="24" fill="var(--bg-subtle)" stroke="var(--border-strong)" stroke-width="1.8"/>
      <line x1="100" y1="72" x2="118" y2="90" stroke="var(--text-muted)" stroke-width="3" stroke-linecap="round"/>
      <line x1="72" y1="54" x2="92" y2="54" stroke="var(--border-strong)" stroke-width="2" stroke-linecap="round"/>
    </svg>
  `;
}
