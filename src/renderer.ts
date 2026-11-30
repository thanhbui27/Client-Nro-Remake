import { World, type Catalog, type Appearance, type TileMap, type Player } from './model.ts';
import type { ServerResources } from './resources.ts';

export class Assets {
  scale = 1;
  source: ServerResources | null = null;
  images = new Map<string, HTMLImageElement>();
  monsters = new Map<number, { frames: { sprite_id: number; dx: number; dy: number }[][]; sprites: { id: number; x: number; y: number; w: number; h: number }[] } | null>();
  image(path: string) {
    let image = this.images.get(path);
    if (!image) { image = new Image(); this.bind(image, path); this.images.set(path, image); }
    return image.complete && image.naturalWidth ? image : null;
  }
  bind(image: HTMLImageElement, path: string) {
    if (!this.source) image.src = `/game/${path}`;
    else void this.source.url(path).then(url => { if (url) image.src = url; }).catch(error => window.dispatchEvent(new CustomEvent('game-notice', { detail: error.message })));
  }
  monster(id: number) {
    if (!this.monsters.has(id)) { this.monsters.set(id, null); const pending = this.source ? this.source.monster(id) : fetch(`/game/mobs/${id}.json`).then(r => r.ok ? r.json() : null); void pending.then(data => this.monsters.set(id, data)).catch(() => {}); }
    return this.monsters.get(id);
  }
}

