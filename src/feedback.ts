// 팀원 피드백 → 반영하면 발표자 화면에서 실제로 바뀌는 것
import type { Feedback, Session } from './sync';

export const QUICK = ['천천히 말해요', '목소리 크게', '청중 쪽 보기', '예시 하나 더', '시간 2분 남음', 'p.8 그래프 다시'];

export type Effect = { code: string; badge: string; ask: string; done: string };
export function effectOf(text: string): Effect {
  const t = text.replace(/\s/g, '');
  const page = text.match(/p\.?\s*(\d+)/i);
  if (/천천히|느리게|빨라/.test(t)) return { code: 'slow', badge: '천천히', ask: '반영하면 다음 문장에 쉼 표시를 넣어줘요', done: '문장에 쉼 표시(/)를 넣었어요' };
  if (page) return { code: `qa:${Number(page[1]) - 1}`, badge: `p.${page[1]}`, ask: `반영하면 p.${page[1]}을 질의응답 후보 1순위로 올려요`, done: '질의응답 후보 1순위로 올려요' };
  if (/목소리|크게|안들/.test(t)) return { code: 'loud', badge: '목소리 크게', ask: '반영하면 카드에 ‘목소리 크게’를 계속 보여줘요', done: '카드에 ‘목소리 크게’를 띄웠어요' };
  if (/청중|시선|쪽보/.test(t)) return { code: 'look', badge: '청중 쪽 보기', ask: '반영하면 카드에 ‘청중 쪽 보기’를 계속 보여줘요', done: '카드에 ‘청중 쪽 보기’를 띄웠어요' };
  if (/예시|사례/.test(t)) return { code: 'example', badge: '예시 하나 더', ask: '반영하면 근거 자료에서 예시 문장을 찾아 보여줘요', done: '근거 자료에서 예시 문장을 찾아요' };
  if (/시간|분남|분 남/.test(t)) return { code: 'time', badge: text.match(/\d+\s*분/)?.[0] ? `${text.match(/\d+\s*분/)![0]} 남음` : '시간', ask: '반영하면 남은 시간을 강조해요', done: '남은 시간을 강조했어요' };
  return { code: `note:${text}`, badge: text.slice(0, 12), ask: '반영하면 카드에 메모로 보여줘요', done: '카드에 메모로 보여줘요' };
}

// 같은 피드백은 하나로 묶음
export function grouped(fb: Session['feedback']) {
  const m = new Map<string, Feedback[]>();
  Object.values(fb).sort((a, b) => a.at - b.at).forEach(f => { const k = f.text.trim(); m.set(k, [...(m.get(k) ?? []), f]); });
  return [...m.entries()].map(([text, items]) => ({ text, items, applied: items.some(i => i.status === 'applied'), from: items[items.length - 1].from, at: items[items.length - 1].at }))
    .sort((a, b) => Number(a.applied) - Number(b.applied) || b.at - a.at);
}

// "천천히": 조사로 끝나는 말 뒤에서 끊어 쉼 표시 ("자료 탐색 중에는 / 청중과 소통이 / 끊겨요")
export function withPauses(text: string) {
  const out: string[] = []; let cur: string[] = [];
  for (const w of text.split(' ')) {
    cur.push(w);
    if (cur.length >= 2 && /(는|은|이|가|을|를|에|서|고|며|면|도|로|와|과)$/.test(w.replace(/[^가-힣]/g, ''))) { out.push(cur.join(' ')); cur = []; }
  }
  if (cur.length) out.push(cur.join(' '));
  return out;
}
