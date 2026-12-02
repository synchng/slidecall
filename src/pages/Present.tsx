// /present — 노트북 Chrome. 청중 화면 + 음성 인식(아이폰에서는 절대 듣지 않음).
import { useEffect, useRef, useState } from 'react';
import SlideImage from '../components/SlideImage';
import { OverlayView } from '../components/MaterialView';
import { advanceMs, getSession, now, patch, pauseMs, sec, useSession, type Session } from '../sync';
import { locateSentence, matchAhead, slides, talk } from '../talk';
import Setup from './Setup';
import Intro from './Intro';
import './Present.css';

// 말로 자료를 요청하는 표현
const REQUEST = /(보여줘|보여줄래|만들어줘|그려줘|띄워줘|한눈에|그래프로|차트로)/;

type SR = { lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void; abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null; onstart: (() => void) | null };
const SRClass = (window as unknown as { webkitSpeechRecognition?: new () => SR; SpeechRecognition?: new () => SR }).webkitSpeechRecognition
  ?? (window as unknown as { SpeechRecognition?: new () => SR }).SpeechRecognition;

export default function Present() {
  const { s, online, lag, transport } = useSession();
  const [hidden, setHidden] = useState(false);
  const [editing, setEditing] = useState(() => /[?&]setup/.test(location.href)); // 자료 다시 넣기(/present?setup 으로 바로 열기)
  const [mic, setMic] = useState<'off' | 'on' | 'error' | 'unsupported'>(SRClass ? 'off' : 'unsupported');
  const [log, setLog] = useState('');
  const rec = useRef<SR | null>(null);
  const want = useRef(false);
  const lastResultAt = useRef(Date.now());
  const buffer = useRef('');   // 지금 문장을 시작한 뒤 받아쓴 글(띄어쓰기 무시하고 비교)
  const finals = useRef('');   // 최근에 확정된 말(lastSpoken용)
  const question = useRef('');

  const slide = slides[s.slide] ?? slides[0];

  // 슬라이드 이동(키보드). 새 슬라이드는 첫 문장부터
  const go = (n: number) => {
    const to = Math.max(0, Math.min(slides.length - 1, n));
    if (to !== getSession().slide) { buffer.current = ''; patch({ slide: to, sentenceIndex: 0, advance: null }); }
  };

  // 받아쓴 글 처리
  const onHeard = (text: string, isFinal: boolean) => {
    lastResultAt.current = Date.now();
    const cur = getSession();
    if (isFinal) finals.current = (finals.current + ' ' + text.trim()).trim().slice(-120);

    if (cur.mode === 'qa') { // 질의응답: 들은 말을 질문으로
      const q = isFinal ? (question.current = (question.current + ' ' + text.trim()).trim().slice(-120)) : (question.current + ' ' + text).trim();
      patch({ question: q });
      return;
    }
    if (cur.mode !== 'talking' && cur.mode !== 'paused') return;
    if (cur.mode === 'paused') patch({ mode: 'talking', pausedAt: null }); // 다시 말하면 원래 화면
    if (isFinal && text.trim()) {
      patch({ captions: [...cur.captions, text.trim()].slice(-3) }); // 리모컨 실시간 자막
      if (REQUEST.test(text.replace(/\s/g, ''))) patch({ request: { text: text.trim(), at: now() } }); // "…보여줘" → 자료 만들기
    }

    const heard = buffer.current + ' ' + text;
    if (isFinal) buffer.current = (buffer.current + ' ' + text).slice(-200);
    const lastSpoken = (finals.current + ' ' + (isFinal ? '' : text)).trim().slice(-30);

    // 말하는 도중(중간 결과): 다음 문장의 핵심어가 들리면 '다음에 말할 문장'만 앞으로. 슬라이드는 절대 안 넘김
    if (!isFinal) {
      const j = matchAhead(heard, cur.slide, cur.sentenceIndex);
      const ss = slides[cur.slide].sentences;
      if (j != null && j + 1 < ss.length) { buffer.current = ''; patch({ spokenKeywords: [...new Set([...cur.spokenKeywords, ss[j].keyword])], sentenceIndex: j + 1 }); }
      return;
    }
    // 문장을 다 말했을 때(확정 결과): 말한 '문장 전체'를 대본 문장과 비교해서 위치를 정한다
    // 짧게 끊겨 들어오면 바로 앞 문장과 붙여서 본다
    const prev = lastFinal.current && Date.now() - lastFinal.current.t < 6000 ? lastFinal.current.text + ' ' : '';
    const utter = (text.trim().length < 12 ? prev : '') + text.trim();
    lastFinal.current = { t: Date.now(), text: text.trim() };
    onSentence(utter, cur, lastSpoken);
  };
  const lastFinal = useRef<{ t: number; text: string } | null>(null);

  // 말한 문장 하나 → 지금 슬라이드의 어느 문장인지 / 다음 슬라이드 문장인지
  const onSentence = (utter: string, cur: Session, lastSpoken: string) => {
    const loc = locateSentence(utter, cur.slide);
    const ss = slides[cur.slide].sentences;
    if (loc && loc.slide === cur.slide) {
      buffer.current = '';
      if (loc.j + 1 < cur.sentenceIndex) return patch({ lastSpoken }); // 이미 지나온 문장을 다시 말함
      const spokenKeywords = [...new Set([...cur.spokenKeywords, ss[loc.j].keyword])];
      const done = loc.j + 1 >= ss.length; // 이 슬라이드의 마지막 문장까지 말함 → 넘어가기 예고
      return patch({ spokenKeywords, lastSpoken, sentenceIndex: Math.max(cur.sentenceIndex, Math.min(ss.length - 1, loc.j + 1)),
        ...(done && canAdvance(cur, cur.slide + 1) ? { advance: { to: cur.slide + 1, at: now() } } : {}) });
    }
    if (loc && loc.slide === cur.slide + 1 && canAdvance(cur, loc.slide)) { // 다음 슬라이드 문장을 말하기 시작함
      const said = slides[loc.slide].sentences[loc.j].text;
      return patch({ lastSpoken, advance: { to: loc.slide, at: now(), matched: [said.length > 16 ? said.slice(0, 16) + '…' : said] } });
    }
    patch({ lastSpoken });
    if (!loc) askAI(utter, cur); // 확실하지 않으면(키가 있을 때만) AI에게 한 번 더
  };
  const canAdvance = (cur: Session, to: number) => to < slides.length && !cur.advance && !blocked(to) && Date.now() - slideAt.current > 4000;

  // AI 판단(선택): GEMINI_API_KEY가 없으면 첫 응답(501) 뒤로 더 묻지 않음
  const ai = useRef<{ off: boolean; busy: boolean }>({ off: false, busy: false });
  const askAI = async (utter: string, cur: Session) => {
    if (ai.current.off || ai.current.busy || utter.replace(/\s/g, '').length < 8) return;
    const next = slides[cur.slide + 1];
    if (!next) return;
    ai.current.busy = true;
    try {
      const r = await fetch('/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task: 'locate', utterance: utter, current: { title: slides[cur.slide].title, sentences: slides[cur.slide].sentences.map(x => x.text) }, next: { title: next.title, sentences: next.sentences.map(x => x.text) } }) });
      if (!r.ok) { ai.current.off = true; return; } // 키 없음(501)·정적 배포(404)
      const j = await r.json();
      const d = j.ok ? j.data as { belongs?: string; sentence?: number; confidence?: number } : null;
      const now2 = getSession();
      if (d && d.belongs === 'next' && (d.confidence ?? 0) >= 0.7 && now2.slide === cur.slide && canAdvance(now2, cur.slide + 1))
        patch({ advance: { to: cur.slide + 1, at: now(), matched: [utter.length > 16 ? utter.slice(0, 16) + '…' : utter] } });
    } catch { /* AI 없이 계속 */ } finally { ai.current.busy = false; }
  };
  // '머무르기'로 취소한 장은 15초 동안 다시 묻지 않음
  const blockUntil = useRef<{ to: number; until: number } | null>(null);
  const blocked = (to: number) => !!blockUntil.current && blockUntil.current.to === to && Date.now() < blockUntil.current.until;
  const slideAt = useRef(0);
  const onHeardRef = useRef(onHeard); onHeardRef.current = onHeard;

  const startMic = () => {
    if (!SRClass) return;
    want.current = true;
    const r = new SRClass(); r.lang = 'ko-KR'; r.continuous = true; r.interimResults = true;
    r.onstart = () => { setMic('on'); patch({ mic: true }); setLog('듣는 중'); };
    r.onresult = e => { for (let i = e.resultIndex; i < e.results.length; i++) onHeardRef.current(e.results[i][0].transcript, e.results[i].isFinal); };
    r.onerror = e => { setLog(`오류: ${e.error}`); if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { want.current = false; setMic('error'); patch({ mic: false }); } };
    r.onend = () => { if (want.current) setTimeout(() => { try { r.start(); } catch { /* 이미 시작됨 */ } }, 250); else { setMic('off'); patch({ mic: false }); } }; // 끝나면 자동 재시작
    rec.current = r;
    try { r.start(); } catch { setMic('error'); }
    // 소리 크기 측정(VAD): 음성 인식 결과는 늦게·몰아서 와서 그것만 보면 말하는 중에도 '멈춤'이 됨 → 실제 소리로 침묵을 잰다
    navigator.mediaDevices?.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(stream => {
      const ctx = new AudioContext(), an = ctx.createAnalyser(); an.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(an);
      vad.current = { stream, ctx, an, buf: new Float32Array(an.fftSize), floor: -60, since: 0 };
    }).catch(() => { /* 소리 측정 없이 음성 인식 결과만으로 판단 */ });
  };
  const stopMic = () => {
    want.current = false; rec.current?.abort(); setMic('off'); patch({ mic: false });
    vad.current?.stream.getTracks().forEach(t => t.stop()); vad.current?.ctx.close(); vad.current = null;
  };
  const vad = useRef<{ stream: MediaStream; ctx: AudioContext; an: AnalyserNode; buf: Float32Array<ArrayBuffer>; floor: number; since: number } | null>(null);
  const lastVoiceAt = useRef(Date.now());

  // 멈춤 감지: 실제 소리와 마지막 인식 결과 둘 다 기준 시간(기본 2.5초) 넘게 없을 때만 paused
  useEffect(() => {
    const t = setInterval(() => {
      const v = vad.current;
      if (v) {
        v.an.getFloatTimeDomainData(v.buf);
        let sum = 0; for (const x of v.buf) sum += x * x;
        const db = 10 * Math.log10(sum / v.buf.length + 1e-12);
        // 소음 기준: 조용할 때는 빨리 내려가고, 계속 시끄러우면 천천히 따라 올라감
        v.floor = db < v.floor ? v.floor + (db - v.floor) * 0.2 : v.floor + (db - v.floor) * 0.003;
        if (db > v.floor + 12) { if (!v.since) v.since = Date.now(); if (Date.now() - v.since > 200) lastVoiceAt.current = Date.now(); } else v.since = 0;
      }
      const cur = getSession();
      const quiet = Date.now() - Math.max(lastResultAt.current, v ? lastVoiceAt.current : 0);
      if (mic === 'on' && cur.mode === 'talking' && quiet > pauseMs(cur)) patch({ mode: 'paused', pausedAt: now() });
      if (cur.mode === 'paused' && v && Date.now() - lastVoiceAt.current < 150) patch({ mode: 'talking', pausedAt: null }); // 다시 말하면 바로 원래 화면
    }, 100);
    return () => clearInterval(t);
  }, [mic]);
  // 발표를 시작하면 멈춤 타이머와 받아쓴 글을 새로
  useEffect(() => { if (s.mode === 'talking' && !s.pausedAt) { lastResultAt.current = Date.now(); lastVoiceAt.current = Date.now(); } }, [s.mode, s.startedAt, s.pausedAt]);
  useEffect(() => { buffer.current = ''; }, [s.slide, s.sentenceIndex]);
  useEffect(() => { if (s.mode === 'qa') question.current = s.question; }, [s.mode, s.question]);

  // 넘어가기 예고: 3초 안에 리모컨에서 '머무르기'(advance=null)를 안 누르면 넘김
  useEffect(() => {
    if (!s.advance) return;
    const a = s.advance;
    const t = setTimeout(() => {
      const cur = getSession();
      if (cur.advance && cur.advance.at === a.at) patch({ slide: a.to, sentenceIndex: 0, advance: null, movedAt: now() });
    }, Math.max(0, a.at + advanceMs(getSession()) - now()));
    return () => clearTimeout(t);
  }, [s.advance]);

  // 슬라이드가 바뀌면 맥락 창을 비우고 4초 쉼. 넘어가기 예고가 슬라이드 변화 없이 사라지면(머무르기) 그 장은 15초 막음
  const prevAdv = useRef(s.advance), prevSlide = useRef(s.slide);
  useEffect(() => {
    if (prevAdv.current && !s.advance && s.slide === prevSlide.current) blockUntil.current = { to: prevAdv.current.to, until: Date.now() + 15000 };
    if (s.slide !== prevSlide.current) { slideAt.current = Date.now(); lastFinal.current = null; }
    prevAdv.current = s.advance; prevSlide.current = s.slide;
  }, [s.advance, s.slide]);

  // 하트비트: 리모컨이 '노트북 연결'을 판단
  useEffect(() => {
    const beat = () => patch({ presentAt: now() });
    beat(); const t = setInterval(beat, 5000);
    return () => clearInterval(t);
  }, []);

  // 키보드: F 전체 화면, ← → 슬라이드, H 상태 숨김
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'f' || e.key === 'F') {
        if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen();
      }
      if (getSession().overlay && ['Escape', 'ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp'].includes(e.key)) { e.preventDefault(); patch({ overlay: null }); return; } // 띄운 자료 닫기
      if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); go(getSession().slide + 1); }
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(getSession().slide - 1); }
      if (e.key === 'h' || e.key === 'H') setHidden(h => !h);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => () => { want.current = false; rec.current?.abort(); }, []);

  // ① 자료가 아직 없거나 다시 넣는 중 → 발표 준비  ② 발표 전(대기) → 인트로(표지 + 아이폰 QR)  ③ 발표 중 → 슬라이드
  if (transport === 'connecting') return <div className="present" />;
  if (!s.talk || editing) return <Setup onCancel={s.talk ? () => setEditing(false) : undefined} onStart={() => { setEditing(false); history.replaceState(null, '', '#/present'); }} />;
  const sync = { firebase: online ? 'Firebase 연결' : '연결 끊김', relay: online ? '와이파이 중계 연결' : '중계 다시 연결 중', local: '같은 브라우저만', connecting: '연결 중' }[transport];
  return (
    <div className="present">
      {s.mode === 'idle'
        ? <Intro s={s} onEdit={() => setEditing(true)} mic={mic} onMic={mic === 'on' ? stopMic : startMic} />
        /* 리모컨에서 띄운 자료(차트·근거)가 있으면 슬라이드 대신 */
        : <div className="stage">{s.overlay ? <div className="overlay" key={JSON.stringify(s.overlay)}><OverlayView o={s.overlay} autoplay /></div> : <SlideImage slide={slide} size="l" />}</div>}
      {!hidden && s.mode !== 'idle' && (
        <div className="status" aria-live="polite">
          <div className="row"><b>{s.slide + 1} / {slides.length}</b><span className={`dot ${mic === 'on' ? 'on' : ''}`} />{mic === 'on' ? '마이크 켜짐' : mic === 'unsupported' ? '이 브라우저는 음성 인식 미지원' : mic === 'error' ? '마이크 권한 없음' : '마이크 꺼짐'}</div>
          <div className="row sec">{{ idle: '대기', talking: '발표 중', paused: '멈춤', recover: '복구', qa: '질의응답' }[s.mode]}{s.advance ? ' · 넘어가기 예고' : ''} · {sync}{lag != null ? ` · ${lag}ms` : ''}</div>
          <div className="row sec">{talk.title} · {talk.analyzedBy === 'ai' ? 'AI 분석' : talk.analyzedBy === 'rules' ? '규칙 분석' : '예시'}</div>
          {log && <div className="row sec">{log}</div>}
          <div className="row">
            {mic === 'on' ? <button onClick={stopMic}>마이크 끄기</button> : <button className="lime" onClick={startMic} disabled={mic === 'unsupported'}>마이크 켜기</button>}
            <button onClick={() => patch({ mode: 'idle', slide: 0, sentenceIndex: 0, spokenKeywords: [], lastSpoken: '', pausedAt: null, startedAt: null, advance: null, question: '', qaReturn: null, captions: [], overlay: null, request: null, applied: [] })}>처음으로</button>
            {s.overlay && <button onClick={() => patch({ overlay: null })}>슬라이드로</button>}
          </div>
          {s.saved.length > 0 && <div className="row sec">발표 끝나고 추가할 자료 {s.saved.length}개</div>}
          {/* 속도 조절: 멈춤으로 볼 침묵 · 넘어가기 전 기다림 */}
          <div className="row tune">
            <span>멈춤 {sec(pauseMs(s))}</span>
            <button aria-label="멈춤 기준 줄이기" onClick={() => patch({ timing: { ...s.timing, pause: Math.max(1000, s.timing.pause - 500) } })}>−</button>
            <button aria-label="멈춤 기준 늘리기" onClick={() => patch({ timing: { ...s.timing, pause: Math.min(8000, s.timing.pause + 500) } })}>+</button>
            <span>넘기기 {sec(advanceMs(s))}</span>
            <button aria-label="넘기기 대기 줄이기" onClick={() => patch({ timing: { ...s.timing, advance: Math.max(2000, s.timing.advance - 1000) } })}>−</button>
            <button aria-label="넘기기 대기 늘리기" onClick={() => patch({ timing: { ...s.timing, advance: Math.min(10000, s.timing.advance + 1000) } })}>+</button>
          </div>
          <div className="row sec small">F 전체 화면 · ← → 넘기기 · H 숨기기{s.overlay ? ' · Esc 자료 닫기' : ''}</div>
        </div>
      )}
    </div>
  );
}
