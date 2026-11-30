import http from 'node:http';
import net from 'node:net';
import { pathToFileURL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';

// The destination is configured by the operator, never by browser input.
export function createGateway(options = {}) {
  const target = { host: options.gameHost ?? process.env.GAME_HOST ?? '103.116.52.124', port: Number(options.gamePort ?? process.env.GAME_PORT ?? 14445) };
  const origins = new Set(options.origins ?? (process.env.ALLOWED_ORIGINS ?? 'http://127.0.0.1:5173,http://localhost:5173').split(',').map(s => s.trim()).filter(Boolean));
  const maximum = Number(options.maxClients ?? process.env.MAX_CLIENTS ?? 50);
  const websocketPath = options.websocketPath ?? '/game';
  const allowedTargets = new Map([[`${target.host}:${target.port}`, target]]);
  for (const address of (process.env.ALLOWED_GAME_SERVERS ?? '').split(',').map(s => s.trim()).filter(Boolean)) {
    const match = /^([a-zA-Z0-9.-]+):(\d{1,5})$/.exec(address);
    if (!match || Number(match[2]) < 1 || Number(match[2]) > 65535) throw new Error('Invalid allowed game server');
    allowedTargets.set(address, { host: match[1], port: Number(match[2]) });
  }
  if (!Number.isInteger(target.port) || target.port < 1 || target.port > 65535 || !Number.isInteger(maximum) || maximum < 1) throw new Error('Invalid gateway configuration');
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.writeHead(req.url === '/health' ? 200 : 404);
    res.end(JSON.stringify(req.url === '/health' ? { ok: true, clients: wss.clients.size } : { error: 'Not found' }));
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: false });
  const sockets = new Set();
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://gateway.local');
    const selectedTarget = url.searchParams.has('server') ? allowedTargets.get(url.searchParams.get('server')) : target;
    let status = 0;
    if (url.pathname !== websocketPath) status = 404;
    else if (!selectedTarget) status = 403;
    else if (!origins.has(req.headers.origin)) status = 403;
    else if (wss.clients.size >= maximum) status = 503;
    if (status) { socket.end(`HTTP/1.1 ${status} Rejected\r\nConnection: close\r\n\r\n`); return; }
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, selectedTarget));
  });
  wss.on('connection', (ws, selectedTarget) => {
    const tcp = net.createConnection(selectedTarget);
    sockets.add(tcp);
    tcp.setNoDelay(true);
    const connectTimeout = setTimeout(() => { ws.close(1013, 'Game server unavailable'); tcp.destroy(); }, 8000);
    let alive = true, bytesThisSecond = 0, packetsThisSecond = 0;
    tcp.on('connect', () => clearTimeout(connectTimeout));
    tcp.on('data', data => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (ws.bufferedAmount > 8 * 1024 * 1024) { ws.close(1009, 'Slow client'); tcp.destroy(); return; }
      tcp.pause();
      ws.send(data, { binary: true }, error => { if (error) tcp.destroy(); else tcp.resume(); });
    });
    tcp.on('error', () => ws.close(1013, 'Game server unavailable'));
    tcp.on('close', () => { clearTimeout(connectTimeout); sockets.delete(tcp); ws.close(1000, 'Game connection closed'); });
    ws.on('message', (data, binary) => {
      bytesThisSecond += data.length; packetsThisSecond++;
      if (!binary || bytesThisSecond > 256 * 1024 || packetsThisSecond > 150 || tcp.writableLength > 512 * 1024) {
        ws.close(1008, 'Invalid traffic'); tcp.destroy(); return;
      }
      tcp.write(data);
    });
    ws.on('pong', () => { alive = true; });
    ws.on('error', () => tcp.destroy());
    ws.on('close', () => { clearInterval(heartbeat); clearInterval(rate); tcp.destroy(); });
    const rate = setInterval(() => { bytesThisSecond = packetsThisSecond = 0; }, 1000);
    const heartbeat = setInterval(() => { if (!alive) { ws.terminate(); tcp.destroy(); return; } alive = false; ws.ping(); }, 30000);
    rate.unref(); heartbeat.unref();
  });
  return {
    server, wss,
    async close() {
      for (const ws of wss.clients) ws.terminate();
      for (const socket of sockets) socket.destroy();
      await new Promise(resolve => wss.close(resolve));
      if (server.listening) await new Promise(resolve => server.close(resolve));
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const gateway = createGateway();
  const host = process.env.HOST ?? '127.0.0.1', port = Number(process.env.PORT ?? 8787);
  gateway.server.listen(port, host, () => console.log(`NRO gateway: ws://${host}:${port}/game`));
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void gateway.close().then(() => process.exit(0)));
}
