// Skin: Archiver Night — dark LCD panels set into grey archiver chrome.
// Anything not listed here falls through
// to the beacon baseline. Semantic meanings are locked: crit is still red.
export default {
  id: 'archiver-night',
  label: 'Archiver Night',
  note: 'grey chrome, dark LCD panels',
  tokens: {
    // Surfaces — face/face2 are the chrome, panel/panel2 are the inset readouts
    'bg-primary': '#3c3f43',
    'bg-panel': '#45484d',
    'bg-card': '#17191c',
    'bg-card-hover': '#1d2024',
    'bg-elevated': '#1d2024',
    'bg-input': '#101316',
    // Borders — hard dark edge (sh1) against the chrome, lighter bevel (hi2) when lit
    'border': '#0c0d0e',
    'border-bright': '#575c62',
    // Text
    'text-primary': '#e7e9ec',
    'text-secondary': '#b3bac2',
    'text-dim': '#9aa2aa',       // mockup #858d95 was 2.7:1 on the chrome
    'text-ghost': '#4a5057',
    // Accent
    'amber': '#f59652',          // mockup #f0883e: chrome text on it was 4.2:1
    'amber-dim': '#7a4420',
    // Semantic
    'semantic-positive': '#4fc46a',
    'semantic-negative': '#ff6b63',
    'semantic-warning': '#e8742a',
    'semantic-caution': '#e0a83c',
    'semantic-info': '#6cb6e8',
    'semantic-positive-bright': '#8ee0a0',
    'semantic-negative-bright': '#ffa8a3',
    'semantic-caution-bright': '#f0c77a',
    // Bevels — a touch stronger than beacon so they read on the lighter chrome
    'hi1': 'rgba(255,255,255,0.05)',
    'hi2': 'rgba(255,255,255,0.14)',
    // Radius — the archiver is square
    'radius-sm': '0px',
    'radius-base': '0px',
    'radius-md': '0px',
    'radius-lg': '0px',
    'radius-card': '0px',
    // LCD readout
    'lcd': '#f59652',
    'lcdbg': '#101316',
    'glow': 'none',
    // Window chrome: darker rest state so taskbar-text keeps 4.5:1 (default hi1 lightens the bar)
    'taskbar-item-bg': 'rgba(0,0,0,0.12)',
  },
};
