import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { apiPlugin } from './src/server/api'

const BUILD_ID = '2026-10-28 14:10:39'

export default defineConfig({
  // dashboard 作为 dsh 的子页挂在 /wb/ 前缀下（与 dsh 的 /assets 隔离）
  base: '/wb/',
  define: {
    __BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  plugins: [react(), apiPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 51015,
    host: '0.0.0.0', // 允许外部访问
    open: false, // 禁用自动打开浏览器
  },
  preview: {
    port: 51015,
    host: '0.0.0.0',
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
})
