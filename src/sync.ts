// /session 하나로 /present ↔ /remote 상태를 주고받는다.
// .env에 Firebase 값이 있으면 Realtime Database, 없으면 개발 서버 중계(같은 와이파이), 그것도 없으면 같은 브라우저 탭끼리.
// ponytail: 세션은 /session 하나뿐 → 발표자 한 명 기준. 여러 팀이 쓰면 /session/{코드}로 나눈다.
import { useEffect, useState } from 'react';
import { initializeApp } from 'firebase/app';
import { getDatabase, onValue, ref, update, serverTimestamp, type Database } from 'firebase/database';
import { setTalk, type Talk } from './talk';

export type Mode = 'idle' | 'talking' | 'paused' | 'recover' | 'qa';
export type Session = {
  mode: Mode; slide: number; sentenceIndex: number;
  spokenKeywords: string[]; lastSpoken: string; pausedAt: number | null; updatedAt: number;
  startedAt: number | null;               // 발표 시작 시각(타이머)
  mic: boolean; presentAt: number;        // 노트북 마이크·하트비트
  advance: { to: number; at: number; matched?: string[] } | null; // 핵심어를 다 말함 / 맥락상 다음 슬라이드(matched) → 3초 뒤 넘어가기 예고
  movedAt: number;                        // 자동으로 넘어간 시각('넘어가는중...' 표시)
  question: string;                       // 질의응답 중 들은 질문
  qaReturn: { slide: number; sentenceIndex: number } | null;
  view: 'keyword' | 'caption';            // 발표 중 화면: 핵심어 카드 / 실시간 자막
  captions: string[];                     // 최근에 확정된 말(자막)
  overlay: Overlay | null;                // 청중 화면에 슬라이드 대신 띄운 자료
  request: { text: string; at: number } | null; // 말로 한 자료 요청
  feedback: Record<string, Feedback>;     // 팀원 피드백(id → 내용)
  applied: string[];                      // 반영한 피드백 효과: 'slow' | 'loud' | 'look' | 'example' | 'time' | 'qa:7' …
  saved: Overlay[];                       // 발표 끝나고 자료에 추가할 것
  talk: Talk | null;                      // 노트북에서 올린 발표 자료 + 대본 분석 결과
  remoteAt: number;                       // 아이폰 리모컨 하트비트(인트로 QR 화면의 '연결됨')
  timing: { pause: number; advance: number }; // 멈춤으로 볼 침묵(ms, 자막 화면은 +1.5초) · 다음 슬라이드로 넘어가기 전 기다림(ms)
};
export const DEFAULT_TIMING = { pause: 2500, advance: 5000 };
// 화면 설정에 맞는 멈춤 기준(자막 화면은 말이 자막으로 보이니 조금 더 기다림)
export const pauseMs = (s: Pick<Session, 'timing' | 'view'>) => (s.timing?.pause ?? DEFAULT_TIMING.pause) + (s.view === 'caption' ? 1500 : 0);
export const advanceMs = (s: Pick<Session, 'timing'>) => s.timing?.advance ?? DEFAULT_TIMING.advance;
export const sec = (ms: number) => `${Number((ms / 1000).toFixed(1))}초`;
export type Feedback = { id: string; from: string; text: string; at: number; status: 'new' | 'later' | 'applied' };
export type Overlay = { kind: 'material'; spec: import('./ai').Material } | { kind: 'evidence'; id: string };
export const initial: Session = {
  mode: 'idle', slide: 0, sentenceIndex: 0, spokenKeywords: [], lastSpoken: '', pausedAt: null, updatedAt: 0,
  startedAt: null, mic: false, presentAt: 0, advance: null, movedAt: 0, question: '', qaReturn: null,
  view: 'keyword', captions: [], overlay: null, request: null, feedback: {}, applied: [], saved: [], talk: null, remoteAt: 0, timing: { pause: 2500, advance: 5000 },
};

// 동기화 경로 3가지: Firebase(.env 있을 때, 배포용) → 개발 서버 중계(같은 와이파이) → 같은 브라우저 탭끼리
const env = import.meta.env;
export const usingFirebase = !!(env.VITE_FB_API_KEY && env.VITE_FB_DB_URL);
export type Transport = 'firebase' | 'relay' | 'local' | 'connecting';
let transport: Transport = usingFirebase ? 'firebase' : 'connecting';
let db: Database | null = null;
let offset = 0; // 서버 시계 - 이 기기 시계 (기기마다 시계가 달라서 보정)
export const now = () => Date.now() + offset;

