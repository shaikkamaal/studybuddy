/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        primary: {
          50: '#eef3ff', 100: '#e0eaff', 200: '#c3d5ff', 300: '#9db9fb',
          400: '#7297f4', 500: '#4f7df0', 600: '#3a63dd', 700: '#2f4cb4',
          800: '#283f92', 900: '#233670',
        },
        lavender: { 50: '#f3f1ff', 100: '#e9e6ff', 200: '#d5cfff', 300: '#b7aef8', 400: '#9b8cf0', 500: '#8b7cf8', 600: '#735fe3', 700: '#5c4cc4' },
        mint: { 50: '#effdf5', 100: '#d9faea', 200: '#b3f4d5', 300: '#7fe8b6', 400: '#47d695', 500: '#2fbf8f', 600: '#1f9c71', 700: '#1d7c5c' },
        ink: '#232c4a',
        muted: '#66719a',
        mist: '#f5f7ff',
      },
      fontFamily: {
        sans: ['Nunito', 'system-ui', 'sans-serif'],
        display: ['Sora', 'Nunito', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(35,44,74,0.06), 0 8px 24px rgba(35,44,74,0.08)',
        pop: '0 12px 40px rgba(35,44,74,0.18)',
      },
      keyframes: {
        float: { '0%, 100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-10px)' } },
        blink: { '0%, 92%, 100%': { transform: 'scaleY(1)' }, '96%': { transform: 'scaleY(0.08)' } },
        sway: { '0%, 100%': { transform: 'rotate(-6deg)' }, '50%': { transform: 'rotate(6deg)' } },
        pulseSoft: { '0%, 100%': { opacity: '0.5' }, '50%': { opacity: '1' } },
        slideUp: { from: { opacity: '0', transform: 'translateY(12px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
        shimmer: { from: { backgroundPosition: '200% 0' }, to: { backgroundPosition: '-200% 0' } },
      },
      animation: {
        float: 'float 4s ease-in-out infinite',
        blink: 'blink 5s ease-in-out infinite',
        sway: 'sway 3.5s ease-in-out infinite',
        pulseSoft: 'pulseSoft 2.2s ease-in-out infinite',
        slideUp: 'slideUp 0.35s ease-out both',
        shimmer: 'shimmer 1.6s linear infinite',
      },
    },
  },
  plugins: [],
};
