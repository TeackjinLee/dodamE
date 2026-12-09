import { createRoot } from 'react-dom/client';
import { Theme } from '@astryxdesign/core';
import { neutralTheme } from '@astryxdesign/theme-neutral';
import '@xyflow/react/dist/style.css';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import '../styles.css';
import '../v4.css';
import { Preview4 } from './Preview4';

createRoot(document.getElementById('root')!).render(
  <Theme theme={neutralTheme} mode="light">
    <Preview4 />
  </Theme>,
);