export class Renderer {
  canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; world: World; catalog: Catalog;
  assets = new Assets(); width = 960; height = 540; cameraX = 0; cameraY = 0; zoom = 2; selected = -1;
  particles: { x: number; y: number; text: string; life: number; color: string }[] = [];
  attacks: { x: number; y: number; life: number; direction: number; ranged: boolean; skillId?: number }[] = [];
  time = 0; currentMap = -1; mapGeneration = 0;
  constructor(canvas: HTMLCanvasElement, world: World, catalog: Catalog) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d', { alpha: false })!; this.world = world; this.catalog = catalog; this.assets.scale = catalog.assetScale || 1;
    new ResizeObserver(() => this.resize()).observe(canvas); this.resize();
  }
  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const ratio = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(rect.width * ratio); this.canvas.height = Math.round(rect.height * ratio);
    this.width = rect.width; this.height = rect.height;
    this.zoom = rect.width < 600 ? 1.6 : 2;
  }
  async loadMap(id: number) {
    const generation = ++this.mapGeneration; this.currentMap = id;
    try {
      let map: TileMap;
      if (this.assets.source && !this.world.demo) map = await this.assets.source.map(id);
      else { const response = await fetch(`/game/maps/${id}.json`); if (!response.ok) throw new Error(`Thiếu dữ liệu map ${id}`); map = await response.json(); }
      if (generation !== this.mapGeneration) return;
      this.world.tiles = map;
      if (this.world.demo) { this.world.tile = map.tile; this.world.bg = map.bg; this.world.planet = map.planet; }
      this.cameraX = Math.max(0, this.world.player.x - this.width / this.zoom / 2);
    } catch (error) { if (generation === this.mapGeneration) window.dispatchEvent(new CustomEvent('game-notice', { detail: String(error) })); }
  }
  text(text: string, x: number, y: number, color = '#fff', size = 11, align: CanvasTextAlign = 'center') {
    const c = this.ctx; c.font = `700 ${size}px NroBold, Tahoma, sans-serif`; c.textAlign = align; c.textBaseline = 'alphabetic'; c.lineWidth = 1.5; c.strokeStyle = '#222'; c.strokeText(text, x, y); c.fillStyle = color; c.fillText(text, x, y);
  }
  character(person: Appearance, x: number, y: number, direction: number, pose: number) {
    const c = this.ctx, data = this.catalog.poses[pose] ?? this.catalog.poses[0];
    c.save(); c.translate(Math.round(x), Math.round(y)); c.scale(direction, 1);
    // Char.paintCharBody draws head, legs, then body (including rear head accessories).
    for (const [index, partId] of [[0, person.head], [1, person.leg], [2, person.body]]) {
      const part = this.catalog.parts[partId], placement = data[index];
      const frame = part?.frames[placement[0]] ?? part?.frames[0];
      if (!frame || frame[0] < 0) continue;
      const image = this.assets.image(`icons/${frame[0]}.png`);
      if (image) c.drawImage(image, Math.round(placement[1] + frame[1]), Math.round(-placement[2] + frame[2]), image.naturalWidth / this.assets.scale, image.naturalHeight / this.assets.scale);
    }
    c.restore();
  }
  shadow(x: number, y: number, size = 13) { const c = this.ctx; c.fillStyle = '#142d383b'; c.beginPath(); c.ellipse(x, y + 2, size, 3, 0, 0, Math.PI * 2); c.fill(); }
  ground(x: number, fromY: number) {
    const map = this.world.tiles; if (!map) return fromY;
    const column = Math.max(0, Math.min(map.width - 1, Math.floor(x / 24)));
    const flags = this.catalog.collision[this.world.tile] ?? {};
    for (let row = Math.max(0, Math.floor((fromY - 12) / 24)); row < map.height; row++) {
      if ((flags[map.tiles[row * map.width + column]] ?? 0) & 2) return row * 24;
    }
    return Math.min(fromY, map.height * 24 - 48);
  }
  screenPoint(clientX: number, clientY: number) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: (clientX - rect.left) / this.zoom + this.cameraX, y: (clientY - rect.top) / this.zoom + this.cameraY };
  }
  hit(x: number, y: number) {
    for (const npc of this.world.npcs.values()) if (Math.abs(npc.x - x) < 26 && y > npc.y - 60 && y < npc.y + 12) return { type: 'npc', id: npc.id };
    for (const mob of this.world.mobs.values()) if (mob.hp > 0 && Math.abs(mob.x - x) < 26 && Math.abs(mob.y - 15 - y) < 35) return { type: 'mob', id: mob.id };
    for (const item of this.world.loot.values()) if (Math.hypot(item.x - x, item.y - y) < 28) return { type: 'loot', id: item.id };
    return null;
  }
  damage(x: number, y: number, amount: number) { if (amount) this.particles.push({ x, y, text: `-${amount}`, life: 1, color: '#ffdc68' }); }
  render(dt: number) {
    this.time += dt;
    const c = this.ctx, w = this.world, p = w.player, ratio = this.canvas.width / this.width;
    c.setTransform(ratio, 0, 0, ratio, 0, 0); c.imageSmoothingEnabled = false;
    const sky = c.createLinearGradient(0, 0, 0, this.height); sky.addColorStop(0, w.planet === 1 ? '#5f9380' : '#62afcf'); sky.addColorStop(1, w.planet === 1 ? '#c5d7a6' : '#d9f1d7');
    c.fillStyle = sky; c.fillRect(0, 0, this.width, this.height);
    const targetX = Math.max(0, Math.min((w.tiles?.width ?? 70) * 24 - this.width / this.zoom, p.x - this.width / this.zoom / 2));
    const mapHeight = (w.tiles?.height ?? 24) * 24;
    const targetY = Math.max(0, Math.min(mapHeight - this.height / this.zoom, p.y - this.height / this.zoom * 0.64));
    this.cameraX += (targetX - this.cameraX) * Math.min(1, dt * 7); this.cameraY += (targetY - this.cameraY) * Math.min(1, dt * 7);
    c.save(); c.scale(this.zoom, this.zoom);
    const vw = this.width / this.zoom, vh = this.height / this.zoom;
    // Backdrop layers are original source PNGs, scrolling more slowly than the map.
    for (let layer = 0; layer < 3; layer++) {
      const background = this.assets.image(`bg/b${w.bg}${layer}.png`);
      if (!background) continue;
      const bw = background.naturalWidth / this.assets.scale, bh = background.naturalHeight / this.assets.scale;
      const offset = -(this.cameraX * (0.08 + layer * 0.08)) % bw;
      const horizon = p.y - this.cameraY;
      for (let x = offset - bw; x < vw; x += bw) c.drawImage(background, x, horizon - bh - 8 + layer * 9, bw, bh);
    }
    c.translate(-Math.round(this.cameraX), -Math.round(this.cameraY));
    const map = w.tiles;
    if (map) {
      const left = Math.max(0, Math.floor(this.cameraX / 24)), right = Math.min(map.width, Math.ceil((this.cameraX + vw) / 24) + 1);
      const top = Math.max(0, Math.floor(this.cameraY / 24)), bottom = Math.min(map.height, Math.ceil((this.cameraY + vh) / 24) + 1);
      const sheet = this.assets.image(`t/${w.tile}.png`);
      for (let row = top; row < bottom; row++) for (let column = left; column < right; column++) {
        const tile = map.tiles[row * map.width + column]; if (!tile) continue;
        const scale = this.assets.scale;
        if (sheet) c.drawImage(sheet, 0, (tile - 1) * 24 * scale, 24 * scale, 24 * scale, column * 24, row * 24, 24, 24);
        else { const image = this.assets.image(`t/${w.tile}/t_${String(tile).padStart(2, '0')}.png`); if (image) c.drawImage(image, column * 24, row * 24, image.naturalWidth / scale, image.naturalHeight / scale); }
      }
    }
    for (const waypoint of w.waypoints) {
      const [x1, y1, x2] = waypoint.bounds; const x = (x1 + x2) / 2;
      c.fillStyle = '#ffed94'; c.beginPath(); c.moveTo(x - 4, y1 - 30); c.lineTo(x + 4, y1 - 30); c.lineTo(x, y1 - 23 + Math.sin(this.time * 3) * 2); c.fill();
      this.text(waypoint.name, x, y1 - 36, '#fff8bf', 9);
    }
    for (const item of w.loot.values()) {
      const icon = this.assets.image(`icons/${this.catalog.items[item.template]?.icon ?? item.template}.png`);
      const bob = Math.sin(this.time * 4 + item.id) * 2; this.shadow(item.x, item.y, 7);
      if (icon) { const iw = icon.naturalWidth / this.assets.scale, ih = icon.naturalHeight / this.assets.scale; c.drawImage(icon, item.x - iw / 2, item.y - ih + bob, iw, ih); }
    }
    for (const npc of w.npcs.values()) { this.shadow(npc.x, npc.y); this.character(npc, npc.x, npc.y, 1, Math.floor(this.time * 2) % 2); this.text(npc.name, npc.x, npc.y - 50, '#ffeb82', 10); }
    for (const mob of w.mobs.values()) {
      if (mob.hp <= 0) continue;
      this.shadow(mob.x, mob.y);
      const monster = this.assets.monster(mob.template), image = this.assets.image(`mobs/${mob.template}.png`);
      if (monster && image) {
        const frame = monster.frames[Math.floor(this.time * 4) % Math.min(2, monster.frames.length)] ?? [];
        for (const part of frame) { const sprite = monster.sprites.find(s => s.id === part.sprite_id), scale = this.assets.scale; if (sprite) c.drawImage(image, sprite.x * scale, sprite.y * scale, sprite.w * scale, sprite.h * scale, mob.x + part.dx, mob.y + part.dy, sprite.w, sprite.h); }
      }
      if (this.selected === mob.id) {
        c.strokeStyle = '#ffce52'; c.lineWidth = 1; c.beginPath(); c.ellipse(mob.x, mob.y + 2, 17, 5, 0, 0, Math.PI * 2); c.stroke();
        c.fillStyle = '#162d34'; c.fillRect(mob.x - 18, mob.y - 43, 36, 4); c.fillStyle = '#ed6d57'; c.fillRect(mob.x - 17, mob.y - 42, 34 * Math.max(0, mob.hp / mob.maxHp), 2);
        this.text(this.catalog.mobs[mob.template]?.name ?? 'Quái', mob.x, mob.y - 48, '#fff', 9);
      }
    }
    const drawPlayer = (person: Player) => {
      const tick = Math.floor(this.time * 30), action = person.id === p.id ? this.attacks.find(a => a.life > 0) : undefined;
      const frames = action?.skillId != null ? this.catalog.skillPaint?.[action.skillId] : undefined;
      const moving = person.id === p.id ? person.moving : person.moving && performance.now() - (person.lastMovedAt ?? 0) < 250;
      const pose = person.hp <= 0 ? 23 : action ? frames?.[Math.min(frames.length - 1, Math.floor((0.35 - action.life) * 30))]?.pose ?? 24
        : person.airborne ? (person.velocityY ?? 0) < 0 ? 7 : 12 : moving ? (tick % 10 >> 1) + 2 : tick % 15 < 5 ? 0 : 1;
      this.shadow(person.x, person.y); this.character(person, person.x, person.y, person.direction, pose);
      this.text(person.name || 'Chiến binh', person.x, person.y - 48, person.id === p.id ? '#fff6b1' : '#fff', 10);
    };
    for (const other of w.players.values()) drawPlayer(other);
    drawPlayer(p);
    for (const attack of this.attacks) {
      attack.life -= dt;
      const frames = attack.skillId != null ? this.catalog.skillPaint?.[attack.skillId] : undefined;
      const tick = Math.max(0, Math.floor((0.35 - attack.life) * 30)), frame = frames?.[Math.min(frames.length - 1, tick)];
      if (frame) {
        c.save(); c.translate(attack.x, attack.y); c.scale(attack.direction, 1);
        for (const [id, dx, dy] of frame.effects) {
          const effect = this.catalog.effects?.[id], part = effect?.[tick % effect.length]; if (!part) continue;
          const image = this.assets.image(`icons/${part[0]}.png`); if (!image) continue;
          const width = image.naturalWidth / this.assets.scale, height = image.naturalHeight / this.assets.scale;
          c.drawImage(image, dx + part[1] - width / 2, dy + part[2] - height / 2, width, height);
        }
        c.restore();
      } else if (w.demo) { c.strokeStyle = '#fff6ab'; c.lineWidth = 3; c.beginPath(); c.arc(attack.x + attack.direction * 15, attack.y - 22, 15, -1.2, 1.2); c.stroke(); }
    }
    this.attacks = this.attacks.filter(a => a.life > 0);
    for (const particle of this.particles) { particle.life -= dt; particle.y -= dt * 25; this.text(particle.text, particle.x, particle.y, particle.color, 12); }
    this.particles = this.particles.filter(a => a.life > 0);
    c.restore();
  }
}
