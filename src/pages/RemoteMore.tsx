// 리모컨의 추가 화면들: 팀원 피드백함, 자료 만들기(시트·결과), 질의응답 흐름(슬라이드 후보 → 근거 → 답변 후보 → 대본)
import { useEffect, useState } from 'react';
import SlideImage from '../components/SlideImage';
import { MaterialView } from '../components/MaterialView';
import { Bars, mmss, Segs, Sheet, toast } from '../components/ui';
import { evidence, makeMaterial, makeScript, parseBold, rankEvidence, type Evidence, type Format, type Material, type Script, type Style } from '../ai';
import { effectOf, grouped } from '../feedback';
import { now, patch, patchItem, type Feedback, type Session } from '../sync';
import { qaCandidates, slides } from '../talk';
import './RemoteMore.css';

// ---------- 팀원 피드백 ----------
export function applyFeedback(s: Session, items: Feedback[]) {
  items.forEach(f => patchItem('feedback', f.id, { ...f, status: 'applied' }));
  const e = effectOf(items[0].text);
  patch({ applied: [...new Set([...s.applied, e.code])] });
  toast(e.done);
}
export function FeedbackSheet({ s, onClose }: { s: Session; onClose: () => void }) {
  const groups = grouped(s.feedback);
  return (
    <Sheet onClose={onClose} label="팀원 피드백">
      <div className="sh-head"><b>팀원 피드백</b><span className="grow" /><b className="count">{groups.length}</b></div>
      {groups.length === 0 && <p className="sh-empty">아직 받은 피드백이 없어요. 팀원은 /team 에서 보낼 수 있어요</p>}
      {groups.map((g, i) => {
        const e = effectOf(g.text);
        return (
          <div key={g.text}>
            {i > 0 && <hr />}
            <div className="fb-row">
              <span className="av">{g.from}</span>
              <span className="fb-t"><b>{g.text}{g.items.length > 1 && <em> ×{g.items.length}</em>}</b><span>{e.done}</span></span>
              {g.applied ? <span className="tag">반영함</span> : <button className="tag go" onClick={() => applyFeedback(s, g.items)}>반영</button>}
            </div>
          </div>
        );
      })}
      {groups.length > 0 && <><hr /><p className="sh-foot">같은 피드백이 여러 번 오면 하나로 묶어요</p></>}
    </Sheet>
  );
}

// ---------- 자료 만들기 ① 요청 ----------
const FORMATS: { id: Format; name: string }[] = [{ id: 'image', name: '이미지' }, { id: 'chart', name: '차트' }, { id: 'video', name: '짧은 영상' }];
export type MaterialJob = { m: Material; req: string; ids: string[]; variant: number };
export function MaterialSheet({ request, onClose, onDone }: { request: string; onClose: () => void; onDone: (j: MaterialJob) => void }) {
  const [req, setReq] = useState(request);
  const [format, setFormat] = useState<Format>('chart');
  const [ids, setIds] = useState<string[]>(() => rankEvidence(request || '설문 결과', 2).filter(x => x.score > 0 || !request).map(x => x.e.id));
  const [more, setMore] = useState(false);
  const [themed, setThemed] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (req) setIds(rankEvidence(req, 2).map(x => x.e.id)); }, [req]);
  const toggle = (id: string) => setIds(v => v.includes(id) ? v.filter(x => x !== id) : [...v, id]);
  const make = async () => {
    setBusy(true);
    const t0 = Date.now();
    const m = await makeMaterial(req, format, ids, { themed });
    await new Promise(r => setTimeout(r, Math.max(0, 900 - (Date.now() - t0))));
    setBusy(false); onDone({ m, req, ids, variant: 0 });
  };
  return (
    <Sheet onClose={onClose} label="자료 만들기">
      <div className="sh-head"><b>자료 만들기</b><span className="grow" /><button className="close" onClick={onClose}>닫기</button></div>
      <div className="voice">
        <span className="mic"><Bars color="#000" /></span>
        {request ? <p>“{req}”</p> : <input value={req} onChange={e => setReq(e.target.value)} placeholder="만들 자료를 말하거나 적어 주세요" aria-label="자료 요청" />}
      </div>
      <b className="sh-lbl">무엇으로 만들까요?</b>
      <div className="seg3" role="radiogroup">
        {FORMATS.map(f => <button key={f.id} role="radio" aria-checked={format === f.id} className={format === f.id ? 'on' : ''} onClick={() => setFormat(f.id)}>{f.name}</button>)}
      </div>
      <b className="sh-lbl">사용할 근거</b>
      <div className="chips">
        {evidence.filter(e => more || ids.includes(e.id)).map(e => <button key={e.id} className={`chipb ${ids.includes(e.id) ? 'on' : ''}`} onClick={() => toggle(e.id)}>{e.chip}</button>)}
        {!more && <button className="chipb" onClick={() => setMore(true)}>+ 추가</button>}
      </div>
      <label className="switch-row"><span>발표 자료 디자인에 맞추기</span><input type="checkbox" role="switch" checked={themed} onChange={e => setThemed(e.target.checked)} /></label>
      <button className="btn lime" disabled={busy || !ids.length} onClick={make}>{busy ? '만드는 중…' : '만들기 · 약 5초'}</button>
    </Sheet>
  );
}

