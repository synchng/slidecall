// 인트로: 발표 시작 전 청중 화면. 표지 + 아이폰으로 찍으면 조작 화면(/remote)이 열리는 QR
import { useEffect, useState } from 'react';
import qrcode from 'qrcode-generator';
import SlideImage from '../components/SlideImage';
import { getTransport, now, patch, type Session } from '../sync';
import { slides, talk } from '../talk';
import './Setup.css';

// 아이폰이 열 주소: 노트북에서 localhost로 열었으면 같은 와이파이 주소로 바꿈
function useRemoteUrl() {
  const [url, setUrl] = useState(`${location.href.split('#')[0]}#/remote`);
  useEffect(() => {
    if (!/^(localhost|127\.|\[::1\])/.test(location.hostname)) return;
    fetch('/api/host').then(r => r.json()).then(j => { if (j.urls?.[0]) setUrl(`${j.urls[0]}/#/remote`); }).catch(() => {});
  }, []);
  return url;
}

export default function Intro({ s, onEdit, mic, onMic }: { s: Session; onEdit: () => void; mic: string; onMic: () => void }) {
  const url = useRemoteUrl();
  const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
  const phone = now() - s.remoteAt < 12000;
  const local = /localhost|127\.0\.0\.1/.test(url);
  return (
    <div className="intro">
      <div className="cover"><SlideImage slide={slides[0]} size="l" /></div>
      <div className="qrcard">
        <h2>{phone ? '아이폰이 연결됐어요' : '아이폰 카메라로 찍어 주세요'}</h2>
        <p>{phone ? '아이폰에서 ‘발표 시작’을 누르면 시작해요' : '발표 조작 화면이 바로 열려요'}</p>
        <div className={`qr${phone ? ' ok' : ''}`} dangerouslySetInnerHTML={{ __html: qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true }) }} aria-label={`QR: ${url}`} role="img" />
        <span className="url">{url}</span>
        <span className={`phone${phone ? ' ok' : ''}`}><i />{phone ? '아이폰 연결됨' : '아이폰 기다리는 중'}</span>
        {getTransport() === 'local' && <span className="warn">지금은 같은 브라우저 안에서만 이어져요. 아이폰을 잇으려면 개발 서버(npm run dev)로 열거나 Firebase를 설정해 주세요</span>}
        {local && getTransport() === 'relay' && <span className="warn">와이파이 주소를 찾지 못했어요. 노트북과 아이폰이 같은 와이파이인지 확인해 주세요</span>}
        <div className="acts">
          <button className="go" onClick={() => patch({ mode: 'talking', startedAt: now(), slide: 0, sentenceIndex: 0, spokenKeywords: [], lastSpoken: '', pausedAt: null, advance: null, captions: [], overlay: null })}>발표 시작</button>
          {/* 마이크는 브라우저가 클릭으로만 켜게 해서 여기서 미리 켜 둔다 */}
          <button className={mic === 'on' ? 'on' : ''} onClick={onMic} disabled={mic === 'unsupported'}>{mic === 'on' ? '마이크 켜짐' : mic === 'unsupported' ? '음성 인식 미지원' : mic === 'error' ? '마이크 권한 없음' : '마이크 켜기'}</button>
          <button onClick={onEdit}>자료 다시 넣기</button>
        </div>
        <p>{talk.title} · 슬라이드 {slides.length}장</p>
      </div>
    </div>
  );
}
