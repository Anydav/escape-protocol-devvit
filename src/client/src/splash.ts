// src/client/src/splash.ts
import { requestExpandedMode } from '@devvit/web/client';

const btn = document.getElementById('btnLaunch');
btn?.addEventListener('click', (event) => {
  requestExpandedMode(event, 'game');
});