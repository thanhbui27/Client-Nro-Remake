import { Reader, Writer, Wire } from './protocol.ts';
import { World, defaultOutfit, type Catalog, type Item, type Player } from './model.ts';

export class GameSession extends EventTarget {
  world: World; catalog: Catalog; socket: WebSocket | null = null; wire = new Wire();
  credentials: { username: string; password: string } | null = null;
  resourceVersions: Record<string, number> | null = null;
  connected = false; phase = 'idle'; timer = 0; generation = 0; selectedSkill = 0; finished = false; loaded = false;
  constructor(world: World, catalog: Catalog) { super(); this.world = world; this.catalog = catalog; }
  emit(type: string, detail?: unknown) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  notice(text: string) { this.emit('notice', text); }
  syncLifeState() {
    const w=this.world,p=w.player;
    if(!w.ready)return;
    if(p.hp<=0&&!w.dead) {
      w.dead=true;w.changingMap=false;p.moving=false;p.airborne=false;p.velocityY=0;
      this.emit('death');
    } else if(p.hp>0&&w.dead) {
      w.dead=false;p.moving=false;p.airborne=false;p.velocityY=0;p.pose=0;
      this.emit('revived');
    }
  }
  connect(url: string, username?: string, password?: string) {
    this.disconnect(); this.world.ready = false; this.world.demo = false;this.world.dead=false;
    if (username !== undefined && (!username || !password)) throw new Error('Nhập tài khoản và mật khẩu.');
    const endpoint = new URL(url);
    if (!['ws:', 'wss:'].includes(endpoint.protocol)) throw new Error('Địa chỉ gateway phải dùng ws:// hoặc wss://');
    if (location.protocol === 'https:' && endpoint.protocol !== 'wss:') throw new Error('Trang HTTPS cần gateway wss://.');
    this.credentials = username && password ? { username, password } : null; this.wire = new Wire(); this.phase = 'connecting';
    this.finished = this.loaded = false;
    const generation = ++this.generation, socket = new WebSocket(endpoint); this.socket = socket; socket.binaryType = 'arraybuffer';
    this.emit('status', 'Đang kết nối');
    if (username !== undefined) this.timer = window.setTimeout(() => { if (!this.world.ready) { this.notice('Hết thời gian chờ server. Kiểm tra gateway và tài khoản.'); this.disconnect(); } }, 25000);
    socket.onopen = () => { if (generation !== this.generation) return; this.connected = true; this.phase = 'handshake'; this.send(-27); this.emit('status', 'Đang đăng nhập'); };
    socket.onmessage = event => {
      if (generation !== this.generation) return;
      try {
        this.wire.append(new Uint8Array(event.data));
        let packet;
        while ((packet = this.wire.next())) this.packet(packet.command, packet.payload);
      } catch (error) { this.notice(`Lỗi giao thức: ${error instanceof Error ? error.message : error}`); this.disconnect(); }
    };
    socket.onerror = () => { if (generation === this.generation) this.notice('Không kết nối được gateway. Kiểm tra địa chỉ và dịch vụ gateway.'); };
    socket.onclose = () => { if (generation !== this.generation) return; this.connected = false; this.world.ready = false; this.credentials = null; clearTimeout(this.timer); this.emit('status', 'Đã ngắt kết nối'); this.emit('disconnected'); };
  }
  disconnect() { this.generation++; this.socket?.close(); this.socket = null; this.connected = false; this.credentials = null; this.world.ready = false; clearTimeout(this.timer); }
  login(username: string, password: string) {
    if (!this.connected || !username || !password) throw new Error('Kiểm tra tài khoản và kết nối máy chủ.');
    this.credentials = { username, password }; this.phase = 'login';
    this.send(-29, new Writer().u8(0).utf(username).utf(password).utf('2.3.1').u8(0));
  }
  send(command: number, data = new Writer()) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;
    if (this.socket.bufferedAmount > 512 * 1024) throw new Error('Kết nối quá chậm');
    this.socket.send(this.wire.encode(command, data.bytes()));
  }
  move(x: number, y: number) { this.send(-7, new Writer().u8(this.world.player.airborne ? 1 : 0).i16(Math.round(x)).i16(Math.round(y))); }
  attack(id: number, skill: number) { this.selectedSkill = skill; this.send(34, new Writer().i16(skill)); this.send(54, new Writer().u8(id).u8(this.world.player.direction)); }
  talk(id: number) { this.send(33, new Writer().i16(id)); }
  menu(id: number, option: number) { this.send(32, new Writer().i16(id).u8(option)); }
  pickup(id: number) { this.send(-20, new Writer().i16(id)); }
  chat(text: string) { if (text.trim()) this.send(44, new Writer().utf(text.trim().slice(0, 120))); }
  changeMap(offline: boolean) { this.send(offline ? -33 : -23); }
  buyItem(id: number, currency: number) { this.send(6, new Writer().u8(currency).i16(id)); }
  revive() { this.send(-15); }
  useItem(slot: number, equip: boolean) { if (equip) this.send(-40, new Writer().u8(4).u8(slot)); else this.send(-43, new Writer().u8(0).u8(1).u8(slot)); }
  transfer(kind: number, slot: number) { this.send(-40, new Writer().u8(kind).u8(slot)); }
  items(r: Reader, capacity = r.u8()): (Item | null)[] {
    return Array.from({ length: capacity }, (_, slot) => {
      const id = r.i16(); if (id < 0) return null;
      const count = r.i32(), info = r.utf(), description = r.utf();
      const options = Array.from({ length: r.u8() }, () => ({ id: r.u16(), param: r.u16() }));
      return { id, slot, count, info, description, options };
    });
  }
  readPlayer(r: Reader) {
    const p = this.world.player;
    p.id = r.i32(); r.u8(); p.gender = r.u8(); p.head = r.u16(); p.name = r.utf(); r.raw(2); p.power = r.i64(); r.raw(5);
    p.skills = Array.from({ length: r.u8() }, () => r.u16()); p.gold = r.i64(); p.gems = r.i32(); r.i32();
    this.world.worn = this.items(r); this.world.bag = this.items(r);
    if (r.remaining) this.world.box = this.items(r);
    this.updateOutfit();
    this.credentials = null;
  }
  updateOutfit() {
    const p = this.world.player, fallback = defaultOutfit(p.gender);
    for (const [slot, key] of [[0, 'body'], [1, 'leg']] as const) {
      const item = this.world.worn[slot], part = item ? this.catalog.items[item.id]?.part : undefined;
      p[key] = part != null && part >= 0 ? part : fallback[key];
    }
  }
  otherPlayer(r: Reader) {
    const id = r.i32(); r.i32(); r.raw(4); const gender = r.u8(), head = r.i16(), name = r.utf();
    const hp = r.i32(), maxHp = r.i32(), body = r.i16(), leg = r.i16(); r.raw(2); const x = r.i16(), y = r.i16();
    this.world.players.set(id, { ...this.world.player, id, gender, head, name, hp, maxHp, body, leg, x, y, moving: false });
  }
  packet(command: number, data: Uint8Array) {
    this.emit('packet', { command, data });
    const r = new Reader(data), w = this.world, p = w.player;
    switch (command) {
      case -27: {
        this.wire.acceptKey(data);
        this.send(-29, new Writer().u8(2).u8(4).u8(this.catalog.assetScale || 2).u8(0).i32(512).i32(300).u8(1).u8(1).utf('Web|2.3.1'));
        const credentials = this.credentials;
        if (credentials) this.send(-29, new Writer().u8(0).utf(credentials.username).utf(credentials.password).utf('2.3.1').u8(0));
        this.phase = credentials ? 'login' : 'resources'; break;
      }
      case -28: { const sub = r.u8(); if (sub === 4 && !this.finished) {
        if (this.resourceVersions && r.remaining >= 4 && ['data', 'map', 'skill', 'item'].some(key => r.u8() !== this.resourceVersions![key])) {
          this.notice('Dữ liệu máy chủ vừa thay đổi. Tải dữ liệu lại trước khi đăng nhập.'); this.disconnect(); this.emit('disconnected'); break;
        }
        this.finished = true; this.send(-38);
      } break; }
      case 2: this.phase = 'create'; this.credentials = null; this.emit('create-character'); break;
      case -30: {
        const sub = r.i8();
        if (sub === 0) this.readPlayer(r);
        else if (sub === 4) { p.gold = r.i64(); p.gems = r.i32(); p.hp = r.i32(); p.mp = r.i32(); }
        else if (sub === 5) p.hp = r.i32();
        else if (sub === 6) p.mp = r.i32();
        else if (sub === 7) this.otherPlayer(r);
        else if (sub === 15) {
          const id=r.i32(),person=id===p.id?p:w.players.get(id),hp=r.i32(),mp=r.i32();
          const position=r.remaining>=4?{x:r.i16(),y:r.i16()}:{};
          if(person)Object.assign(person,{hp,mp,...position,moving:false,airborne:false,velocityY:0,pose:0});
        }
        else if (sub === 23 || sub === 62) { const skill = r.u16(), template = this.catalog.skills[skill]?.template_id; p.skills = p.skills.filter(id => this.catalog.skills[id]?.template_id !== template); p.skills.push(skill); }
        break;
      }
      case -42: {
        r.raw(12); p.maxHp = r.i32(); p.maxMp = r.i32(); p.hp = r.i32(); p.mp = r.i32(); r.raw(4);
        p.damage = r.i32(); p.defense = r.i32(); r.u8(); p.potential = r.i64(); break;
      }
      case -24: {
        w.resetMap(); w.changingMap = false; w.mapId = r.u8(); w.planet = r.u8(); w.tile = r.u8(); w.bg = r.u8(); w.mapType = r.u8();w.bgType=0;
        w.mapName = r.utf(); w.zone = r.u8(); p.x = r.i16(); p.y = r.i16(); p.moving = false;
        w.waypoints = Array.from({ length: r.u8() }, () => ({ bounds: [r.i16(), r.i16(), r.i16(), r.i16()], enter: !!r.u8(), offline: !!r.u8(), name: r.utf() }));
        const count = r.u8();
        for (let id = 0; id < count; id++) {
          r.raw(5); const template = r.u8(); r.u8(); const hp = r.i32(), level = r.u8(), maxHp = r.i32(), x = r.i16(), y = r.i16(), status = r.u8(); r.raw(2);
          w.mobs.set(id, { id, template, hp, maxHp, x, y, spawnX:x, spawnY:y, status, level });
        }
        r.raw(r.u8());
        const npcCount = r.u8();
        for (let i = 0; i < npcCount; i++) { r.u8(); const x = r.i16(), y = r.i16(), id = r.u8(); const avatar = r.i16(); const npc = this.catalog.npcs[id]; w.npcs.set(id, { id, x, y, head: npc?.head ?? avatar, body: npc?.body ?? 57, leg: npc?.leg ?? 58, name: npc?.name ?? `NPC ${id}` }); }
        const lootCount = r.u8();
        for (let i = 0; i < lootCount; i++) { const id = r.u16(), template = r.u16(), x = r.i16(), y = r.i16(), owner = r.i32(); if (owner === -2) r.i16(); w.loot.set(id, { id, template, x, y, owner }); }
        if(r.remaining>=2) {
          const counts=new Map<number,number>();
          for(let i=0,n=r.u16();i<n;i++) {
            const id=r.u16(),x=r.i16()*24,y=r.i16()*24,template=this.catalog.decorations?.[id],count=counts.get(id)??0;
            if(template)w.decorations.push({id,x,y,...template,flip:count>2&&i%2!==0&&![156,330,345,334].includes(id)&&![45,54,55,56,57,58,59,103].includes(w.mapId)});
            counts.set(id,count+1);
          }
          if(r.remaining>=2)for(let i=0,n=r.u16();i<n;i++){r.utf();r.utf();}
          if(r.remaining)w.bgType=r.u8();
        }
        w.ready = true; this.phase = 'ready'; clearTimeout(this.timer);
        this.send(-39); if (!this.loaded) { this.loaded = true; this.send(-28, new Writer().u8(13)); }
        this.emit('map'); this.emit('status', 'Đang chơi'); this.emit('ready'); break;
      }
      case -31: {
        const templates:NonNullable<Catalog['decorations']>={};
        for(let id=0,n=r.u16();id<n;id++) {const image=r.i16(),layer=r.u8(),dx=r.i16(),dy=r.i16();templates[id]={image,layer,dx,dy};r.raw(r.u8()*2);}
        this.catalog.decorations=templates;break;
      }
      case -4: {const id=r.i32(),skillId=r.u8(),count=r.u8(),targets=Array.from(r.raw(count));if(id!==p.id)this.emit('attack',{id,skillId,target:targets[0]});break;}
      case 46: p.x = r.i16(); p.y = r.i16(); this.emit('position'); break;
      case -7: { const id = r.i32(), x = r.i16(), y = r.i16(), other = w.players.get(id); if (other) { other.direction = x >= other.x ? 1 : -1; other.x = x; other.y = y; other.moving = true; other.lastMovedAt = performance.now(); } break; }
      case -5: this.otherPlayer(r); break;
      case -6: w.players.delete(r.i32()); break;
      case -9: { const mob = w.mobs.get(r.u8()), hp = r.i32(), damage = r.remaining >= 4 ? r.i32() : undefined; if (mob) { this.emit('damage', { x: mob.x, y: mob.y - 35, amount: damage ?? Math.max(0, mob.hp-hp) }); mob.hp=hp;mob.hurtUntil=performance.now()+180; } break; }
      case -12: { const mob = w.mobs.get(r.u8()), damage=r.i32(); r.u8(); if (mob) {mob.hp=0;mob.status=0;this.emit('damage',{x:mob.x,y:mob.y-35,amount:damage});} const count = r.u8(); for (let i = 0; i < count; i++) { const id = r.u16(), template = r.u16(), x = r.i16(), y = r.i16(), owner = r.i32(); w.loot.set(id, { id, template, x, y, owner }); } break; }
      case -13: { const mob = w.mobs.get(r.u8()); r.u8(); r.u8(); const hp = r.i32(); if (mob) Object.assign(mob, { hp, maxHp: hp, status: 5, x:mob.spawnX??mob.x,y:mob.spawnY??mob.y }); break; }
      case -11: { const mob=w.mobs.get(r.u8()), damage = r.i32(); if(mob){mob.attackUntil=performance.now()+350;mob.attackTarget=p.id;} p.hp = Math.max(0, p.hp - damage); if(r.remaining>=8)p.mp=Math.max(0,p.mp-r.i64()); this.emit('damage', { x: p.x, y: p.y - 45, amount: damage }); break; }
      case -10: { const mob=w.mobs.get(r.u8()),id=r.i32(),person=id===p.id?p:w.players.get(id),hp=r.i32();if(mob){mob.attackUntil=performance.now()+350;mob.attackTarget=id;}if(person)person.hp=hp;break; }
      case -17:
        p.hp = 0;
        if(r.remaining>=5){r.u8();p.x=r.i16();p.y=r.i16();}
        if(r.remaining>=8)p.power=r.i64();
        break;
      case -16: p.hp=p.maxHp;p.mp=p.maxMp;break;
      case -8: {
        const person=w.players.get(r.i32());r.u8();const x=r.i16(),y=r.i16();
        if(person)Object.assign(person,{hp:0,x,y,moving:false});break;
      }
      case 68: { const id = r.u16(), template = r.u16(), x = r.i16(), y = r.i16(), owner = r.i32(); w.loot.set(id, { id, template, x, y, owner }); break; }
      case -20: case -21: w.loot.delete(r.u16()); break;
      case -36: if (r.u8() === 0) w.bag = this.items(r); break;
      case -35: if (r.u8() === 0) w.box = this.items(r); break;
      case -37: if (r.u8() === 0) { p.head = r.i16(); w.worn = this.items(r); this.updateOutfit(); } break;
      case -90: { const kind = r.i8(), id = r.i32(), person = id === p.id ? p : w.players.get(id); if (kind !== -1) { const head = r.i16(), body = r.i16(), leg = r.i16(); if (person) { if (head >= 0) person.head = head; if (body >= 0) person.body = body; if (leg >= 0) person.leg = leg; } } else if (person === p) this.updateOutfit(); break; }
      case 32: { const id = r.i16(), text = r.utf(), options = Array.from({ length: r.u8() }, () => r.utf()); this.emit('menu', { id, text, options }); break; }
      case 38: r.i16(); this.notice(r.utf()); break;
      case -43: { const kind = r.u8(), where = r.u8(), slot = r.u8(), text = r.remaining ? r.utf() : 'Xác nhận dùng vật phẩm?'; this.emit('confirm-item', { kind, where, slot, text }); break; }
      case 40: { const id = r.i16(), index = r.u8(), name = r.utf(), detail = r.utf(), steps = Array.from({ length: r.u8() }, () => ({ title: r.utf(), npc: r.i8(), map: r.i16(), hint: r.utf() })), count = r.remaining >= 2 ? r.i16() : 0; w.task = { id, index, name, detail, steps, count }; break; }
      case 41: if (w.task) w.task.index++; break;
      case 43: if (w.task) w.task.count = r.i16(); break;
      case 6: p.gold = r.i64(); p.gems = r.i32(); break;
      case -3: { const type = r.u8(), amount = r.i32(); if (type === 0 || type === 2) p.power += amount; if (type === 1 || type === 2) p.potential += amount; break; }
      case -25: case -26: this.notice(r.utf()); break;
      case 44: { const id = r.i32(), text = r.utf(); this.emit('chat', { id, text, name: id === p.id ? p.name : w.players.get(id)?.name ?? '' }); break; }
      case -44: this.readShop(r); break;
    }
    this.syncLifeState();
    this.emit('update');
  }
  readShop(r: Reader) {
    if (r.u8() !== 0) { this.notice('Loại cửa hàng này chưa được hỗ trợ.'); return; }
    const tabs = Array.from({ length: r.u8() }, () => {
      const name = r.utf();
      const items = Array.from({ length: r.u8() }, () => {
        const id = r.u16(), gold = r.i32(), gems = r.i32();
        const options = Array.from({ length: r.u8() }, () => ({ id: r.u16(), param: r.u16() }));
        r.u8(); if (r.u8()) r.raw(8);
        return { id, gold, gems, options };
      }); return { name, items };
    }); this.emit('shop', tabs);
  }
  createCharacter(name: string, gender: number) {
    if (!/^[A-Za-z0-9]{5,10}$/.test(name)) throw new Error('Tên nhân vật cần 5–10 chữ cái hoặc số.');
    if (![0, 1, 2].includes(gender)) throw new Error('Hệ nhân vật không hợp lệ.');
    this.send(-28, new Writer().u8(2).utf(name).u8(gender).u8([64, 9, 6][gender]));
  }
}