// ---------- 자료 만들기 ② 결과 ----------
export function MaterialResult({ s, job, setJob, onClose }: { s: Session; job: MaterialJob; setJob: (j: MaterialJob) => void; onClose: () => void }) {
  const { m } = job;
  const idx = FORMATS.findIndex(f => f.id === m.format);
  const set = (p: Partial<Material>) => setJob({ ...job, m: { ...m, ...p } });
  const [busy, setBusy] = useState(false);
  const remake = async () => {
    setBusy(true);
    const variant = job.variant + 1;
    const n = await makeMaterial(job.req, m.format, job.ids, { themed: m.themed, big: m.big, simple: m.simple, variant });
    setBusy(false); setJob({ ...job, m: n, variant });
  };
  return (
    <div className="panel result">
      <div className="nav"><button className="x" aria-label="닫기" onClick={onClose}>×</button><b>만든 자료</b><span className="ago">{idx + 1} / 3</span></div>
      <div className="madeby"><span className="tagdot"><i className="dot green" />{m.ai ? 'AI로 만들었어요' : '준비 자료로 만들었어요'}</span><span>{FORMATS[idx].name} · {m.themed ? '발표 디자인 적용' : '기본 디자인'}</span></div>
      <div className="preview" key={`${m.format}-${m.title}-${m.big}-${m.simple}`}><MaterialView m={m} /></div>
      <div className="dots" aria-hidden>{FORMATS.map((f, i) => <i key={f.id} className={i === idx ? 'on' : ''} />)}</div>
      <b className="sh-lbl">다른 형식</b>
      <div className="others">
        {FORMATS.filter(f => f.id !== m.format).map(f => (
          <button key={f.id} onClick={() => set({ format: f.id })}>
            <span className="th"><MaterialView m={{ ...m, format: f.id }} /></span>
            <span>{f.id === 'image' ? '이미지 · 장면 그림' : f.id === 'video' ? '짧은 영상 · 6초' : '차트 · 막대'}</span>
          </button>
        ))}
      </div>
      <div className="grow" />
      <div className="chips">
        <button className={`chipb soft ${m.simple ? 'on2' : ''}`} onClick={() => set({ simple: !m.simple })}>더 단순하게</button>
        <button className={`chipb soft ${m.big ? 'on2' : ''}`} onClick={() => set({ big: !m.big })}>숫자 크게</button>
        <button className="chipb soft" disabled={busy} onClick={remake}>{busy ? '만드는 중…' : '다시 만들기'}</button>
      </div>
      <button className="btn lime" onClick={() => { patch({ overlay: { kind: 'material', spec: m } }); toast('청중 화면에 띄웠어요'); onClose(); }}>청중 화면에 띄우기</button>
      <button className="btn chip2" onClick={() => { patch({ saved: [...s.saved, { kind: 'material', spec: m }] }); toast('발표 끝나고 자료에 추가할게요'); onClose(); }}>발표 끝나고 자료에 추가</button>
    </div>
  );
}

// ---------- 질의응답 흐름 ----------
type QaView = 'slides' | 'evidence' | 'answers' | 'making' | 'script' | 'read';
const show = (e: Evidence) => e.kind === '슬라이드' && e.slide != null ? patch({ slide: e.slide, sentenceIndex: 0, overlay: null }) : patch({ overlay: { kind: 'evidence', id: e.id } });

