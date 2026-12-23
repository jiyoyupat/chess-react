import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Chess.com's game-info endpoint has no CORS headers and wants a browser-like User-Agent, so it is relayed here.
const chesscom = {
  '/chesscom-callback': {
    target: 'https://www.chess.com',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/chesscom-callback/, '/callback'),
    headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36' },
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: { proxy: chesscom },
  preview: { proxy: chesscom },
})
