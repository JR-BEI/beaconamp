// Skin: Classic Chrome — silver chrome with a green LCD, the look of the late-90s desktop
// players. Omitted keys fall through to beacon.
export default {
  id: 'classic-chrome',
  label: 'Classic Chrome',
  note: 'silver + LCD',
  tokens: {
    'bg-primary': '#4a4e55',
    'bg-panel': '#585d66',
    'bg-card': '#31343a',
    'bg-card-hover': '#363a40',
    'bg-elevated': '#3a3e45',
    'bg-input': '#2b2e33',
    'border': '#15171a',
    'border-bright': '#7b818a',
    'text-primary': '#dfe3e9',
    'text-secondary': '#d3d8de',   // mockup #aab1ba was 3.1:1 on the silver chrome
    'text-dim': '#b8bfc7',
    'text-ghost': '#5c6169',
    'amber': '#00ff3c',
    'amber-dim': '#0a7a22',
    'semantic-positive': '#00ff3c',
    'semantic-negative': '#ff8f8f',   // mockup #ff5b5b was 4.1:1 on bg-card
    'semantic-warning': '#ff9a1a',
    'semantic-caution': '#ffd000',
    'semantic-info': '#a0d4ff',
    'semantic-positive-bright': '#8fffae',
    'semantic-negative-bright': '#ffa3a3',
    'semantic-caution-bright': '#ffe680',
    'hi1': 'rgba(255,255,255,0.06)',
    'hi2': 'rgba(255,255,255,0.16)',
    'radius-sm': '0px', 'radius-base': '0px', 'radius-md': '0px', 'radius-lg': '0px', 'radius-card': '0px',
    'lcd': '#00ff3c',
    'lcdbg': '#0b110b',
    'glow': 'none',
    // Window chrome: darker rest state so taskbar-text keeps 4.5:1 (default hi1 lightens the bar)
    'taskbar-item-bg': 'rgba(0,0,0,0.12)',
    // Winamp-style visualizer wallpapers: the classic green → yellow → red analyzer.
    'desktop-vis-low': '#18d830',
    'desktop-vis-mid': '#e8e020',
    'desktop-vis-high': '#ff3a1e',
  },
};
