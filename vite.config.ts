import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiPort = Number(process.env.DODAMI_SERVER_PORT ?? 8787);

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // DODAMI_SHARE=1 이면 같은 사내망의 다른 컴퓨터도 회의방 링크로 들어올 수 있게 연다.
    host: process.env.DODAMI_SHARE === '1' ? true : undefined,
    proxy: {
      // xfwd: 서버가 요청한 컴퓨터를 알아야 다른 컴퓨터에는 회의방 API 만 열어 준다.
      // ws: true — 마이크 PCM 을 보내는 /api/stt/stream WebSocket 도 같은 길로 넘긴다.
      '/api': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: true, xfwd: true, ws: true },
      // WhisperLiveKit WebSocket (/wlk/asr → ws://127.0.0.1:8765/asr)
      '/wlk': { target: `ws://127.0.0.1:${process.env.DODAMI_WLK_PORT ?? 8765}`, ws: true, rewrite: (p) => p.replace(/^\/wlk/, '') },
    },
  },
});
