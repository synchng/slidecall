// 만든 자료(차트·장면 그림·짧은 영상)와 근거 카드를 그린다. 리모컨 미리보기와 청중 화면이 같이 쓴다.
// 크기는 컨테이너 너비(cqw) 기준이라 썸네일부터 전체 화면까지 같은 모양으로 줄고 늘어난다.
import { useEffect, useState } from 'react';
import { evidenceById, parseBold, type Material } from '../ai';
import type { Overlay } from '../sync';
import './MaterialView.css';

export function Chart({ m, playing }: { m: Material; playing?: boolean }) {
  const bars = m.simple ? m.chart.bars.filter(b => b.key) : m.chart.bars;
  const max = Math.max(1, ...m.chart.bars.map(b => b.value));
  return (
    <div className={`mv chart${m.themed ? ' themed' : ''}${m.big ? ' big' : ''}${playing ? ' play' : ''}`}>
      {m.themed && <i className="band" />}
      <b className="t">{m.title}</b>
      {m.caption && !m.simple && <span className="cap">{m.caption}</span>}
      <div className="rows">
        {bars.map((b, i) => (
          <div className="r" key={b.label} style={{ ['--w' as string]: `${(b.value / max) * 100}%`, ['--d' as string]: `${i * 0.6 + 0.8}s` }}>
            <span className="l">{b.label}</span>
            <span className="track"><i className={b.key ? 'key' : ''} /><b className="v">{b.value}{m.chart.unit}</b></span>
          </div>
        ))}
      </div>
      {!m.simple && <span className="src">{m.chart.source}</span>}
    </div>
  );
}

// 이미지 · 장면 그림: 핵심 숫자를 크게 둔 장면 카드
export function Scene({ m }: { m: Material }) {
  const key = m.chart.bars.find(b => b.key) ?? m.chart.bars[0];
  const total = m.chart.bars.reduce((a, b) => a + b.value, 0);
  return (
    <div className={`mv scene${m.themed ? ' themed' : ''}`}>
      <div className="orb"><b>{key.value}</b><span>{m.chart.unit}{total > key.value ? ` / ${total}${m.chart.unit}` : ''}</span></div>
      <div className="card"><b>{m.title}</b>{!m.simple && <span>{m.caption}</span>}<i /></div>
    </div>
  );
}

// 짧은 영상 · 6초: 막대가 자라나는 애니메이션(실제 영상 파일은 아님)
export function Video({ m, autoplay }: { m: Material; autoplay?: boolean }) {
  const [run, setRun] = useState(autoplay ? 1 : 0);
  useEffect(() => { if (autoplay) setRun(r => r + 1); }, [autoplay, m]);
  return (
    <div className="mv video" onClick={e => { e.stopPropagation(); setRun(r => r + 1); }} role="button" aria-label="짧은 영상 재생">
      {run > 0 ? <div className="stage" key={run}><Chart m={{ ...m, themed: true }} playing /><i className="prog" /></div>
        : <><span className="play" aria-hidden>▶</span><i className="bar" /></>}
      <b className="time">0:06</b>
    </div>
  );
}

export function MaterialView({ m, autoplay }: { m: Material; autoplay?: boolean }) {
  return m.format === 'chart' ? <Chart m={m} /> : m.format === 'image' ? <Scene m={m} /> : <Video m={m} autoplay={autoplay} />;
}

// 근거 카드(부록 설문 띄우기 등). 차트가 있으면 차트로
export function EvidenceView({ id }: { id: string }) {
  const e = evidenceById(id);
  if (!e) return null;
  if (e.chart) return <Chart m={{ format: 'chart', title: e.chart.title, caption: '', chart: e.chart, big: false, simple: false, themed: true, ai: false }} />;
  return (
    <div className="mv ev themed">
      <i className="band" />
      <span className="kind">{e.kind} · {e.title}</span>
      <p>{parseBold(e.text).map((s, i) => s.kind === 'key' ? <b key={i}>{s.text}</b> : <span key={i}>{s.text}</span>)}</p>
    </div>
  );
}

export function OverlayView({ o, autoplay }: { o: Overlay; autoplay?: boolean }) {
  return o.kind === 'material' ? <MaterialView m={o.spec} autoplay={autoplay} /> : <EvidenceView id={o.id} />;
}
