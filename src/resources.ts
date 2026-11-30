import { Reader, Writer } from './protocol.ts';
import { emptyServerData, parseData, parseItems, parseMap, parseMonster, parseSkills, resourcePath, type MonsterData, type ServerData } from './resource-data.ts';
import type { Catalog, TileMap } from './model.ts';
import type { GameSession } from './session.ts';

const blob = (bytes: Uint8Array) => new Blob([Uint8Array.from(bytes).buffer], { type: 'image/png' });
class ResourceStore {
  database: Promise<IDBDatabase>;
  namespace = '';
  constructor() {
    this.database = new Promise((resolve, reject) => {
      const request = indexedDB.open('nro-server-resources', 1);
      request.onupgradeneeded = () => { request.result.createObjectStore('files'); request.result.createObjectStore('meta'); };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error('Không mở được bộ nhớ tải game. Kiểm tra dung lượng trình duyệt.'));
    });
  }
  async get<T>(key: string, store = 'files'): Promise<T | undefined> {
    const db = await this.database;
    return new Promise((resolve, reject) => { const request = db.transaction(store).objectStore(store).get(store === 'files' ? this.namespace + key : key); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
  }
  async put(key: string, value: unknown, store = 'files') {
    const db = await this.database;
    return new Promise<void>((resolve, reject) => { const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).put(value, store === 'files' ? this.namespace + key : key); tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(new Error('Không lưu được tài nguyên game. Kiểm tra dung lượng trình duyệt.')); });
  }
}

