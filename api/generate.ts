// Vercel 서버 함수: POST /api/generate
import { generate } from './_gemini';

type Req = { method?: string; body?: unknown };
type Res = { status(n: number): Res; json(x: unknown): void };

export default async function handler(req: Req, res: Res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
  const { status, json } = await generate(body, process.env.GEMINI_API_KEY, process.env.GEMINI_MODEL);
  res.status(status).json(json);
}