export function QaFlow({ s }: { s: Session }) {
  const [view, setView] = useState<QaView>('slides');
  const [pick, setPick] = useState<number | null>(null);   // 슬라이드 후보
  const [answer, setAnswer] = useState(0);                // 답변 후보
  const [style, setStyle] = useState<Style>('base');
  const [script, setScript] = useState<Script | null>(null);
  useEffect(() => setPick(null), [s.question]);
  const clock = <b className="clock">{mmss(s.startedAt ? now() - s.startedAt : 0)}</b>;
  const ask = (
    <div className="ask">
      <i className="avatar" />
      <div><span className="who">청중 질문 <Bars n={6} color="var(--sec)" /></span><p className={s.question ? '' : 'wait'}>{s.question || '질문을 듣고 있어요…'}</p></div>
    </div>
  );
  const ranked = rankEvidence(s.question || '', 3).map(x => x.e);

  // 팀원 피드백 'p.N 그래프 다시'를 반영했으면 그 슬라이드를 1순위로
  const boost = s.applied.map(c => c.match(/^qa:(\d+)$/)).find(Boolean);
  let cands = qaCandidates(s.question);
  if (boost) { const n = Number(boost[1]); cands = [{ slide: n, matched: ['팀원 요청'], score: 99 }, ...cands.filter(c => c.slide !== n)].slice(0, 3); }
  const outOfSlides = !!s.question && qaCandidates(s.question).length === 0;
  const v: QaView = view === 'slides' && outOfSlides ? 'evidence' : view;

  if (v === 'evidence') return (
    <div className="body qa">
      <div className="nav"><button className="x" aria-label="뒤로" onClick={() => setView('slides')}>‹</button><b>근거 찾기</b>{clock}</div>
      {ask}
      <div className="state"><i className="dot green" />{outOfSlides ? '슬라이드에 없는 질문이에요. ' : ''}근거 {ranked.length}개를 찾았어요</div>
      {ranked.map((e, i) => (
        <div key={e.id} className={`evc ${i === 0 ? 'top' : ''}`}><div>
          <span className="eh"><span className={`kind ${i === 0 ? 'dark' : ''}`}>{e.kind}</span><b>{e.title}</b><span className="grow" />{i === 0 && <em>가장 관련 있어요</em>}</span>
          <p>{parseBold(e.text).map((x, k) => x.kind === 'key' ? <b key={k}>{x.text}</b> : <span key={k}>{x.text}</span>)}</p>
        </div></div>
      ))}
      <div className="grow" />
      <button className="btn lime" onClick={() => { setAnswer(0); setView('answers'); }}>답변 후보 보기</button>
      <button className="btn chip2" onClick={() => { show(ranked[0]); toast(`${ranked[0].show}을 띄웠어요`); }}>{ranked[0].show} 띄우기</button>
    </div>
  );

  if (v === 'answers') return (
    <div className="body qa">
      <div className="nav"><button className="x" aria-label="뒤로" onClick={() => setView('evidence')}>‹</button><b>답변 후보</b>{clock}</div>
      <h1 className="big-h">답변할 대본을 생성했어요.</h1>
      <p className="sub-h">가장 맥락에 맞는 대본을 선택해주세요.</p>
      {ranked.map((e, i) => (
        <button key={e.id} className={`ans ${i === answer ? 'top' : ''}`} onClick={() => setAnswer(i)}><span>
          <i className="num">{i + 1}</i>
          <span className="at"><b>{e.answer}</b><span className="src"><span className="kind">근거</span>{e.kind === '원문' ? `${e.title} 원문` : e.title}</span></span>
        </span></button>
      ))}
      <div className="grow" />
      <button className="btn lime" onClick={() => { setStyle('base'); setView('making'); }}>답변 대본 만들기</button>
      <button className="btn chip2" disabled={!s.qaReturn} onClick={() => { if (s.qaReturn) patch({ ...s.qaReturn, overlay: null }); setView('slides'); }}>원래 자리로 돌아가기</button>
    </div>
  );

  const ordered = ranked.length ? [ranked[answer] ?? ranked[0], ...ranked.filter((_, i) => i !== answer)] : [];
  if (v === 'making') return <Making s={s} items={ordered} style={style} clock={clock} onCancel={() => setView('answers')} onDone={sc => { setScript(sc); setView('script'); }} />;

  if (v === 'script' && script) {
    const top = ordered.find(e => e.chart) ?? ordered[0];
    return (
      <div className="body qa">
        <div className="nav"><button className="x" aria-label="뒤로" onClick={() => setView('answers')}>‹</button><b>답변 대본</b>{clock}</div>
        <div className="qline"><b>Q</b><span>{s.question}</span></div>
        <div className="madeby"><span className="tagdot"><i className="dot green" />{script.ai ? '만들었어요' : '준비 자료로 만들었어요'}</span><span>약 {script.seconds}초 분량 · 근거 {ordered.length}개</span></div>
        <div className="core script" key={JSON.stringify(script.segments)}><div><p><Segs segs={script.segments} /></p></div></div>
        <p className="note">회색 문장은 근거가 없어 솔직하게 말하도록 넣었어요</p>
        <div className="chips">
          {([['retry', '다시 만들기'], ['long', '더 길게'], ['logic', '더 논리적으로']] as [Style, string][]).map(([st, label], i) => (
            <button key={st} className={`chipb ${i === 0 ? 'tint' : 'soft'}`} onClick={() => { setStyle(st); setView('making'); }}>{label}</button>
          ))}
        </div>
        <div className="grow" />
        <button className="btn lime" onClick={() => setView('read')}>대본 보며 답하기</button>
        {top && <button className="btn chip2" onClick={() => { show(top); setView('read'); }}>{top.show} 함께 띄우기</button>}
      </div>
    );
  }

  if (v === 'read' && script) return (
    <div className="body qa read">
      <div className="nav"><button className="x" aria-label="뒤로" onClick={() => setView('script')}>‹</button><b>답하는 중</b>{clock}</div>
      <p className="reading"><Segs segs={script.segments} /></p>
      <div className="grow" />
      <button className="btn lime" onClick={() => { patch({ question: '', overlay: null }); setScript(null); setView('slides'); }}>답변 끝내기 · 다음 질문</button>
    </div>
  );

  // 질문이 가리키는 슬라이드
  const best = cands.find(c => c.slide === pick) ?? cands[0];
  const rest = cands.filter(c => c !== best);
  const quote = (m: string[]) => m.map(x => `‘${x}’`).join(' ') + (m[0] === '팀원 요청' ? '' : ' 일치');
  return (
    <div className="body qa">
      <div className="nav"><button className="x" aria-label="질의응답 끝내기" onClick={() => patch({ mode: 'talking', question: '', qaReturn: null })}>‹</button><b>질의응답</b>{clock}</div>
      {ask}
      <b className="h">질문이 가리키는 슬라이드</b>
      {best ? (
        <div className="core" key={best.slide}><div><span>가장 가까워요</span><b>p.{slides[best.slide].no}  {slides[best.slide].title}</b><em>{quote(best.matched)}</em></div></div>
      ) : <p className="none">질문이 들리면 관련 슬라이드를 찾아 드려요</p>}
      {rest.length > 0 && <span className="lbl">슬라이드 후보</span>}
      {rest.map((c, i) => (
        <div key={c.slide}>
          {i > 0 && <hr />}
          <button className="cand" style={{ ['--i' as string]: i }} onClick={() => setPick(c.slide)}>
            <span className="thumb"><SlideImage slide={slides[c.slide]} size="s" /></span>
            <span className="ct"><b>p.{slides[c.slide].no}  {slides[c.slide].title}</b><em>{quote(c.matched)}</em></span>
          </button>
        </div>
      ))}
      {s.question && <button className="link" onClick={() => setView('evidence')}>슬라이드에 없는 내용이면 근거 찾기 ›</button>}
      <div className="grow" />
      <button className="btn lime" disabled={!best} onClick={() => best && patch({ slide: best.slide, sentenceIndex: 0, advance: null, overlay: null })}>{best ? `p.${slides[best.slide].no} 띄우기` : '띄울 슬라이드 없음'}</button>
      <button className="btn chip2" disabled={!s.qaReturn} onClick={() => s.qaReturn && patch({ ...s.qaReturn, advance: null, overlay: null })}>원래 자리로 돌아가기</button>
    </div>
  );
}

