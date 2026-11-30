import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GameSession } from '../src/session.ts';
import { World, type Catalog } from '../src/model.ts';
import { Writer } from '../src/protocol.ts';

const catalog = JSON.parse(readFileSync(new URL('../public/game/catalog.json', import.meta.url), 'utf8')) as Catalog;
const long = (value: bigint) => { const bytes = Buffer.alloc(8); bytes.writeBigInt64BE(value); return [...bytes]; };

test('login/player/map/stats packets create a usable world and acknowledge loading', () => {
  const world = new World(), session = new GameSession(world, catalog), sent: { command: number; data: Uint8Array }[] = [];
  session.send = (command, data = new Writer()) => { sent.push({ command, data: data.bytes() }); };
  const savedWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true });
  try {
    session.credentials = { username: 'testuser', password: 'testpass' };
    session.packet(-27, new Uint8Array([1, 0]));
    assert.deepEqual(sent.map(p => p.command), [-29, -29]);
    assert.deepEqual([...sent[0].data.slice(0, 4)], [2, 4, 2, 0]);
    session.packet(-28, new Uint8Array([4])); session.packet(-28, new Uint8Array([4]));
    assert.equal(sent.filter(p => p.command === -38).length, 1);
    const player = new Writer().u8(0).i32(123).u8(0).u8(0).i16(64).utf('TestHero').u8(0).u8(0);
    player.values.push(...long(10000n)); player.values.push(0, 0, 0, 0, 0); player.u8(1).i16(0); player.values.push(...long(1200n)); player.i32(10).i32(0).u8(0).u8(2).i16(-1).i16(-1).u8(0);
    session.packet(-30, player.bytes());
    assert.equal(world.player.name, 'TestHero'); assert.equal(world.player.power, 10000); assert.equal(world.bag.length, 2); assert.equal(session.credentials, null);
    assert.equal(world.player.body, 57); assert.equal(world.player.leg, 58);
    const map = new Writer().u8(0).u8(0).u8(1).u8(0).u8(0).utf('Làng Aru').u8(0).i16(100).i16(432).u8(0).u8(0).u8(0).u8(1).u8(0).i16(228).i16(432).u8(7).i16(0).u8(0);
    session.packet(-24, map.bytes()); assert.equal(world.ready, true); assert.equal(world.npcs.get(7)?.name, 'Bunma'); assert.equal(world.player.x, 100);
    assert.deepEqual(sent.slice(-2).map(p => p.command), [-39, -28]);
    session.packet(-30, new Writer().u8(5).i32(80).bytes()); assert.equal(world.player.hp, 80);
    session.packet(-30, new Writer().u8(6).i32(30).bytes()); assert.equal(world.player.mp, 30);
  } finally { if (savedWindow) Object.defineProperty(globalThis, 'window', savedWindow); else Reflect.deleteProperty(globalThis, 'window'); }
});
test('unequipped characters use native body/leg parts for all three races and all poses', () => {
  for (const [gender, body, leg] of [[0, 57, 58], [1, 59, 60], [2, 57, 58]]) {
    const world = new World(), session = new GameSession(world, catalog);
    world.player.gender = gender;
    session.packet(-37, new Writer().u8(0).i16(64).u8(2).i16(-1).i16(-1).bytes());
    assert.equal(world.player.body, body); assert.equal(world.player.leg, leg);
    assert.equal(catalog.parts[body].type, 1); assert.equal(catalog.parts[leg].type, 2);
    for (const pose of catalog.poses) {
      assert.ok(catalog.parts[leg].frames[pose[1][0]], 'leg frame exists');
      assert.ok(catalog.parts[body].frames[pose[2][0]], 'body frame exists');
    }
  }
});
test('equipment appearance updates use item parts and restore native parts after removal', () => {
  const world = new World(), session = new GameSession(world, catalog);
  const shirt = catalog.items[0], trousers = Object.values(catalog.items).find(item => item.type === 1 && item.part >= 0)!;
  const packet = new Writer().u8(0).i16(64).u8(2);
  for (const id of [shirt.id, trousers.id]) packet.i16(id).i32(1).utf('').utf('').u8(0);
  session.packet(-37, packet.bytes());
  assert.equal(world.player.body, shirt.part); assert.equal(world.player.leg, trousers.part);
  session.packet(-37, new Writer().u8(0).i16(64).u8(2).i16(-1).i16(-1).bytes());
  assert.equal(world.player.body, 57); assert.equal(world.player.leg, 58);
});
test('inventory preserves repeated templates as separate slots', () => {
  const session = new GameSession(new World(), catalog);
  const writer = new Writer().u8(0).u8(3);
  for (let i = 0; i < 2; i++) writer.i16(13).i32(i + 1).utf('Bean').utf('Info').u8(1).i16(6).i16(i + 10);
  writer.i16(-1); session.packet(-36, writer.bytes());
  assert.equal(session.world.bag.length, 3); assert.equal(session.world.bag[0]?.options[0].param, 10); assert.equal(session.world.bag[1]?.options[0].param, 11); assert.equal(session.world.bag[2], null);
});
test('buy and map-change commands match the existing Service.cs contract', () => {
  const session = new GameSession(new World(), catalog), sent: { command: number; data: number[] }[] = [];
  session.send = (command, data = new Writer()) => { sent.push({ command, data: [...data.bytes()] }); };
  session.buyItem(13, 0); session.changeMap(true); session.changeMap(false);
  assert.deepEqual(sent, [{ command: 6, data: [0, 0, 13] }, { command: -33, data: [] }, { command: -23, data: [] }]);
});
test('other-player packet preserves the nClass byte before gender', () => {
  const session = new GameSession(new World(), catalog);
  const data = new Writer().i32(789).i32(-1).u8(1).u8(0).u8(0).u8(1).u8(2).i16(6).utf('OtherHero').i32(50).i32(100).i16(7).i16(6).u8(0).u8(0).i16(300).i16(432);
  session.packet(-5, data.bytes()); const player = session.world.players.get(789)!;
  assert.equal(player.name, 'OtherHero'); assert.equal(player.gender, 2); assert.equal(player.x, 300); assert.equal(player.head, 6);
});
test('resource-only handshake sends no credentials until the explicit login step', () => {
  const session = new GameSession(new World(), catalog), sent: { command: number; data: number[] }[] = [];
  session.send = (command, data = new Writer()) => { sent.push({ command, data: [...data.bytes()] }); };
  session.packet(-27, new Uint8Array([1, 0]));
  assert.equal(session.phase, 'resources'); assert.equal(sent.length, 1); assert.equal(sent[0].data[0], 2);
  session.connected = true; session.login('testuser', 'testpass');
  assert.equal(sent.length, 2); assert.equal(sent[1].command, -29); assert.equal(sent[1].data[0], 0);
});
test('costume packets support native type 0 and preserve unchanged -1 part IDs', () => {
  const world = new World(), session = new GameSession(world, catalog); world.player.id = 123;
  session.packet(-90, new Writer().u8(0).i32(123).i16(100).i16(101).i16(102).u8(0).bytes());
  assert.deepEqual([world.player.head, world.player.body, world.player.leg], [100, 101, 102]);
  session.packet(-90, new Writer().u8(1).i32(123).i16(-1).i16(104).i16(-1).u8(0).bytes());
  assert.deepEqual([world.player.head, world.player.body, world.player.leg], [100, 104, 102]);
});
