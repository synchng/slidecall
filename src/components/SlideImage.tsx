import { useState } from 'react';
import type { Slide } from '../talk';
import './SlideImage.css';

// 슬라이드 PNG. 파일이 없으면 Figma 썸네일처럼 제목만 있는 회색 상자(초록 띠 + 제목 + 회색 줄)
export default function SlideImage({ slide, size = 'm' }: { slide: Slide; size?: 's' | 'm' | 'l' }) {
  const [broken, setBroken] = useState<string | null>(null);
  const ok = broken !== slide.image;
  return (
    <div className={`slide-img ${size}`}>
      {ok
        ? <img src={slide.image} alt={`${slide.no}. ${slide.title}`} onError={() => setBroken(slide.image)} />
        : (
          <div className="ph" role="img" aria-label={`${slide.no}. ${slide.title}`}>
            <i className="bar" />
            {size !== 's' && <b>{slide.title}</b>}
            <i className="ln" style={{ width: '50%' }} /><i className="ln" style={{ width: '42%' }} /><i className="ln" style={{ width: '46%' }} />
            <i className="box" />
          </div>
        )}
    </div>
  );
}