// 답변 대본 · 만드는 중: 근거를 하나씩 '읽음'으로 바꾸며 대본을 만든다
function Making({ s, items, style, clock, onCancel, onDone }: { s: Session; items: Evidence[]; style: Style; clock: React.ReactNode; onCancel: () => void; onDone: (sc: Script) => void }) {
  const [read, setRead] = useState(0);
  useEffect(() => {
    let alive = true;
    const t = setInterval(() => setRead(r => Math.min(items.length, r + 1)), 700);
    const t0 = Date.now();
    makeScript(s.question, items.map(e => e.id), style).then(async sc => {
      await new Promise(r => setTimeout(r, Math.max(0, 700 * items.length + 200 - (Date.now() - t0))));
      if (alive) onDone(sc);
    });
    return () => { alive = false; clearInterval(t); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="body qa">
      <div className="nav"><button className="x" aria-label="취소" onClick={onCancel}>‹</button><b>답변 대본</b>{clock}</div>
      <div className="qline"><b>Q</b><span>{s.question}</span></div>
      <div className="making"><i className="spin" aria-hidden /><b>근거 {items.length}개로 답변을 만들고 있어요</b><span>약 3초 걸려요</span></div>
      <b className="sh-lbl">사용하는 근거</b>
      {items.map((e, i) => (
        <div key={e.id} className="userow"><span className="kind big">{e.kind}</span><span>{e.title}</span><span className="grow" /><b className={i < read ? 'ok' : ''}>{i < read ? '읽음' : i === read ? '읽는 중' : '대기'}</b></div>
      ))}
      <div className="skeleton" aria-hidden><i /><i /><i /><i /></div>
      <div className="grow" />
      <button className="btn chip2" onClick={onCancel}>취소</button>
    </div>
  );
}
