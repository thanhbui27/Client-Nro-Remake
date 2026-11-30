// Ported from Session_ME.cs and bot-manager/protocol.py. Browser owns all game state.
export class Reader {
  data: Uint8Array; pos = 0; view: DataView;
  constructor(data: Uint8Array) { this.data = data; this.view = new DataView(data.buffer, data.byteOffset, data.byteLength); }
  get remaining() { return this.data.length - this.pos; }
  raw(size: number) { if (size < 0 || size > this.remaining) throw new RangeError('Gói tin bị thiếu dữ liệu'); const value = this.data.subarray(this.pos, this.pos + size); this.pos += size; return value; }
  u8() { return this.raw(1)[0]; }
  i8() { const v = this.u8(); return v > 127 ? v - 256 : v; }
  u16() { const p = this.pos; this.raw(2); return this.view.getUint16(p); }
  i16() { const p = this.pos; this.raw(2); return this.view.getInt16(p); }
  i32() { const p = this.pos; this.raw(4); return this.view.getInt32(p); }
  i64() { const p = this.pos; this.raw(8); return Number(this.view.getBigInt64(p)); }
  utf() {
    const bytes = this.raw(this.u16()), units: number[] = [];
    for (let i = 0; i < bytes.length;) {
      const a = bytes[i++];
      if (a < 128) units.push(a);
      else if ((a & 224) === 192 && i < bytes.length) units.push((a & 31) << 6 | bytes[i++] & 63);
      else if ((a & 240) === 224 && i + 1 < bytes.length) units.push((a & 15) << 12 | (bytes[i++] & 63) << 6 | bytes[i++] & 63);
      else throw new Error('Chuỗi UTF không hợp lệ');
    }
    return units.map(v => String.fromCharCode(v)).join('');
  }
}

export class Writer {
  values: number[] = [];
  u8(v: number) { this.values.push(v & 255); return this; }
  i16(v: number) { return this.u8(v >> 8).u8(v); }
  i32(v: number) { return this.u8(v >> 24).u8(v >> 16).u8(v >> 8).u8(v); }
  utf(s: string) {
    const bytes: number[] = [];
    for (let i = 0; i < s.length; i++) {
      const u = s.charCodeAt(i);
      if (u > 0 && u < 128) bytes.push(u);
      else if (u < 2048) bytes.push(192 | u >> 6, 128 | u & 63);
      else bytes.push(224 | u >> 12, 128 | u >> 6 & 63, 128 | u & 63);
    }
    if (bytes.length > 65535) throw new Error('Chuỗi quá dài');
    this.i16(bytes.length); this.values.push(...bytes); return this;
  }
  bytes() { return Uint8Array.from(this.values); }
}

export type Packet = { command: number; payload: Uint8Array };
const BIG = new Set([-32, -66, 11, -67, -74, -87, 66]);
const LIMIT = 12 * 1024 * 1024;
export class Wire {
  buffer = new Uint8Array(0); key: Uint8Array | null = null; readIndex = 0; writeIndex = 0;
  acceptKey(payload: Uint8Array) {
    const r = new Reader(payload), size = r.u8();
    if (size < 1 || size > 128) throw new Error('Khóa phiên không hợp lệ');
    this.key = r.raw(size).slice();
    for (let i = 1; i < size; i++) this.key[i] ^= this.key[i - 1];
    this.readIndex = this.writeIndex = 0;
  }
  encode(command: number, payload = new Uint8Array(0)) {
    if (command < -128 || command > 127 || payload.length > 65535) throw new Error('Gói gửi không hợp lệ');
    const bytes = new Uint8Array(payload.length + 3);
    bytes.set([command & 255, payload.length >> 8, payload.length & 255]); bytes.set(payload, 3);
    if (this.key) for (let i = 0; i < bytes.length; i++) { bytes[i] ^= this.key[this.writeIndex]; this.writeIndex = (this.writeIndex + 1) % this.key.length; }
    return bytes;
  }
  append(chunk: Uint8Array) {
    if (this.buffer.length + chunk.length > LIMIT + 4) throw new Error('Bộ đệm mạng vượt giới hạn');
    const next = new Uint8Array(this.buffer.length + chunk.length); next.set(this.buffer); next.set(chunk, this.buffer.length); this.buffer = next;
  }
  next(): Packet | null {
    if (this.buffer.length < 3) return null;
    let cursor = 0, keyIndex = this.readIndex;
    const read = () => {
      if (cursor >= this.buffer.length) throw new RangeError('incomplete');
      let value = this.buffer[cursor++];
      if (this.key) { value ^= this.key[keyIndex]; keyIndex = (keyIndex + 1) % this.key.length; }
      return value;
    };
    const rawCommand = read(), command = rawCommand > 127 ? rawCommand - 256 : rawCommand;
    const large = this.key && BIG.has(command);
    if (large && this.buffer.length < 4) return null;
    const size = large ? ((read() + 128) & 255) + (((read() + 128) & 255) << 8) + (((read() + 128) & 255) << 16) : read() * 256 + read();
    if (size > LIMIT) throw new Error('Gói nhận vượt giới hạn');
    if (this.buffer.length - cursor < size) return null;
    let payload = Uint8Array.from({ length: size }, read);
    // Legacy servers wrap item-template lengths at 65536. Recover the rest before advancing XOR state.
    if (this.key && command === -28 && payload.length >= 7 && payload[0] === 8 && payload[2] === 2) {
      const data = Array.from(payload); let pos = 7;
      const first = data[3] * 256 + data[4], last = data[5] * 256 + data[6];
      if (last < first || last > 30000) throw new Error('Dải vật phẩm không hợp lệ');
      const skip = (count: number) => { if (pos + count > 2 * 1024 * 1024) throw new Error('Gói vật phẩm quá lớn'); while (data.length < pos + count) data.push(read()); pos += count; };
      try { for (let i = first; i < last; i++) { skip(2); skip(2); skip(data[pos - 2] * 256 + data[pos - 1]); skip(2); skip(data[pos - 2] * 256 + data[pos - 1]); skip(10); } }
      catch (error) { if (error instanceof RangeError) return null; throw error; }
      payload = Uint8Array.from(data);
    }
    this.readIndex = keyIndex; this.buffer = this.buffer.slice(cursor);
    return { command, payload };
  }
}
