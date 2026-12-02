// 발표 내용과 그걸 다루는 순수 함수들. /present와 /remote가 같이 쓴다.
// 처음엔 예시(talk.json), 노트북에서 PPT·대본을 올리면 세션의 talk로 갈아 끼운다(setTalk).
import data from './data/talk.json';

export type Sentence = { text: string; keyword: string; similar: string[] };
// context: 이 슬라이드를 설명할 때 나올 법한 말(AI 분석). 대본과 다르게 말해도 맥락으로 위치를 찾는 데 쓴다
export type Slide = { no: number; title: string; image: string; sentences: Sentence[]; context?: string[]; text?: string };
export type Talk = { title: string; minutes: number; slides: Slide[]; analyzedBy?: 'ai' | 'rules' };
export const sample = data as Talk;

// ES 모듈의 live binding: 다른 파일의 `slides`, `talk`도 바뀐 값을 본다
export let talk: Talk = sample;
export let slides: Slide[] = sample.slides;
export function setTalk(t: Talk) { if (t !== talk && t?.slides?.length) { talk = t; slides = t.slides; index = null; } }

// ---------- 문장 단위 비교 ----------
// 단어 하나가 아니라 '말한 문장 전체'를 대본 문장과 비교한다. 띄어쓰기·어미는 무시하고 글자 두 개씩(바이그램) 잘라
// 대본 전체에서 드문 조각일수록 무겁게(IDF) 코사인 유사도를 잰다. 대본 문장에는 핵심어·비슷한 표현도 섞어서
// 같은 뜻을 다른 말로 해도 잡히게 한다.
// ponytail: 글자 조각 겹침이라 완전히 다른 낱말로 바꿔 말하면 못 잡음 → GEMINI_API_KEY가 있으면 AI가 한 번 더 판단.
const END = /(습니다|었어요|았어요|였어요|했어요|이에요|예요|에요|어요|아요|해요|세요|이요|에서|으로|은|는|이|가|을|를|의|에|로|과|와|도|요|죠)$/;
function grams(text: string) {
  const m = new Map<string, number>();
  for (let w of text.split(/\s+/)) {
    w = w.toLowerCase().replace(/[^0-9a-z가-힣%]/g, '').replace(END, '');
    if (!w) continue;
    const gs = w.length < 2 ? [w] : Array.from({ length: w.length - 1 }, (_, i) => w.slice(i, i + 2));
    for (const g of gs) m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}
type Index = { sents: { si: number; j: number; f: Map<string, number> }[]; idf: (g: string) => number };
let index: Index | null = null;
function getIndex(): Index {
  if (index) return index;
  const sents = slides.flatMap((sl, si) => sl.sentences.map((s, j) => ({ si, j, f: grams(`${s.text} ${s.keyword} ${(s.similar ?? []).join(' ')}`) })));
  const df = new Map<string, number>(); sents.forEach(s => s.f.forEach((_, g) => df.set(g, (df.get(g) ?? 0) + 1)));
  return (index = { sents, idf: g => Math.log((sents.length + 1) / ((df.get(g) ?? 0) + 0.5)) });
}
function cosine(a: Map<string, number>, b: Map<string, number>, idf: (g: string) => number) {
  let dot = 0, na = 0, nb = 0;
  a.forEach((v, g) => { const w = idf(g); na += (v * w) ** 2; const u = b.get(g); if (u) dot += v * u * w * w; });
  b.forEach((v, g) => { nb += (v * idf(g)) ** 2; });
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
// 말한 문장이 지금 슬라이드·다음 슬라이드의 어느 문장인지. 확실할 때만(점수 0.2 이상, 다른 슬라이드보다 0.08 이상 높음)
export const SENT_MIN = 0.2, SENT_MARGIN = 0.08;
export function locateSentence(utterance: string, cur: number): { slide: number; j: number; sim: number } | null {
  const { sents, idf } = getIndex();
  const f = grams(utterance);
  if ([...f.values()].reduce((a, b) => a + b, 0) < 4) return null; // 너무 짧은 말은 판단하지 않음
  const scored = sents.map(s => ({ ...s, sim: cosine(f, s.f, idf) })).sort((a, b) => b.sim - a.sim);
  const best = scored[0];
  if (!best || best.sim < SENT_MIN) return null;
  const other = scored.find(s => s.si !== best.si)?.sim ?? 0;
  if (best.sim - other < SENT_MARGIN) return null;
  if (best.si !== cur && best.si !== cur + 1) return null; // 한 번에 한 장만, 뒤로는 안 감
  return { slide: best.si, j: best.j, sim: best.sim };
}

// 띄어쓰기·문장부호는 무시하고 비교
export const norm = (s: string) => s.toLowerCase().replace(/[^0-9a-z가-힣%]/g, '');

// 받아쓴 글에 이 문장의 keyword나 similar 중 하나가 들어 있으면 그 표현을 돌려줌
export function matchSentence(heard: string, s: Sentence): string | null {
  const h = norm(heard);
  return [s.keyword, ...(s.similar ?? [])].find(w => norm(w).length >= 2 && h.includes(norm(w))) ?? null;
}

// 대본 순서대로 안 해도: 지금 슬라이드에서 지금 문장 이후의 아무 문장이나 맞으면 그 문장으로
export function matchAhead(heard: string, slide: number, from: number): number | null {
  const ss = slides[slide]?.sentences ?? [], h = norm(heard);
  // 핵심어가 직접 들린 문장이 있으면 그중 가장 뒤 문장(건너뛴 것), 없으면 비슷한 표현이 들린 첫 문장
  let best: number | null = null;
  for (let j = from; j < ss.length; j++) if (norm(ss[j].keyword).length >= 2 && h.includes(norm(ss[j].keyword))) best = j;
  if (best != null) return best;
  for (let j = from; j < ss.length; j++) if (matchSentence(heard, ss[j])) return j;
  return null;
}


// 위치 이동: 문장 단위로 앞/뒤, 슬라이드 경계를 넘어감
export function step(slide: number, sentenceIndex: number, d: 1 | -1) {
  let si = slide, ji = sentenceIndex + d;
  if (ji >= slides[si].sentences.length) { if (si + 1 >= slides.length) return { slide: si, sentenceIndex: ji - 1 }; si++; ji = 0; }
  if (ji < 0) { if (si === 0) return { slide: 0, sentenceIndex: 0 }; si--; ji = slides[si].sentences.length - 1; }
  return { slide: si, sentenceIndex: ji };
}

// 질의응답: 질문의 단어와 슬라이드의 title·keyword·similar·context가 겹치는 개수로 점수.
// ponytail: 조사만 떼는 단순 비교. 동의어("가격"↔"비용")는 context/similar에 적혀 있어야 잡힘.
const JOSA = /(은|는|이|가|을|를|의|에|에서|으로|로|과|와|도|만|이랑|랑|요|까요|나요)$/;
export function qaCandidates(question: string, max = 3) {
  const words = question.split(/\s+/).map(w => norm(w).replace(JOSA, '')).filter(w => w.length >= 2);
  if (!words.length) return [];
  return slides.map((sl, i) => {
    const terms = [sl.title, ...(sl.context ?? []), ...sl.sentences.flatMap(s => [s.keyword, ...(s.similar ?? [])])];
    const matched = [...new Set(terms.filter(t => { const n = norm(t); return n.length >= 2 && words.some(w => n.includes(w) || w.includes(n)); }))];
    return { slide: i, matched, score: matched.length };
  }).filter(c => c.score > 0).sort((a, b) => b.score - a.score || a.slide - b.slide).slice(0, max);
}