export class ServerResources {
  session: GameSession; catalog: Catalog; store = new ResourceStore(); data: ServerData = emptyServerData();
  server = ''; version = 0; paths = new Set<string>(); expected = 0; received = 0; bytes = 0; complete = false;
  private requested = false; private resourcesDone = false; private metadata = new Set<string>();
  private finishing = false; private monsters = new Map<number, Promise<MonsterData>>(); private mapQueue: Promise<unknown> = Promise.resolve();
  private imageVersions: Uint8Array | null = null;
  private writes: Promise<void>[] = []; private pending = new Map<string, { resolve: (value: any) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private resolve: (() => void) | null = null; private reject: ((error: Error) => void) | null = null; private timer = 0;
  private progress: (text: string, percent: number) => void = () => {};
  private urls = new Map<string, Promise<string | null>>();
  constructor(session: GameSession, catalog: Catalog) {
    this.session = session; this.catalog = catalog;
    session.addEventListener('packet', event => { const { command, data } = (event as CustomEvent<{ command: number; data: Uint8Array }>).detail; void this.packet(command, data).catch(error => this.fail(error)); });
    session.addEventListener('disconnected', () => { const error = new Error('Kết nối tải dữ liệu đã đóng. Bấm tải lại để tiếp tục.'); this.fail(error); for (const job of this.pending.values()) { clearTimeout(job.timer); job.reject(error); } this.pending.clear(); });
  }
  async prepare(url: string, server: string, progress: (text: string, percent: number) => void) {
    await this.store.database;
    this.complete = this.requested = this.resourcesDone = this.finishing = false; this.server = server; this.progress = progress;
    this.data = emptyServerData(); this.metadata.clear(); this.paths.clear(); this.monsters.clear(); this.urls.forEach(url => { void url.then(value => { if (value) URL.revokeObjectURL(value); }); }); this.urls.clear(); this.writes = []; this.received = this.bytes = 0;
    this.imageVersions = null;
    const ready = new Promise<void>((resolve, reject) => { this.resolve = resolve; this.reject = reject; });
    this.progress('Đang kết nối máy chủ…', 0);
    this.timer = window.setTimeout(() => this.fail(new Error('Tải dữ liệu quá lâu. Kiểm tra mạng rồi thử lại.')), 150000);
    this.session.connect(url);
    return ready;
  }
  private fail(error: Error) { if (this.reject) { this.reject(error); this.reject = this.resolve = null; clearTimeout(this.timer); } }
  private async finish() {
    if (!this.resolve || this.finishing || !this.resourcesDone || !['data', 'map', 'skill', 'item0', 'item1', 'item2'].every(key => this.metadata.has(key))) return;
    const resolve = this.resolve; this.finishing = true;
    try {
      await Promise.all(this.writes);
      await this.store.put(`${this.server}|x2`, { version: this.version, paths: [...this.paths] }, 'meta');
      Object.assign(this.catalog, this.data); this.session.resourceVersions = { ...this.data.versions }; this.complete = true; clearTimeout(this.timer);
      this.progress(`Đã tải ${this.paths.size} tài nguyên · ${Object.keys(this.data.parts).length} part · ${Object.keys(this.data.items).length} vật phẩm`, 100);
      this.session.send(-74, new Writer().u8(3)); this.resolve = this.reject = null; resolve();
    } catch (error) { this.complete = false; this.fail(error as Error); }
  }
  private settle(key: string, value: unknown) { const job = this.pending.get(key); if (job) { clearTimeout(job.timer); this.pending.delete(key); job.resolve(value); } }
  private request<T>(key: string, command: number, payload: Writer): Promise<T> {
    return new Promise((resolve, reject) => {
      if (!this.session.connected) { reject(new Error('Cần kết nối lại máy chủ để tải tài nguyên.')); return; }
      const timer = setTimeout(() => { this.pending.delete(key); reject(new Error(`Máy chủ chưa trả tài nguyên ${key}`)); }, 15000);
      this.pending.set(key, { resolve, reject, timer }); this.session.send(command, payload);
    });
  }
  private async packet(command: number, bytes: Uint8Array) {
    const r = new Reader(bytes);
    if (command === -74 && this.resolve) {
      const action = r.u8();
      if (action === 0 && !this.requested) {
        this.requested = true; this.version = r.i32(); this.store.namespace = `${this.server}|x2|${this.version}|`;
        const saved = await this.store.get<{ version: number; paths: string[] }>(`${this.server}|x2`, 'meta');
        if (saved?.version === this.version && saved.paths.length) { this.paths = new Set(saved.paths); this.resourcesDone = true; this.progress('Đang kiểm tra/cập nhật dữ liệu game…', 85); }
        this.session.send(-87);
        for (const sub of [6, 7, 8]) this.session.send(-28, new Writer().u8(sub));
        if (!this.resourcesDone) this.session.send(-74, new Writer().u8(1));
      } else if (action === 1) { this.expected = r.u16(); this.session.send(-74, new Writer().u8(2)); }
      else if (action === 2) {
        const path = resourcePath(r.utf()), length = r.i32(), bytes = r.raw(length);
        this.bytes += length; if (length > 8 * 1024 * 1024 || this.bytes > 100 * 1024 * 1024) throw new Error('Bộ tài nguyên máy chủ vượt giới hạn x2.');
        this.paths.add(path); this.writes.push(this.store.put(path, blob(bytes))); this.received++;
        if (this.received % 20 === 0 || this.received === this.expected) this.progress(`Đang tải tài nguyên ${this.received}/${this.expected} · ${(this.bytes / 1048576).toFixed(1)} MB`, Math.min(95, this.received / Math.max(1, this.expected) * 95));
      } else if (action === 3) {
        const finalVersion = r.i32();
        if (finalVersion !== this.version || this.received !== this.expected) throw new Error(`Tài nguyên tải chưa đủ (${this.received}/${this.expected}). Bấm tải lại.`);
        this.resourcesDone = true;
      }
    } else if (command === -87 && this.resolve) { parseData(bytes, this.data); this.metadata.add('data'); this.writes.push(this.store.put('@data', bytes)); }
    else if (command === -28 && this.resolve) {
      const sub = r.u8(), payload = bytes.subarray(1);
      if (sub === 6) { parseMap(payload, this.data); this.metadata.add('map'); }
      if (sub === 7) { parseSkills(payload, this.data); this.metadata.add('skill'); }
      if (sub === 8) this.metadata.add(`item${parseItems(payload, this.data)}`);
      if ([6, 7, 8].includes(sub)) this.writes.push(this.store.put(`@template/${sub}/${sub === 8 ? payload[1] : 0}`, payload));
    } else if (command === -77 || command === -111) {
      const count = r.u16(); if (count === r.remaining) this.imageVersions = r.raw(count).slice();
    } else if (command === -67) {
      const id = r.i32(), image = blob(r.raw(r.i32())); await this.store.put(`icons/${id}.png`, image); this.settle(`icon/${id}`, image);
    } else if (command === -32) {
      const id=r.u16(),image=blob(r.raw(r.i32()));await this.store.put(`mapBackGround/${id}.png`,image);this.settle(`background/${id}`,image);
    } else if (command === 11) {
      const id = r.u8(), kind = r.u8(), monster = parseMonster(r.raw(r.i32()), kind), image = blob(r.raw(r.i32()));
      await Promise.all([this.store.put(`mobs/${id}.png`, image), this.store.put(`mobs/${id}.json`, monster)]); this.settle(`mob/${id}`, monster);
    } else if (command === -28 && bytes[0] === 10) {
      r.u8(); const width = r.u8(), height = r.u8(), tiles = Array.from(r.raw(width * height));
      this.settle('map', { width, height, tiles });
    } else if (command === -82) {
      const collision: Catalog['collision'] = {};
      for (let tile = 1, count = r.u8(); tile <= count; tile++) { const flags: Record<number, number> = {}; for (let group = 0, groups = r.u8(); group < groups; group++) { const value = r.i32(); for (let i = 0, n = r.u8(); i < n; i++) { const id = r.u8(); flags[id] = (flags[id] ?? 0) | value; } } collision[tile] = flags; }
      this.catalog.collision = collision;
    }
    await this.finish();
  }
  async map(id: number): Promise<TileMap> {
    const pending = this.mapQueue.then(() => this.request<Pick<TileMap, 'width' | 'height' | 'tiles'>>('map', -28, new Writer().u8(10).u8(id)));
    this.mapQueue = pending.catch(() => {}); const map = await pending;
    return { ...map, name: this.catalog.maps[id]?.name ?? '', tile: 0, bg: 0, planet: 0, waypoints: [], mobs: [] };
  }
  monster(id: number): Promise<MonsterData> {
    let pending = this.monsters.get(id);
    if (!pending) { pending = this.store.get<MonsterData>(`mobs/${id}.json`).then(saved => saved ?? this.request<MonsterData>(`mob/${id}`, 11, new Writer().u8(id))); this.monsters.set(id, pending); }
    return pending;
  }
  url(path: string): Promise<string | null> {
    let pending = this.urls.get(path);
    if (!pending) { pending = this.image(path).then(image => image ? URL.createObjectURL(image) : null); this.urls.set(path, pending); }
    return pending;
  }
  private async image(path: string): Promise<Blob | null> {
    const match = /^icons\/(\d+)\.png$/.exec(path);
    const saved = await this.store.get<Blob>(path);
    if (saved && (!match || !this.imageVersions || this.imageVersions[Number(match[1])] == null || saved.size % 127 === this.imageVersions[Number(match[1])])) return saved;
    if (!match) {
      if (/^mobs\/\d+\.png$/.test(path)) { await this.monster(Number(path.split('/')[1].split('.')[0])); return await this.store.get<Blob>(path) ?? null; }
      const background=/^mapBackGround\/(\d+)\.png$/.exec(path);
      if(background)return this.request<Blob>(`background/${background[1]}`,-32,new Writer().i16(Number(background[1])));
      return null;
    }
    const id = Number(match[1]), region = this.data.imageMap[id];
    if (region && region[0] < 5 && region.slice(1).every(value => value < 256) && region[3] > 0 && region[4] > 0) {
      const sheet = await this.store.get<Blob>(`img/Big${region[0]}.png`);
      if (sheet) {
        const url = URL.createObjectURL(sheet), image = new Image(); image.src = url;
        try {
          await image.decode(); const canvas = document.createElement('canvas'); canvas.width = region[3] * 2; canvas.height = region[4] * 2;
          canvas.getContext('2d')!.drawImage(image, region[1] * 2, region[2] * 2, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
          return await new Promise<Blob | null>(resolve => canvas.toBlob(resolve));
        } finally { URL.revokeObjectURL(url); }
      }
    }
    return this.request<Blob>(`icon/${id}`, -67, new Writer().i32(id));
  }
}
