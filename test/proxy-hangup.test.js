'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const TOKEN = 'test-token';

test('a client hanging up closes the upstream stream too', async (t) => {
  let upstreamClosed;
  const closed = new Promise((resolve) => (upstreamClosed = resolve));
  const upstream = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(': open\n\n');
    req.socket.on('close', upstreamClosed);
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  t.after(() => upstream.close());

  const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'imdb-mcp-'));
  fs.writeFileSync(path.join(configDir, 'token'), TOKEN);
  const port = 20000 + Math.floor(Math.random() * 20000);
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'auth-server.js')], {
    env: {
      ...process.env,
      PORT: String(port),
      UPSTREAM: `http://127.0.0.1:${upstream.address().port}`,
      ISSUER: 'http://localhost',
      CONFIG_DIR: configDir,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(() => server.kill());
  await new Promise((r) => server.stdout.once('data', r));

  const req = http.get({
    port,
    path: '/mcp',
    headers: { authorization: `Bearer ${TOKEN}`, accept: 'text/event-stream' },
  });
  await new Promise((r) => req.once('response', (res) => res.once('data', r)));
  req.destroy();

  const timeout = new Promise((_, reject) =>
    setTimeout(() => reject(new Error('upstream socket still open')), 2000).unref()
  );
  await Promise.race([closed, timeout]);
  assert.ok(true);
});
