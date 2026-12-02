// 리모컨·팀원 화면이 같이 쓰는 작은 조각들
import { Fragment, useEffect, useState } from 'react';
import { withPauses } from '../feedback';
import type { Seg } from '../ai';
import type { Sentence } from '../talk';

export const mmss = (ms: number) => { const t = Math.max(0, Math.floor(ms / 1000)); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };

export const Bars = ({ n = 4, color }: { n?: number; color?: string }) => (
  <span className="bars" aria-hidden>{[5, 9, 6, 10, 6, 9].slice(0, n).map((h, i) => <i key={i} style={{ height: h, background: color }} />)}</span>
);

// 주기적으로 다시 그리기(타이머·카운트다운)
export function useTick(ms = 1000) { const [, set] = useState(0); useEffect(() => { const t = setInterval(() => set(x => x + 1), ms); return () => clearInterval(t); }, [ms]); }

// 문장 안의 핵심어를 굵게. pauses면 쉼 표시(/)를 넣음(팀원 피드백 '천천히' 반영)
function bolden(text: string, kw: string, light?: boolean) {
  const i = text.indexOf(kw), c = light ? 'lt' : '';
  if (!kw || i < 0) return <span className={c}>{text}</span>;
  return <><span className={c}>{text.slice(0, i)}</span><b>{kw}</b><span className={c}>{text.slice(i + kw.length)}</span></>;
}
export function Marked({ s, light, pauses }: { s: Sentence; light?: boolean; pauses?: boolean }) {
  const parts = pauses ? withPauses(s.text) : [s.text];
  return <>{parts.map((p, k) => <Fragment key={k}>{k > 0 && <span className="slash"> / </span>}{bolden(p, s.keyword, light)}</Fragment>)}</>;
}

// **굵게** 조각 → 근거 문장(굵은 부분만 검정)
export const Segs = ({ segs }: { segs: Seg[] }) => <>{segs.map((x, i) => <span key={i} className={`seg seg-${x.kind}`}>{x.text}</span>)}</>;

// 화면 아래 짧은 알림
export const toast = (msg: string) => window.dispatchEvent(new CustomEvent('sc-toast', { detail: msg }));
export function Toaster() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let t = 0;
    const on = (e: Event) => { setMsg((e as CustomEvent<string>).detail); clearTimeout(t); t = window.setTimeout(() => setMsg(null), 2400); };
    addEventListener('sc-toast', on);
    return () => removeEventListener('sc-toast', on);
  }, []);
  return msg ? <div className="toast" role="status" key={msg}>{msg}</div> : null;
}

// 아래에서 올라오는 시트(뒤는 어둡게). 바깥을 누르면 닫힘
export function Sheet({ onClose, children, label }: { onClose: () => void; children: React.ReactNode; label: string }) {
  return (
    <div className="sheet-wrap" role="dialog" aria-label={label}>
      <div className="dim" onClick={onClose} />
      <div className="sheet"><i className="grab" />{children}</div>
    </div>
  );
}
