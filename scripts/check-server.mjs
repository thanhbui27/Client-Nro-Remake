import { WebSocket } from 'ws';
import { Wire } from '../src/protocol.ts';

const endpoint = new URL(process.env.GATEWAY_URL ?? 'ws://127.0.0.1:8787/game');
const origin = ['localhost', '127.0.0.1'].includes(endpoint.hostname)
  ? 'http://127.0.0.1:5173' : `${endpoint.protocol === 'wss:' ? 'https:' : 'http:'}//${endpoint.host}`;
const socket = new WebSocket(endpoint, { origin });
const wire = new Wire();
const timeout = setTimeout(() => { console.error('Handshake timed out'); socket.terminate(); process.exitCode = 1; }, 10000);
socket.on('open', () => socket.send(wire.encode(-27)));
socket.on('message', bytes => {
  wire.append(new Uint8Array(bytes));
  const packet = wire.next();
  if (!packet) return;
  if (packet.command !== -27) { console.error('Unexpected handshake command'); process.exitCode = 1; }
  else { wire.acceptKey(packet.payload); console.log('PASS: browser WebSocket -> gateway -> game TCP -> session key. No login or account changes.'); }
  clearTimeout(timeout); socket.close();
});
socket.on('error', error => { clearTimeout(timeout); console.error(error.message); process.exitCode = 1; });
