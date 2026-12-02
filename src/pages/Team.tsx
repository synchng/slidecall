// /team — 팀원 모드. 발표자 상태와 자막을 보고, 한 번 눌러 피드백을 보낸다.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bars, mmss, Toaster, toast, useTick } from '../components/ui';
import { QUICK } from '../feedback';
import { now, patchItem, useSession } from '../sync';
import { slides, talk } from '../talk';
import './Remote.css';
import './RemoteMore.css';

// 팀원 이름: /team?name=B 또는 처음 보낸 순서대로 A, B, C…
function useName(used: string[]) {
  const q = new URLSearchParams(location.hash.split('?')[1] ?? location.search).get('name');
  const [name] = useState(() => {
    const n = q || localStorage.getItem('sc-team-name') || String.fromCharCode(65 + Math.min(25, new Set(used).size));
    localStorage.setItem('sc-team-name', n);
    return n.slice(0, 2).toUpperCase();
  });
  return name;
}

export default function Team() {
  const { s, online } = useSession();
  useTick(1000);
  const name = useName(Object.values(s.feedback).map(f => f.from));
  const [text, setText] = useState('');
  const [justSent, setJustSent] = useState<string | null>(null);
  const live = s.mode !== 'idle';
  const elapsed = s.startedAt ? now() - s.startedAt : 0;
  const send = (t: string) => {
    t = t.trim(); if (!t) return;
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    patchItem('feedback', id, { id, from: name, text: t, at: now(), status: 'new' });
    setJustSent(t); setTimeout(() => setJustSent(null), 1500);
    toast('보냈어요. 발표자 화면 위쪽에 떠요');
  };
  const mine = Object.values(s.feedback).filter(f => f.from === name).sort((a, b) => b.at - a.at).slice(0, 3);
  const said = s.captions[s.captions.length - 1] || s.lastSpoken;
  return (
    <div className="remote m-team">
      {!online && <div className="offline">연결 끊김 · 다시 연결하는 중</div>}
      <div className="screen"><div className="body team">
        <div className="nav">
          <Link className="x" to="/" aria-label="처음으로">‹</Link>
          <b>팀원 모드</b>
          <span className={`live ${live ? 'on' : ''}`}><i className="dot" />{live ? 'LIVE' : '대기'}</span>
        </div>
        <div className="presenter">
          <span className="pav">발</span>
          <div><b>발표자 · {live ? `지금 ${s.slide + 1} / ${slides.length}` : '발표 전'}</b><span>{mmss(elapsed)} 경과 · 남은 시간 {mmss(talk.minutes * 60000 - elapsed).replace(/^0/, '')}</span></div>
        </div>
        <div className="livecap"><Bars n={5} color="var(--green)" /><span>{said ? `“${said.length > 22 ? said.slice(0, 22) + '…' : said}”` : '발표자가 말하면 여기에 보여요'}</span></div>
        <b className="h">한 번 눌러 보내기</b>
        <div className="chips">
          {QUICK.map(q => <button key={q} className={`chipb ${justSent === q ? 'on' : 'soft'}`} onClick={() => send(q)}>{q}</button>)}
        </div>
        <div className="grow" />
        {mine.length > 0 && (
          <div className="sent">
            <span className="lbl">보낸 피드백</span>
            {mine.map(f => (
              <div key={f.id} className="sentrow"><b>{f.text}</b><span className="grow" />
                <span className={`tag ${f.status === 'applied' ? '' : 'grey'}`}>{f.status === 'applied' ? '✓ 발표자가 반영함' : f.status === 'later' ? '나중에 볼게요' : '보냄'}</span>
              </div>
            ))}
          </div>
        )}
        <form className="typein" onSubmit={e => { e.preventDefault(); send(text); setText(''); }}>
          <input value={text} onChange={e => setText(e.target.value)} placeholder="직접 입력하기" aria-label="피드백 직접 입력" maxLength={40} />
          <button className="go" disabled={!text.trim()}>보내기</button>
        </form>
      </div></div>
      <Toaster />
    </div>
  );
}
