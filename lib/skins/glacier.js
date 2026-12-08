// Skin: Glacier — pale ice, LIGHT polarity. The first light skin and the leak
// test for the token layer: anything that reads wrong here is fixed by adding or
// retuning a token, never by a skin-id check.
// The "bright" semantic tints are DARKER here because
// their job (readable text on a low-opacity semantic fill) inverts on light.
export default {
  id: 'glacier',
  label: 'Glacier',
  note: 'pale ice, light',
  tokens: {
    // Surfaces — floor is the coolest, cards are white
    'bg-primary': '#dce6ee',
    'bg-panel': '#ecf2f8',
    'bg-card': '#ffffff',
    'bg-card-hover': '#f6f9fc',
    'bg-elevated': '#f1f6fa',
    'bg-input': '#f4f8fb',
    // Borders — "bright" means more visible, which on light is darker
    'border': '#c9d6e0',
    'border-bright': '#8fa3b3',
    // Text
    'text-primary': '#0f1c26',
    'text-secondary': '#42525e',
    'text-dim': '#5e6f7c',
    'text-ghost': '#b4c2cd',
    // Accent — deep ice blue; amber-dim becomes a pale accent wash
    'amber': '#0c6499',          // mockup #0f6ea8: floor text on it was 4.35:1
    'amber-dim': '#9cc4e0',
    // Semantic — meanings locked, darkened to hold AA on white
    'semantic-positive': '#0d7158',
    'semantic-negative': '#b5202c',
    'semantic-warning': '#a8480c',
    'semantic-caution': '#7a5600',
    'semantic-info': '#1664a8',
    'semantic-positive-bright': '#0a5c47',
    'semantic-negative-bright': '#8f1821',
    'semantic-caution-bright': '#5c4000',
    // Shadows — soft slate, not black
    'card-shadow': '0 1px 3px rgba(15,28,38,0.10), 0 0 0 1px rgba(15,28,38,0.05)',
    'card-shadow-hover': '0 6px 18px rgba(15,28,38,0.14), 0 0 0 1px rgba(15,28,38,0.08)',
    // Bevels — sheen/highlights are dark tints on a light surface
    'hi1': 'rgba(15,28,38,0.04)',
    'hi2': 'rgba(15,28,38,0.10)',
    'sh1': 'rgba(15,28,38,0.12)',
    'sh2': 'rgba(15,28,38,0.25)',
    'shadow-1': '0 1px 3px rgba(15,28,38,0.12)',
    'shadow-2': '0 4px 14px rgba(15,28,38,0.16)',
    'shadow-3': '0 12px 32px rgba(15,28,38,0.22)',
    // Radius — tight 3px base
    'radius-sm': '2px',
    'radius-base': '3px',
    'radius-md': '4px',
    'radius-lg': '6px',
    'radius-card': '5px',
    // LCD readout — ink on frosted glass
    'lcd': '#0f3c58',
    'lcdbg': '#dbe7f0',
    'glow': 'none',
    // Native controls render light
    'color-scheme': 'light',
  },
};
