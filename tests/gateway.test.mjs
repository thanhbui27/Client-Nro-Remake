import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createGateway } from '../gateway/server.mjs';

const listen = async server => { server.listen(0, '127.0.0.1'); await once(server, 'listening'); return server.address().port; };

test('gateway relays binary bytes bidirectionally and releases TCP on browser close', async () => {
  let tcpClosed;
  const tcp = net.createServer(socket => { tcpClosed = once(socket, 'close'); socket.on('data', data => socket.write(data)); });
  const tcpPort = await listen(tcp), gateway = createGateway({ gameHost: '127.0.0.1', gamePort: tcpPort, origins: ['http://test.local'] });
  const port = await listen(gateway.server);
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/game`, { origin: 'http://test.local' }); await once(ws, 'open');
    const received = once(ws, 'message'); ws.send(Buffer.from([229, 0, 0]));
    assert.deepEqual((await received)[0], Buffer.from([229, 0, 0]));
    ws.close(); await once(ws, 'close'); await tcpClosed;
    const health = await fetch(`http://127.0.0.1:${port}/health`).then(r => r.json()); assert.equal(health.ok, true);
  } finally { await gateway.close(); await new Promise(resolve => tcp.close(resolve)); }
});
test('gateway rejects unapproved origins before contacting TCP', async () => {
  const gateway = createGateway({ origins: ['http://allowed.local'] }), port = await listen(gateway.server);
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/game`, { origin: 'https://untrusted.invalid' });
    const [error] = await once(ws, 'error'); assert.match(error.message, /403/);
  } finally { await gateway.close(); }
});
test('gateway rejects text and closes the backend socket', async () => {
  const tcp = net.createServer(() => {}), tcpPort = await listen(tcp);
  const gateway = createGateway({ gameHost: '127.0.0.1', gamePort: tcpPort, origins: ['http://test.local'] }), port = await listen(gateway.server);
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/game`, { origin: 'http://test.local' }); await once(ws, 'open');
    const closed = once(ws, 'close'); ws.send('unframed input'); assert.equal((await closed)[0], 1008);
  } finally { await gateway.close(); await new Promise(resolve => tcp.close(resolve)); }
});

test('Vercel API path relays game bytes and rejects the standalone path', async () => {
  const tcp = net.createServer(socket => socket.on('data', data => socket.write(data)));
  const tcpPort = await listen(tcp);
  const gateway = createGateway({ websocketPath: '/api/game', gameHost: '127.0.0.1', gamePort: tcpPort, origins: ['https://game.vercel.app'] });
  const port = await listen(gateway.server);
  try {
    const rejected = new WebSocket(`ws://127.0.0.1:${port}/game`, { origin: 'https://game.vercel.app' });
    assert.match((await once(rejected, 'error'))[0].message, /404/);
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/game`, { origin: 'https://game.vercel.app' });
    await once(ws, 'open');
    const received = once(ws, 'message'); ws.send(Buffer.from([229, 0, 0]));
    assert.deepEqual((await received)[0], Buffer.from([229, 0, 0]));
    ws.close(); await once(ws, 'close');
  } finally { await gateway.close(); await new Promise(resolve => tcp.close(resolve)); }
});
test('browser-selected servers must be explicitly configured', async () => {
  const gateway = createGateway({ origins: ['http://test.local'] }), port = await listen(gateway.server);
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/game?server=127.0.0.1:22`, { origin: 'http://test.local' });
    assert.match((await once(ws, 'error'))[0].message, /403/);
  } finally { await gateway.close(); }
});
