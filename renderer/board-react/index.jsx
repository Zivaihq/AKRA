import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { BoardApp } from './BoardApp.jsx';

// Classic board services are now bundled modules, not script tags in index.html.
import './native-widget-host.js';
import './account.js';
import './widget-errors.js';

const host = document.getElementById('akra-root');
if (host) {
  const root = createRoot(host);
  // Commit synchronously so the typing-bar module that loads next finds its
  // #root mount and the board ids the engine binds to.
  flushSync(() => root.render(<BoardApp />));
}
