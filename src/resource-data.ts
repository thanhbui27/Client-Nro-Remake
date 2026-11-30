import { Reader } from './protocol.ts';
import type { Catalog } from './model.ts';

export type SkillFrame = { pose: number; effects: number[][]; arrow: number[] };
export type MonsterData = { sprites: { id: number; x: number; y: number; w: number; h: number }[]; frames: { sprite_id: number; dx: number; dy: number }[][]; sequence: number[] };
export type ServerData = Pick<Catalog, 'parts' | 'items' | 'skills' | 'npcs' | 'mobs' | 'options' | 'maps'> & {
  imageMap: number[][]; skillPaint: Record<number, SkillFrame[]>; skillPaintAir: Record<number, SkillFrame[]>; arrows: Record<number, number[]>; effects: Record<number, number[][]>; versions: Record<string, number>;
};
export const emptyServerData = (): ServerData => ({ parts: {}, items: {}, skills: {}, npcs: {}, mobs: {}, options: {}, maps: {}, imageMap: [], skillPaint: {}, skillPaintAir: {}, arrows: {}, effects: {}, versions: {} });
const array = <T>(count: number, read: () => T) => Array.from({ length: count }, read);

// Formats follow Controller.createData/createMap/createSkill/loadItemNew and GameScr.readPart/readSkill.
export function parseData(data: Uint8Array, out: ServerData) {
  const r = new Reader(data); out.versions.data = r.u8();
  const fields: Record<string, Uint8Array> = {};
  for (const key of ['dart', 'arrow', 'effect', 'image', 'part', 'skill']) fields[key] = r.raw(r.i32());
  const p = new Reader(fields.part);
  out.parts = {};
  for (let id = 0, count = p.u16(); id < count; id++) {
    const type = p.u8(), length = [3, 17, 14, 2][type];
    if (!length) throw new Error(`Loại part ${type} chưa hỗ trợ`);
    out.parts[id] = { type, frames: array(length, () => [p.i16(), p.i8(), p.i8()]) };
  }
  const images = new Reader(fields.image);
  out.imageMap = array(images.u16(), () => [images.u8(), images.u16(), images.u16(), images.u16(), images.u16()]);
  const effects = new Reader(fields.effect);
  for (let i = 0, count = effects.u16(); i < count; i++) { const id = effects.u16(); out.effects[id] = array(effects.u8(), () => [effects.u16(), effects.i8(), effects.i8()]); }
  const skills = new Reader(fields.skill);
  const arrows = new Reader(fields.arrow);
  for (let i=0, count=arrows.u16(); i<count; i++) out.arrows[arrows.u16()] = [arrows.u16(), arrows.u16(), arrows.u16()];
  const readFrames = () => array(skills.u8(), () => ({ pose: skills.u8(), effects: array(3, () => [skills.i16(), skills.i16(), skills.i16()]), arrow: [skills.i16(), skills.i16(), skills.i16()] }));
  for (let i = 0, count = skills.u16(); i < count; i++) { const rawId = skills.u16(), id = rawId === 1111 ? count - 1 : rawId; skills.i16(); skills.u8(); out.skillPaint[id] = readFrames(); out.skillPaintAir[id] = readFrames(); }
  if (r.remaining || p.remaining || images.remaining || effects.remaining || skills.remaining) throw new Error('Dữ liệu game có định dạng khác client');
}

export function parseMap(data: Uint8Array, out: ServerData) {
  const r = new Reader(data); out.versions.map = r.u8();
  for (let id = 0, count = r.u8(); id < count; id++) out.maps[id] = { name: r.utf(), tile: 0, bg: 0, planet: 0 };
  for (let id = 0, count = r.u8(); id < count; id++) {
    const name = r.utf(), head = r.i16(), body = r.i16(), leg = r.i16();
    for (let m = 0, menus = r.u8(); m < menus; m++) array(r.u8(), () => r.utf());
    out.npcs[id] = { name, head, body, leg };
  }
  for (let id = 0, count = r.u8(); id < count; id++) { r.u8(); const name = r.utf(), hp = r.i32(); r.raw(3); out.mobs[id] = { name, hp }; }
  if (r.remaining) throw new Error('Dữ liệu bản đồ chưa đọc hết');
}

export function parseSkills(data: Uint8Array, out: ServerData) {
  const r = new Reader(data); out.versions.skill = r.u8(); array(r.u8(), () => r.utf());
  for (let gender = 0, classes = r.u8(); gender < classes; gender++) {
    r.utf();
    for (let t = 0, count = r.u8(); t < count; t++) {
      const template_id = r.u8(), name = r.utf(); r.u8(); const manaType=r.u8(), type=r.u8(), icon = r.u16(); r.utf(); r.utf();
      for (let s = 0, count = r.u8(); s < count; s++) {
        const id = r.u16(), point = r.u8(); r.i64(); const mana_use = r.u16(), cool_down = r.i32(), dx=r.u16(), dy=r.u16(), maxFight=r.u8(), damage = r.u16(); r.u16(); r.utf();
        out.skills[id] = { name, template_id, cool_down, mana_use, damage, point, gender, icon, manaType, type, dx, dy, maxFight };
      }
    }
  }
  if (r.remaining) throw new Error('Dữ liệu kỹ năng chưa đọc hết');
}

export function parseItems(data: Uint8Array, out: ServerData) {
  const r = new Reader(data); out.versions.item = r.u8(); const kind = r.u8();
  if (kind === 0) { for (let id = 0, count = r.u16(); id < count; id++) { out.options[id] = r.utf(); r.u8(); } }
  else if (kind === 1 || kind === 2) {
    const first = kind === 2 ? r.u16() : 0, last = r.u16();
    for (let id = first; id < last; id++) { const type = r.u8(); r.u8(); const name = r.utf(), description = r.utf(); r.u8(); r.i32(); const icon = r.u16(), part = r.i16(); r.u8(); out.items[id] = { id, type, name, description, icon, part }; }
  } else if (kind !== 100) throw new Error(`Loại dữ liệu vật phẩm ${kind} chưa hỗ trợ`);
  if (kind !== 100 && r.remaining) throw new Error('Dữ liệu vật phẩm chưa đọc hết');
  return kind;
}

export function parseMonster(bytes: Uint8Array, kind: number): MonsterData {
  const r = new Reader(bytes);
  const sprites = array(r.u8(), () => ({ id: r.u8(), x: kind > 1 ? r.u16() : r.u8(), y: kind > 1 ? r.u16() : r.u8(), w: r.u8(), h: r.u8() }));
  const frames = array(r.u16(), () => array(r.u8(), () => { const dx = r.i16(), dy = r.i16(), sprite_id = r.u8(); return { dx, dy, sprite_id }; }));
  const sequence = array(r.u16(), () => r.i16());
  return { sprites, frames, sequence };
}

export function resourcePath(path: string) {
  const clean = path.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.split('/').some(p => !p || p === '.' || p === '..') || clean.length > 200) throw new Error('Đường dẫn tài nguyên không hợp lệ');
  const name = clean.replace(/^x2\//, '').replace(/\.png$/i, '');
  const tile = /^t\/(\d+)\$(\d+)$/.exec(name);
  return tile ? `t/${tile[1]}/t_${tile[2].padStart(2, '0')}.png` : `${name}.png`;
}
