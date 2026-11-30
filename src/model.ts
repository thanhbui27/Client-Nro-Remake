export type Point = { x: number; y: number };
export type Appearance = { head: number; body: number; leg: number };
// Char.setDefaultBody / setDefaultLeg in the original client.
export const defaultOutfit = (gender: number) => ({ body: gender === 1 ? 59 : 57, leg: gender === 1 ? 60 : 58 });
export type Player = Point & Appearance & { id: number; name: string; gender: number; hp: number; maxHp: number; mp: number; maxMp: number; power: number; gold: number; gems: number; direction: number; moving: boolean; pose?: number; lastMovedAt?: number; airborne?: boolean; velocityY?: number; skills: number[]; damage: number; potential: number; defense: number };
export type Mob = Point & { id: number; template: number; hp: number; maxHp: number; status: number; level: number; spawnX?: number; spawnY?: number; hurtUntil?: number; attackUntil?: number; attackTarget?: number };
export type Npc = Point & Appearance & { id: number; name: string };
export type Loot = Point & { id: number; template: number; owner: number };
export type Item = { id: number; slot: number; count: number; info: string; description: string; options: { id: number; param: number }[] };
export type Waypoint = { bounds: number[]; enter: boolean; offline: boolean; name: string };
export type MapDecoration = Point & { id: number; image: number; layer: number; dx: number; dy: number; flip?: boolean };
export type Task = { id: number; index: number; name: string; detail: string; count: number; steps: { title: string; npc: number; map: number; hint: string }[] };
export type TileMap = { width: number; height: number; tiles: number[]; name: string; tile: number; bg: number; planet: number; waypoints: { name: string; go_map: number; bounds: number[]; enter: boolean; offline: boolean }[]; mobs: number[][] };
export type Catalog = {
  assetScale: number;
  parts: Record<number, { type: number; frames: number[][] }>;
  poses: number[][][];
  npcs: Record<number, Appearance & { name: string }>;
  mobs: Record<number, { name: string; hp: number }>;
  items: Record<number, { id: number; name: string; icon: number; type: number; part: number; description: string }>;
  skills: Record<number, { name: string; template_id: number; cool_down: number; mana_use: number; damage: number; point: number; gender: number; icon: number; dx?: number; dy?: number; manaType?: number; type?: number; maxFight?: number }>;
  options: Record<number, string>; maps: Record<number, { name: string; tile: number; bg: number; planet: number }>;
  collision: Record<number, Record<number, number>>;
  skillPaint?: Record<number, import('./resource-data.ts').SkillFrame[]>;
  skillPaintAir?: Record<number, import('./resource-data.ts').SkillFrame[]>;
  arrows?: Record<number, number[]>;
  decorations?: Record<number, { image:number; layer:number; dx:number; dy:number }>;
  effects?: Record<number, number[][]>;
};

export class World {
  player: Player = { id: 0, name: '', gender: 0, head: 64, ...defaultOutfit(0), x: 180, y: 432, hp: 100, maxHp: 100, mp: 100, maxMp: 100, power: 1000, gold: 0, gems: 0, direction: 1, moving: false, skills: [0], damage: 10, potential: 0, defense: 0 };
  players = new Map<number, Player>(); mobs = new Map<number, Mob>(); npcs = new Map<number, Npc>(); loot = new Map<number, Loot>();
  mapId = 0; mapName = 'Làng Aru'; zone = 0; planet = 0; tile = 1; bg = 0; bgType = 0; mapType = 0; changingMap = false;
  decorations: MapDecoration[] = [];
  tiles: TileMap | null = null; waypoints: Waypoint[] = [];
  bag: (Item | null)[] = []; box: (Item | null)[] = []; worn: (Item | null)[] = [];
  task: Task | null = null; ready = false; demo = false; dead = false;
  resetMap() { this.players.clear(); this.mobs.clear(); this.npcs.clear(); this.loot.clear(); this.waypoints = []; this.decorations=[];this.tiles = null; }
}
