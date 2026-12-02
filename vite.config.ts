import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { generate } from './api/_gemini'
import { relay } from './api/_relay'

// 개발 서버에서도 Vercel 함수와 같은 /api/generate를 쓰게 함.
// GEMINI_API_KEY는 VITE_ 접두사가 없어서 화면 코드로 내려가지 않는다.
const devApi = (env: Record<string, string>): Plugin => ({
  name: 'dev-api',
  configureServer(server) {
    // 세션 중계 + 이 컴퓨터의 와이파이 주소(QR용)
    server.middlewares.use((req, res, next) => relay(req, res, next, server.config.server.port ?? 5173));
    server.middlewares.use('/api/generate', (req, res) => {
      let raw = '';
      req.on('data', c => { raw += c; });
      req.on('end', async () => {
        let body = {};
        try { body = JSON.parse(raw || '{}'); } catch { /* 빈 요청 */ }
        const { status, json } = await generate(body, env.GEMINI_API_KEY, env.GEMINI_MODEL);
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify(json));
      });
    });
  },
});

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  base: './', // GitHub Pages(…/slidecall/)처럼 하위 경로에 올려도 동작. 주소는 #/remote 형태(HashRouter)
  plugins: [react(), devApi(loadEnv(mode, process.cwd(), ''))],
}))
