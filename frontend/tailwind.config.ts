import type { Config } from 'tailwindcss';

/**
 * Design tokens for the dark theme. One accent colour (brand), neutral surfaces, no gradients.
 */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: '#2BB3A3',
          hover: '#249C8E',
          soft: '#163531',
          ring: '#1F6B62',
          fg: '#07201C',
          text: '#4CC9BA',
        },
        ink: {
          900: '#E8EBEF',
          700: '#C3C9D2',
          500: '#8E97A3',
          400: '#6B7480',
        },
        line: {
          DEFAULT: '#2B3340',
          strong: '#3B4555',
        },
        surface: {
          DEFAULT: '#151A21',
          muted: '#1B212A',
          app: '#0E1116',
        },
        warn: {
          text: '#F2C078',
          bg: '#2A2416',
          line: '#4D3F1D',
        },
        danger: {
          text: '#F19A95',
          bg: '#2C1A19',
          line: '#55302D',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      boxShadow: {
        panel: '0 1px 2px rgba(0, 0, 0, 0.4), 0 2px 6px rgba(0, 0, 0, 0.35)',
        pop: '0 8px 24px rgba(0, 0, 0, 0.55)',
      },
    },
  },
  plugins: [],
} satisfies Config;
