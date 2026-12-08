// Skin: Beacon — the original look. This is the BASELINE skin: its token
// values are byte-identical to `:root` in app/globals.css, so applying it is
// pixel-equivalent to applying nothing. Every other skin is resolved on top of
// this map (missing keys fall through to these values), and the contract test
// in lib/skins/skins.test.js asserts this file and globals.css never drift apart.
//
// If you change a :root value in globals.css, change it here too (the test
// will tell you).
export default {
  id: 'beacon',
  label: 'Beacon',
  note: 'original dashboard',
  tokens: {
    // Surfaces
    'bg-primary': '#050509',
    'bg-panel': '#0c0c18',
    'bg-card': '#0f0f1c',
    'bg-card-hover': '#13132a',
    'bg-elevated': '#16162e',
    'bg-input': '#0a0a16',
    // Borders
    'border': '#1c1c2c',
    'border-bright': '#2a2a42',
    // Text
    'text-primary': '#e8e8ed',
    'text-secondary': '#9898b0',
    'text-dim': '#6868a0',
    'text-ghost': '#3a3a60',
    // Accent
    'amber': '#f59e0b',
    'amber-dim': '#78500a',
    // Semantic (meanings locked — skins recolor, never remap)
    'semantic-positive': '#22c55e',
    'semantic-negative': '#ef4444',
    'semantic-warning': '#f97316',
    'semantic-caution': '#f59e0b',
    'semantic-info': '#60a5fa',
    'semantic-positive-bright': '#6ee79f',
    'semantic-negative-bright': '#ff9a9a',
    'semantic-caution-bright': '#f5c56b',
    // Shadows / glows
    'card-shadow': '0 1px 4px rgba(0,0,0,0.55), 0 0 0 1px rgba(255,255,255,0.04)',
    'card-shadow-hover': '0 6px 20px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.07)',
    'panel-glow': '0 0 0 1px color-mix(in srgb, var(--amber) 8%, transparent)',
    'amber-glow': '0 0 16px color-mix(in srgb, var(--amber) 12%, transparent)',
    // Bevels
    'hi1': 'rgba(255,255,255,0.03)',
    'hi2': 'rgba(255,255,255,0.10)',
    'sh1': 'rgba(0,0,0,0.30)',
    'sh2': 'rgba(0,0,0,0.60)',
    'logo-backing': '#f4f4f2', // tile behind third-party site icons; light in every skin
    // Elevation ramp
    'shadow-1': '0 1px 4px rgba(0,0,0,0.40)',
    'shadow-2': '0 4px 16px rgba(0,0,0,0.55)',
    'shadow-3': '0 12px 40px rgba(0,0,0,0.70)',
    // Radius scale
    'radius-sm': '4px',
    'radius-base': '6px',
    'radius-md': '8px',
    'radius-lg': '12px',
    'radius-card': '10px',
    'radius-full': '9999px',
    // Typography
    'font-sans': "'Outfit', sans-serif",
    'font-mono': "'JetBrains Mono', monospace",
    // LCD readout
    'lcd': '#a0f0a0',
    'lcdbg': '#0a1a0a',
    // Glow recipe
    'glow': 'none',
    // Focus ring
    'focus-ring': '0 0 0 2px var(--amber)',
    // Native control scheme
    'color-scheme': 'dark',
    // Window chrome (defaults reference existing tokens)
    'desktop-bg': 'var(--bg-primary)',
    'window-bg': 'var(--bg-primary)',
    'window-border': 'var(--border)',
    'window-border-active': 'var(--border-bright)',
    'window-shadow': 'var(--shadow-2)',
    'window-shadow-active': 'var(--shadow-3)',
    'titlebar-bg': 'var(--bg-panel)',
    'titlebar-bg-active': 'var(--bg-elevated)',
    'titlebar-text': 'var(--text-dim)',
    'titlebar-text-active': 'var(--text-primary)',
    'window-control': 'var(--text-dim)',
    'window-control-hover-bg': 'var(--hi2)',
    'window-close-hover-bg': 'var(--semantic-negative)',
    'window-close-hover-text': 'var(--bg-primary)',
    'taskbar-bg': 'var(--bg-panel)',
    'taskbar-border': 'var(--border)',
    'taskbar-text': 'var(--text-secondary)',
    'taskbar-item-bg': 'var(--hi1)',
    'taskbar-item-active-bg': 'var(--bg-elevated)',
    'taskbar-item-active-text': 'var(--text-primary)',
    'taskbar-indicator': 'var(--amber)',
    'snap-preview-bg': 'var(--hi2)',
    'snap-preview-border': 'var(--border-bright)',
    'desktop-wallpaper': 'none',
    'desktop-icon-text': 'var(--text-primary)',
    'desktop-icon-label-bg': 'var(--bg-panel)',
    'desktop-icon-selected-bg': 'var(--bg-elevated)',
    'desktop-icon-selected-text': 'var(--text-primary)',
    'desktop-icon-glyph': 'var(--text-secondary)',
    'desktop-icon-label-bg-busy': 'var(--bg-panel)',
    'desktop-currents-1': 'var(--semantic-info)',
    'desktop-currents-2': 'var(--text-secondary)',
    'desktop-currents-3': 'var(--semantic-positive)',
    'desktop-vis-low': 'var(--semantic-info)',
    'desktop-vis-mid': 'var(--semantic-positive)',
    'desktop-vis-high': 'var(--semantic-caution)',
    'desktop-vis-peak': 'var(--text-primary)',
  },
};
