// Minimal static server for Playwright renderer tests.
// Mirrors the app's typing-bar + renderer routes (see startTypingBarServer in
// main.js) so the bar iframe, its Vite assets and the board all load the same
// way they do in the packaged app.
const express = require('express');
const path = require('path');

const root = path.join(__dirname, '..');
const typingBarDir = path.join(root, 'resources', 'typing-bar');
const rendererDir = path.join(root, 'renderer');

const app = express();
app.use(express.static(typingBarDir, { index: 'index.html', extensions: ['html'] }));
app.use('/renderer', express.static(rendererDir, { index: 'index.html', extensions: ['html'] }));
app.use('/assets', express.static(path.join(typingBarDir, 'assets')));
app.use('/resources', express.static(path.join(root, 'resources')));
app.use('/registry', express.static(path.join(root, 'registry')));
app.get('/', (req, res) => {
  res.sendFile(path.join(typingBarDir, 'index.html'));
});

const port = Number(process.env.PORT || 54321);
app.listen(port, '127.0.0.1', () => {
  console.log(`E2E static server on http://127.0.0.1:${port}`);
});
