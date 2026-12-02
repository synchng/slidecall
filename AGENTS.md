# SlideCall
발표 중 흐름이 끊기면 다음에 말할 문장을 보여주는 발표자 전용 리모컨 웹앱.

## 구조
- /present : 노트북 Chrome. 청중 화면(슬라이드 PNG 전체 화면) + 음성 인식 담당.
- /remote : 아이폰 사파리. 리모컨 화면만. 음성 인식은 절대 아이폰에서 하지 않는다.
- 두 화면은 Firebase Realtime Database의 /session 하나로 상태를 주고받는다.

## 기술
- Vite + React + TypeScript, CSS Modules(또는 일반 CSS). UI 라이브러리 쓰지 않기.
- Firebase v10 모듈식 SDK. 설정값은 .env (VITE_ 접두사), .env는 .gitignore에.
- 음성 인식: Web Speech API(webkitSpeechRecognition), lang 'ko-KR', continuous + interimResults. 끝나면 자동 재시작.
- 배포: Vercel.

## 디자인 (Figma 화면을 그대로 따른다)
- 폰트: Noto Sans KR (Google Fonts), 숫자도 같은 폰트
- 색: 배경 #FFFFFF, 글자 #000000 / #262626, 보조 글자 #737373, 선 #DBDBDB, 칩 #EFEFEF, 포인트 연두 #4AE07C, 진한 초록 #0E9F57, 연한 초록 #E8F9EE
- 모서리: 버튼 10px, 카드 16~22px, 알약 999px
- 리모컨은 모바일 세로(390px 기준), safe-area 여백 적용, 화면 전체 높이(100dvh)
- 연두 버튼 위 글자는 검정, 핵심어는 문장 안에서 굵게

## 일하는 방식
- 한 번에 요청한 기능만 만든다. 다른 파일을 크게 바꾸지 않는다.
- Figma 링크가 있으면 Figma MCP로 디자인을 읽고 그 배치·간격·글자 크기를 따른다.
- 작업이 끝나면 확인할 방법(주소, 누를 버튼)을 한국어로 짧게 알려준다.
