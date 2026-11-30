import './style.css';
import { World, defaultOutfit, type Catalog, type Item, type TileMap } from './model.ts';
import { GameSession } from './session.ts';
import { Renderer } from './renderer.ts';
import { Writer } from './protocol.ts';
import { initGameUI } from './game-ui.ts';
import { ServerResources } from './resources.ts';
import { STEP, newMotion, stepMovement, inWaypoint } from './movement.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const format = (n: number) => Math.floor(n).toLocaleString('vi-VN');
const el = (tag: string, text = '', className = '') => { const node = document.createElement(tag); node.textContent = text; node.className = className; return node; };
const button = (text: string, run: () => void, className = 'panel-button') => { const b = el('button', text, className) as HTMLButtonElement; b.type = 'button'; b.onclick = run; return b; };
const inputActive = () => ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName ?? '');
let toastTimer = 0;
function toast(text: string) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = window.setTimeout(() => $('toast').hidden = true, 5000); }
window.addEventListener('game-notice', event => toast((event as CustomEvent<string>).detail));
type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };
let installPrompt: InstallPrompt | null = null;
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event as InstallPrompt; });
window.addEventListener('appinstalled', () => { installPrompt = null; $('install-game').hidden = true; toast('Đã cài Ngọc Rồng vào máy.'); });
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {});
}

