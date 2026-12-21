const express = require('express');

const PORT = process.env.PORT || 3000;
const app = express();
const startedAt = Date.now();

app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    name: 'node-app (placeholder)',
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    pid: process.pid,
  });
});

app.get('/', (_req, res) => {
  res.json({ message: 'placeholder node-app is running — replace this with the real service' });
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`node-app placeholder listening on 127.0.0.1:${PORT}`);
});
