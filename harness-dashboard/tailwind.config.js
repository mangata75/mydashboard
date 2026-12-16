/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        harness: {
          plan: '#3B82F6',
          execute: '#10B981',
          verify: '#F59E0B',
          ship: '#8B5CF6',
        },
        gate: {
          passed: '#10B981',
          failed: '#EF4444',
          pending: '#6B7280',
          skipped: '#9CA3AF',
        },
        task: {
          pending: '#6B7280',
          'in-progress': '#F59E0B',
          completed: '#10B981',
          blocked: '#EF4444',
        },
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
    },
  },
  plugins: [],
}