async function boot() {
  await initGameUI();
  const response = await fetch('/game/catalog.json');
  if (!response.ok) throw new Error('Thiếu tài nguyên game. Chạy npm run assets trước khi khởi động.');
  const catalog: Catalog = await response.json();
  const bundledCatalog = structuredClone(catalog);
  const config = await fetch('/config.json').then(r => r.json()).catch(() => ({}));
  const world = new World(), session = new GameSession(world, catalog), renderer = new Renderer($<HTMLCanvasElement>('world'), world, catalog);
  const resources = new ServerResources(session, catalog);
  const panel = $<HTMLDialogElement>('panel'), panelBody = $('panel-body');
  let gateway = localStorage.getItem('nro-gateway') || import.meta.env.VITE_GATEWAY_URL || config.gatewayUrl || (['localhost', '127.0.0.1'].includes(location.hostname) ? 'ws://127.0.0.1:8787/game' : `wss://${location.host}/api/game`);
  let selectedServer = localStorage.getItem('nro-server') || config.serverLabel || '103.116.52.124:14445';
  $<HTMLInputElement>('server-address').value = selectedServer;
  const keys = new Set<string>(); let target: { x: number; y: number; npc?: number; mob?: number; loot?: number } | null = null;
  let motion = newMotion(), accumulator = 0, lastMove = 0, lastAttack = 0, skillIndex = 0, nextPortal = 0;
  const cooldowns = new Map<number, number>();
  let autoAttack = false, lastSentX = 0, lastSentY = 0;
  let lastHud = 0, activePanel = '', inventoryLocation: 'bag' | 'box' | 'worn' = 'bag', selectedSlot = -1, inventorySignature = '';

  const showPanel = (title: string, name = '') => {
    activePanel = name; panel.dataset.kind = name || 'dialog'; $('panel-label').textContent = title; panelBody.replaceChildren();
    $('panel-close').hidden = name === 'death';
    if (['inventory', 'character', 'quest', 'maps'].includes(name)) {
      const profile = el('div', '', 'panel-profile'), avatar = new Image(), head = catalog.parts[world.player.head]?.frames[0];
      renderer.assets.bind(avatar, `icons/${head?.[0] ?? 17}.png`); avatar.alt = '';
      const text = el('div'); text.append(el('strong', world.player.name), el('p', `Sức mạnh: ${format(world.player.power)}`)); profile.append(avatar, text);
      const tabs = el('nav', '', 'game-tabs');
      for (const [label, type] of [['Nhiệm vụ', 'quest'], ['Hành trang', 'inventory'], ['Kỹ năng', 'character'], ['Chức năng', 'settings']]) tabs.append(button(label, () => type === 'settings' ? settings() : openPanel(type), name === type ? 'active' : ''));
      panelBody.append(profile, tabs);
      const money = el('div', '', 'panel-money');
      for (const [file, value] of [['myTexture2dimgMoney', world.player.gold], ['myTexture2dimgDiamond', world.player.gems]] as const) { const image = new Image(); image.src = `/game/ui/${file}.png`; image.alt = ''; money.append(image, el('span', format(value))); }
      panelBody.append(money);
    }
    if (!panel.open) panel.showModal(); keys.clear(); return panelBody;
  };
  const closePanel = () => { if(world.ready&&world.dead&&activePanel==='death')return;panel.close(); activePanel = ''; $('world').focus(); };
  $('panel-close').onclick = closePanel;
  panel.addEventListener('click', event => { if (event.target === panel && (event.clientX < panel.getBoundingClientRect().left || event.clientX > panel.getBoundingClientRect().right || event.clientY < panel.getBoundingClientRect().top || event.clientY > panel.getBoundingClientRect().bottom)) closePanel(); });
  panel.addEventListener('close', () => { activePanel = ''; keys.clear(); });
  panel.addEventListener('cancel', event => {if(world.ready&&world.dead)event.preventDefault();});

  function log(name: string, text: string) {
    const line = el('div'); line.append(el('b', name ? `${name}: ` : ''), document.createTextNode(text)); $('chat-log').append(line);
    while ($('chat-log').children.length > 4) $('chat-log').firstElementChild?.remove();
  }
  function ready() {
    $('login-screen').hidden = true; $('hud').hidden = false; $('mode').textContent = world.demo ? 'Ngoại tuyến' : 'Online'; $('mode').classList.toggle('demo-pill', world.demo);
    $('connection').textContent = world.demo ? 'Không lưu tiến trình' : selectedServer;
    $('login-button').removeAttribute('disabled'); $('login-button').textContent = 'Đăng nhập'; $('login-error').textContent = '';
    target = null; motion = newMotion(); accumulator = 0; cooldowns.clear(); selectedSlot = -1; keys.clear(); autoAttack=false;
    renderSkills(); updateHud(); $('world').focus();
  }
  function showLogin() {
    session.disconnect(); world.ready = false; world.demo = false; keys.clear(); target = null;
    if (panel.open) closePanel(); $('hud').hidden = true; $('login-screen').hidden = false; $('mode').textContent = 'CHƯA KẾT NỐI'; $('mode').classList.remove('demo-pill');
    $('login-button').removeAttribute('disabled'); $('login-button').textContent = 'Đăng nhập';
    showServerSelection(); void previewWorld();
  }
  async function previewWorld() {
    world.resetMap(); world.mapId = 0; world.mapName = 'Làng Aru'; world.tile = 1; world.bg = 0; world.planet = 0;
    world.player.x = 650; world.player.y = 432; world.player.name = ''; world.player.head = 64; Object.assign(world.player, defaultOutfit(0));
    const npc = catalog.npcs[7]; world.npcs.set(7, { ...npc, id: 7, x: 228, y: 432 });
    await renderer.loadMap(0);
    if (world.tiles) world.waypoints = world.tiles.waypoints.map(w => ({ ...w, name: w.name.replace(/\\/g, '') }));
  }
  async function demoMap(id: number, x = 170) {
    world.resetMap(); world.mapId = id; world.mapName = catalog.maps[id]?.name ?? `Map ${id}`;
    await renderer.loadMap(id); const map = world.tiles as TileMap | null; if (!map) return;
    world.player.x = Math.min(x, map.width * 24 - 35); world.player.y = renderer.ground(world.player.x, 120);
    world.waypoints = map.waypoints.map(w => ({ ...w, name: w.name.replace(/\\/g, '') }));
    const npcs = id === 0 ? [[7, 228, 432], [6, 492, 432]] : id === 21 ? [[0, 70, 336], [3, 200, 336]] : [];
    for (const [npcId, nx, ny] of npcs) if (catalog.npcs[npcId]) world.npcs.set(npcId, { ...catalog.npcs[npcId], id: npcId, x: nx, y: ny });
    const templates = id === 0 ? [0, 0, 0] : id === 21 ? [] : [1, 1, 1, 1];
    templates.forEach((template, mobId) => { const mx = 430 + mobId * 160, hp = catalog.mobs[template]?.hp ?? 200; world.mobs.set(mobId, { id: mobId, template, level: 1, hp, maxHp: hp, x: mx, y: renderer.ground(mx, 120), status: 5 }); });
    target = null; motion = newMotion(); updateHud();
  }
  async function startDemo() {
    session.disconnect(); Object.assign(catalog, bundledCatalog); delete catalog.skillPaint; delete catalog.effects; renderer.assets.source = null; renderer.assets.images.clear(); renderer.assets.monsters.clear(); Object.assign(world.player, { id: -1, name: 'Chiến binh', gender: 0, head: 64, ...defaultOutfit(0), hp: 500, maxHp: 500, mp: 200, maxMp: 200, power: 10000, gold: 1000, gems: 10, damage: 25, skills: [0, 7] });
    world.demo = true; world.ready = true; world.bag = Array.from({ length: 20 }, (_, slot) => slot === 0 ? { id: 13, slot, count: 5, info: 'Đậu thần', description: 'Phục hồi sinh lực và KI trong bản chơi thử.', options: [] } : null);
    world.worn = Array.from({ length: 6 }, () => null); world.box = Array.from({ length: 20 }, () => null);
    world.task = { id: 0, name: 'Chiến binh tập sự', detail: 'Làm quen với cách điều khiển trong bản chơi thử.', index: 0, count: 0, steps: [{ title: 'Nói chuyện với Bunma ở Làng Aru', npc: 7, map: 0, hint: 'Bấm vào NPC hoặc đứng gần rồi nhấn E.' }, { title: 'Đánh bại 3 Mộc nhân', npc: -1, map: 0, hint: 'Chọn quái, nhấn J hoặc bấm ô kỹ năng.' }, { title: 'Khám phá Đồi hoa cúc', npc: -1, map: 1, hint: 'Tới cổng bên phải và nhấn E.' }] };
    await demoMap(0); ready(); log('Hệ thống', 'Bản ngoại tuyến · A/D di chuyển, Space nhảy, J đánh, E tương tác.');
  }
  $('demo').onclick = () => void startDemo();
  function toggleData(visible: boolean) {
    $('server-form').hidden = !visible;
    $('change-server').textContent = visible ? 'Ẩn dữ liệu' : 'Dữ liệu';
    $('change-server').setAttribute('aria-expanded', String(visible));
  }
  function showServerSelection() {
    toggleData(true); $('login-form').hidden = true;
    $('download-button').removeAttribute('disabled'); $('download-button').textContent = 'Tải dữ liệu';
  }
  $('server-form').onsubmit = async event => {
    event.preventDefault();
    const address = $<HTMLInputElement>('server-address').value.trim();
    if (!/^[a-zA-Z0-9.-]+:[0-9]{1,5}$/.test(address) || Number(address.split(':')[1]) < 1 || Number(address.split(':')[1]) > 65535) { $('download-status').textContent = 'Nhập máy chủ theo dạng IP:port.'; return; }
    $('download-button').setAttribute('disabled', ''); $('download-button').textContent = 'Đang tải…'; $('login-error').textContent = '';
    $('login-form').hidden = true;
    world.ready = false; $('hud').hidden = true; $('login-screen').hidden = false;
    try {
      const endpoint = new URL(gateway);
      if (address !== (config.serverLabel || '103.116.52.124:14445')) endpoint.searchParams.set('server', address);
      else endpoint.searchParams.delete('server');
      await resources.prepare(endpoint.href, address, (text, percent) => { $('download-status').textContent = text; $<HTMLProgressElement>('download-progress').value = percent; });
      selectedServer = address; localStorage.setItem('nro-server', address);
      renderer.assets.source = resources; renderer.assets.images.clear(); renderer.assets.monsters.clear();
      toggleData(false); $('login-form').hidden = false; $('selected-server').textContent = address;
      $<HTMLInputElement>('username').focus();
    } catch (error) { session.disconnect(); $('download-status').textContent = (error as Error).message; }
    finally { $('download-button').removeAttribute('disabled'); $('download-button').textContent = 'Tải dữ liệu'; }
  };
  $('change-server').onclick = () => {
    const visible = $('server-form').hidden;
    toggleData(visible);
    if (visible) $<HTMLInputElement>('server-address').focus();
  };
  $('login-form').onsubmit = event => {
    event.preventDefault(); $('login-error').textContent = '';
    if (!resources.complete || !session.connected) { showServerSelection(); $('download-status').textContent = 'Kết nối máy chủ trước khi đăng nhập.'; return; }
    try {
      world.resetMap(); session.login($<HTMLInputElement>('username').value.trim(), $<HTMLInputElement>('password').value);
      $<HTMLInputElement>('password').value = ''; $('login-button').setAttribute('disabled', ''); $('login-button').textContent = 'Đang kết nối…';
    } catch (error) { $('login-error').textContent = (error as Error).message; }
  };
  $('show-password').onclick = () => { const field = $<HTMLInputElement>('password'); field.type = field.type === 'password' ? 'text' : 'password'; $('show-password').textContent = field.type === 'password' ? 'Hiện' : 'Ẩn'; };
  $('logout').onclick = showLogin;
  function settings() {
    const body = showPanel('Cài đặt kết nối', 'settings'), form = el('form', '', 'panel-form') as HTMLFormElement;
    const label = el('label', 'Địa chỉ kết nối game (WebSocket)'), field = el('input') as HTMLInputElement;
    field.type = 'url'; field.value = gateway; field.placeholder = 'wss://game.example.com/game'; field.required = true;
    label.append(field); form.append(label, el('p', `Server game: ${config.serverLabel ?? '103.116.52.124:14445'}`, 'panel-note'), el('p', 'Địa chỉ này do người vận hành máy chủ cung cấp. Bản chơi thử hoạt động ngay cả khi chưa có kết nối.', 'panel-note'));
    const save = button('Lưu kết nối', () => {}); save.type = 'submit'; form.append(save);
    form.onsubmit = event => { event.preventDefault(); try { const url = new URL(field.value.trim()); if (!['ws:', 'wss:'].includes(url.protocol)) throw new Error('Cần địa chỉ ws:// hoặc wss://'); if (location.protocol === 'https:' && url.protocol !== 'wss:') throw new Error('Trang HTTPS cần địa chỉ wss://'); gateway = url.href; localStorage.setItem('nro-gateway', gateway); closePanel(); toast('Đã lưu địa chỉ kết nối.'); } catch (error) { toast((error as Error).message); } };
    body.append(button('Cài game vào máy', installGame), form, button('Toàn màn hình', () => { if (document.fullscreenElement) void document.exitFullscreen(); else if ($('game').requestFullscreen) void $('game').requestFullscreen().catch(() => toast('Trình duyệt chưa cho phép toàn màn hình.')); else installGame(); }));
    if (world.ready) body.append(button('Đổi tài khoản', showLogin));
  }
  $('settings').onclick = $('connection-settings').onclick = settings;
  const standalone = () => matchMedia('(display-mode: standalone)').matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  function installGame() {
    const body = showPanel('Cài Ngọc Rồng', 'install');
    const icon = new Image(); icon.src = '/icons/icon-192.png'; icon.alt = 'Ngọc Rồng'; icon.className = 'install-icon'; body.append(icon);
    if (standalone()) { body.append(el('p', 'Game đang mở như một ứng dụng từ màn hình chính.'), button('Chơi game', closePanel)); return; }
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    body.append(el('p', ios ? 'Trên iPhone / iPad, cài game bằng Safari:' : 'Cài game để mở nhanh từ màn hình chính hoặc danh sách ứng dụng.'));
    const steps = el('ol', '', 'install-steps');
    const instructions = ios ? ['Mở link game này bằng Safari.', 'Bấm Chia sẻ, rồi chọn “Thêm vào Màn hình chính”.', 'Bật “Mở dưới dạng ứng dụng web” nếu có, rồi bấm “Thêm”.']
      : ['Mở menu trình duyệt hoặc biểu tượng cài ứng dụng trên thanh địa chỉ.', 'Chọn “Cài đặt ứng dụng” hoặc “Thêm vào màn hình chính”.', 'Mở Ngọc Rồng từ biểu tượng vừa thêm.'];
    instructions.forEach(text => steps.append(el('li', text))); body.append(steps);
    if (installPrompt) body.append(button('Cài vào máy', async () => {
      const prompt = installPrompt; if (!prompt) return;
      await prompt.prompt(); const choice = await prompt.userChoice; installPrompt = null;
      if (choice.outcome === 'accepted') { closePanel(); toast('Đã gửi yêu cầu cài game.'); }
    }));
    body.append(el('p', 'Chơi online cần Wi-Fi hoặc dữ liệu di động. Cài game không lưu mật khẩu.', 'panel-note'), button('Đã hiểu', closePanel));
  }
  $('install-game').onclick = installGame;
  $('install-game').hidden = standalone();

  session.addEventListener('notice', event => { const message = (event as CustomEvent<string>).detail; toast(message); log('Server', message); if (!world.ready) { $('login-error').textContent = message; $('login-button').removeAttribute('disabled'); $('login-button').textContent = 'Đăng nhập'; } });
  session.addEventListener('status', event => $('connection').textContent = (event as CustomEvent<string>).detail);
  session.addEventListener('ready', ready);
  session.addEventListener('map', () => { target = null; motion = newMotion(); autoAttack=false; renderer.selected=-1;renderer.attacks=[]; $('loading').textContent = 'Đang tải bản đồ từ máy chủ…'; $('loading').hidden = false; void renderer.loadMap(world.mapId).finally(() => $('loading').hidden = true); });
  session.addEventListener('position', () => { target = null; motion = newMotion(); });
  session.addEventListener('revived', () => {
    target=null;motion=newMotion();accumulator=0;autoAttack=false;keys.clear();
    if(activePanel==='death')closePanel();updateHud();
  });
  session.addEventListener('disconnected', () => { $('login-button').removeAttribute('disabled'); $('login-button').textContent = 'Đăng nhập'; $('hud').hidden = true; $('login-screen').hidden = false; if (panel.open) closePanel(); showServerSelection(); $('download-status').textContent = 'Kết nối đã đóng. Bấm tải dữ liệu để kết nối lại.'; });
  session.addEventListener('damage', event => { const { x, y, amount } = (event as CustomEvent).detail; renderer.damage(x, y, amount); });
  session.addEventListener('chat', event => { const { name, text } = (event as CustomEvent).detail; log(name, text); });
  session.addEventListener('create-character', () => {
    const body = showPanel('Tạo nhân vật'), form = el('form', '', 'panel-form') as HTMLFormElement;
    const name = el('input') as HTMLInputElement; name.required = true; name.minLength = 5; name.maxLength = 10; name.placeholder = 'Tên nhân vật (5–10 chữ/số)'; name.pattern = '[A-Za-z0-9]{5,10}';
    const gender = document.createElement('select'); ['Trái Đất', 'Namếc', 'Xayda'].forEach((text, index) => { const option = el('option', text) as HTMLOptionElement; option.value = String(index); gender.append(option); });
    const submit = button('Bắt đầu hành trình', () => {}); submit.type = 'submit'; form.append(name, gender, submit);
    form.onsubmit = event => { event.preventDefault(); try { session.createCharacter(name.value, Number(gender.value)); closePanel(); } catch (error) { toast((error as Error).message); } }; body.append(form);
  });
  session.addEventListener('menu', event => { const { id, text, options } = (event as CustomEvent<{ id: number; text: string; options: string[] }>).detail; const body = showPanel(catalog.npcs[id]?.name ?? 'Trò chuyện'); body.append(el('p', text)); options.forEach((label, index) => body.append(button(label.replace(/\n/g, ' '), () => { session.menu(id, index); closePanel(); }, 'panel-button full'))); });
  session.addEventListener('confirm-item', event => { const { kind, where, slot, text } = (event as CustomEvent).detail; const body = showPanel('Xác nhận vật phẩm'); body.append(el('p', text), button('Đồng ý', () => { session.send(-43, new Writer().u8(kind === 1 ? 2 : 3).u8(where).u8(slot)); closePanel(); }), button('Hủy', closePanel)); });
  session.addEventListener('death', () => {
    target=null;autoAttack=false;motion=newMotion();accumulator=0;keys.clear();renderer.attacks=[];renderer.selected=-1;
    const body=showPanel('Bạn đã kiệt sức','death'),message=el('p','Trở về nhà để hồi sinh và tiếp tục chơi.');
    const home=button('Về nhà',()=>{
      home.disabled=true;home.textContent='Đang về nhà…';session.revive();
      window.setTimeout(()=>{
        if(world.dead&&home.isConnected){home.disabled=false;home.textContent='Về nhà';message.textContent='Chưa nhận được phản hồi. Bấm Về nhà để thử lại.';}
      },8000);
    });body.append(message,home);
  });
  session.addEventListener('shop', event => {
    const tabs = (event as CustomEvent<{ name: string; items: { id: number; gold: number; gems: number }[] }[]>).detail, body = showPanel('Cửa hàng');
    for (const tab of tabs) { body.append(el('strong', tab.name)); for (const item of tab.items) { const row = button(`${catalog.items[item.id]?.name ?? `Vật phẩm ${item.id}`} · ${format(item.gold || item.gems)} ${item.gold ? 'vàng' : 'ngọc'}`, () => { const confirm = showPanel('Mua vật phẩm'); confirm.append(el('p', `Mua ${catalog.items[item.id]?.name ?? item.id} với giá ${format(item.gold || item.gems)} ${item.gold ? 'vàng' : 'ngọc'}?`), button('Mua', () => { session.buyItem(item.id, item.gold ? 0 : 1); closePanel(); }), button('Hủy', closePanel)); }, 'panel-button full'); body.append(row); } }
  });

  function inventory() {
    const scroll=activePanel==='inventory'?panelBody.scrollTop:0;
    const body = showPanel('Hành trang', 'inventory'); inventorySignature = JSON.stringify([world.bag, world.box, world.worn]);
    const tabs = el('div', '', 'panel-tabs');
    for (const [where, name] of [['bag', 'Túi đồ'], ['worn', 'Trang bị'], ['box', 'Rương']] as const) tabs.append(button(name, () => { inventoryLocation = where; selectedSlot = -1; inventory(); }, where === inventoryLocation ? 'active' : ''));
    body.append(tabs); const grid = el('div', '', 'inventory-grid');
    world[inventoryLocation].forEach((item, slot) => {
      const cell = button('', () => { selectedSlot = slot; inventory(); }, `item-slot${slot === selectedSlot ? ' selected' : ''}`);
      cell.setAttribute('aria-label', item ? `${catalog.items[item.id]?.name ?? 'Vật phẩm'} · ô ${slot + 1}` : `Ô ${slot + 1} trống`);
      if (item) {
        const template = catalog.items[item.id], img = new Image(); renderer.assets.bind(img, `icons/${template?.icon ?? item.id}.png`); img.alt = '';
        const label = el('span', template?.name ?? `Vật phẩm ${item.id}`, 'item-row-name');
        const option = item.options[0];
        label.append(el('small', option ? (catalog.options[option.id] ?? 'Chỉ số: #').replace('#', format(option.param)) : item.info));
        cell.append(img, el('small', item.count > 1 ? format(item.count) : ''), label);
      }
      grid.append(cell);
    }); body.append(grid);
    const selected = world[inventoryLocation][selectedSlot];
    if (selected) {
      const template = catalog.items[selected.id], detail = el('div', '', 'item-detail');
      detail.append(el('strong', template?.name ?? `Vật phẩm #${selected.id}`), el('p', selected.description || template?.description || selected.info));
      selected.options.forEach(option => detail.append(el('p', (catalog.options[option.id] ?? `Chỉ số ${option.id}: #`).replace('#', format(option.param)))));
      const act = (fn: () => void) => { fn(); if (world.demo) inventory(); else { toast('Đã gửi yêu cầu, chờ server xác nhận.'); } };
      if (inventoryLocation === 'bag') detail.append(button(template && template.type <= 4 ? 'Mặc trang bị' : 'Sử dụng', () => act(() => {
        if (world.demo) { if (selected.id === 13) { world.player.hp = world.player.maxHp; world.player.mp = world.player.maxMp; if (--selected.count <= 0) world.bag[selectedSlot] = null; toast('Đã hồi phục HP và KI.'); } else toast('Vật phẩm này chỉ xem được trong bản chơi thử.'); }
        else session.useItem(selectedSlot, !!template && template.type >= 0 && template.type <= 4);
      })));
      if (inventoryLocation === 'bag' && !world.demo) detail.append(button('Cất vào rương', () => act(() => session.transfer(1, selectedSlot))));
      if (inventoryLocation === 'worn') detail.append(button('Tháo vào túi', () => act(() => session.transfer(5, selectedSlot))));
      if (inventoryLocation === 'box') detail.append(button('Lấy vào túi', () => act(() => session.transfer(0, selectedSlot))));
      detail.append(button('Đóng',()=>{selectedSlot=-1;inventory();})); body.append(detail);
    } else body.append(el('p', `${world[inventoryLocation].filter(Boolean).length}/${world[inventoryLocation].length} ô đang sử dụng`, 'panel-note'));
    panelBody.scrollTop=scroll;
  }
  function character() {
    const body = showPanel('Nhân vật', 'character'), p = world.player, grid = el('div', '', 'stats-grid');
    body.append(el('p', `${p.name} · ${['Trái Đất', 'Namếc', 'Xayda'][p.gender]}`));
    for (const [label, value] of [['Sức mạnh', p.power], ['Tiềm năng', p.potential], ['HP', p.maxHp], ['KI', p.maxMp], ['Sức đánh', p.damage], ['Giáp', p.defense]]) { const stat = el('div', '', 'stat'); stat.append(el('small', String(label)), el('strong', format(Number(value)))); grid.append(stat); }
    body.append(grid, el('p', 'Kỹ năng đã học', 'panel-note')); for (const id of p.skills) { const skill = catalog.skills[id]; if (skill) body.append(el('p', `${skill.name} · cấp ${skill.point}`)); }
  }
  function quest() {
    const body = showPanel('Nhiệm vụ', 'quest'), task = world.task;
    if (!task) { body.append(el('p', 'Chưa nhận nhiệm vụ từ server.')); return; }
    body.append(el('strong', task.name), el('p', task.detail));
    task.steps.forEach((step, index) => { const row = el('div', `${index < task.index ? '✓' : index === task.index ? '◆' : '○'} ${step.title}`, `quest-step${index === task.index ? ' current' : ''}`); if (index === task.index && step.hint) row.append(el('p', step.hint, 'panel-note')); body.append(row); });
  }
  function maps() {
    const body = showPanel('Bản đồ khu vực', 'maps'), grid = el('div', '', 'map-grid');
    body.append(el('p', `${world.mapName} · Khu ${world.zone}`), el('p', 'Chọn cổng để di chuyển tới đó. Chạm cổng ở mép bản đồ để qua khu vực kế tiếp.', 'panel-note'));
    for (const waypoint of world.waypoints) grid.append(button(waypoint.name.replace(/\\/g, ''), () => { const bounds = waypoint.bounds; target = { x: (bounds[0] + bounds[2]) / 2, y: bounds[3] }; autoAttack=false;closePanel(); }));
    body.append(grid);
  }
  function openPanel(name: string) { if (name === 'inventory') inventory(); else if (name === 'character') character(); else if (name === 'quest') quest(); }
  document.querySelectorAll<HTMLButtonElement>('[data-panel]').forEach(b => b.onclick = () => openPanel(b.dataset.panel!));
  $('quest-open').onclick = quest; $('map-button').onclick = maps;
  function skillList() { return world.player.skills.map(id => ({ id, ...catalog.skills[id] })).filter(s => s.name).slice(0, 5); }
  function renderSkills() {
    const list = skillList(); $('skills').replaceChildren();
    list.forEach((skill, index) => { const b = button('', () => { skillIndex = index; renderSkills(); attack(); }, `skill${index === skillIndex ? ' selected' : ''}`); b.title = `${skill.name} (${index + 1})`; b.setAttribute('aria-label', skill.name); const image = new Image(); renderer.assets.bind(image, `icons/${skill.icon}.png`); image.alt = ''; b.append(image, el('kbd', String(index + 1)), el('span', '', 'cooldown')); $('skills').append(b); });
    if (!list.length) $('skills').append(el('span', 'Chưa học kỹ năng', 'panel-note'));
  }
  function updateHud() {
    const p = world.player;
    $('player-name').textContent = p.name; $('hp-fill').style.width = `${Math.max(0, Math.min(100, p.hp / Math.max(1, p.maxHp) * 100))}%`; $('mp-fill').style.width = `${Math.max(0, Math.min(100, p.mp / Math.max(1, p.maxMp) * 100))}%`;
    $('hp-label').textContent = `${format(p.hp)} / ${format(p.maxHp)}`; $('mp-label').textContent = `${format(p.mp)} / ${format(p.maxMp)}`;
    $('gold').textContent = format(p.gold); $('gems').textContent = format(p.gems); $('power').textContent = `Sức mạnh: ${format(p.power)}`;
    $('map-name').textContent = world.mapName; $('zone').textContent = `${['Trái Đất', 'Namếc', 'Xayda'][world.planet] ?? 'Vũ trụ'} · Khu ${world.zone}`;
    const task = world.task; $('quest-name').textContent = task?.name ?? 'Hành trình bắt đầu'; $('quest-step').textContent = task?.steps[task.index]?.title ?? 'Khám phá thế giới Ngọc Rồng.';
    const portrait = $<HTMLCanvasElement>('portrait'), ctx = portrait.getContext('2d')!; ctx.clearRect(0, 0, 80, 80); ctx.imageSmoothingEnabled = false;
    const part = catalog.parts[p.head]?.frames[0], image = part ? renderer.assets.image(`icons/${part[0]}.png`) : null;
    if (image) { const iw = image.naturalWidth / renderer.assets.scale, ih = image.naturalHeight / renderer.assets.scale; ctx.drawImage(image, 40 - iw, 47 - ih, iw * 2, ih * 2); }
    document.querySelectorAll<HTMLElement>('.cooldown').forEach((c, index) => {const until=cooldowns.get(world.player.skills[index])??0;c.textContent=until>performance.now()?((until-performance.now())/1000).toFixed(1):'';});
    if (activePanel === 'inventory' && JSON.stringify([world.bag, world.box, world.worn]) !== inventorySignature) inventory();
  }
  function talk(id: number) {
    if (!world.demo) { session.talk(id); return; }
    const npc = world.npcs.get(id); if (!npc) return;
    const body = showPanel(npc.name);
    body.append(el('p', id === 7 ? 'Chào chiến binh! Hãy luyện tập với Mộc nhân ở phía bên phải. Dùng phím J để đánh, Space để nhảy. Khi đã sẵn sàng, đi qua cổng tới Đồi hoa cúc nhé.' : 'Chào mừng con trở về. Hãy tiếp tục rèn luyện để trở thành một chiến binh mạnh mẽ!'));
    body.append(button('Mình hiểu rồi', () => { if (world.task && world.task.index === 0) { world.task.index = 1; toast('Nhiệm vụ mới: Đánh bại 3 Mộc nhân.'); } closePanel(); }));
  }
  function interact() {
    if (!world.ready || panel.open) return;
    const p = world.player;
    if (tryPortal(true)) return;
    const npc = [...world.npcs.values()].sort((a, b) => Math.abs(a.x - p.x) - Math.abs(b.x - p.x))[0];
    if (npc && Math.hypot(npc.x - p.x, npc.y - p.y) < 65) { talk(npc.id); return; }
    const loot = [...world.loot.values()].find(item => Math.hypot(item.x - p.x, item.y - p.y) < 55);
    if (loot) { pickup(loot.id); return; }
    toast('Đứng gần NPC, vật phẩm hoặc cổng để tương tác.');
  }
  function tryPortal(explicit=false) {
    const p=world.player,now=performance.now();
    if(world.changingMap||now<nextPortal||!world.tiles)return false;
    const portal=world.waypoints.find(w=>inWaypoint(p,w)&&(!w.enter||explicit));
    if(!portal)return false;
    nextPortal=now+1200;target=null;autoAttack=false;keys.clear();
    if(world.demo) {
      const destination=world.tiles.waypoints.find(w=>w.name===portal.name)?.go_map;
      if(destination!=null)void demoMap(destination,portal.bounds[0]<35?1100:60);
    } else {
      session.move(p.x,p.y);world.changingMap=true;session.changeMap(portal.offline);
      window.setTimeout(()=>{if(world.changingMap){world.changingMap=false;toast('Chưa chuyển được bản đồ. Thử đi vào cổng lại.');}},8000);
    }
    return true;
  }
  function pickup(id: number) {
    const item = world.loot.get(id); if (!item) return;
    if (world.demo) { world.loot.delete(id); world.player.gold += 50; toast('Nhặt được 50 vàng trong bản chơi thử.'); }
    else session.pickup(id);
  }
  function attack() {
    if (!world.ready || world.changingMap || panel.open || world.player.hp <= 0) return;
    const p = world.player, skill = skillList()[skillIndex];
    if (!skill || performance.now() < (cooldowns.get(skill.id)??0)) return;
    let mob = world.mobs.get(renderer.selected);
    if (!mob || mob.hp <= 0) mob = [...world.mobs.values()].filter(m => m.hp > 0).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    if (!mob) { toast('Chưa có mục tiêu ở gần.'); return; }
    renderer.selected = mob.id;
    autoAttack=true;
    const rangeX=skill.dx??(skill.template_id===1?160:40), rangeY=skill.dy??40;
    if (Math.abs(mob.x-p.x)>rangeX || Math.abs(mob.y-p.y)>rangeY) { target = { x: mob.x - (Math.sign(mob.x - p.x)||p.direction) * Math.max(12,rangeX-10), y: mob.y, mob: mob.id }; return; }
    target=null;
    p.direction = mob.x >= p.x ? 1 : -1;
    const mana=skill.manaType===1?Math.floor(p.maxMp*skill.mana_use/100):skill.manaType===2?1:skill.mana_use;
    if (p.mp < mana) { autoAttack=false;toast('Không đủ KI.'); return; }
    const frames=(p.airborne?catalog.skillPaintAir:catalog.skillPaint)?.[skill.id],duration=(frames?.length??15)*STEP;
    cooldowns.set(skill.id,performance.now()+Math.max(duration*1000,skill.cool_down));lastAttack=performance.now();
    renderer.attacks.push({ skillId: skill.id, x: p.x, y: p.y, life: duration, duration, direction: p.direction, ranged: rangeX>80,airborne:p.airborne,target:mob.id });
    if (!world.demo) { session.move(p.x,p.y);session.attack(mob.id, skill.template_id); return; }
    p.mp -= mana; const amount = Math.min(mob.hp, rangeX>80 ? 50 : 25); mob.hp -= amount; renderer.damage(mob.x, mob.y - 40, amount);
    if (mob.hp <= 0) {
      world.loot.set(mob.id, { id: mob.id, template: 0, x: mob.x, y: mob.y, owner: -1 }); p.power += 100; p.potential += 50;
      if (world.task?.index === 1 && ++world.task.count >= 3) { world.task.index = 2; toast('Đã hoàn thành luyện tập. Hãy tới Đồi hoa cúc!'); }
      const map = world.mapId, dead = mob; window.setTimeout(() => { if (world.demo && world.mapId === map && world.mobs.get(dead.id) === dead) dead.hp = dead.maxHp; }, 7000);
    }
  }
  $('touch-interact').onclick = interact; $('touch-attack').onclick = attack;
  const joystick = $('joystick');
  let stickPointer: number | null = null;
  const resetStick = () => {
    stickPointer = null;
    for (const key of ['ArrowLeft', 'ArrowRight', 'Space']) keys.delete(key);
    joystick.style.setProperty('--stick-x', '0px'); joystick.style.setProperty('--stick-y', '0px');
  };
  const moveStick = (event: PointerEvent) => {
    if (stickPointer !== event.pointerId) return;
    const rect = joystick.getBoundingClientRect(), radius = rect.width * 28 / 100;
    const dx = event.clientX - rect.left - rect.width / 2, dy = event.clientY - rect.top - rect.height / 2;
    const distance = Math.hypot(dx, dy), factor = Math.min(1, radius / (distance || 1));
    joystick.style.setProperty('--stick-x', `${Math.round(dx * factor)}px`);
    joystick.style.setProperty('--stick-y', `${Math.round(dy * factor)}px`);
    for (const key of ['ArrowLeft', 'ArrowRight', 'Space']) keys.delete(key);
    if (dx < -8) keys.add('ArrowLeft');
    if (dx > 8) keys.add('ArrowRight');
    if (dy < -12) keys.add('Space');
    target = null;autoAttack=false;
  };
  joystick.onpointerdown = event => {
    if (stickPointer !== null || !world.ready || panel.open) return;
    event.preventDefault(); $('world').focus(); joystick.setPointerCapture(event.pointerId); stickPointer = event.pointerId; moveStick(event);
  };
  joystick.onpointermove = moveStick;
  joystick.onpointerup = joystick.onpointercancel = event => { if (event.pointerId === stickPointer) resetStick(); };
  joystick.onlostpointercapture = resetStick;
  window.addEventListener('blur', resetStick);
  document.addEventListener('visibilitychange', resetStick);
  $('world').addEventListener('pointerdown', event => {
    if (!world.ready || panel.open) return;
    const point = renderer.screenPoint(event.clientX, event.clientY), hit = renderer.hit(point.x, point.y);
    if (hit?.type === 'mob') { renderer.selected = hit.id; attack(); }
    else if (hit?.type === 'npc') { const npc = world.npcs.get(hit.id)!; if (Math.hypot(npc.x - world.player.x, npc.y - world.player.y) < 65) talk(hit.id); else target = { x: npc.x - 35, y: npc.y, npc: hit.id }; }
    else if (hit?.type === 'loot') { const loot = world.loot.get(hit.id)!; if (Math.hypot(loot.x - world.player.x, loot.y - world.player.y) < 55) pickup(hit.id); else target = { ...loot, loot: hit.id }; }
    else { autoAttack=false;target = { x: point.x, y: point.y<world.player.y-35?point.y:renderer.ground(point.x,world.player.y) }; }
    $('world').focus();
  });
  window.addEventListener('keydown', event => {
    if (event.code === 'Escape') { if (panel.open) closePanel(); else { target = null; renderer.selected = -1;autoAttack=false; } return; }
    if (inputActive() || !world.ready || panel.open) return;
    if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter'].includes(event.code)) event.preventDefault();
    keys.add(event.code);
    if (event.repeat) return;
    if (event.code === 'KeyB') inventory(); else if (event.code === 'KeyC') character(); else if (event.code === 'KeyT') quest(); else if (event.code === 'KeyM') maps();
    else if (event.code === 'KeyE') interact();
    else if (event.code === 'Enter') $<HTMLInputElement>('chat').focus();
    else if (event.code === 'KeyJ') attack();
    else if (/^Digit[1-5]$/.test(event.code)) { skillIndex = Math.min(Number(event.code.slice(-1)) - 1, skillList().length - 1); renderSkills(); attack(); }
  });
  window.addEventListener('keyup', event => keys.delete(event.code)); window.addEventListener('blur', () => { keys.clear(); world.player.moving = false; }); document.addEventListener('visibilitychange', () => keys.clear());
  $('chat-form').onsubmit = event => { event.preventDefault(); const field = $<HTMLInputElement>('chat'); if (field.value.trim()) { if (world.demo) log(world.player.name, field.value); else session.chat(field.value); } field.value = ''; $('world').focus(); };

  function move(dt: number, now: number) {
    const p = world.player; if (!world.ready || !world.tiles || world.changingMap || p.hp <= 0) { p.moving = false;accumulator=0; return; }
    const blocked=panel.open||inputActive();
    const left = !blocked&&(keys.has('KeyA') || keys.has('ArrowLeft')), right = !blocked&&(keys.has('KeyD') || keys.has('ArrowRight'));
    let horizontal = (right ? 1 : 0) - (left ? 1 : 0);
    if (horizontal) {target = null;autoAttack=false;}
    if (target && !horizontal && !blocked) {
      if (Math.abs(target.x - p.x) > 5) horizontal = Math.sign(target.x - p.x);
      else if(Math.abs(target.y-p.y)<30) { const arrived = target; target = null; if (arrived.npc != null) talk(arrived.npc); if (arrived.mob != null) attack(); if (arrived.loot != null) pickup(arrived.loot); }
    }
    const up=!blocked&&(keys.has('Space')||keys.has('KeyW')||keys.has('ArrowUp')||!!target&&target.y<p.y-30);
    const down=!blocked&&(keys.has('KeyS')||keys.has('ArrowDown'));
    accumulator+=dt;
    while(accumulator>=STEP) {accumulator-=STEP;stepMovement(p,motion,world.tiles,catalog.collision[world.tile]??{},horizontal,up,down);}
    if (!world.demo && (p.x!==lastSentX||p.y!==lastSentY) && (now-lastMove>=200||Math.abs(p.x-lastSentX)>96||Math.abs(p.y-lastSentY)>24||!p.moving&&!p.airborne)) { session.move(p.x,p.y);lastMove=now;lastSentX=p.x;lastSentY=p.y; }
    if(!blocked) {
      if(tryPortal())return;
      const selected=world.mobs.get(renderer.selected);
      if(autoAttack&&(!selected||selected.hp<=0)){autoAttack=false;target=null;}
      if((keys.has('KeyJ')||autoAttack)&&now-lastAttack>100) attack();
    }
  }
  let previous = performance.now();
  function frame(now: number) { const dt = Math.min(0.05, (now - previous) / 1000); previous = now; move(dt, now); renderer.render(dt); if (now - lastHud > 120) { updateHud(); lastHud = now; } requestAnimationFrame(frame); }
  await previewWorld(); $('loading').hidden = true; requestAnimationFrame(frame);
}

void boot().catch(error => { $('loading').hidden = true; const fatal = el('section', '', 'fatal'); fatal.append(el('h2', 'Chưa tải được game'), el('p', error instanceof Error ? error.message : String(error)), button('Tải lại', () => location.reload())); $('game').append(fatal); });
