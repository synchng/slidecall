// 답변 대본·자료 만들기. 서버(/api/generate)가 Gemini로 문장을 다듬고, 안 되면 준비 자료만으로 조립한다.
// 숫자와 근거는 항상 evidence.json에서만 온다(AI가 새 숫자를 만들지 않음).
import data from './data/evidence.json';
import { norm } from './talk';

export type Bar = { label: string; value: number; key?: boolean };
export type Chart = { title: string; unit: string; source: string; bars: Bar[] };
export type Evidence = { id: string; kind: string; show: string; title: string; chip: string; text: string; answer: string; script: string; keywords: string[]; slide?: number; chart?: Chart };
export const evidence = (data as { items: Evidence[] }).items;
export const evidenceById = (id: string) => evidence.find(e => e.id === id);

// **굵게** 표시를 조각으로
export type Seg = { text: string; kind: 'filler' | 'body' | 'key' };
export function parseBold(s: string, base: 'body' | 'filler' = 'body'): Seg[] {
  return s.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map(t => t.startsWith('**') ? { text: t.slice(2, -2), kind: 'key' } : { text: t, kind: base });
}
export const plain = (s: string) => s.replace(/\*\*/g, '');

// 질문·요청과 근거의 겹침 점수(띄어쓰기 무시, 조사 뗀 단어 기준)
const JOSA = /(은|는|이|가|을|를|의|에|에서|으로|로|과|와|도|만|랑|요|까요|나요|줘|줘요)$/;
export function rankEvidence(text: string, max = 3) {
  const words = text.split(/\s+/).map(w => norm(w).replace(JOSA, '')).filter(w => w.length >= 2);
  return evidence.map(e => {
    const terms = [...e.keywords, e.title, plain(e.text)].map(norm);
    const hit = words.filter(w => terms.some(t => t.includes(w) || (w.length >= 2 && w.includes(t) && t.length >= 2)));
    return { e, score: new Set(hit).size };
  }).sort((a, b) => b.score - a.score).filter((x, i) => x.score > 0 || i < max).slice(0, max);
}

// ---------- 서버 호출 ----------
async function callAI<T>(body: object): Promise<T | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000); // 8초 넘으면 취소
  try {
    const r = await fetch('/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
    if (!r.ok) return null;
    const j = await r.json();
    return j.ok ? (j.data as T) : null;
  } catch { return null; } finally { clearTimeout(t); }
}

// ---------- 답변 대본 ----------
export type Style = 'base' | 'retry' | 'long' | 'logic';
export type Script = { segments: Seg[]; ai: boolean; seconds: number };
const secondsOf = (segs: Seg[]) => Math.max(10, Math.round(segs.map(s => s.text).join('').length / 4.5)); // 말하기 약 4.5자/초

export async function makeScript(question: string, ids: string[], style: Style = 'base'): Promise<Script> {
  const items = ids.map(evidenceById).filter(Boolean) as Evidence[];
  const ai = await callAI<{ segments: Seg[] }>({ task: 'script', question, style, evidence: items.map(e => ({ title: e.title, text: plain(e.text), script: plain(e.script) })) });
  if (ai?.segments?.length) return { segments: ai.segments, ai: true, seconds: secondsOf(ai.segments) };
  return { ...fallbackScript(items, style), ai: false };
}
// 준비 자료만으로 조립: 회색은 근거 없는 연결 문장(솔직하게 말하도록)
export function fallbackScript(items: Evidence[], style: Style): Omit<Script, 'ai'> {
  const order = style === 'retry' ? [...items].reverse() : items;
  const use = style === 'long' ? order : order.slice(0, 2);
  const segs: Seg[] = [{ text: '좋은 질문인데요. ', kind: 'filler' }];
  use.forEach((e, i) => {
    if (style === 'logic') segs.push({ text: ['첫째, ', '둘째, ', '셋째, '][i] ?? '', kind: 'filler' });
    segs.push(...parseBold(e.script + ' '));
  });
  if (style === 'long') segs.push({ text: '더 많은 사람으로는 다음 단계에서 확인하겠습니다.', kind: 'filler' });
  return { segments: segs, seconds: secondsOf(segs) };
}

// ---------- 자료 만들기 ----------
export type Format = 'image' | 'chart' | 'video';
export type Material = { format: Format; title: string; caption: string; chart: Chart; big: boolean; simple: boolean; themed: boolean; ai: boolean };
export async function makeMaterial(request: string, format: Format, ids: string[], opts: { themed: boolean; big?: boolean; simple?: boolean; variant?: number }): Promise<Material> {
  const items = ids.map(evidenceById).filter(Boolean) as Evidence[];
  const charts = items.filter(e => e.chart);
  const withChart = charts.length ? charts[(opts.variant ?? 0) % charts.length] : evidence.find(e => e.chart)!; // '다시 만들기'는 다음 근거의 차트로
  const chart = withChart.chart!;
  const base = { format, chart, big: !!opts.big, simple: !!opts.simple, themed: opts.themed };
  const ai = await callAI<{ title: string; caption: string }>({ task: 'material', request, format, variant: opts.variant ?? 0, evidence: items.map(e => ({ title: e.title, text: plain(e.text), chart: e.chart })) });
  if (ai?.title) return { ...base, title: ai.title, caption: ai.caption ?? '', ai: true };
  return { ...base, title: chart.title, caption: plain(withChart.text), ai: false };
}
