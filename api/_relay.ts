// 개발 서버용 세션 중계: Firebase 없이도 같은 와이파이의 아이폰과 노트북을 잇는다.
// 연결하면 전체 세션을 한 번 보내고(SSE 'full'), 그다음부터는 바뀐 부분만 보낸다('patch').
// ponytail: 메모리에만 저장 → 개발 서버를 끄면 세션이 사라짐. 배포(Vercel)에서는 Firebase를 쓴다.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';

type Obj = Record<string, unknown>;
const session: Obj = {};
const clients = new Set<ServerResponse>();

// "feedback/abc" 같은 경로 키는 한 항목만 바꾼다
function apply(target: Obj, p: Obj) {
  for (const [k, v] of Object.entries(p)) {
    const [head, ...rest] = k.split('/');
    if (!rest.length) { target[k] = v; continue; }
    const box = (target[head] && typeof target[head] === 'object' ? target[head] : (target[head] = {})) as Obj;
    box[rest.join('/')] = v;
  }
}
const send = (res: ServerResponse, event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
const readBody = (req: IncomingMessage) => new Promise<string>((ok, fail) => {
  let raw = ''; req.on('data', c => { raw += c; if (raw.length > 8e6) { fail(new Error('too large')); req.destroy(); } }); req.on('end', () => ok(raw));
});

// 같은 와이파이에서 열 수 있는 이 컴퓨터 주소
export function lanUrls(port: number) {
  return Object.values(networkInterfaces()).flat()
    .filter(i => i && i.family === 'IPv4' && !i.internal)
    .map(i => `http://${i!.address}:${port}`);
}

export function relay(req: IncomingMessage, res: ServerResponse, next: () => void, port: number) {
  const url = req.url ?? '';
  if (url.startsWith('/api/session/stream')) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    send(res, 'full', { session, serverNow: Date.now() });
    clients.add(res);
    const ping = setInterval(() => res.write(`: ping ${Date.now()}\n\n`), 15000);
    req.on('close', () => { clearInterval(ping); clients.delete(res); });
    return;
  }
  if (url.startsWith('/api/session/patch') && req.method === 'POST') {
    readBody(req).then(raw => {
      const p = JSON.parse(raw || '{}') as Obj;
      p.updatedAt = Date.now();
      apply(session, p);
      for (const c of clients) send(c, 'patch', p);
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}');
    }).catch(() => { res.statusCode = 400; res.end('{"ok":false}'); });
    return;
  }
  if (url.startsWith('/api/session/ping')) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, relay: true, now: Date.now() })); return; }
  if (url.startsWith('/api/host')) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ urls: lanUrls(port) })); return; }
  next();
}
