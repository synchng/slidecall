// Gemini로 답변 대본·자료 문구 만들기. Vercel 함수(api/generate.ts)와 개발 서버(vite.config.ts)가 같이 쓴다.
// 키는 서버 환경변수 GEMINI_API_KEY에만 둔다(화면 코드로 내려가지 않음).
type Body = { task?: string; question?: string; style?: string; request?: string; format?: string; variant?: number; evidence?: unknown[]; slides?: unknown[]; utterance?: string; current?: unknown; next?: unknown };

const RULES = `규칙:
- 아래 '준비 자료'에 있는 사실과 숫자만 쓴다. 새 숫자·사례를 지어내지 않는다.
- 준비 자료로 답할 수 없는 부분은 "다음 단계에서 확인하겠습니다"라고 솔직하게 말한다.
- 대학생 발표자가 청중에게 바로 소리 내어 읽을 수 있는 존댓말 구어체.`;

function prompt(b: Body) {
  const ev = JSON.stringify(b.evidence ?? [], null, 1);
  if (b.task === 'locate') return `발표자가 방금 말한 문장이 지금 슬라이드 설명인지, 다음 슬라이드 설명을 시작한 것인지 판단하라.
말한 단어가 아니라 문장의 뜻으로 판단한다. 대본과 표현이 달라도 같은 내용이면 같은 것으로 본다. 잡담·인사·질문은 "other".
지금 슬라이드: ${JSON.stringify(b.current)}
다음 슬라이드: ${JSON.stringify(b.next)}
방금 말한 문장: ${JSON.stringify(b.utterance)}
JSON만 답한다: {"belongs":"current|next|other","sentence":다음 슬라이드라면 가장 가까운 문장 번호(0부터) 아니면 null,"confidence":0~1}`;
  if (b.task === 'analyze') return `발표 자료와 대본을 분석해서, 발표자가 대본과 다르게 말해도 지금 어느 슬라이드·문장을 말하는지 알아챌 수 있게 하라.
슬라이드마다:
- title: 짧은 제목(15자 이내, 슬라이드 글자에서)
- sentences: 대본(script)을 말하는 순서대로 1~4문장으로 나눈 것. 대본 문장을 그대로 쓰고 새 내용을 지어내지 않는다. 대본이 비었으면 슬라이드 글자(text)로 1~2문장.
  - keyword: 그 문장 안에 실제로 있는 핵심 명사구 하나(반드시 text의 일부)
  - similar: 발표자가 keyword 대신 말할 법한 비슷한 표현·동의어·줄임말 3~5개
- context: 이 슬라이드를 대본 없이 설명할 때도 나올 법한 핵심 단어·짧은 구 10~15개(동의어 포함, 다른 슬라이드와 겹치지 않게)
입력: ${JSON.stringify(b.slides ?? [])}
JSON만 답한다: {"slides":[{"title":"...","sentences":[{"text":"...","keyword":"...","similar":["..."]}],"context":["..."]}]} (입력과 같은 개수·순서)`;
  if (b.task === 'script') {
    const style = { long: '조금 더 길게(5문장 이내)', logic: '첫째·둘째로 나눠 더 논리적으로', retry: '앞과 다른 순서와 표현으로', base: '' }[b.style ?? 'base'] ?? '';
    return `발표 중 청중 질문에 답하는 30초 분량(3문장 안팎) 답변 대본을 만들어라. ${style}
${RULES}
- 근거가 있는 문장은 kind "body", 그 안의 핵심 숫자·표현은 따로 떼어 kind "key", 근거 없는 인사·연결 문장은 kind "filler".
질문: ${b.question}
준비 자료: ${ev}
JSON만 답한다: {"segments":[{"text":"...","kind":"filler|body|key"}]}`;
  }
  return `발표 중 말로 요청한 자료(${b.format})의 제목과 한 줄 설명을 만들어라. ${b.variant ? '앞과 다른 표현으로.' : ''}
${RULES}
- 제목 24자 이내, 설명 40자 이내. 숫자는 준비 자료의 chart 값만.
요청: ${b.request}
준비 자료: ${ev}
JSON만 답한다: {"title":"...","caption":"..."}`;
}

export async function generate(b: Body, key: string | undefined, model = 'gemini-2.5-flash'): Promise<{ status: number; json: unknown }> {
  if (!key) return { status: 501, json: { ok: false, error: 'GEMINI_API_KEY가 없어요' } };
  if (!['script', 'material', 'analyze', 'locate'].includes(b.task ?? '')) return { status: 400, json: { ok: false, error: 'task' } };
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt(b) }] }], generationConfig: { responseMimeType: 'application/json', temperature: b.variant || b.style === 'retry' ? 0.9 : 0.4 } }),
    });
    if (!r.ok) return { status: 502, json: { ok: false, error: `gemini ${r.status}` } };
    const j = await r.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = j.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    const data = JSON.parse(text);
    if (b.task === 'analyze') { if (!Array.isArray(data.slides)) throw new Error('shape'); }
    else if (b.task === 'locate') { if (!['current', 'next', 'other'].includes(data.belongs)) throw new Error('shape'); }
    else if (b.task === 'script') { // 모양 검사
      if (!Array.isArray(data.segments)) throw new Error('shape');
      data.segments = data.segments.filter((s: { text?: unknown; kind?: unknown }) => typeof s.text === 'string' && ['filler', 'body', 'key'].includes(String(s.kind)));
    } else if (typeof data.title !== 'string') throw new Error('shape');
    return { status: 200, json: { ok: true, data } };
  } catch (e) {
    return { status: 502, json: { ok: false, error: String((e as Error).message || e) } };
  }
}
