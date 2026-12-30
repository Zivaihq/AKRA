import React, { useLayoutEffect, useRef } from 'react';
import { boardShellHtml } from './shellHtml.js';
import { initBoardEngine } from './engine.js';
import { initBoardModules } from './modules.js';
import { AgentConsole, CallStrip, CameraPanel, Dock, TipLayer, TourOverlay, TypingBarMount, WidgetStudio } from './views.jsx';

function BoardSurface() {
  return <div className="board-surface" dangerouslySetInnerHTML={{ __html: boardShellHtml }} />;
}

/* React 19 root for the board. The shell is committed before the engine boots,
   so every id the board engine and the native widget host look up already
   exists. The engine then owns canvas, camera, widgets, notes and interactions,
   while the typing bar stays mounted by its own React build. */
export function BoardApp() {
  const booted = useRef(false);

  useLayoutEffect(() => {
    if (booted.current) return;
    booted.current = true;
    initBoardEngine();
    initBoardModules();
  }, []);

  return (
    <div id="ak-board-react" className="board-react-root">
      <BoardSurface />
      <TipLayer />
      <Dock />
      <AgentConsole />
      <CameraPanel />
      <CallStrip />
      <TypingBarMount />
      <TourOverlay />
      <WidgetStudio />
    </div>
  );
}
