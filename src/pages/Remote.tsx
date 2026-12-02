// /remote — 아이폰 Safari 리모컨. 음성 인식은 하지 않고 /session만 보고 누른다.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import SlideImage from '../components/SlideImage';
import { OverlayView } from '../components/MaterialView';
import { Bars, Marked, mmss, Toaster, toast, useTick } from '../components/ui';
import { evidence, plain, rankEvidence } from '../ai';
import { effectOf, grouped } from '../feedback';
import { advanceMs, now, patch, patchItem, pauseMs, sec as secOf, useSession, type Mode, type Session } from '../sync';
import { slides, step, talk } from '../talk';
import { applyFeedback, FeedbackSheet, MaterialResult, MaterialSheet, QaFlow, type MaterialJob } from './RemoteMore';
import './Remote.css';

type Panel = { kind: 'feedback' } | { kind: 'material'; request: string } | { kind: 'result'; job: MaterialJob } | null;

// 화면 꺼짐 방지
function useWakeLock(on: boolean) {
  const [notice, setNotice] = useState(false);
  useEffect(() => {
    if (!on) return;
    const wl = (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock;
    if (!wl) { if (!localStorage.getItem('sc-wl-notice')) { setNotice(true); localStorage.setItem('sc-wl-notice', '1'); } return; }
    let lock: { release(): Promise<void> } | null = null;
    const get = () => wl.request('screen').then(l => { lock = l; }).catch(() => {});
    get();
    const onVis = () => { if (document.visibilityState === 'visible') get(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { document.removeEventListener('visibilitychange', onVis); lock?.release(); };
  }, [on]);
  return [notice, () => setNotice(false)] as const;
}

// 화면이 바뀌는 방식: 같은 요소가 모양을 바꾸며 이어지면 morph, 안으로 들어가면 push, 돌아오면 pop
function transitionKind(from: Mode, to: Mode): 'morph' | 'push' | 'pop' | 'fade' {
  if ((from === 'idle' && to === 'talking') || (from === 'talking' && to === 'paused') || (from === 'paused' && to === 'talking')) return 'morph';
  if ((from === 'talking' || from === 'paused') && (to === 'recover' || to === 'qa')) return 'push';
  if ((from === 'recover' || from === 'qa') && (to === 'talking' || to === 'paused')) return 'pop';
  return 'fade';
}
const canVT = typeof document !== 'undefined' && 'startViewTransition' in document && !matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function Remote() {
  const { s: live, online, lag } = useSession();
  // 보이는 상태(s)는 모드가 바뀔 때만 View Transition으로 감싸서 바꾼다 → 이전/다음 화면을 이어 붙여 움직임
  const [s, setShown] = useState(live);
  useEffect(() => {
    if (live.mode === s.mode || !canVT) { setShown(live); return; }
    const root = document.documentElement;
    root.dataset.vt = transitionKind(s.mode, live.mode);
    const t = document.startViewTransition(() => flushSync(() => setShown(live)));
    t.finished.finally(() => { delete root.dataset.vt; });
  }, [live]); // eslint-disable-line react-hooks/exhaustive-deps
  useTick(250);
  // 하트비트: 노트북 인트로 화면이 '아이폰 연결됨'을 판단
  useEffect(() => {
    const beat = () => { if (document.visibilityState === 'visible') patch({ remoteAt: now() }); };
    beat(); const t = setInterval(beat, 5000);
    document.addEventListener('visibilitychange', beat);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', beat); };
  }, []);
  const [notice, closeNotice] = useWakeLock(s.mode !== 'idle');

  // 시트·패널(팀원 피드백함, 자료 만들기, 만든 자료)
  const [panel, setPanel] = useState<Panel>(null);
  // 말로 자료를 요청하면 시트가 저절로 열림(같은 요청은 한 번만)
  const seenReq = useRef(live.request?.at ?? 0);
  useEffect(() => {
    if (live.request && live.request.at > seenReq.current) { seenReq.current = live.request.at; setPanel({ kind: 'material', request: live.request.text }); }
  }, [live.request]);
  const open = (p: Panel) => setPanel(p);

  const screen = { idle: <HomeScreen s={s} />, talking: <TalkScreen s={s} open={open} />, paused: <PausedScreen s={s} />, recover: <RecoverScreen s={s} />, qa: <QaFlow s={s} /> }[s.mode];
  return (
    <div className={`remote m-${s.mode}${canVT ? '' : ' no-vt'}`}>
      {s.mode === 'paused' && <div className="lime-sheet" />}
      {(s.mode === 'talking' || s.mode === 'paused') && panel?.kind !== 'result' && <Island s={s} />}
      {!online && <div className="offline">연결 끊김 · 다시 연결하는 중</div>}
      <div className="screen" key={canVT ? 'one' : s.mode}>{panel?.kind === 'result' ? <MaterialResult s={s} job={panel.job} setJob={job => setPanel({ kind: 'result', job })} onClose={() => setPanel(null)} /> : screen}</div>
      {panel?.kind === 'feedback' && <FeedbackSheet s={s} onClose={() => setPanel(null)} />}
      {panel?.kind === 'material' && <MaterialSheet request={panel.request} onClose={() => setPanel(null)} onDone={job => setPanel({ kind: 'result', job })} />}
      {notice && <div className="toast" role="status" onClick={closeNotice}>이 브라우저는 화면 켜두기를 지원하지 않아요. 설정에서 자동 잠금을 꺼 주세요</div>}
      <Toaster />
      {lag != null && <div className="lag" aria-hidden>{lag}ms</div>}
    </div>
  );
}

// 멈춘 시간: 1분 안은 0.1초 단위, 넘으면 'N분 M초'
const pausedFor = (ms: number) => ms < 60000 ? `${(ms / 1000).toFixed(1)}초` : `${Math.floor(ms / 60000)}분 ${Math.floor(ms / 1000) % 60}초`;

// ---------- 상단 알림(다이내믹 아일랜드처럼 보이는 웹 UI) ----------
function Island({ s }: { s: Session }) {
  const cur = slides[s.slide];
  const nextSentence = cur?.sentences[s.sentenceIndex];
  const moving = now() - s.movedAt < 1500;
  // 새로 온 팀원 피드백(가장 먼저 온 것부터)
  const fb = Object.values(s.feedback).filter(f => f.status === 'new').sort((a, b) => a.at - b.at)[0];
  // 하나의 검은 알약이 모양만 바꾼다(크기·모서리는 CSS 스프링). 안의 내용은 바뀔 때마다 흐릿하게 떠오름
  const kind = s.advance ? 'open' : fb && s.mode !== 'idle' ? 'feedback' : moving ? 'moving' : s.mode === 'paused' ? 'paused' : 'idle';
  let inner: ReactNode;
  if (kind === 'feedback' && fb) {
    const e = effectOf(fb.text), sec = Math.round((now() - fb.at) / 1000);
    const same = Object.values(s.feedback).filter(f => f.status !== 'applied' && f.text.trim() === fb.text.trim());
    inner = (
      <>
        <div className="ihead">
          <span className="fav">{fb.from}</span>
          <div className="itext"><span className="ilabel">팀원 {fb.from} · {sec < 60 ? '방금' : `${Math.floor(sec / 60)}분 전`}</span><b className="lime big">{fb.text}</b></div>
        </div>
        <span className="idesc">{e.ask}</span>
        <div className="ibtns">
          <button className="stay" onClick={() => same.forEach(f => patchItem('feedback', f.id, { ...f, status: 'later' }))}>나중에</button>
          <button className="go" onClick={() => applyFeedback(s, same)}>반영하기</button>
        </div>
      </>
    );
  } else if (s.advance) {
    const ADV = advanceMs(s); // 노트북에서 정한 넘기기 대기(기본 5초)
    const elapsed = Math.min(ADV, Math.max(0, now() - s.advance.at));
    const left = ADV - elapsed, sec = Math.ceil(left / 1000);
    const kw = cur.sentences[cur.sentences.length - 1]?.keyword;
    const to = s.advance.to;
    const C = 2 * Math.PI * 22;
    inner = (
      <>
        <div className="ihead">
          <div className="itext">
            <div className="ilabel"><i className="dot lime" />맥락 확인</div>
            <b>{s.advance.matched?.length ? `‘${s.advance.matched.slice(0, 2).join('’ ‘')}’ 이야기를 시작했어요` : `‘${kw}’까지 말했어요`}</b>
            <span>{sec}초 뒤 다음 슬라이드로 넘어가요</span>
          </div>
          <svg className="ring" width="50" height="50" viewBox="0 0 50 50" aria-hidden>
            <circle cx="25" cy="25" r="22" stroke="#3a3a3c" strokeWidth="4" fill="none" />
            {/* 남은 시간만큼 한 번에 매끄럽게 줄어드는 CSS 애니메이션(시작 시점에 맞춰 음수 지연) */}
            <circle key={s.advance.at} className="arc" cx="25" cy="25" r="22" stroke="var(--lime)" strokeWidth="4" fill="none" strokeLinecap="round"
              strokeDasharray={C} transform="rotate(-90 25 25)"
              style={{ ['--c' as string]: `${C}`, animationDuration: `${ADV}ms`, animationDelay: `-${elapsed}ms` }} />
            <text key={sec} className="num" x="25" y="31" textAnchor="middle">{sec}</text>
          </svg>
        </div>
        <div className="ibtns">
          <button className="stay" onClick={() => patch({ advance: null })}>머무르기</button>
          <button className="go" onClick={() => patch({ slide: to, sentenceIndex: 0, advance: null, movedAt: now() })}>지금 넘기기</button>
        </div>
      </>
    );
  } else if (moving) inner = <><b>넘어가는중...</b><i className="dot lime small" /></>;
  else if (s.mode === 'paused') inner = <><span className="ileft"><i className="dot orange" /><b>멈춤</b></span><b className="orange tabular">{pausedFor(now() - (s.pausedAt ?? now()))}</b></>;
  else inner = (
    <>
      <span className="ileft"><i className={`dot ${s.mic ? 'lime' : 'grey'}`} />{s.mic && <Bars color="var(--lime)" />}</span>
      <span className="iright"><span className="isec">다음</span><b className="lime" key={nextSentence?.keyword}>{nextSentence?.keyword ?? '마지막'}</b></span>
    </>
  );
  return (
    <div className={`island k-${kind}`} role={kind === 'open' || kind === 'feedback' ? 'alertdialog' : 'status'} aria-label={kind === 'open' ? '다음 슬라이드로 넘어가기' : kind === 'feedback' ? '팀원 피드백' : undefined}>
      <div className="ic" key={kind}>{inner}</div>
    </div>
  );
}

// ---------- 1 홈(대기) ----------
function HomeScreen({ s }: { s: Session }) {
  const laptop = now() - s.presentAt < 12000;
  return (
    <div className="body home">
      <div className="head"><b>{talk.title}</b><span>오늘 발표 · 슬라이드 {slides.length}장 · 약 {talk.minutes}분</span></div>
      <SlideImage slide={slides[0]} />
      <div className="rows">
        <Row label="노트북 연결" ok={laptop} value={laptop ? '연결됨' : '기다리는 중'} />
        <hr />
        <Row label="마이크" ok={s.mic} value={s.mic ? '확인됨' : '꺼져 있음'} />
        <hr />
        <div className="row">
          <span>발표 화면</span><span className="grow" />
          <span className="mini-seg" role="radiogroup" aria-label="발표 화면">
            {([['keyword', '핵심어'], ['caption', '자막']] as const).map(([v, label]) => (
              <button key={v} role="radio" aria-checked={s.view === v} className={s.view === v ? 'on' : ''} onClick={() => patch({ view: v })}>{label}</button>
            ))}
          </span>
        </div>
        <hr />
        <PaceRow s={s} />
        <hr />
        <div className="row">
          <span>팀원 모드</span><span className="grow" />
          <button className="linkb" onClick={async () => {
            const url = `${location.href.split('#')[0]}#/team`;
            try { await navigator.clipboard.writeText(url); toast('팀원 링크를 복사했어요'); } catch { toast(url); }
          }}>링크 복사</button>
        </div>
      </div>
      {!laptop && <p className="help">노트북 Chrome에서 /present 를 열어 주세요</p>}
      {laptop && !s.talk && <p className="help">노트북에서 PPT와 대본을 넣고 있어요. 다 되면 여기에 바로 보여요</p>}
      {laptop && !s.mic && <p className="help">노트북 화면의 ‘마이크 켜기’를 눌러 주세요. 마이크 없이도 버튼으로 진행할 수 있어요</p>}
      <div className="grow" />
      {/* 이 버튼이 그대로 늘어나 발표 중 화면의 연두 카드가 된다 */}
      <button className="btn lime vt-card" onClick={() => patch({ mode: 'talking', startedAt: now(), slide: 0, sentenceIndex: 0, spokenKeywords: [], lastSpoken: '', pausedAt: null, advance: null, captions: [], overlay: null, applied: [] })}>발표 시작</button>
      <p className="caption">발표 중에는 목소리로 위치를 따라가요</p>
    </div>
  );
}
// 넘기기 속도: 고르면 실제 섬이 세는 그대로 미리 보여줘서, 발표 전에 내 속도에 맞는지 확인한다
const PACES = [
  { id: 'fast', label: '빠르게', pause: 2000, advance: 3000 },
  { id: 'normal', label: '보통', pause: 2500, advance: 5000 },
  { id: 'slow', label: '천천히', pause: 3500, advance: 8000 },
] as const;
function PaceRow({ s }: { s: Session }) {
  const adv = advanceMs(s), cur = PACES.find(p => p.advance === adv);
  const n = Math.round(adv / 1000), C = 2 * Math.PI * 9;
  return (
    <div className="pace">
      <div className="row">
        <span>넘기기 속도</span><span className="grow" />
        <span className="mini-seg" role="radiogroup" aria-label="넘기기 속도">
          {PACES.map(p => (
            <button key={p.id} role="radio" aria-checked={cur?.id === p.id} className={cur?.id === p.id ? 'on' : ''}
              onClick={() => patch({ timing: { pause: p.pause, advance: p.advance } })}>{p.label}</button>
          ))}
        </span>
      </div>
      {/* 미리 보기: 발표 중 섬과 같은 모양으로, 고른 시간만큼 원이 줄어드는 걸 반복 */}
      <div className="pace-demo" aria-hidden>
        <span className="pill">
          <svg width="22" height="22" viewBox="0 0 22 22"><circle cx="11" cy="11" r="9" stroke="#3a3a3c" strokeWidth="3" fill="none" />
            <circle key={adv} className="arc" cx="11" cy="11" r="9" stroke="var(--lime)" strokeWidth="3" fill="none" strokeLinecap="round"
              strokeDasharray={C} style={{ '--c': `${C}px`, animationDuration: `${n}s` } as CSSProperties} transform="rotate(-90 11 11)" /></svg>
          <b>{n}초 뒤 넘어가요</b>
        </span>
      </div>
      <p className="pace-desc">다음 슬라이드 이야기를 시작하면 <b>{n}초</b> 동안 알려주고 넘어가요. {secOf(pauseMs(s))} 조용하면 다음 문장을 크게 보여줘요.</p>
    </div>
  );
}
const Row = ({ label, ok, value }: { label: string; ok: boolean; value: string }) => (
  <div className="row"><span>{label}</span><span className="grow" /><i className={`dot ${ok ? 'green' : 'grey'}`} /><b>{value}</b></div>
);

// ---------- 발표 중 ----------
function Progress({ s }: { s: Session }) {
  return <div className="progress" aria-label={`${s.slide + 1} / ${slides.length}`}>{slides.map((_, i) => <i key={i} className={i < s.slide ? 'done' : i === s.slide ? 'cur' : ''} />)}</div>;
}
const Timer = ({ s }: { s: Session }) => <div className={`timer${s.applied.includes('time') ? ' hot' : ''}`}><b>{mmss(s.startedAt ? now() - s.startedAt : 0)}</b><span>/ {mmss(talk.minutes * 60000)}</span></div>;

// 이미 말한 것(흐리게)
function Said({ s, small }: { s: Session; small?: boolean }) {
  const said = slides[s.slide].sentences.filter((x, i) => i < s.sentenceIndex && s.spokenKeywords.includes(x.keyword)).map(x => x.keyword);
  if (!said.length) return null;
  return (
    <div className={`said-box${small ? ' small' : ''}`} key={s.slide}>
      <span>이미 말한 것</span>
      <div>{said.map(k => <span key={k} className="said-chip"><b>✓</b>{k}</span>)}</div>
    </div>
  );
}
// 상단: 듣는 중 + 질의응답·자료·피드백 + 타이머
function TopRow({ s, open, lime }: { s: Session; open: (p: Panel) => void; lime?: boolean }) {
  const pending = grouped(s.feedback).filter(g => !g.applied).length;
  return (
    <div className="top">
      <span className="chips">
        {lime && s.mic ? <span className="chip limechip">듣는 중<Bars n={6} color="#000" /></span>
          : <span className="chip"><i className={`dot ${s.mic ? 'green' : 'grey'}`} />{s.mic ? '듣는 중' : '마이크 꺼짐'}</span>}
        <button className="chip ghost" onClick={() => patch({ mode: 'qa', question: '', qaReturn: { slide: s.slide, sentenceIndex: s.sentenceIndex } })}>질의응답</button>
        <button className="chip ghost" onClick={() => open({ kind: 'material', request: '' })}>자료</button>
        {Object.keys(s.feedback).length > 0 && <button className={`chip ghost${pending ? ' hot' : ''}`} onClick={() => open({ kind: 'feedback' })}>피드백{pending ? ` ${pending}` : ''}</button>}
      </span>
      <Timer s={s} />
    </div>
  );
}
// 청중이 보는 화면: 띄운 자료가 있으면 그 자료 + '슬라이드로'
function Audience({ s }: { s: Session }) {
  const cur = slides[s.slide];
  return (
    <div className="audience">
      <div className="thumb" key={s.overlay ? 'o' : s.slide}>{s.overlay ? <OverlayView o={s.overlay} /> : <SlideImage slide={cur} size="s" />}</div>
      <div><span>청중이 보는 화면</span><b key={s.slide}>{s.overlay ? '만든 자료' : `${cur.no} / ${slides.length} · ${cur.title}`}</b></div>
      {s.overlay && <button className="chipb soft back" onClick={() => patch({ overlay: null })}>슬라이드로</button>}
    </div>
  );
}

function TalkScreen({ s, open }: { s: Session; open: (p: Panel) => void }) {
  const cur = slides[s.slide], sentence = cur.sentences[s.sentenceIndex], next = slides[s.slide + 1];
  const move = (d: 1 | -1) => patch({ ...step(s.slide, s.sentenceIndex, d), advance: null });
  const cut = () => patch({ mode: 'recover', pausedAt: s.pausedAt ?? now(), advance: null });

  // ---- 2 발표 중 (실시간 자막) ----
  if (s.view === 'caption') return (
    <div className="body talk caption-view">
      <Progress s={s} />
      <TopRow s={s} open={open} lime />
      <div className="seen"><span>청중이 보는 화면</span><b>{s.overlay ? '만든 자료' : `${cur.no} / ${slides.length}`}</b></div>
      <div className="bigthumb" key={s.overlay ? 'o' : s.slide}>{s.overlay ? <OverlayView o={s.overlay} /> : <SlideImage slide={cur} />}</div>
      {s.overlay && <button className="chipb soft back" onClick={() => patch({ overlay: null })}>슬라이드로 돌아가기</button>}
      <div className="caps">
        {(s.captions.length ? s.captions.slice(-2) : ['…']).map((c, i) => (
          <div className="capline" key={`${i}-${c}`}><i className="avatar" /><div><b>나</b><span>{c.length > 26 ? c.slice(0, 26) + '…' : c}</span></div></div>
        ))}
      </div>
      <div className="grow" />
      <Said s={s} small />
      <p className="caption">말이 {secOf(pauseMs(s))} 넘게 멈추면 먼저 알려드려요</p>
      <div className="controls">
        <button className="round" aria-label="이전 문장" onClick={() => move(-1)}>‹</button>
        {/* 파형을 누르면 '끊겼어요'(흐름 복구) */}
        <button className={`wave${s.mic ? ' live' : ''}`} aria-label="끊겼어요 · 흐름 복구" onClick={cut}><img src="figma/waveform.svg" alt="" width={220} height={51} /></button>
        <button className="round" aria-label="다음 문장" onClick={() => move(1)}>›</button>
      </div>
    </div>
  );

  // ---- 핵심어 ① 평소 ----
  const has = (c: string) => s.applied.includes(c);
  const note = s.applied.filter(c => c.startsWith('note:')).pop()?.slice(5);
  const badges = [has('slow') && '천천히', has('loud') && '목소리 크게', has('look') && '청중 쪽 보기', has('time') && '시간 2분 남음', note].filter(Boolean) as string[];
  const example = has('example') && sentence ? rankEvidence(`${cur.title} ${sentence.text}`, 1)[0]?.e ?? evidence[0] : null;
  return (
    <div className="body talk">
      <Progress s={s} />
      <TopRow s={s} open={open} />
      <div className="next-card vt-card">
        {badges.length > 0 && <span className="fbadge">팀원 피드백 반영 · {badges.join(' · ')}</span>}
        <span className="lbl">다음에 말할 문장</span>
        {/* 문장이 바뀌면 key가 바뀌어 새 문장이 떠오름 */}
        <p className="sent vt-sentence" key={`${s.slide}-${s.sentenceIndex}-${has('slow')}`}>{sentence ? <Marked s={sentence} pauses={has('slow')} /> : '이 슬라이드를 다 말했어요'}</p>
        {example && <span className="example">예시 · {plain(example.text)}</span>}
        <span className="then"><span>그다음</span><b>{next ? `${next.title} (${next.no} / ${slides.length})` : '마무리'}</b></span>
      </div>
      <Said s={s} />
      <Audience s={s} />
      <div className="grow" />
      <p className="caption">{secOf(pauseMs(s))} 멈추면 다음 핵심어를 크게 보여줘요</p>
      <div className="controls">
        <button className="round" aria-label="이전 문장" onClick={() => move(-1)}>‹</button>
        <button className="cut" onClick={cut}>끊겼어요</button>
        <button className="round" aria-label="다음 문장" onClick={() => move(1)}>›</button>
      </div>
    </div>
  );
}

// ---------- 멈췄을 때 ----------
function PausedScreen({ s }: { s: Session }) {
  const cur = slides[s.slide], sentence = cur.sentences[s.sentenceIndex];
  const last = [...cur.sentences].reverse().find(x => s.spokenKeywords.includes(x.keyword))?.keyword ?? cur.title;
  return (
    <div className="body paused">
      <span className="pill">다음에 말할 문장</span>
      <div className="grow" />
      <p className="big vt-sentence">{sentence ? <Marked s={sentence} light /> : cur.title}</p>
      <div className="grow" />
      <p className="said">‘{last}’까지 말했어요 · {cur.no} / {slides.length}</p>
      <p className="sub">다시 말하면 자동으로 작아져요</p>
    </div>
  );
}

// ---------- 끊김 복구 ----------
function RecoverScreen({ s }: { s: Session }) {
  const cur = slides[s.slide], prev = slides[s.slide - 1], next = slides[s.slide + 1];
  const sentence = cur.sentences[s.sentenceIndex] ?? cur.sentences[cur.sentences.length - 1];
  const said = cur.sentences.filter(x => s.spokenKeywords.includes(x.keyword)).map(x => x.keyword);
  const ago = Math.round((now() - (s.pausedAt ?? now())) / 1000);
  const resume = () => patch({ mode: 'talking', pausedAt: null });
  return (
    <div className="body recover">
      <div className="nav">
        <button className="x" aria-label="닫기" onClick={resume}>×</button>
        <b>흐름 복구</b>
        <span className="ago">{ago}초 전</span>
      </div>
      <h1>여기서 이어가요</h1>
      <div className="last">
        <span>마지막으로 한 말</span>
        <p>{s.lastSpoken || '아직 들은 말이 없어요'}</p>
      </div>
      <div className="road">
        {prev && <Step dot="past" title={<span className="past">{prev.no}  {prev.title}</span>} />}
        <Step dot="now" title={<b className="nowt">{cur.no}  {cur.title}</b>}>
          {said.length > 0 && <div className="saidchips">{said.map(k => <span key={k}>{k} ✓</span>)}</div>}
          <div className="core"><div><span>이어서 말할 핵심</span><b>{sentence.text}</b></div></div>
        </Step>
        {next && <Step dot="next" last title={<b className="nextt">{next.no}  {next.title}</b>}><span className="nsub">다음 슬라이드</span></Step>}
      </div>
      <div className="grow" />
      <button className="btn lime" onClick={resume}>‘{sentence.keyword}’부터 이어가기</button>
      <button className="btn chip2" disabled={!next} onClick={() => patch({ mode: 'talking', pausedAt: null, slide: s.slide + 1, sentenceIndex: 0, advance: null })}>다음 슬라이드로 넘기기</button>
    </div>
  );
}
function Step({ dot, title, children, last }: { dot: 'past' | 'now' | 'next'; title: ReactNode; children?: ReactNode; last?: boolean }) {
  return (
    <div className="step">
      <div className="rail"><i className={`sd ${dot}`} />{!last && <i className="line" />}</div>
      <div className="sbody">{title}{children}</div>
    </div>
  );
}
