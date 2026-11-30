import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { emptyServerData, parseData, parseItems, parseMap, parseSkills, resourcePath } from '../src/resource-data.ts';

// Public update packets captured without credentials from the selected server.
const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`./fixtures/server-data/${name}.bin`, import.meta.url)));
test('live update packets supply custom parts, NPCs, skills and items absent from the bundled seed', () => {
  const data = emptyServerData();
  parseData(fixture('data'), data); parseMap(fixture('map').subarray(1), data); parseSkills(fixture('skills').subarray(1), data);
  for (const name of ['items0', 'items1', 'items2']) parseItems(fixture(name).subarray(1), data);
  assert.deepEqual(data.versions, { data: 41, map: 6, skill: 5, item: 39 });
  assert.equal(Object.keys(data.parts).length, 2687); assert.equal(Object.keys(data.items).length, 3114);
  assert.equal(Object.keys(data.skills).length, 186); assert.equal(Object.keys(data.npcs).length, 81);
  assert.match(data.items[1790].name, /Đặng Văn Chiến/);
  assert.ok(data.parts[2686].frames.length); assert.ok(data.skillPaint[0]?.length);
});
test('truncated or unsupported update data is rejected before it can authorize login', () => {
  assert.throws(() => parseData(fixture('data').subarray(0, 100), emptyServerData()));
  assert.throws(() => parseItems(fixture('items2').subarray(1, 100), emptyServerData()));
});
test('download paths match native tiles and reject traversal', () => {
  assert.equal(resourcePath('/img/Big0'), 'img/Big0.png');
  assert.equal(resourcePath('/x2/t/1$9'), 't/1/t_09.png');
  assert.equal(resourcePath('/bg/b00.png'), 'bg/b00.png');
  assert.throws(() => resourcePath('/../config')); assert.throws(() => resourcePath('/x2//bad'));
});
