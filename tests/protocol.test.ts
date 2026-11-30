import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Wire, Reader, Writer } from '../src/protocol.ts';

test('Java modified UTF roundtrips Vietnamese, NUL and emoji', () => {
  const text = 'Ngọc Rồng\0★🐉';
  assert.equal(new Reader(new Writer().utf(text).bytes()).utf(), text);
});
test('reader rejects incomplete fields instead of reading another frame', () => {
  assert.throws(() => new Reader(new Uint8Array([1])).i16(), RangeError);
  assert.throws(() => new Reader(new Uint8Array([0, 5, 65])).utf(), RangeError);
});
test('fragmented packets keep XOR offsets unchanged until complete', () => {
  const sender = new Wire(), receiver = new Wire();
  const key = new Uint8Array([4, 3, 6, 12, 24]); sender.acceptKey(key); receiver.acceptKey(key);
  const message = sender.encode(-29, new Writer().utf('testuser').utf('testpass').bytes());
  for (let i = 0; i < message.length - 1; i++) { receiver.append(message.slice(i, i + 1)); assert.equal(receiver.next(), null); assert.equal(receiver.readIndex, 0); }
  receiver.append(message.slice(-1)); const packet = receiver.next()!;
  assert.equal(packet.command, -29); const reader = new Reader(packet.payload); assert.equal(reader.utf(), 'testuser'); assert.equal(reader.utf(), 'testpass');
  assert.equal(receiver.readIndex, sender.writeIndex); assert.equal(receiver.next(), null);
});
test('handshake and first encrypted frame can share the same TCP chunk', () => {
  const sender = new Wire(), receiver = new Wire();
  const key = new Uint8Array([3, 7, 11, 22]);
  const hello = sender.encode(-27, key); sender.acceptKey(key);
  const encrypted = sender.encode(6, new Uint8Array([1, 2, 3]));
  receiver.append(Uint8Array.from([...hello, ...encrypted]));
  const handshake = receiver.next()!; receiver.acceptKey(handshake.payload);
  assert.deepEqual(receiver.next(), { command: 6, payload: new Uint8Array([1, 2, 3]) });
});
test('large packets use signed-offset little-endian 24-bit lengths', () => {
  const receiver = new Wire(); receiver.acceptKey(new Uint8Array([1, 0]));
  const payload = Uint8Array.from({ length: 70000 }, (_, i) => i & 255), size = payload.length;
  receiver.append(Uint8Array.from([(-67) & 255, ((size & 255) - 128) & 255, (((size >> 8) & 255) - 128) & 255, ((size >> 16) - 128) & 255, ...payload]));
  assert.deepEqual(receiver.next()?.payload, payload);
});
test('oversized legacy item frame recovers bytes without eating next command', () => {
  const receiver = new Wire(); receiver.acceptKey(new Uint8Array([1, 0]));
  const item = new Writer().u8(8).u8(2).u8(2).i16(0).i16(1).u8(5).u8(0).utf('Test costume').utf('Description').bytes();
  const payload = Uint8Array.from([...item, ...new Uint8Array(10)]);
  const packet = Uint8Array.from([228, 0, 7, ...payload, 6, 0, 1, 99]);
  receiver.append(packet.slice(0, 15)); assert.equal(receiver.next(), null); assert.equal(receiver.readIndex, 0);
  receiver.append(packet.slice(15)); assert.deepEqual(receiver.next()?.payload, payload);
  assert.equal(receiver.next()?.command, 6);
});
test('oversized incoming buffers and outgoing commands are bounded', () => {
  assert.throws(() => new Wire().append(new Uint8Array(12 * 1024 * 1024 + 5)));
  assert.throws(() => new Wire().encode(128));
});
