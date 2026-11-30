// Disposable in-memory server for browser QA. Never connects to the real game or database.
import net from 'node:net';
import { Writer } from '../src/protocol.ts';
import { createGateway } from '../gateway/server.mjs';

const sockets = new Set();
const tcp = net.createServer(socket => {
  sockets.add(socket); socket.on('close', () => sockets.delete(socket));
  let buffer = Buffer.alloc(0);
  const send = (command, payload = new Writer()) => { const data = payload.bytes(); socket.write(Buffer.from([command & 255, data.length >> 8, data.length & 255, ...data])); };
  const i64 = (writer, value) => { const bytes = Buffer.alloc(8); bytes.writeBigInt64BE(BigInt(value)); writer.values.push(...bytes); return writer; };
  const player = () => {
    const writer = new Writer().u8(0).i32(12345).u8(0).u8(0).i16(64).utf('WebTest').u8(0).u8(0);
    i64(writer, 10000); writer.values.push(0, 0, 0, 0, 0); writer.u8(2).i16(0).i16(7); i64(writer, 1000); writer.i32(10).i32(0).u8(0).u8(20);
    for (let slot = 0; slot < 20; slot++) { if (slot) writer.i16(-1); else writer.i16(13).i32(5).utf('Đậu thần').utf('Dữ liệu kiểm thử').u8(0); }
    return writer.u8(0);
  };
  const map = () => {
    const writer = new Writer().u8(0).u8(0).u8(1).u8(0).u8(0).utf('Làng Aru').u8(0).i16(170).i16(432);
    writer.u8(1).i16(1224).i16(408).i16(1248).i16(432).u8(0).u8(0).utf('Đồi hoa cúc');
    writer.u8(1); writer.values.push(0, 0, 0, 0, 0); writer.u8(0).u8(0).i32(100).u8(1).i32(100).i16(430).i16(432).u8(5).u8(0).u8(0);
    return writer.u8(0).u8(1).u8(0).i16(228).i16(432).u8(7).i16(0).u8(0);
  };
  socket.on('data', chunk => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 3) {
      const size = buffer.readUInt16BE(1); if (buffer.length < size + 3) break;
      const command = buffer.readInt8(0), data = buffer.subarray(3, 3 + size); buffer = buffer.subarray(3 + size);
      if (command === -27) send(-27, new Writer().u8(1).u8(0));
      if (command === -29 && data[0] === 0) send(-28, new Writer().u8(4));
      if (command === -38) { send(-30, player()); const stats = new Writer(); for (const value of [500, 200, 25, 500, 200, 500, 200]) stats.i32(value); stats.i32(0).i32(25).i32(0).u8(0); i64(stats, 0); send(-42, stats); send(-24, map()); }
      if (command === 33) send(32, new Writer().i16(7).utf('Kết nối web đã hoạt động. Đây là NPC của server kiểm thử.').u8(1).utf('Đóng'));
      if (command === 54) send(-9, new Writer().u8(0).i32(75));
    }
  });
});
const gateway = createGateway({ gameHost: '127.0.0.1', gamePort: 14446, origins: ['http://127.0.0.1:5173'] });
tcp.listen(14446, '127.0.0.1'); gateway.server.listen(8788, '127.0.0.1', () => console.log('QA gateway ws://127.0.0.1:8788/game; disposable credentials webtest / testpass'));
async function close() { for (const socket of sockets) socket.destroy(); await gateway.close(); tcp.close(); }
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void close().then(() => process.exit(0)));
