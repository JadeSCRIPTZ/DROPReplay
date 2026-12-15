/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: { 950: '#0b0c0f', 900: '#101216', 850: '#14171c', 800: '#191d23', 700: '#222730', 600: '#2e3440', 500: '#434b5a', 400: '#6b7485', 300: '#9aa3b4', 200: '#c4cad6', 100: '#e6e9ef' },
        flame: { 300: '#ffb066', 400: '#ff9433', 500: '#ff7a1a', 600: '#e65f00' },
        volt: { 300: '#7cc4ff', 400: '#45a8ff', 500: '#1e90ff', 600: '#0a72dc' },
      },
      fontFamily: {
        sans: ['"Inter Variable"', 'system-ui', 'sans-serif'],
        display: ['"Space Grotesk Variable"', '"Inter Variable"', 'sans-serif'],
        mono: ['"JetBrains Mono Variable"', 'ui-monospace', 'monospace'],
      },
      boxShadow: { glow: '0 0 0 1px rgba(255,122,26,.35), 0 8px 40px -8px rgba(255,122,26,.35)', glowBlue: '0 0 0 1px rgba(30,144,255,.35), 0 8px 40px -8px rgba(30,144,255,.3)' },
    },
  },
  plugins: [],
};