const KEY = 'slidecall-session';
const readLocal = (): Session => { try { return { ...initial, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return initial; } };
let current: Session = initial;
let online = false;
const subs = new Set<() => void>();
const notify = () => subs.forEach(f => f());
// 세션이 들어올 때마다 발표 내용(슬라이드·대본 분석)도 갈아 끼움
const emit = (s: Session) => { current = s; if (s.talk) setTalk(s.talk); notify(); };
const setOnline = (v: boolean) => { if (online !== v) { online = v; notify(); } };

// "feedback/abc" 같은 경로 키는 한 항목만 바꾼다
function applyPatch(base: Session, p: Record<string, unknown>): Session {
  const next = { ...base } as Record<string, unknown>;
  for (const [k, v] of Object.entries(p)) {
    const [head, ...rest] = k.split('/');
    if (!rest.length) next[k] = v;
    else next[head] = { ...(next[head] as object ?? {}), [rest.join('/')]: v };
  }
  return next as Session;
}

let bc: BroadcastChannel | null = null;
if (usingFirebase) {
  db = getDatabase(initializeApp({ apiKey: env.VITE_FB_API_KEY, databaseURL: env.VITE_FB_DB_URL, projectId: env.VITE_FB_PROJECT_ID, appId: env.VITE_FB_APP_ID }));
  onValue(ref(db, '.info/serverTimeOffset'), s => { offset = s.val() || 0; });
  onValue(ref(db, 'session'), snap => emit({ ...initial, ...(snap.val() || {}) }));
  onValue(ref(db, '.info/connected'), snap => setOnline(!!snap.val()));
} else {
  // 개발 서버 중계가 있으면 그걸로(아이폰도 연결됨), 없으면 같은 브라우저만
  fetch('/api/session/ping', { cache: 'no-store' }).then(r => r.json()).then(j => { if (!j.relay) throw 0; startRelay(); }).catch(() => {
    transport = 'local'; online = true;
    bc = 'BroadcastChannel' in window ? new BroadcastChannel('slidecall') : null;
    bc?.addEventListener('message', e => emit(e.data));
    emit(readLocal());
  });
}
function startRelay() {
  transport = 'relay';
  const es = new EventSource('/api/session/stream'); // 끊기면 브라우저가 알아서 다시 연결 → 'full'을 다시 받음
  es.addEventListener('full', e => { const d = JSON.parse((e as MessageEvent).data); offset = d.serverNow - Date.now(); setOnline(true); emit({ ...initial, ...d.session }); });
  es.addEventListener('patch', e => emit(applyPatch(current, JSON.parse((e as MessageEvent).data))));
  es.onerror = () => setOnline(false);
}

export function patch(p: Partial<Session> | Record<string, unknown>) {
  if (db) return update(ref(db, 'session'), { ...p, updatedAt: serverTimestamp() }).catch(() => {});
  const next = applyPatch(current, { ...p, updatedAt: now() });
  if (transport === 'relay') {
    emit(next); // 바로 반영하고 서버로(돌아오는 같은 값은 다시 적용돼도 같음)
    fetch('/api/session/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) }).catch(() => setOnline(false));
    return;
  }
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* 저장 공간 부족 */ }
  bc?.postMessage(next); emit(next);
}
export const getSession = () => current;
export const getTransport = () => transport;

// 여러 기기가 동시에 쓰는 목록(팀원 피드백)은 항목 하나만 고친다 → 서로 덮어쓰지 않음
export function patchItem(key: 'feedback', id: string, value: Feedback) {
  patch({ [`${key}/${id}`]: value });
}

// 세션 + 연결 상태 + 마지막 동기화 지연(ms)
export function useSession() {
  const [, force] = useState(0);
  useEffect(() => { const on = () => force(x => x + 1); subs.add(on); return () => { subs.delete(on); }; }, []);
  const s = current;
  return { s, online: online && transport !== 'connecting', lag: s.updatedAt ? Math.max(0, now() - s.updatedAt) : null, transport };
}
