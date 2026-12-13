import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  base: '/health-claims/',
  plugins: [react(), tailwindcss()],
  build: { outDir: "dist/client" },
  server: { host: '127.0.0.1', port: 5173, strictPort: false },
})
