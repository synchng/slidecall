import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import './index.css';

// iOS Safari는 터치 리스너가 있어야 :active(누름 효과)가 바로 걸린다
document.addEventListener('touchstart', () => {}, { passive: true });
import Remote from './pages/Remote';
import Present from './pages/Present';
import Team from './pages/Team';

function Home() {
  return (
    <div style={{ padding: 32, lineHeight: 2 }}>
      <h1 style={{ margin: 0 }}>SlideCall</h1>
      <div><Link to="/present">/present</Link> · 노트북 Chrome (청중 화면 + 음성 인식)</div>
      <div><Link to="/remote">/remote</Link> · 아이폰 Safari (리모컨)</div>
      <div><Link to="/team">/team</Link> · 팀원 휴대폰 (피드백 보내기)</div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/remote" element={<Remote />} />
        <Route path="/present" element={<Present />} />
        <Route path="/team" element={<Team />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  </StrictMode>,
);
