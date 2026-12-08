/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './app/**/*.{js,jsx,ts,tsx}',
    './components/**/*.{js,jsx,ts,tsx}',
    './lib/**/*.{js,jsx,ts,tsx}',
  ],
  theme: {
    extend: {
      // All color values reference CSS custom properties so globals.css is the
      // single source of truth.
      colors: {
        bg: {
          primary:    'var(--bg-primary)',
          panel:      'var(--bg-panel)',
          card:       'var(--bg-card)',
          'card-hover': 'var(--bg-card-hover)',
          elevated:   'var(--bg-elevated)',
          input:      'var(--bg-input)',
        },
        'text-primary':   'var(--text-primary)',
        'text-secondary': 'var(--text-secondary)',
        'text-dim':       'var(--text-dim)',
        'text-ghost':     'var(--text-ghost)',

        background: 'var(--bg-primary)',
        foreground: 'var(--text-primary)',
        card: {
          DEFAULT:    'var(--bg-card)',
          foreground: 'var(--text-primary)',
        },
        border: {
          DEFAULT: 'var(--border)',
          bright:  'var(--border-bright)',
        },
        input: 'var(--bg-input)',
        ring:  'var(--amber)',
        primary: {
          DEFAULT:    'var(--amber)',
          foreground: '#000000',
        },
        secondary: {
          DEFAULT:    'var(--bg-elevated)',
          foreground: 'var(--text-primary)',
        },
        muted: {
          DEFAULT:    'var(--bg-elevated)',
          foreground: 'var(--text-secondary)',
        },
        accent: {
          DEFAULT:    'var(--bg-card)',
          foreground: 'var(--text-primary)',
        },
        destructive: {
          DEFAULT:    'var(--semantic-negative)',
          foreground: 'var(--text-primary)',
        },
        amber: {
          DEFAULT: 'var(--amber)',
          dim:     'var(--amber-dim)',
        },
        green: {
          DEFAULT: 'var(--semantic-positive)',
        },
        red: {
          DEFAULT: 'var(--semantic-negative)',
        },
        blue: {
          DEFAULT: 'var(--semantic-info)',
        },
      },
      borderRadius: {
        sm:   'var(--radius-sm)',
        DEFAULT: 'var(--radius-base)',
        md:   'var(--radius-md)',
        lg:   'var(--radius-lg)',
        card: 'var(--radius-card)',
        full: 'var(--radius-full)',
      },
      boxShadow: {
        DEFAULT: 'var(--shadow-1)',
        lg:  'var(--shadow-2)',
        xl:  'var(--shadow-2)',
        '2xl': 'var(--shadow-3)',
      },
      fontFamily: {
        mono: 'var(--font-mono)',
        sans: 'var(--font-sans)',
      },
    },
  },
  plugins: [],
};
