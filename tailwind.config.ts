import type { Config } from 'tailwindcss'

const config: Config = {
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        // 與 globals.css 的 --primary 同色；保留 hex 是為了 border-primary/30 這類透明度寫法
        primary: '#2B6A5E',
        'primary-dark': '#235A50',
        'primary-light': '#E8F5F2',
        'text-main': '#0e141b',
        'text-sub': '#4e7397',
        border: '#e7edf3',
        bg: '#f6f7f8',
      },
      fontFamily: {
        sans: ['var(--font-noto)', 'Inter', '-apple-system', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
export default config
