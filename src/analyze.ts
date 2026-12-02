// 노트북에서 올린 PPT/PDF + 대본 → 발표 내용(Talk)으로 분석.
// AI(Gemini)가 문장별 핵심어·비슷한 표현·슬라이드 맥락어를 뽑고, 키가 없거나 실패하면 규칙으로 뽑는다.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import JSZip from 'jszip';
import type { Sentence, Slide, Talk } from './talk';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
export type RawSlide = { title: string; text: string; image: string; notes: string };

// ---------- 파일 읽기 ----------
export async function readDeck(file: File, onProgress?: (done: number, total: number) => void): Promise<RawSlide[]> {
  if (/\.pdf$/i.test(file.name)) return readPdf(file, onProgress);
  if (/\.pptx$/i.test(file.name)) return readPptx(file);
  throw new Error('PDF나 PPTX 파일만 읽을 수 있어요');
}
// PDF: 슬라이드를 이미지(1280px JPEG)로 그리고 글자도 읽는다
async function readPdf(file: File, onProgress?: (d: number, t: number) => void) {
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const out: RawSlide[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    // pdfjs는 띄어쓰기도 따로 된 조각으로 준다 → 조각은 그대로 붙이고 줄 끝(hasEOL)에만 공백
    const all = (await page.getTextContent()).items.filter((it): it is typeof it & { str: string; transform: number[]; hasEOL: boolean } => 'str' in it);
    const join = (xs: typeof all) => xs.map(it => it.str + (it.hasEOL ? ' ' : '')).join('').replace(/\s+/g, ' ').trim();
    const items = all.filter(it => it.str.trim());
    const maxH = Math.max(0, ...items.map(it => Math.abs(it.transform[3])));
    const title = join(all.filter(it => Math.abs(it.transform[3]) >= maxH * 0.9));
    const v1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: 1280 / v1.width });
    const canvas = document.createElement('canvas'); canvas.width = vp.width; canvas.height = vp.height;
    await page.render({ canvasContext: canvas.getContext('2d')!, viewport: vp }).promise;
    out.push({ title, text: join(all), image: canvas.toDataURL('image/jpeg', 0.75), notes: '' });
    onProgress?.(i, pdf.numPages);
  }
  return out;
}
// PPTX: 글자·제목·발표자 노트(슬라이드 그림은 못 그려서 제목 상자로 보임 → 화면까지 쓰려면 PDF로)
async function readPptx(file: File) {
  const zip = await JSZip.loadAsync(file);
  const texts = (xml: string) => [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m => m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'"));
  const names = Object.keys(zip.files).filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  const out: RawSlide[] = [];
  for (const n of names) {
    const xml = await zip.file(n)!.async('string');
    const titleSp = xml.split('<p:sp>').find(sp => /type="(title|ctrTitle)"/.test(sp));
    const all = texts(xml);
    const rels = zip.file(n.replace('slides/', 'slides/_rels/') + '.rels');
    const m = rels && (await rels.async('string')).match(/Target="\.\.\/notesSlides\/(notesSlide\d+\.xml)"/);
    const notesFile = m && zip.file('ppt/notesSlides/' + m[1]);
    const notes = notesFile ? texts(await notesFile.async('string')).filter(t => !/^\d+$/.test(t.trim())).join(' ').trim() : '';
    out.push({ title: (titleSp ? texts(titleSp).join(' ') : all[0] || '').trim(), text: all.join(' '), image: '', notes });
  }
  return out;
}

// 대본: 슬라이드 사이를 --- 로 나누고, 없으면 빈 줄로 나눈 문단을 순서대로
export function splitScript(text: string): string[] {
  text = text.trim(); if (!text) return [];
  return (/^\s*---+\s*$/m.test(text) ? text.split(/^\s*---+\s*$/m) : text.split(/\n\s*\n/)).map(p => p.trim()).filter(Boolean);
}
const splitSentences = (t: string) => t.replace(/\r/g, '').split(/(?<=[.!?。？！])\s+|\n+/).map(s => s.trim()).filter(s => s.length > 1);

// ---------- 규칙 분석(AI가 없을 때) ----------
const PARTICLES = ['에서부터', '으로부터', '이라는', '에서는', '에게서', '으로는', '이라고', '에서', '으로', '에게', '한테', '까지', '부터', '처럼', '보다', '라는', '이며', '이고', '들이', '들은', '들을', '들의', '은', '는', '이', '가', '을', '를', '의', '에', '로', '과', '와', '도', '만', '들'];
const STOP = new Set(['그리고', '그래서', '그러나', '하지만', '그런데', '또한', '이것', '그것', '이번', '오늘', '여러분', '저희', '우리', '제가', '저는', '정말', '바로', '통해', '대한', '위해', '대해', '이런', '그런', '어떤', '모든', '많은', '가장', '먼저', '다음', '이제', '여기', '지금', '때문', '경우', '부분', '내용', '슬라이드', '말씀', '함께', '계속', '이렇게', '그렇게', '생각', '사실', '정도', '하나', '감사']);
// 서술어·연결형(돌아오면·길어지면·보고·찾는…)은 핵심어에서 뺀다
const VERBISH = /(요|니다|죠|다|[었았였혔했됐웠]을?|는데|지만|면서|려고|도록|어서|아서|해서|하면|되면|으면|오면|지면|가면|보면|보고|하고|되고|하며|하는|되는|찾는|적인|있는|없는|같은|히|게)$/;
function stem(w: string) { w = w.replace(/[^0-9A-Za-z가-힣%]/g, ''); for (const p of PARTICLES) if (w.length - p.length >= 2 && w.endsWith(p)) return w.slice(0, -p.length); return w; }
function tokens(t: string) {
  return t.split(/\s+/).map(raw => {
    const clean = raw.replace(/[^0-9A-Za-z가-힣%]/g, '');
    if (!clean || VERBISH.test(clean)) return null;
    const w = stem(clean);
    if (w.length < 2 || STOP.has(w) || /^\d+$/.test(w)) return null;
    return { w, bare: w === clean };
  });
}
function nounsOf(t: string) { // 단어 + 붙어 있는 명사 두 개("서버 비용")
  const tk = tokens(t), out: string[] = [];
  tk.forEach((a, i) => { if (!a) return; out.push(a.w); const b = tk[i + 1]; if (a.bare && b && b.w !== a.w) out.push(`${a.w} ${b.w}`); });
  return out;
}
export function analyzeRules(raw: RawSlide[], scripts: string[], title: string): Talk {
  const n = Math.max(raw.length, scripts.length);
  const parts = Array.from({ length: n }, (_, i) => scripts[i] || raw[i]?.notes || raw[i]?.text || '');
  // 대본 전체에서 드문 말일수록 그 문장·슬라이드를 잘 가리킨다(IDF)
  const docs = parts.flatMap(p => splitSentences(p)).map(s => new Set(nounsOf(s)));
  const df = new Map<string, number>(); docs.forEach(d => d.forEach(w => df.set(w, (df.get(w) ?? 0) + 1)));
  const idf = (w: string) => Math.log((docs.length + 1) / ((df.get(w) ?? 0) + 0.5)) + (w.includes(' ') ? 0.6 : 0);
  const slides: Slide[] = parts.map((p, i) => {
    let ss = splitSentences(p).reduce<string[]>((a, s) => { if (a.length && a[a.length - 1].replace(/\s/g, '').length < 12) a[a.length - 1] += ' ' + s; else a.push(s); return a; }, []);
    if (ss.length > 4) ss = Array.from({ length: 4 }, (_, g) => ss.slice(Math.floor(g * ss.length / 4), Math.floor((g + 1) * ss.length / 4)).join(' '));
    const sentences: Sentence[] = ss.map(text => {
      const cands = [...new Set(nounsOf(text))].sort((a, b) => idf(b) - idf(a));
      const keyword = cands.find(c => text.includes(c)) ?? cands[0] ?? text.split(' ')[0];
      return { text, keyword, similar: cands.filter(c => c !== keyword && !keyword.includes(c)).slice(0, 3) };
    });
    const ctx = [...new Set(nounsOf(`${raw[i]?.title ?? ''} ${raw[i]?.text ?? ''} ${p}`))].sort((a, b) => idf(b) - idf(a)).slice(0, 12);
    const t = (raw[i]?.title || sentences[0]?.keyword || `슬라이드 ${i + 1}`).slice(0, 30);
    return { no: i + 1, title: t, image: raw[i]?.image ?? '', sentences: sentences.length ? sentences : [{ text: t, keyword: t, similar: [] }], context: ctx, text: raw[i]?.text ?? '' };
  });
  const chars = parts.join('').replace(/\s/g, '').length;
  return { title, minutes: Math.max(1, Math.round(chars / 4.5 / 60)), slides, analyzedBy: 'rules' };
}

// ---------- AI 분석 ----------
type AiSlide = { title?: string; sentences?: { text?: string; keyword?: string; similar?: string[] }[]; context?: string[] };
export async function analyze(raw: RawSlide[], scriptText: string, title: string): Promise<Talk> {
  const scripts = splitScript(scriptText);
  const base = analyzeRules(raw, scripts, title);
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 40000);
    const r = await fetch('/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl.signal,
      body: JSON.stringify({ task: 'analyze', slides: base.slides.map((s, i) => ({ no: s.no, title: raw[i]?.title ?? '', text: (raw[i]?.text ?? '').slice(0, 600), script: (scripts[i] || raw[i]?.notes || '').slice(0, 1200) })) }) });
    clearTimeout(t);
    const j = await r.json();
    const ai: AiSlide[] | undefined = j.ok ? j.data.slides : undefined;
    if (!ai?.length) return base;
    // AI 결과를 검사하며 합치기: 핵심어가 문장 안에 없으면 규칙 결과로
    const slides = base.slides.map((s, i) => {
      const a = ai[i]; if (!a) return s;
      const sentences = (a.sentences ?? []).filter(x => x.text && x.keyword).map(x => ({
        text: x.text!, keyword: x.text!.includes(x.keyword!) ? x.keyword! : (s.sentences[0]?.keyword ?? x.keyword!),
        similar: (x.similar ?? []).filter(w => typeof w === 'string' && w.trim()).slice(0, 6),
      }));
      return { ...s, title: a.title?.slice(0, 30) || s.title, sentences: sentences.length ? sentences : s.sentences, context: [...new Set([...(a.context ?? []), ...(s.context ?? [])])].slice(0, 20) };
    });
    return { ...base, slides, analyzedBy: 'ai' };
  } catch { return base; }
}
