import { createRoot } from 'react-dom/client';
import { Theme } from '@astryxdesign/core';
import { neutralTheme } from '@astryxdesign/theme-neutral';
import '@xyflow/react/dist/style.css';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import './styles.css';
import './v4.css';
import { App } from './App';

// Astryx(메타 오픈소스 디자인 시스템) 중립 테마를 앱 전체에 깐다. 회의실 화면 공유를 생각해 밝은 모드로 고정.
createRoot(document.getElementById('root')!).render(
  <Theme theme={neutralTheme} mode="light">
    <App />
  </Theme>,
);
