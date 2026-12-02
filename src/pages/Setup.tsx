// 노트북 발표 준비: ① PPT/PDF ② 대본 ③ AI 분석 → 이대로 시작(인트로 QR 화면)
import { useState } from 'react';
import { analyze, readDeck, splitScript, type RawSlide } from '../analyze';
import SlideImage from '../components/SlideImage';
import { patch } from '../sync';
import { sample, type Talk } from '../talk';
import './Setup.css';

export default function Setup({ onCancel, onStart }: { onCancel?: () => void; onStart?: () => void }) {
  const [raw, setRaw] = useState<RawSlide[]>([]);
  const [fileInfo, setFileInfo] = useState('');
  const [reading, setReading] = useState('');
  const [script, setScript] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Talk | null>(null);
  const [err, setErr] = useState('');

  const onFile = async (f?: File) => {
    if (!f) return;
    setErr(''); setResult(null); setReading('읽는 중…');
    try {
      const r = await readDeck(f, (d, t) => setReading(`슬라이드 그리는 중 ${d} / ${t}`));
      if (!r.length) throw new Error('슬라이드를 찾지 못했어요');
      setRaw(r); setTitle(t => t || f.name.replace(/\.(pdf|pptx)$/i, ''));
      setFileInfo(`${f.name} · 슬라이드 ${r.length}장${r.some(x => x.notes) ? ' · 발표자 노트 있음' : ''}${/\.pptx$/i.test(f.name) ? ' · PPTX는 그림 없이 제목만 보여요(화면까지 쓰려면 PDF로 내보내 주세요)' : ''}`);
      if (!script.trim() && r.some(x => x.notes)) setScript(r.map(x => x.notes).join('\n---\n'));
    } catch (e) { setErr((e as Error).message || '파일을 읽지 못했어요'); }
    setReading('');
  };
  const parts = splitScript(script);
  const run = async () => { setBusy(true); setErr(''); setResult(await analyze(raw, script, title || '발표')); setBusy(false); };
  const start = (t: Talk) => { patch({ talk: t, mode: 'idle', slide: 0, sentenceIndex: 0, spokenKeywords: [], lastSpoken: '', captions: [], advance: null, overlay: null, question: '', qaReturn: null, applied: [], startedAt: null, pausedAt: null }); onStart?.(); };

  return (
    <div className="setup">
      <div className="wrap">
        <header><b className="logo">SlideCall</b><span>발표 준비</span>{onCancel && <button className="ghost" onClick={onCancel}>닫기</button>}</header>
        <h1>PPT와 대본을 넣으면<br />AI가 발표 흐름을 읽어요</h1>
        <p className="lead">대본대로 말하지 않아도 맥락으로 지금 위치를 찾고, 다음 슬라이드로 넘어갈 때를 알려줘요.</p>

        <section>
          <h2><i>1</i>발표 자료</h2>
          <label className={`drop${raw.length ? ' done' : ''}`}>
            <input type="file" accept=".pdf,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation" onChange={e => onFile(e.target.files?.[0])} />
            <b>{reading || (raw.length ? '다른 파일로 바꾸기' : 'PPT(PDF·PPTX) 파일 고르기')}</b>
            <span>{fileInfo || 'PDF로 내보내 올리면 슬라이드 화면까지 그대로 띄워요'}</span>
          </label>
          {raw.length > 0 && <div className="strip">{raw.map((r, i) => <div key={i} className="mini"><SlideImage slide={{ no: i + 1, title: r.title || `슬라이드 ${i + 1}`, image: r.image, sentences: [] }} size="s" /><span>{i + 1}</span></div>)}</div>}
        </section>

        <section>
          <h2><i>2</i>대본</h2>
          <input className="field" value={title} onChange={e => setTitle(e.target.value)} placeholder="발표 제목" aria-label="발표 제목" />
          <textarea className="field" rows={10} value={script} onChange={e => setScript(e.target.value)} aria-label="대본"
            placeholder={'말할 그대로 적어 주세요. 슬라이드가 바뀌는 곳에 --- 한 줄을 넣어요.\n---가 없으면 빈 줄로 나눈 문단을 슬라이드 하나로 봐요.'} />
          <span className="hint">{parts.length ? `대본 ${parts.length}개 문단${raw.length ? ` · 슬라이드 ${raw.length}장` : ''}${raw.length && parts.length !== raw.length ? ' — 개수가 달라요. 남는 슬라이드는 슬라이드 글자로 분석해요' : ''}` : '대본이 없으면 슬라이드 글자와 발표자 노트로 분석해요'}</span>
        </section>

        {err && <p className="err">{err}</p>}
        <div className="row">
          <button className="primary" disabled={busy || (!raw.length && !parts.length)} onClick={run}>{busy ? 'AI가 분석하는 중…' : 'AI로 분석하기'}</button>
          <button className="ghost" onClick={() => start(sample)}>예시 발표로 해보기</button>
        </div>

        {result && (
          <section className="result">
            <h2><i>3</i>분석 결과 <span className={`tag ${result.analyzedBy === 'ai' ? 'ai' : ''}`}>{result.analyzedBy === 'ai' ? 'AI 분석' : '규칙 분석 · GEMINI_API_KEY 없음'}</span></h2>
            <p className="lead small">굵은 말이 문장별 핵심어, 회색이 비슷한 표현, 초록 칩이 이 슬라이드의 맥락어예요. 대본과 다르게 말해도 이 말들이 들리면 위치를 따라가요.</p>
            <div className="slides">
              {result.slides.map(sl => (
                <div className="sl" key={sl.no}>
                  <div className="th"><SlideImage slide={sl} size="s" /></div>
                  <div className="info">
                    <b>{sl.no}. {sl.title}</b>
                    {sl.sentences.map((s, i) => {
                      const k = s.text.indexOf(s.keyword);
                      return <p key={i}>{k >= 0 ? <>{s.text.slice(0, k)}<strong>{s.keyword}</strong>{s.text.slice(k + s.keyword.length)}</> : s.text}{s.similar.length > 0 && <em> · {s.similar.join(', ')}</em>}</p>;
                    })}
                    <div className="ctx">{(sl.context ?? []).slice(0, 10).map(c => <span key={c}>{c}</span>)}</div>
                  </div>
                </div>
              ))}
            </div>
            <button className="primary big" onClick={() => start(result)}>이대로 시작 · 아이폰 QR 띄우기</button>
          </section>
        )}
      </div>
    </div>
  );
}
