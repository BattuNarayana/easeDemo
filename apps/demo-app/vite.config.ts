import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
  allowedHosts: [
    'swaziland-focusing-featured-designer.trycloudflare.com'
  ]
}
})
