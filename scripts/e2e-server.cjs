// Minimal static server for Playwright renderer tests.
const express = require('express');
const path = require('path');

const app = express();
app.use(express.static(path.join(__dirname, '..')));

const port = Number(process.env.PORT || 54321);
app.listen(port, '127.0.0.1', () => {
  console.log(`E2E static server on http://127.0.0.1:${port}`);
});
