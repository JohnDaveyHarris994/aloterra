'use strict';

(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const mix = (a, b, t) => a + (b - a) * t;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const ICON_GLYPHS = {
    pickaxe: '⚒', axe: '♠', hoe: '⌁', hammer: '⚒', wrench: '⚙', multitool: '⌘', sword: '⚔', spear: '↗',
    torch: '♨', berry: '●', bread: '◒', wood: '▰', plank: '▱', stone: '◆', 'iron-ore': '⬟', steel: '▰',
    glass: '◇', wire: '∿', gear: '⚙', seed: '✳', rope: '∿', 'wall-kit': '▦', coal: '◈', 'sand-pile': '·',
    sign: '▤', chest: '▣', workbench: '⌑', furnace: '♨', campfire: '♨', lamp: '☼', button: '●', lever: '⌁',
    timer: '◷', 'gate-and': '∧', 'gate-or': '∨', 'gate-not': '¬', 'pressure-plate': '⊟', window: '▧', door: '▯',
    terminal: '▣', relay: '↔', barrel: '◉', spikes: '⌃', 'wood-wall': '▦', 'stone-wall': '▦', 'stone-floor': '▦',
    'wood-floor': '▤', 'deep-water': '≈', 'shallow-water': '≈', 'berry-bush': '✿', 'oak-tree': '♣', flower: '✿',
    rabbit: '◕', crystal: '✧', 'ore-vein': '◆', 'coal-vein': '◈', 'sand-drift': '﹏', player: '●',
    'keypad-door': '▣', 'iron-pickaxe': '⚒', 'iron-ingot': '▰'
  };
  const COLOR_SWATCHES = ['#66b6e3', '#d98967', '#a78bdd', '#9bc77a'];
  const STORAGE = {
    nickname: 'aloterra.nickname',
    color: 'aloterra.color',
    style: 'aloterra.style',
    playerToken: 'aloterra.playerToken'
  };

  const dom = {
    login: $('#login-screen'),
    game: $('#game-screen'),
    joinForm: $('#join-form'),
    nickname: $('#nickname-input'),
    color: $('#color-input'),
    style: $('#style-input'),
    adminKey: $('#admin-key-input'),
    connectionStatus: $('#connection-status'),
    statusDot: $('#status-dot'),
    canvas: $('#world-canvas'),
    minimap: $('#minimap'),
    healthValue: $('#health-value'),
    healthFill: $('#health-fill'),
    hungerValue: $('#hunger-value'),
    hungerFill: $('#hunger-fill'),
    worldLabel: $('#world-label'),
    clockLabel: $('#clock-label'),
    weatherLabel: $('#weather-label'),
    playerCount: $('#player-count'),
    playersCountSmall: $('#players-count-small'),
    playersList: $('#players-list'),
    mapCoordinates: $('#map-coordinates'),
    hotbar: $('#hotbar'),
    chatFeed: $('#chat-feed'),
    chatForm: $('#chat-form'),
    chatInput: $('#chat-input'),
    chatChannel: $('#chat-channel'),
    interactionPrompt: $('#interaction-prompt'),
    crosshair: $('#crosshair'),
    inventoryPanel: $('#inventory-panel'),
    inventoryGrid: $('#inventory-grid'),
    capacity: $('#inventory-capacity'),
    recipeList: $('#recipe-list'),
    buildPanel: $('#build-panel'),
    buildSearch: $('#build-search'),
    buildList: $('#build-list'),
    buildSelection: $('#build-selection'),
    adminPanel: $('#admin-panel'),
    adminToggle: $('#admin-toggle'),
    adminPrototypeList: $('#admin-prototype-list'),
    adminSearch: $('#admin-search'),
    giveCount: $('#admin-give-count'),
    giveButton: $('#admin-give-button'),
    pvpToggle: $('#pvp-toggle'),
    toastStack: $('#toast-stack'),
    disconnectBanner: $('#disconnect-banner'),
    signDialog: $('#sign-dialog'),
    signForm: $('#sign-form'),
    signText: $('#sign-text'),
    signPreview: $('#sign-preview'),
    signLimit: $('#sign-limit'),
    codeDialog: $('#code-dialog'),
    codeForm: $('#code-form'),
    codeTitle: $('#code-title'),
    codeDescription: $('#code-description'),
    currentCode: $('#current-code-input'),
    newCode: $('#new-code-input'),
    toggleCode: $('#toggle-code-input'),
    currentCodeLabel: $('#current-code-label'),
    newCodeLabel: $('#new-code-label'),
    toggleCodeLabel: $('#toggle-code-label'),
    codeConfigure: $('#code-configure'),
    codeSubmit: $('#code-submit'),
    containerDialog: $('#container-dialog'),
    containerTitle: $('#container-title'),
    containerPlayerGrid: $('#container-player-grid'),
    containerStorageGrid: $('#container-storage-grid')
  };

  const ctx = dom.canvas.getContext('2d', { alpha: false });
  const minimapCtx = dom.minimap.getContext('2d');
  const minimapBase = document.createElement('canvas');
  const minimapBaseCtx = minimapBase.getContext('2d', { alpha: false });
  const lightingCanvas = document.createElement('canvas');
  const lightingCtx = lightingCanvas.getContext('2d');
  const state = {
    socket: null,
    connected: false,
    joined: false,
    admin: false,
    adminKey: '',
    isPvp: false,
    selfId: null,
    playerToken: localStorage.getItem(STORAGE.playerToken) || '',
    nickname: localStorage.getItem(STORAGE.nickname) || '',
    color: localStorage.getItem(STORAGE.color) || COLOR_SWATCHES[0],
    style: localStorage.getItem(STORAGE.style) || 'wanderer',
    world: null,
    prototypes: new Map(),
    prototypeList: [],
    recipes: [],
    entities: new Map(),
    inventory: null,
    players: [],
    lighting: { timeOfDay: .3, daylight: 1, ambient: .8, weather: 'clear', lights: [] },
    camera: { x: 0, y: 0, zoom: 1 },
    minimapBaseWorld: null,
    minimapRenderedAt: 0,
    pointer: { x: 0, y: 0, worldX: 0, worldY: 0, inside: false },
    pressed: new Set(),
    lastInputSent: { x: 0, y: 0 },
    inputSeq: 0,
    worldSnapshotInterval: 66,
    particles: [],
    hoveredId: null,
    selectedBuild: null,
    placementMode: null,
    linkSource: null,
    signTarget: null,
    codeTarget: null,
    containerTarget: null,
    containerData: null,
    containerSelection: null,
    inventoryDragFrom: null,
    chatChannel: 'local',
    currentTab: 'inventory-view',
    canvasRect: null,
    dpr: 1,
    cssWidth: window.innerWidth,
    cssHeight: window.innerHeight,
    lastFrameAt: performance.now(),
    lastWorldStateAt: performance.now(),
    renderAccumulator: 0,
    inputTimer: null,
    animationFrame: null,
    activeModal: null,
    lastNotice: null,
    gameLoopStarted: false
  };

  dom.nickname.value = state.nickname;
  dom.color.value = isHexColor(state.color) ? state.color : COLOR_SWATCHES[0];
  dom.style.value = state.style;
  setSelectedSwatch(dom.color.value);
  dom.chatChannel.textContent = 'РЯДОМ';
  dom.chatChannel.title = 'Локальный радиус';
  refreshServerStatus();

  function isHexColor(value) { return /^#[\da-f]{6}$/i.test(String(value ?? '')); }
  function proto(id) { return state.prototypes.get(id); }
  function selectedSlot() { return state.inventory?.slots?.[state.inventory.selected] ?? null; }
  function selectedPrototype() { const slot = selectedSlot(); return slot ? proto(slot.prototypeId) : null; }
  function toolHasTag(tag) { return selectedPrototype()?.components?.Tool?.tags?.includes(tag) ?? false; }
  function isLinkToolHeld() { return toolHasTag('logic-link'); }
  function styleLabel(value) { return ({ wanderer: 'ПУТНИК', mechanic: 'МЕХАНИК', botanist: 'БОТАНИК', cartographer: 'КАРТОГРАФ' })[value] ?? 'ИССЛЕДОВАТЕЛЬ'; }

  function refreshServerStatus() {
    fetch('/api/health', { cache: 'no-store' })
      .then((response) => { if (!response.ok) throw new Error('Нет ответа'); return response.json(); })
      .then((health) => {
        dom.connectionStatus.textContent = `Мир ${health.worldId} · ${health.players} игроков · ${health.tickRate} TPS`;
        dom.statusDot.classList.remove('offline');
      })
      .catch(() => {
        dom.connectionStatus.textContent = 'Нет связи с сервером';
        dom.statusDot.classList.add('offline');
      });
  }

  $$('.swatch').forEach((button) => button.addEventListener('click', () => {
    dom.color.value = button.dataset.color;
    state.color = button.dataset.color;
    setSelectedSwatch(state.color);
  }));
  dom.color.addEventListener('input', () => { state.color = dom.color.value; setSelectedSwatch(state.color); });
  dom.style.addEventListener('change', () => { state.style = dom.style.value; });

  function setSelectedSwatch(color) {
    $$('.swatch').forEach((button) => button.classList.toggle('selected', button.dataset.color.toLowerCase() === color.toLowerCase()));
  }

  dom.joinForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const nickname = dom.nickname.value.trim().replace(/\s+/g, ' ');
    if (nickname.length < 2) return showLoginError('Ник должен быть не короче двух символов.');
    state.nickname = nickname;
    state.color = dom.color.value;
    state.style = dom.style.value;
    state.adminKey = dom.adminKey.value.trim();
    localStorage.setItem(STORAGE.nickname, state.nickname);
    localStorage.setItem(STORAGE.color, state.color);
    localStorage.setItem(STORAGE.style, state.style);
    connectAndJoin();
  });

  function showLoginError(message) {
    dom.connectionStatus.textContent = message;
    dom.statusDot.classList.add('offline');
  }

  function connectAndJoin() {
    dom.connectionStatus.textContent = 'Подключаемся к серверу…';
    dom.statusDot.classList.remove('offline');
    dom.joinForm.querySelector('button[type="submit"]').disabled = true;
    if (!window.io) {
      showLoginError('Socket.IO не загрузился. Обнови страницу и проверь сервер.');
      dom.joinForm.querySelector('button[type="submit"]').disabled = false;
      return;
    }
    if (state.socket) state.socket.disconnect();
    const socket = window.io({ transports: ['websocket', 'polling'], reconnection: true, reconnectionAttempts: 12, timeout: 10000 });
    state.socket = socket;

    socket.on('connect', () => {
      state.connected = true;
      dom.connectionStatus.textContent = 'Сервер на связи · входим в мир…';
      socket.emit('player:join', {
        nickname: state.nickname,
        appearance: { color: state.color, style: state.style },
        ...(state.playerToken ? { playerToken: state.playerToken } : {})
      }, (result) => {
        if (!result?.ok) {
          showLoginError(result?.error ?? 'Не удалось войти в мир.');
          dom.joinForm.querySelector('button[type="submit"]').disabled = false;
        }
      });
    });

    socket.on('connect_error', () => {
      dom.connectionStatus.textContent = 'Повторная попытка подключения…';
      dom.statusDot.classList.add('offline');
    });
    socket.io.on('reconnect_failed', () => {
      if (state.joined) return;
      dom.connectionStatus.textContent = 'Не удалось подключиться. Проверь адрес и сервер.';
      dom.statusDot.classList.add('offline');
      dom.joinForm.querySelector('button[type="submit"]').disabled = false;
    });
    socket.on('disconnect', () => {
      state.connected = false;
      if (state.joined) dom.disconnectBanner.classList.remove('hidden');
      else {
        dom.connectionStatus.textContent = 'Связь потеряна · повторяем подключение…';
        dom.statusDot.classList.add('offline');
        dom.joinForm.querySelector('button[type="submit"]').disabled = false;
      }
    });
    socket.on('reconnect', () => { if (state.joined) socket.emit('world:request'); });
    socket.on('player:joined', onPlayerJoined);
    socket.on('world:init', onWorldInit);
    socket.on('world:state', onWorldState);
    socket.on('world:tile', onWorldTile);
    socket.on('world:events', onWorldEvents);
    socket.on('player:inventory', ({ inventory }) => { state.inventory = inventory; renderHotbar(); renderInventory(); renderContainer(); });
    socket.on('chat:message', appendChatMessage);
    socket.on('server:notice', (notice) => showNotice(notice?.message, notice?.ok ? 'success' : 'error'));
    socket.on('server:error', ({ message }) => showNotice(message, 'error'));
    socket.on('admin:authenticated', (payload) => enableAdmin(payload?.state));
    socket.on('admin:state', (payload) => updateAdminState(payload));
    socket.on('craft:available', (payload) => { if (payload?.recipes) state.recipes = payload.recipes; renderRecipes(); openPanel(dom.inventoryPanel); switchTab('craft-view'); });
    socket.on('container:opened', openContainer);
    socket.on('container:updated', ({ targetId, container }) => { if (targetId === state.containerTarget) { state.containerData = container; renderContainer(); } });
    socket.on('sign:read', openSignEditor);
    socket.on('world:reloaded', ({ reason }) => { state.entities.clear(); state.linkSource = null; state.selectedBuild = null; showNotice(reason === 'reset' ? 'Создан новый мир.' : 'Мир загружен.', 'success'); });

    socket.on('player:joined', (payload) => {
      if (state.adminKey) socket.emit('admin:authenticate', { key: state.adminKey });
    });
  }

  function onPlayerJoined(payload) {
    state.selfId = payload.id;
    state.playerToken = payload.playerToken;
    localStorage.setItem(STORAGE.playerToken, state.playerToken);
    dom.joinForm.querySelector('button[type="submit"]').disabled = false;
    dom.login.classList.add('hidden');
    dom.game.classList.remove('hidden');
    dom.worldLabel.textContent = payload.worldId?.toUpperCase() ?? 'WORLD';
    dom.disconnectBanner.classList.add('hidden');
    state.joined = true;
    startGameLoop();
    dom.canvas.focus({ preventScroll: true });
  }

  function onWorldInit(data) {
    if (!data?.world) return;
    state.world = data.world;
    state.minimapBaseWorld = null;
    state.selfId = data.self?.id ?? state.selfId;
    state.prototypes.clear();
    state.prototypeList = data.prototypes?.prototypes ?? [];
    for (const prototype of state.prototypeList) state.prototypes.set(prototype.id, prototype);
    state.recipes = state.prototypeList.filter((prototype) => prototype.type === 'recipe');
    state.entities.clear();
    for (const entity of data.entities ?? []) state.entities.set(entity.id, createRecord(entity));
    if (data.self && !state.entities.has(data.self.id)) state.entities.set(data.self.id, createRecord(data.self));
    if (data.inventory) state.inventory = data.inventory;
    state.players = data.players ?? [];
    state.lighting = { ...state.lighting, ...(data.world.settings ?? {}) };
    state.lighting.ambient = data.world.settings?.ambient ?? state.lighting.ambient;
    updateWorldHud();
    dom.worldLabel.textContent = (data.world.id ?? 'ALOTERRA').toUpperCase();
    state.camera.x = data.self?.x ?? data.world.width / 2;
    state.camera.y = data.self?.y ?? data.world.height / 2;
    renderHotbar();
    renderInventory();
    renderRecipes();
    renderBuildList();
    updatePlayers(data.players ?? []);
    updateVitals(state.entities.get(state.selfId));
    resizeCanvas();
    dom.disconnectBanner.classList.add('hidden');
    if (data.self) appendSystemLine(`Ты вошёл в ${data.world.id}. ${styleLabel(state.style)} готов к исследованию.`);
    startGameLoop();
  }

  $('#leave-button').addEventListener('click', leaveWorld);
  $('#use-button').addEventListener('click', useSelectedItem);

  function leaveWorld() {
    state.joined = false;
    stopGameLoop();
    state.connected = false;
    state.admin = false;
    state.selfId = null;
    state.world = null;
    state.inventory = null;
    state.entities.clear();
    state.players = [];
    state.pressed.clear();
    state.linkSource = null;
    state.selectedBuild = null;
    state.placementMode = null;
    state.adminPrototypeList = [];
    state.socket?.disconnect();
    state.socket = null;
    closePanels();
    if (dom.signDialog.open) dom.signDialog.close();
    if (dom.codeDialog.open) dom.codeDialog.close();
    if (dom.containerDialog.open) dom.containerDialog.close();
    dom.adminToggle.classList.add('hidden');
    dom.disconnectBanner.classList.add('hidden');
    dom.game.classList.add('hidden');
    dom.login.classList.remove('hidden');
    dom.joinForm.querySelector('button[type="submit"]').disabled = false;
    refreshServerStatus();
  }

  function createRecord(entity) {
    const now = performance.now();
    return { ...entity, renderX: entity.x, renderY: entity.y, fromX: entity.x, fromY: entity.y, targetX: entity.x, targetY: entity.y, receivedAt: now, snapshotInterval: state.worldSnapshotInterval };
  }

  function onWorldState(snapshot) {
    if (!snapshot) return;
    const now = performance.now();
    const interval = clamp(now - state.lastWorldStateAt, 35, 180);
    state.lastWorldStateAt = now;
    const received = new Set();
    for (const entity of snapshot.entities ?? []) {
      received.add(entity.id);
      const existing = state.entities.get(entity.id);
      if (existing) {
        existing.fromX = existing.renderX ?? existing.x;
        existing.fromY = existing.renderY ?? existing.y;
        existing.targetX = entity.x;
        existing.targetY = entity.y;
        existing.receivedAt = now;
        existing.snapshotInterval = interval;
        existing.x = entity.x;
        existing.y = entity.y;
        existing.rotation = entity.rotation;
        existing.type = entity.type;
        existing.components = entity.components ?? existing.components;
        existing.prototypeId = entity.prototypeId;
      } else {
        state.entities.set(entity.id, createRecord(entity));
      }
    }
    for (const [id, entity] of state.entities) {
      if (!received.has(id) && id !== state.selfId && entity.type !== 'player_avatar' && entity.components?.Player?.connected === false) continue;
      if (!received.has(id) && entity.id !== state.selfId && distance(entity, state.camera) > 55) state.entities.delete(id);
    }
    state.players = snapshot.players ?? state.players;
    state.lighting = snapshot.lighting ?? state.lighting;
    state.tick = snapshot.tick;
    updateWorldHud();
    updatePlayers(state.players);
    updateVitals(state.entities.get(state.selfId));
  }

  function onWorldTile(tile) {
    if (!state.world?.tiles || !Number.isInteger(tile?.x) || !Number.isInteger(tile?.y)) return;
    if (tile.x < 0 || tile.y < 0 || tile.y >= state.world.height || tile.x >= state.world.width) return;
    state.world.tiles[tile.y][tile.x] = tile.prototypeId;
    updateMinimapTile(tile.x, tile.y);
    renderMinimap(performance.now(), true);
  }

  function onWorldEvents(events) {
    for (const event of events ?? []) {
      if (event.type === 'entity:destroyed' || event.type === 'entity:harvested') burst(event.x, event.y, proto(event.prototypeId)?.visual?.color ?? '#c9d88e', 16);
      if (event.type === 'entity:spawned') burst(event.x, event.y, proto(event.prototypeId)?.visual?.color ?? '#c9d88e', 8);
      if (event.type === 'tile:changed') burst(event.x + .5, event.y + .5, proto(event.prototypeId)?.visual?.color ?? '#c9d88e', 7);
      if (event.type === 'combat:hit' || event.type === 'projectile:hit') {
        const target = state.entities.get(event.targetId);
        burst(target?.x ?? event.x ?? state.camera.x, target?.y ?? event.y ?? state.camera.y, '#e88d78', 9);
      }
      if (event.type === 'logic:signal' || event.type === 'trap:triggered') {
        const entity = state.entities.get(event.entityId);
        burst(entity?.x ?? event.x, entity?.y ?? event.y, '#a8d8bf', 8);
      }
      if (event.type === 'player:respawn') burst(event.x, event.y, '#d3df9d', 20);
      if (event.type === 'logic:linked') showNotice('Логические порты соединены.', 'success');
      if (event.type === 'logic:unlinked') showNotice('Соединение удалено.', 'success');
    }
  }

  function appendChatMessage(packet) {
    if (!packet) return;
    const line = document.createElement('div');
    line.className = 'chat-line';
    const channel = packet.channel === 'global' ? 'МИР' : 'РЯДОМ';
    const color = isHexColor(packet.color) ? packet.color : '#d6e1cf';
    line.innerHTML = `<span class="chat-channel-tag">[${channel}]</span><span class="chat-author" style="color:${color}">${escapeHtml(packet.author)}:</span> ${escapeHtml(packet.message)}`;
    dom.chatFeed.append(line);
    trimChat();
  }

  function appendSystemLine(message, isError = false) {
    const line = document.createElement('div');
    line.className = `chat-line system-line${isError ? ' error-line' : ''}`;
    line.textContent = `• ${message}`;
    dom.chatFeed.append(line);
    trimChat();
  }

  function trimChat() {
    while (dom.chatFeed.children.length > 80) dom.chatFeed.firstElementChild.remove();
    dom.chatFeed.scrollTop = dom.chatFeed.scrollHeight;
  }

  function showNotice(message, type = 'success') {
    if (!message) return;
    const now = performance.now();
    if (state.lastNotice?.message === message && state.lastNotice.type === type && now - state.lastNotice.at < 250) return;
    state.lastNotice = { message, type, at: now };
    appendSystemLine(message, type === 'error');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    dom.toastStack.append(toast);
    setTimeout(() => toast.remove(), 3100);
  }

  function updateWorldHud() {
    const time = Number(state.lighting?.timeOfDay ?? state.world?.settings?.timeOfDay);
    if (Number.isFinite(time)) {
      const fraction = ((time % 1) + 1) % 1;
      const minutes = Math.floor(((fraction + .25) % 1) * 24 * 60);
      const hour = Math.floor(minutes / 60).toString().padStart(2, '0');
      const minute = (minutes % 60).toString().padStart(2, '0');
      const daylight = Number(state.lighting?.daylight ?? Math.max(0, Math.sin(fraction * Math.PI * 2)));
      const phase = daylight > .42 ? 'ДЕНЬ' : daylight > .12 ? 'СУМЕРКИ' : 'НОЧЬ';
      dom.clockLabel.textContent = `${phase} · ${hour}:${minute}`;
    }
    const weather = String(state.lighting?.weather ?? state.world?.settings?.weather ?? 'clear').toLowerCase();
    dom.weatherLabel.textContent = ({ clear: 'ЯСНО', rain: 'ДОЖДЬ', fog: 'ТУМАН', storm: 'ШТОРМ', snow: 'СНЕГ' })[weather] ?? weather.toUpperCase();
  }

  function updateVitals(player) {
    const health = player?.components?.Health;
    const hunger = player?.components?.Hunger;
    const setVital = (value, maximum, fill, label) => {
      const max = Math.max(1, Number(maximum) || 100);
      const current = clamp(Number(value) || 0, 0, max);
      fill.style.width = `${(current / max) * 100}%`;
      label.textContent = `${Math.ceil(current)} / ${Math.ceil(max)}`;
    };
    if (health) setVital(health.current, health.max, dom.healthFill, dom.healthValue);
    if (hunger) setVital(hunger.current, hunger.max, dom.hungerFill, dom.hungerValue);
  }

  function updatePlayers(players) {
    const safePlayers = players ?? [];
    const count = safePlayers.length;
    dom.playerCount.textContent = `${count} ${count === 1 ? 'ИГРОК' : 'ИГРОКОВ'}`;
    dom.playersCountSmall.textContent = String(count).padStart(2, '0');
    dom.playersList.replaceChildren();
    for (const player of safePlayers) {
      const row = document.createElement('li');
      row.className = 'player-row';
      const color = isHexColor(player.color) ? player.color : '#80b9da';
      row.innerHTML = `<i class="player-dot" style="color:${color};background:${color}"></i><span>${escapeHtml(player.nickname)}${player.id === state.selfId ? ' · вы' : ''}</span>${player.isAdmin ? '<b class="admin-mark">✦</b>' : ''}`;
      dom.playersList.append(row);
    }
  }

  function startGameLoop() {
    if (state.gameLoopStarted) return;
    state.gameLoopStarted = true;
    state.animationFrame = requestAnimationFrame(frame);
    state.inputTimer = setInterval(sendInput, 50);
  }

  function stopGameLoop() {
    if (state.animationFrame !== null) cancelAnimationFrame(state.animationFrame);
    if (state.inputTimer !== null) clearInterval(state.inputTimer);
    state.animationFrame = null;
    state.inputTimer = null;
    state.gameLoopStarted = false;
  }

  function isMovementBlocked() {
    const focused = document.activeElement;
    if (focused && ['INPUT', 'TEXTAREA', 'SELECT'].includes(focused.tagName)) return true;
    if (dom.signDialog.open || dom.codeDialog.open || dom.containerDialog.open) return true;
    return [dom.inventoryPanel, dom.buildPanel, dom.adminPanel].some((panel) => !panel.classList.contains('hidden'));
  }

  function sendInput() {
    if (!state.socket?.connected || !state.joined) return;
    const blocked = isMovementBlocked();
    const x = blocked ? 0 : (state.pressed.has('KeyD') || state.pressed.has('ArrowRight') ? 1 : 0) - (state.pressed.has('KeyA') || state.pressed.has('ArrowLeft') ? 1 : 0);
    const y = blocked ? 0 : (state.pressed.has('KeyS') || state.pressed.has('ArrowDown') ? 1 : 0) - (state.pressed.has('KeyW') || state.pressed.has('ArrowUp') ? 1 : 0);
    if (x === state.lastInputSent.x && y === state.lastInputSent.y) return;
    state.lastInputSent = { x, y };
    state.socket.emit('player:input', { seq: ++state.inputSeq, x, y });
  }

  function frame(now) {
    if (!state.joined) { state.animationFrame = null; return; }
    const dt = clamp((now - state.lastFrameAt) / 1000, 0, .05);
    state.lastFrameAt = now;
    interpolateEntities(now);
    updatePredictedLocal(dt);
    updateCamera(dt);
    updatePointerWorld();
    renderWorld(now);
    renderMinimap();
    updateInteractionPrompt();
    state.animationFrame = requestAnimationFrame(frame);
  }

  function interpolateEntities(now) {
    for (const entity of state.entities.values()) {
      const alpha = clamp((now - entity.receivedAt) / (entity.snapshotInterval || state.worldSnapshotInterval), 0, 1);
      entity.renderX = mix(entity.fromX ?? entity.x, entity.targetX ?? entity.x, alpha);
      entity.renderY = mix(entity.fromY ?? entity.y, entity.targetY ?? entity.y, alpha);
    }
  }

  function updatePredictedLocal(dt) {
    const entity = state.entities.get(state.selfId);
    if (!entity || !state.inventory) return;
    const blocked = isMovementBlocked();
    const x = blocked ? 0 : (state.pressed.has('KeyD') || state.pressed.has('ArrowRight') ? 1 : 0) - (state.pressed.has('KeyA') || state.pressed.has('ArrowLeft') ? 1 : 0);
    const y = blocked ? 0 : (state.pressed.has('KeyS') || state.pressed.has('ArrowDown') ? 1 : 0) - (state.pressed.has('KeyW') || state.pressed.has('ArrowUp') ? 1 : 0);
    const length = Math.hypot(x, y) || 1;
    const speed = proto(entity.prototypeId)?.components?.Movement?.speed ?? 4.4;
    if (x || y) {
      const factor = speed * dt / length;
      entity.renderX = clamp((entity.renderX ?? entity.x) + x * factor, .3, state.world.width - .3);
      entity.renderY = clamp((entity.renderY ?? entity.y) + y * factor, .3, state.world.height - .3);
    }
  }

  function updateCamera(dt) {
    const player = state.entities.get(state.selfId);
    if (!player) return;
    const targetX = player.renderX ?? player.x;
    const targetY = player.renderY ?? player.y;
    const amount = 1 - Math.exp(-8 * dt);
    state.camera.x = mix(state.camera.x || targetX, targetX, amount);
    state.camera.y = mix(state.camera.y || targetY, targetY, amount);
  }

  function resizeCanvas() {
    const rect = dom.canvas.getBoundingClientRect();
    state.canvasRect = rect;
    state.dpr = Math.min(2, window.devicePixelRatio || 1);
    state.cssWidth = rect.width;
    state.cssHeight = rect.height;
    dom.canvas.width = Math.max(1, Math.floor(rect.width * state.dpr));
    dom.canvas.height = Math.max(1, Math.floor(rect.height * state.dpr));
    lightingCanvas.width = dom.canvas.width;
    lightingCanvas.height = dom.canvas.height;
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    renderMinimap();
  }
  window.addEventListener('resize', resizeCanvas);
  new ResizeObserver(resizeCanvas).observe(dom.canvas);

  function renderWorld(now) {
    if (!state.world) {
      ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
      ctx.fillStyle = '#101a18'; ctx.fillRect(0, 0, state.cssWidth, state.cssHeight); return;
    }
    const tileSize = 34 * state.camera.zoom;
    const offsetX = state.cssWidth / 2 - state.camera.x * tileSize;
    const offsetY = state.cssHeight / 2 - state.camera.y * tileSize;
    ctx.setTransform(state.dpr * tileSize, 0, 0, state.dpr * tileSize, state.dpr * offsetX, state.dpr * offsetY);
    ctx.imageSmoothingEnabled = true;

    const halfWorldW = state.cssWidth / (2 * tileSize) + 2;
    const halfWorldH = state.cssHeight / (2 * tileSize) + 2;
    const minX = Math.max(0, Math.floor(state.camera.x - halfWorldW));
    const maxX = Math.min(state.world.width - 1, Math.ceil(state.camera.x + halfWorldW));
    const minY = Math.max(0, Math.floor(state.camera.y - halfWorldH));
    const maxY = Math.min(state.world.height - 1, Math.ceil(state.camera.y + halfWorldH));
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const tileProto = proto(state.world.tiles[y]?.[x]);
        drawTile(tileProto, x, y, state.world.seed ?? 1);
      }
    }

    drawConnectionLines();
    const visible = [...state.entities.values()]
      .filter((entity) => entity.renderX >= minX - 2 && entity.renderX <= maxX + 2 && entity.renderY >= minY - 2 && entity.renderY <= maxY + 2)
      .sort((a, b) => layerOrder(a) - layerOrder(b) || a.renderY - b.renderY);
    for (const entity of visible) drawEntity(entity, now);
    drawBuildPreview();
    drawParticles(now);
    drawLighting(tileSize, offsetX, offsetY);
    drawNamesAndPrompts(tileSize);
  }

  function layerOrder(entity) {
    const layer = proto(entity.prototypeId)?.visual?.layer ?? entity.type;
    if (layer === 'ground') return 0;
    if (layer === 'item') return 2;
    if (layer === 'actor') return 4;
    return 3;
  }

  function drawTile(prototype, x, y, seed) {
    const visual = prototype?.visual ?? { color: '#33443d', icon: 'ground' };
    ctx.globalAlpha = 1;
    ctx.fillStyle = visual.color ?? '#33443d';
    ctx.fillRect(x, y, 1.006, 1.006);
    const n = hashNoise(x, y, seed);
    const color = shade(visual.color ?? '#33443d', n > .5 ? 8 : -7);
    ctx.globalAlpha = .12 + n * .1;
    ctx.fillStyle = color;
    ctx.fillRect(x + .08 + n * .55, y + .11 + hashNoise(y, x, seed + 43) * .68, .07, .07);
    if (String(visual.icon ?? '').includes('water')) {
      ctx.globalAlpha = .23;
      ctx.strokeStyle = '#b8e4e2'; ctx.lineWidth = .025;
      ctx.beginPath(); ctx.moveTo(x + .13, y + .35 + n * .2); ctx.quadraticCurveTo(x + .45, y + .2 + n * .2, x + .84, y + .36 + n * .2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + .08, y + .73); ctx.quadraticCurveTo(x + .44, y + .58, x + .75, y + .72); ctx.stroke();
    } else if (String(visual.icon ?? '').includes('grass') || String(visual.icon ?? '').includes('forest')) {
      ctx.globalAlpha = .16;
      ctx.strokeStyle = shade(visual.color ?? '#335844', 35); ctx.lineWidth = .028;
      ctx.beginPath(); ctx.moveTo(x + .24, y + .86); ctx.lineTo(x + .27, y + .74); ctx.moveTo(x + .28, y + .83); ctx.lineTo(x + .34, y + .72); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(8, 14, 13, .11)'; ctx.lineWidth = .015; ctx.strokeRect(x, y, 1, 1);
  }

  function drawEntity(entity, now) {
    const prototype = proto(entity.prototypeId);
    const visual = prototype?.visual ?? { color: '#b4bdab', layer: 'actor', icon: 'unknown' };
    const x = entity.renderX ?? entity.x;
    const y = entity.renderY ?? entity.y;
    const icon = String(visual.icon ?? 'object').toLowerCase();
    const scale = clamp(Number(visual.scale) || 1, .3, 2.5);
    const w = Math.max(.24, Number(entity.components?.Physics?.width) || Number(entity.components?.Physics?.radius ?? .28) * 2) * scale;
    const h = Math.max(.24, Number(entity.components?.Physics?.height) || Number(entity.components?.Physics?.radius ?? .28) * 2) * scale;
    const color = visual.color ?? '#aabb99';
    const isSelf = entity.id === state.selfId;
    const isHovered = entity.id === state.hoveredId;
    const isPlayer = Boolean(entity.components?.Player);
    const isOpen = entity.components?.Door?.open;
    const alpha = clamp(Number(visual.opacity ?? visual.alpha ?? 1), .15, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (isHovered) {
      ctx.strokeStyle = 'rgba(231, 238, 188, .75)'; ctx.lineWidth = .045;
      ctx.beginPath(); ctx.ellipse(x, y, Math.max(.39, w * .72), Math.max(.39, h * .72), 0, 0, Math.PI * 2); ctx.stroke();
    }
    if (isPlayer) drawPlayerAvatar(x, y, Math.max(.3, (entity.components?.Physics?.radius ?? .28) * 2), entity.components?.Appearance?.color ?? color, entity.components?.Appearance?.style ?? 'wanderer', isSelf);
    else if (icon.includes('tree') || icon.includes('oak')) drawTree(x, y, color, scale);
    else if (icon.includes('bush') || icon.includes('flower') || icon.includes('crop')) drawPlant(x, y, color, icon, entity.components?.Growth?.stage ?? 1);
    else if (icon.includes('door')) drawDoor(x, y, w, h, color, isOpen, entity.components?.Door?.locked);
    else if (icon.includes('window')) drawWindow(x, y, w, h, color);
    else if (icon.includes('wall')) drawWall(x, y, w, h, color);
    else if (icon.includes('chest') || icon.includes('barrel')) drawContainerIcon(x, y, w, h, color, icon.includes('barrel'));
    else if (icon.includes('sign')) drawSign(x, y, color, entity.components?.Sign?.text);
    else if (icon.includes('lamp') || icon.includes('torch') || icon.includes('campfire') || icon.includes('furnace')) drawLightObject(x, y, color, entity.components?.LightEmitter?.enabled, icon);
    else if (icon.includes('gate') || icon.includes('relay') || icon.includes('button') || icon.includes('lever') || icon.includes('timer') || icon.includes('terminal') || icon.includes('keypad')) drawMachine(x, y, w, h, color, icon, entity.components);
    else if (icon.includes('spike')) drawSpikes(x, y, color);
    else drawGenericObject(x, y, w, h, color, icon, entity.type === 'item' || Boolean(entity.components?.Pickupable));
    ctx.restore();

    const destructible = entity.components?.Destructible;
    const health = entity.components?.Health;
    const current = destructible?.currentHp ?? health?.current;
    const maximum = destructible?.maxHp ?? health?.max;
    if (Number.isFinite(current) && Number.isFinite(maximum) && current < maximum) {
      ctx.save(); ctx.globalAlpha = .9; ctx.fillStyle = 'rgba(4,9,8,.75)'; ctx.fillRect(x - .28, y - h * .68, .56, .045);
      ctx.fillStyle = current / maximum > .4 ? '#a9d38a' : '#e58d75'; ctx.fillRect(x - .28, y - h * .68, .56 * current / maximum, .045); ctx.restore();
    }
    if (entity.components?.LightEmitter?.enabled) drawEntityGlow(x, y, color, Number(entity.components.LightEmitter.range) || 3);
  }

  function drawPlayerAvatar(x, y, size, color, style, self) {
    ctx.save();
    ctx.translate(x, y);
    const coat = style === 'mechanic' ? shade(color, -15) : style === 'botanist' ? mixColor(color, '#758d4c', .3) : style === 'cartographer' ? mixColor(color, '#b78b56', .22) : color;
    ctx.fillStyle = 'rgba(5,12,10,.38)'; ctx.beginPath(); ctx.ellipse(0, size * .36, size * .31, size * .13, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = shade(coat, -25); ctx.beginPath(); ctx.ellipse(0, size * .13, size * .29, size * .34, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = coat; ctx.beginPath(); ctx.ellipse(0, size * .04, size * .28, size * .32, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d6b999'; ctx.beginPath(); ctx.arc(0, -size * .26, size * .205, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = style === 'mechanic' ? '#68706a' : shade(coat, -38); ctx.beginPath(); ctx.ellipse(0, -size * .34, size * .23, size * .105, 0, Math.PI, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#26332e'; ctx.beginPath(); ctx.arc(size * .065, -size * .27, size * .025, 0, Math.PI * 2); ctx.fill();
    if (self) { ctx.strokeStyle = 'rgba(226,233,172,.78)'; ctx.lineWidth = .025; ctx.beginPath(); ctx.ellipse(0, 0, size * .42, size * .48, 0, 0, Math.PI * 2); ctx.stroke(); }
    ctx.restore();
  }

  function drawTree(x, y, color, scale) {
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = 'rgba(3,10,7,.32)'; ctx.beginPath(); ctx.ellipse(0, .28 * scale, .48 * scale, .17 * scale, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#72513b'; ctx.fillRect(-.105 * scale, .02 * scale, .21 * scale, .43 * scale);
    ctx.fillStyle = shade(color, -15); ctx.beginPath(); ctx.arc(-.1 * scale, -.13 * scale, .34 * scale, 0, Math.PI * 2); ctx.arc(.15 * scale, -.15 * scale, .38 * scale, 0, Math.PI * 2); ctx.arc(0, -.4 * scale, .31 * scale, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = shade(color, 9); ctx.globalAlpha = .55; ctx.beginPath(); ctx.arc(-.1 * scale, -.3 * scale, .18 * scale, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }

  function drawPlant(x, y, color, icon, stage) {
    ctx.save(); ctx.translate(x, y);
    const s = icon.includes('crop') ? .48 + clamp(stage, 0, 4) * .09 : icon.includes('flower') ? .31 : .4;
    ctx.fillStyle = 'rgba(2,10,7,.22)'; ctx.beginPath(); ctx.ellipse(0, .16, s * 1.1, .11, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = shade(color, -22); ctx.lineWidth = .065; ctx.beginPath(); ctx.moveTo(0, .12); ctx.quadraticCurveTo(-.03, -.05, 0, -.25 * (s / .4)); ctx.stroke();
    ctx.fillStyle = shade(color, 4); ctx.beginPath(); ctx.ellipse(-.16, -.04, s * .48, s * .24, -.55, 0, Math.PI * 2); ctx.ellipse(.15, -.13, s * .47, s * .23, .55, 0, Math.PI * 2); ctx.fill();
    if (icon.includes('flower')) { ctx.fillStyle = '#e6bd75'; for (let i = 0; i < 5; i += 1) { const a = i * Math.PI * .4; ctx.beginPath(); ctx.arc(Math.cos(a) * .09, -.25 + Math.sin(a) * .09, .075, 0, Math.PI * 2); ctx.fill(); } ctx.fillStyle = '#794f61'; ctx.beginPath(); ctx.arc(0, -.25, .05, 0, Math.PI * 2); ctx.fill(); }
    else if (icon.includes('berry')) { ctx.fillStyle = '#cf6076'; ctx.beginPath(); ctx.arc(-.1, -.02, .07, 0, Math.PI * 2); ctx.arc(.16, .04, .065, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }

  function drawDoor(x, y, w, h, color, open, locked) {
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fillRect(-w * .55, -h * .55, w * 1.1, h * 1.1);
    if (open) {
      ctx.strokeStyle = shade(color, 15); ctx.lineWidth = .09; ctx.strokeRect(-w * .5, -h * .48, w * .2, h * .96);
      ctx.strokeStyle = '#b7d0ae'; ctx.lineWidth = .035; ctx.beginPath(); ctx.moveTo(-w * .28, 0); ctx.lineTo(w * .24, 0); ctx.stroke();
    } else {
      ctx.fillStyle = color; ctx.fillRect(-w * .45, -h * .46, w * .9, h * .92);
      ctx.strokeStyle = shade(color, -25); ctx.lineWidth = .035; ctx.strokeRect(-w * .45, -h * .46, w * .9, h * .92);
      ctx.fillStyle = '#d7c591'; ctx.beginPath(); ctx.arc(w * .27, 0, .045, 0, Math.PI * 2); ctx.fill();
      if (locked) { ctx.fillStyle = '#df9d78'; ctx.font = '.17px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('◆', 0, .06); }
    }
    ctx.restore();
  }

  function drawWindow(x, y, w, h, color) {
    ctx.save(); ctx.translate(x, y); ctx.fillStyle = 'rgba(13,25,25,.7)'; ctx.fillRect(-w * .52, -h * .52, w * 1.04, h * 1.04);
    ctx.fillStyle = color; ctx.globalAlpha = .48; ctx.fillRect(-w * .42, -h * .42, w * .84, h * .84); ctx.globalAlpha = 1;
    ctx.strokeStyle = shade(color, 30); ctx.lineWidth = .06; ctx.strokeRect(-w * .46, -h * .46, w * .92, h * .92);
    ctx.beginPath(); ctx.moveTo(0, -h * .4); ctx.lineTo(0, h * .4); ctx.moveTo(-w * .4, 0); ctx.lineTo(w * .4, 0); ctx.stroke(); ctx.restore();
  }

  function drawWall(x, y, w, h, color) {
    ctx.save(); ctx.translate(x, y); ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.fillRect(-w / 2, -h / 2 + .05, w, h);
    ctx.fillStyle = color; ctx.fillRect(-w / 2, -h / 2 - .02, w, h * .86);
    ctx.strokeStyle = shade(color, -24); ctx.lineWidth = .035; ctx.strokeRect(-w / 2, -h / 2 - .02, w, h * .86);
    ctx.globalAlpha = .24; ctx.strokeStyle = '#f1ebd4'; ctx.lineWidth = .02; ctx.beginPath(); ctx.moveTo(-w / 2, 0); ctx.lineTo(w / 2, 0); ctx.moveTo(0, -h / 2); ctx.lineTo(0, h / 2); ctx.stroke(); ctx.restore();
  }

  function drawContainerIcon(x, y, w, h, color, barrel) {
    ctx.save(); ctx.translate(x, y); ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(0, h * .37, w * .54, h * .18, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = color;
    if (barrel) { ctx.beginPath(); ctx.ellipse(0, 0, w * .43, h * .45, 0, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = shade(color, -26); ctx.lineWidth = .05; ctx.beginPath(); ctx.ellipse(0, 0, w * .43, h * .45, 0, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-w * .35, -.13); ctx.quadraticCurveTo(0, -.22, w * .35, -.13); ctx.moveTo(-w * .36, .14); ctx.quadraticCurveTo(0, .23, w * .36, .14); ctx.stroke(); }
    else { ctx.fillRect(-w * .46, -h * .28, w * .92, h * .58); ctx.fillStyle = shade(color, 17); ctx.fillRect(-w * .51, -h * .34, w * 1.02, h * .2); ctx.strokeStyle = shade(color, -22); ctx.lineWidth = .035; ctx.strokeRect(-w * .46, -h * .28, w * .92, h * .58); ctx.fillStyle = '#d7be7e'; ctx.fillRect(-.04, -.06, .08, .12); }
    ctx.restore();
  }

  function drawSign(x, y, color, text) {
    ctx.save(); ctx.translate(x, y); ctx.strokeStyle = '#735a3f'; ctx.lineWidth = .065; ctx.beginPath(); ctx.moveTo(0, .05); ctx.lineTo(0, .45); ctx.stroke();
    ctx.fillStyle = color; ctx.fillRect(-.31, -.31, .62, .4); ctx.strokeStyle = shade(color, -28); ctx.lineWidth = .04; ctx.strokeRect(-.31, -.31, .62, .4);
    ctx.fillStyle = '#514637'; ctx.fillRect(-.21, -.2, .42, .028); ctx.fillRect(-.16, -.11, .32, .025);
    if (text) { ctx.fillStyle = '#e6d9a9'; ctx.beginPath(); ctx.arc(.24, -.22, .055, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }

  function drawLightObject(x, y, color, enabled, icon) {
    ctx.save(); ctx.translate(x, y);
    if (icon.includes('campfire') || icon.includes('furnace')) {
      ctx.fillStyle = '#615541'; ctx.beginPath(); ctx.ellipse(0, .08, .32, .17, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#906b45'; ctx.lineWidth = .09; ctx.beginPath(); ctx.moveTo(-.22, .11); ctx.lineTo(.18, -.03); ctx.moveTo(-.17, -.02); ctx.lineTo(.22, .13); ctx.stroke();
      if (enabled) { ctx.fillStyle = '#ffb65d'; ctx.beginPath(); ctx.moveTo(0, .04); ctx.quadraticCurveTo(-.25, -.2, -.03, -.55); ctx.quadraticCurveTo(.02, -.35, .12, -.53); ctx.quadraticCurveTo(.35, -.18, 0, .04); ctx.fill(); ctx.fillStyle = '#fff0aa'; ctx.beginPath(); ctx.ellipse(.02, -.12, .08, .16, 0, 0, Math.PI * 2); ctx.fill(); }
    } else {
      ctx.fillStyle = '#343e38'; ctx.fillRect(-.07, -.05, .14, .38); ctx.fillStyle = '#69796c'; ctx.fillRect(-.12, .29, .24, .07);
      ctx.fillStyle = enabled ? color : '#69736c'; ctx.beginPath(); ctx.moveTo(-.19, -.06); ctx.lineTo(-.13, -.34); ctx.quadraticCurveTo(0, -.48, .13, -.34); ctx.lineTo(.19, -.06); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = enabled ? .9 : .3; ctx.fillStyle = enabled ? '#fff2b2' : '#66716a'; ctx.beginPath(); ctx.arc(0, -.23, .075, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function drawMachine(x, y, w, h, color, icon, components) {
    ctx.save(); ctx.translate(x, y); ctx.fillStyle = 'rgba(0,0,0,.28)'; roundedRect(ctx, -w * .52, -h * .48 + .04, w * 1.04, h * .96, .08); ctx.fill();
    ctx.fillStyle = color; roundedRect(ctx, -w * .48, -h * .53, w * .96, h * .94, .07); ctx.fill();
    ctx.strokeStyle = shade(color, -28); ctx.lineWidth = .035; roundedRect(ctx, -w * .48, -h * .53, w * .96, h * .94, .07); ctx.stroke();
    ctx.fillStyle = 'rgba(10,18,17,.8)'; roundedRect(ctx, -w * .29, -h * .29, w * .58, h * .35, .04); ctx.fill();
    let glyph = icon.includes('and') ? '&' : icon.includes('or') ? '≥1' : icon.includes('not') ? '¬' : icon.includes('button') ? '●' : icon.includes('timer') ? '◷' : icon.includes('lever') ? (components?.Switch?.enabled ? '↑' : '↓') : icon.includes('terminal') || icon.includes('keypad') ? '⌗' : icon.includes('relay') ? '↔' : '•';
    ctx.fillStyle = components?.LogicSender?.signal || components?.Switch?.enabled || components?.LightEmitter?.enabled ? '#bde4a9' : '#8aa29a';
    ctx.font = 'bold .17px ui-sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(glyph, 0, -h * .1);
    if (components?.LogicGate) {
      ctx.fillStyle = components.LogicGate.output ? '#aee4a8' : '#d3cda0'; ctx.beginPath(); ctx.arc(0, h * .34, .045, 0, Math.PI * 2); ctx.fill();
    }
    if (icon.includes('button')) { ctx.fillStyle = '#e2a093'; ctx.beginPath(); ctx.arc(0, h * .32, .08, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }

  function drawSpikes(x, y, color) {
    ctx.save(); ctx.translate(x, y); ctx.fillStyle = '#777367'; ctx.fillRect(-.35, .08, .7, .12); ctx.fillStyle = color;
    for (let i = 0; i < 4; i += 1) { const px = -.27 + i * .18; ctx.beginPath(); ctx.moveTo(px - .06, .1); ctx.lineTo(px, -.23); ctx.lineTo(px + .06, .1); ctx.closePath(); ctx.fill(); }
    ctx.restore();
  }

  function drawGenericObject(x, y, w, h, color, icon, isItem) {
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.beginPath(); ctx.ellipse(0, Math.max(.1, h * .32), w * .45, Math.max(.07, h * .15), 0, 0, Math.PI * 2); ctx.fill();
    if (isItem) {
      ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, -h * .44); ctx.lineTo(w * .38, 0); ctx.lineTo(0, h * .38); ctx.lineTo(-w * .38, 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = shade(color, -26); ctx.lineWidth = .025; ctx.stroke(); ctx.fillStyle = shade(color, 24); ctx.globalAlpha = .6; ctx.beginPath(); ctx.moveTo(0, -h * .42); ctx.lineTo(w * .2, -.02); ctx.lineTo(0, .02); ctx.closePath(); ctx.fill();
    } else {
      ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(0, 0, w * .42, h * .42, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = shade(color, 18); ctx.beginPath(); ctx.arc(-w * .12, -h * .1, Math.min(w, h) * .12, 0, Math.PI * 2); ctx.fill();
    }
    const glyph = ICON_GLYPHS[icon];
    if (glyph && !isItem) { ctx.fillStyle = '#f3edd0'; ctx.globalAlpha = .78; ctx.font = '.19px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(glyph, 0, 0); }
    ctx.restore();
  }

  function drawEntityGlow(x, y, color, range) {
    ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = .1; const r = clamp(range * .09, .18, .8); const gradient = ctx.createRadialGradient(x, y, 0, x, y, r); gradient.addColorStop(0, color); gradient.addColorStop(1, 'transparent'); ctx.fillStyle = gradient; ctx.fillRect(x - r, y - r, 2 * r, 2 * r); ctx.restore();
  }

  function drawConnectionLines() {
    if (!isLinkToolHeld()) { state.linkSource = null; return; }
    ctx.save(); ctx.lineWidth = .035; ctx.setLineDash([.12, .08]);
    for (const entity of state.entities.values()) {
      const sender = entity.components?.LogicSender;
      if (!sender?.targets?.length) continue;
      for (const targetId of sender.targets) {
        const target = state.entities.get(targetId);
        if (!target) continue;
        ctx.strokeStyle = sender.signal ? 'rgba(155,231,160,.9)' : 'rgba(193,220,185,.48)';
        ctx.beginPath(); ctx.moveTo(entity.renderX, entity.renderY - .18);
        const midX = (entity.renderX + target.renderX) / 2;
        const midY = Math.min(entity.renderY, target.renderY) - .38;
        ctx.quadraticCurveTo(midX, midY, target.renderX, target.renderY - .18); ctx.stroke();
        ctx.setLineDash([]); ctx.fillStyle = sender.signal ? '#b9f0a9' : '#b4cba9'; ctx.beginPath(); ctx.arc(entity.renderX, entity.renderY - .18, .075, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(target.renderX, target.renderY - .18, .075, 0, Math.PI * 2); ctx.fill(); ctx.setLineDash([.12, .08]);
      }
    }
    if (state.linkSource) {
      const source = state.entities.get(state.linkSource);
      if (source) { ctx.strokeStyle = 'rgba(223,229,152,.8)'; ctx.setLineDash([.08, .08]); ctx.beginPath(); ctx.moveTo(source.renderX, source.renderY); ctx.lineTo(state.pointer.worldX, state.pointer.worldY); ctx.stroke(); }
    }
    ctx.restore();
  }

  function drawBuildPreview() {
    const prototype = state.selectedBuild ? proto(state.selectedBuild) : null;
    const placement = state.placementMode;
    const target = prototype ? prototype : (placement ? proto(placement.prototypeId) : null);
    if (!target || !state.pointer.inside) return;
    const x = Math.floor(state.pointer.worldX) + .5;
    const y = Math.floor(state.pointer.worldY) + .5;
    const color = target.visual?.color ?? '#c8d591';
    ctx.save(); ctx.globalAlpha = .55; ctx.setLineDash([.1, .07]); ctx.strokeStyle = color; ctx.fillStyle = color;
    ctx.fillRect(x - .42, y - .42, .84, .84); ctx.strokeRect(x - .48, y - .48, .96, .96); ctx.setLineDash([]); ctx.restore();
  }

  function drawParticles(now) {
    for (let i = state.particles.length - 1; i >= 0; i -= 1) {
      const p = state.particles[i];
      const age = (now - p.bornAt) / p.duration;
      if (age >= 1) { state.particles.splice(i, 1); continue; }
      p.x += p.vx * .012; p.y += p.vy * .012; p.vy += .006;
      ctx.save(); ctx.globalAlpha = 1 - age; ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1 - age * .35), 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
  }

  function burst(x, y, color, count = 10) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const now = performance.now();
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = .025 + Math.random() * .08;
      state.particles.push({ x: x + (Math.random() - .5) * .16, y: y + (Math.random() - .5) * .16, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - .04, color, bornAt: now, duration: 430 + Math.random() * 520, size: .025 + Math.random() * .05 });
    }
    if (state.particles.length > 260) state.particles.splice(0, state.particles.length - 260);
  }

  function drawLighting(tileSize) {
    const ambient = clamp(Number(state.lighting?.ambient ?? .7), .08, 1);
    const overlayAlpha = clamp((1 - ambient) * .88, 0, .78);
    const lights = (state.lighting?.lights ?? []).filter((light) => Number.isFinite(light.x) && Number.isFinite(light.y));
    if (overlayAlpha > .01 && lightingCtx) {
      lightingCtx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
      lightingCtx.clearRect(0, 0, state.cssWidth, state.cssHeight);
      lightingCtx.globalAlpha = 1;
      lightingCtx.globalCompositeOperation = 'source-over';
      lightingCtx.fillStyle = `rgba(5, 10, 21, ${overlayAlpha})`;
      lightingCtx.fillRect(0, 0, state.cssWidth, state.cssHeight);
      lightingCtx.globalCompositeOperation = 'destination-out';
      for (const light of lights) {
        const sx = state.cssWidth / 2 + (light.x - state.camera.x) * tileSize;
        const sy = state.cssHeight / 2 + (light.y - state.camera.y) * tileSize;
        const radius = clamp((Number(light.range) || 3) * tileSize * .65, 24, 420);
        const flicker = 1 + Math.sin(performance.now() / 150 + hashNoise(light.x, light.y, 9) * 20) * (light.flicker ?? .03);
        const gradient = lightingCtx.createRadialGradient(sx, sy, 0, sx, sy, radius * flicker);
        gradient.addColorStop(0, `rgba(0, 0, 0, ${clamp(.92 * (light.intensity ?? .8), .35, .95)})`);
        gradient.addColorStop(.22, 'rgba(0, 0, 0, .82)');
        gradient.addColorStop(.62, 'rgba(0, 0, 0, .38)');
        gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
        lightingCtx.fillStyle = gradient;
        lightingCtx.fillRect(sx - radius, sy - radius, radius * 2, radius * 2);
      }
      lightingCtx.globalCompositeOperation = 'screen';
      for (const light of lights) {
        const sx = state.cssWidth / 2 + (light.x - state.camera.x) * tileSize;
        const sy = state.cssHeight / 2 + (light.y - state.camera.y) * tileSize;
        const radius = clamp((Number(light.range) || 3) * tileSize * .4, 18, 240);
        const gradient = lightingCtx.createRadialGradient(sx, sy, 0, sx, sy, radius);
        gradient.addColorStop(0, toRgba(light.color ?? '#ffd798', clamp((light.intensity ?? .6) * .27, .06, .3)));
        gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
        lightingCtx.fillStyle = gradient;
        lightingCtx.fillRect(sx - radius, sy - radius, radius * 2, radius * 2);
      }
    }
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (overlayAlpha > .01 && lightingCanvas.width && lightingCanvas.height) {
      ctx.drawImage(lightingCanvas, 0, 0, state.cssWidth, state.cssHeight);
    }
  }

  function drawNamesAndPrompts(tileSize) {
    ctx.save();
    const minX = state.camera.x - state.cssWidth / (2 * tileSize);
    const maxX = state.camera.x + state.cssWidth / (2 * tileSize);
    for (const entity of state.entities.values()) {
      const player = entity.components?.Player;
      if (!player?.nickname || entity.renderX < minX || entity.renderX > maxX) continue;
      const screenX = state.cssWidth / 2 + (entity.renderX - state.camera.x) * tileSize;
      const screenY = state.cssHeight / 2 + (entity.renderY - state.camera.y) * tileSize - tileSize * .47;
      ctx.font = '600 10px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillStyle = 'rgba(5,10,9,.72)'; ctx.fillText(player.nickname, screenX + 1, screenY + 1);
      ctx.fillStyle = entity.id === state.selfId ? '#e4ebc2' : '#dce7dc'; ctx.fillText(player.nickname, screenX, screenY);
    }
    ctx.restore();
    if (state.world) {
      const player = state.entities.get(state.selfId);
      if (player) dom.mapCoordinates.textContent = `${Math.floor(player.renderX ?? player.x)}, ${Math.floor(player.renderY ?? player.y)}`;
    }
  }

  function renderMinimap(now = performance.now(), force = false) {
    if (!state.world?.tiles || !minimapCtx || !minimapBaseCtx) return;
    if (state.minimapBaseWorld !== state.world || minimapBase.width !== state.world.width || minimapBase.height !== state.world.height) {
      minimapBase.width = state.world.width;
      minimapBase.height = state.world.height;
      for (let y = 0; y < state.world.height; y += 1) {
        for (let x = 0; x < state.world.width; x += 1) {
          minimapBaseCtx.fillStyle = proto(state.world.tiles[y]?.[x])?.visual?.color ?? '#3c5444';
          minimapBaseCtx.fillRect(x, y, 1, 1);
        }
      }
      state.minimapBaseWorld = state.world;
      state.minimapRenderedAt = 0;
    }
    if (!force && now - state.minimapRenderedAt < 100) return;
    state.minimapRenderedAt = now;
    const width = dom.minimap.width; const height = dom.minimap.height;
    const scaleX = width / state.world.width; const scaleY = height / state.world.height;
    minimapCtx.clearRect(0, 0, width, height);
    minimapCtx.imageSmoothingEnabled = false;
    minimapCtx.drawImage(minimapBase, 0, 0, width, height);
    minimapCtx.imageSmoothingEnabled = true;
    for (const entity of state.entities.values()) {
      if (!entity.components?.Player) continue;
      minimapCtx.fillStyle = entity.id === state.selfId ? '#fff0ad' : (entity.components.Appearance?.color ?? '#d1e0d0');
      minimapCtx.beginPath(); minimapCtx.arc((entity.renderX ?? entity.x) * scaleX, (entity.renderY ?? entity.y) * scaleY, entity.id === state.selfId ? 3.5 : 2.3, 0, Math.PI * 2); minimapCtx.fill();
    }
    minimapCtx.strokeStyle = 'rgba(222,235,207,.45)'; minimapCtx.lineWidth = 1; minimapCtx.strokeRect(.5, .5, width - 1, height - 1);
  }

  function updateMinimapTile(x, y) {
    if (state.minimapBaseWorld !== state.world || !minimapBaseCtx) return;
    minimapBaseCtx.fillStyle = proto(state.world.tiles[y]?.[x])?.visual?.color ?? '#3c5444';
    minimapBaseCtx.fillRect(x, y, 1, 1);
  }

  function updatePointerWorld() {
    if (!state.canvasRect) return;
    const tileSize = 34 * state.camera.zoom;
    state.pointer.worldX = state.camera.x + (state.pointer.x - state.cssWidth / 2) / tileSize;
    state.pointer.worldY = state.camera.y + (state.pointer.y - state.cssHeight / 2) / tileSize;
    if (!state.pointer.inside) { state.hoveredId = null; return; }
    const candidates = [...state.entities.values()].sort((a, b) => layerOrder(b) - layerOrder(a) || b.renderY - a.renderY);
    state.hoveredId = candidates.find((entity) => hitEntity(entity, state.pointer.worldX, state.pointer.worldY))?.id ?? null;
  }

  function hitEntity(entity, x, y) {
    const p = proto(entity.prototypeId);
    const physics = entity.components?.Physics ?? p?.components?.Physics ?? {};
    const halfW = Number(physics.width) ? physics.width / 2 : (Number(physics.radius) || .27);
    const halfH = Number(physics.height) ? physics.height / 2 : (Number(physics.radius) || .27);
    return Math.abs((entity.renderX ?? entity.x) - x) <= Math.max(.27, halfW) && Math.abs((entity.renderY ?? entity.y) - y) <= Math.max(.27, halfH);
  }

  function updateInteractionPrompt() {
    if (!state.pointer.inside) { dom.interactionPrompt.classList.add('hidden'); dom.crosshair.classList.remove('active'); return; }
    const placementPrototype = state.selectedBuild ?? state.placementMode?.prototypeId;
    if (placementPrototype) {
      const placement = proto(placementPrototype);
      dom.interactionPrompt.textContent = `${placement?.name ?? placementPrototype}   ·   ЛКМ · РАЗМЕСТИТЬ`;
      dom.interactionPrompt.classList.remove('hidden'); dom.crosshair.classList.add('active');
      return;
    }
    const entity = state.entities.get(state.hoveredId);
    if (!entity) { dom.interactionPrompt.classList.add('hidden'); dom.crosshair.classList.remove('active'); return; }
    const prototype = proto(entity.prototypeId);
    const name = prototype?.name ?? entity.prototypeId;
    let action = 'ЛКМ · ДЕЙСТВИЕ';
    if (entity.components?.Pickupable) action = 'ЛКМ · ПОДОБРАТЬ';
    else if (entity.components?.Harvestable) action = 'ЛКМ · СОБРАТЬ';
    else if (entity.components?.Interactable) action = 'ПКМ · ВЗАИМОДЕЙСТВИЕ';
    else if (entity.components?.Destructible || entity.components?.Health) action = 'ЛКМ · УДАРИТЬ';
    if (isLinkToolHeld() && (entity.components?.LogicSender || entity.components?.LogicReceiver || entity.components?.LogicGate)) action = 'ЛКМ · ЛОГИЧЕСКИЙ ПОРТ';
    dom.interactionPrompt.textContent = `${name}   ·   ${action}`;
    dom.interactionPrompt.classList.remove('hidden'); dom.crosshair.classList.add('active');
  }

  function drawBuildAtPointer() {
    if (!state.socket?.connected || !state.pointer.inside) return false;
    const x = Math.floor(state.pointer.worldX) + .5;
    const y = Math.floor(state.pointer.worldY) + .5;
    if (state.selectedBuild) {
      state.socket.emit('world:build', { prototypeId: state.selectedBuild, x, y, rotation: 0 }, handleAck);
      return true;
    }
    if (state.placementMode) {
      state.socket.emit('item:use', { slot: state.placementMode.slot, x, y }, (result) => {
        if (result?.ok) { state.placementMode = null; showNotice('Размещение выполнено.', 'success'); }
        else showNotice(result?.error ?? 'Не удалось разместить.', 'error');
      });
      return true;
    }
    return false;
  }

  function performPrimaryAction() {
    if (!state.socket?.connected || !state.joined) return;
    if (drawBuildAtPointer()) return;
    const target = state.entities.get(state.hoveredId);
    if (!target) return;
    if (isLinkToolHeld() && (target.components?.LogicReceiver || target.components?.LogicGate)) {
      if (!state.linkSource) { showNotice('Сначала выбери источник LogicSender.', 'error'); return; }
      state.socket.emit('logic:link', { sourceId: state.linkSource, targetId: target.id }, handleAck);
      state.linkSource = null; return;
    }
    if (isLinkToolHeld() && target.components?.LogicSender) {
      state.linkSource = target.id;
      showNotice(`Выход выбран: ${proto(target.prototypeId)?.name ?? target.prototypeId}. Теперь выбери вход.`, 'success');
      return;
    }
    if (target.components?.Pickupable) state.socket.emit('world:pickup', { targetId: target.id }, handleAck);
    else if (target.components?.Harvestable || target.components?.Interactable?.action === 'harvest') state.socket.emit('world:interact', { targetId: target.id }, handleAck);
    else if (target.components?.Destructible || target.components?.Health) state.socket.emit('world:attack', { targetId: target.id }, handleAck);
    else if (target.components?.Interactable) state.socket.emit('world:interact', { targetId: target.id }, handleAck);
  }

  function performSecondaryAction(shiftKey = false) {
    if (!state.socket?.connected || !state.joined) return;
    const target = state.entities.get(state.hoveredId);
    if (!target) return;
    if (isLinkToolHeld() && shiftKey && state.linkSource) {
      state.socket.emit('logic:unlink', { sourceId: state.linkSource, targetId: target.id }, handleAck); state.linkSource = null; return;
    }
    if (target.components?.CodeLock?.enabled && target.components?.AccessControl?.lockable) {
      openCodeDialog(target); return;
    }
    if (target.components?.Sign?.editable) {
      state.socket.emit('world:interact', { targetId: target.id }, handleAck); return;
    }
    if (target.components?.Interactable) state.socket.emit('world:interact', { targetId: target.id }, handleAck);
  }

  function handleAck(result) {
    if (result?.ok === false && result.error) showNotice(result.error, 'error');
  }

  dom.canvas.addEventListener('pointermove', (event) => {
    const rect = dom.canvas.getBoundingClientRect();
    state.pointer.x = event.clientX - rect.left;
    state.pointer.y = event.clientY - rect.top;
    state.pointer.inside = true;
  });
  dom.canvas.addEventListener('pointerleave', () => { state.pointer.inside = false; });
  dom.canvas.addEventListener('contextmenu', (event) => { event.preventDefault(); performSecondaryAction(event.shiftKey); });
  dom.canvas.addEventListener('pointerdown', (event) => {
    if (event.button === 0) { performPrimaryAction(); dom.canvas.focus({ preventScroll: true }); }
    if (event.button === 2) event.preventDefault();
  });
  dom.canvas.addEventListener('wheel', (event) => {
    event.preventDefault(); selectHotbar((state.inventory?.selected ?? 0) + (event.deltaY > 0 ? 1 : -1));
  }, { passive: false });

  window.addEventListener('keydown', (event) => {
    const tag = document.activeElement?.tagName;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
      if (event.key === 'Escape') document.activeElement.blur();
      return;
    }
    if (/^Digit[1-9]$/.test(event.code)) { selectHotbar(Number(event.code.slice(-1)) - 1); event.preventDefault(); return; }
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'].includes(event.code)) { state.pressed.add(event.code); event.preventDefault(); }
    if ((event.code === 'KeyE' || event.code === 'Tab') && !event.repeat) { toggleInventory(); event.preventDefault(); }
    if (event.code === 'KeyB' && !event.repeat) { togglePanel(dom.buildPanel); event.preventDefault(); }
    if (event.code === 'Escape') { closePanels(); if (dom.signDialog.open) dom.signDialog.close(); if (dom.codeDialog.open) dom.codeDialog.close(); if (dom.containerDialog.open) dom.containerDialog.close(); }
    if (event.code === 'KeyF' && !event.repeat) useSelectedItem();
    if (event.code === 'KeyR' && !event.repeat) throwSelectedItem();
    if (event.code === 'Enter' && !event.repeat) { dom.chatInput.focus(); event.preventDefault(); }
  });
  window.addEventListener('keyup', (event) => { state.pressed.delete(event.code); });
  window.addEventListener('blur', () => { state.pressed.clear(); });

  function selectHotbar(index) {
    const slots = state.inventory?.hotbarSlots ?? 9;
    const next = (index + slots) % slots;
    if (!state.inventory || !state.socket) return;
    state.inventory.selected = next;
    state.socket.emit('inventory:select', { slot: next }, handleAck);
    renderHotbar(); renderInventory();
    if (!isLinkToolHeld()) state.linkSource = null;
  }

  function renderHotbar() {
    if (!state.inventory) return;
    const slots = state.inventory.slots ?? [];
    dom.hotbar.replaceChildren();
    for (let index = 0; index < 9; index += 1) {
      const slot = slots[index];
      const item = slot ? proto(slot.prototypeId) : null;
      const button = document.createElement('button');
      button.type = 'button'; button.className = `hotbar-slot${state.inventory.selected === index ? ' selected' : ''}`;
      button.dataset.slot = String(index); button.title = item ? `${item.name}${item.description ? ` — ${item.description}` : ''}` : `Слот ${index + 1}`;
      button.innerHTML = `<span class="slot-key">${index + 1}</span>${item ? `<span class="slot-icon" style="--slot-color:${safeColor(item.visual?.color)}">${glyphFor(item)}</span><span class="slot-count">${slot.count > 1 ? slot.count : ''}</span>` : ''}`;
      button.addEventListener('click', () => selectHotbar(index));
      dom.hotbar.append(button);
    }
  }

  function renderInventory() {
    if (!state.inventory) return;
    const slots = state.inventory.slots ?? [];
    dom.inventoryGrid.replaceChildren();
    slots.forEach((slot, index) => dom.inventoryGrid.append(makeInventorySlot(slot, index, 'player')));
    const used = slots.filter(Boolean).length;
    dom.capacity.textContent = `${used} / ${state.inventory.capacity} СЛОТОВ`;
  }

  function makeInventorySlot(slot, index, group) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'inventory-slot'; button.dataset.group = group; button.dataset.slot = String(index);
    if (slot) {
      const item = proto(slot.prototypeId);
      button.title = `${item?.name ?? slot.prototypeId} × ${slot.count}${item?.description ? `\n${item.description}` : ''}`;
      button.innerHTML = `<span class="slot-icon" style="--slot-color:${safeColor(item?.visual?.color)}">${glyphFor(item)}</span><span class="slot-name">${escapeHtml(item?.name ?? slot.prototypeId)}</span><span class="slot-count">${slot.count > 1 ? slot.count : ''}</span>${Number.isFinite(slot.durability) ? `<i class="durability" style="width:${clamp(slot.durability / (item?.components?.Tool?.durability ?? item?.components?.Weapon?.durability ?? 100),0,1)*100}%"></i>` : ''}`;
    }
    button.addEventListener('click', () => onInventorySlotClick(group, index));
    button.addEventListener('dragstart', (event) => {
      if (!slot || (group === 'storage' && !state.containerTarget)) return event.preventDefault();
      state.inventoryDragFrom = { group, index };
      button.classList.add('dragging');
      event.dataTransfer.setData('text/plain', JSON.stringify(state.inventoryDragFrom));
    });
    button.addEventListener('dragend', () => { state.inventoryDragFrom = null; button.classList.remove('dragging'); });
    button.addEventListener('dragover', (event) => {
      if (state.inventoryDragFrom && (group === 'player' || (group === 'storage' && state.containerTarget))) {
        event.preventDefault(); button.classList.add('drop-target');
      }
    });
    button.addEventListener('dragleave', () => button.classList.remove('drop-target'));
    button.addEventListener('drop', (event) => {
      event.preventDefault(); button.classList.remove('drop-target');
      let source = state.inventoryDragFrom;
      try { source ??= JSON.parse(event.dataTransfer.getData('text/plain')); } catch { return; }
      if (!source || !Number.isInteger(source.index)) return;
      if (source.group === 'player' && group === 'player') movePlayerSlot(source.index, index);
      else if (state.containerTarget && source.group === 'player' && group === 'storage') transferContainer('toContainer', source.index, index);
      else if (state.containerTarget && source.group === 'storage' && group === 'player') transferContainer('toPlayer', source.index, index);
    });
    return button;
  }

  function onInventorySlotClick(group, index) {
    if (group === 'player') {
      if (state.containerTarget) {
        if (state.containerSelection?.group === 'storage') transferContainer('toPlayer', state.containerSelection.index, index);
        else { state.containerSelection = { group, index }; renderContainer(); }
        return;
      }
      if (index < (state.inventory?.hotbarSlots ?? 9)) selectHotbar(index);
      else if (selectedSlot()) { const from = state.inventory.selected; if (from !== index) movePlayerSlot(from, index); }
    } else if (group === 'storage') {
      if (!state.containerTarget) return;
      if (state.containerSelection?.group === 'player') transferContainer('toContainer', state.containerSelection.index, index);
      else { state.containerSelection = { group, index }; renderContainer(); }
    }
  }

  function movePlayerSlot(from, to) {
    state.socket?.emit('inventory:move', { from, to }, (result) => { if (!result?.ok) handleAck(result); });
  }

  function renderRecipes() {
    if (!state.recipes?.length) { dom.recipeList.innerHTML = '<p class="panel-note">Подойди к верстаку или печи, чтобы увидеть подходящие рецепты. Рецепты без станции доступны из инвентаря.</p>'; return; }
    dom.recipeList.replaceChildren();
    for (const recipeProto of state.recipes) {
      const recipe = recipeProto.components?.Recipe;
      if (!recipe) continue;
      const card = document.createElement('article'); card.className = 'recipe-card';
      const out = recipe.outputs?.[0]; const outputProto = out ? proto(out.prototypeId) : null;
      const inputText = (recipe.inputs ?? []).map((input) => `${proto(input.prototypeId)?.name ?? input.prototypeId} × ${input.count}`).join(' · ');
      const missing = (recipe.inputs ?? []).some((input) => countInventory(input.prototypeId) < input.count);
      const stationTags = recipe.stationTags ?? [];
      const stationAvailable = hasCraftStation(stationTags);
      const station = stationTags.length
        ? `Станция: ${stationTags.join(' / ')}${stationAvailable ? '' : ' · нужна поблизости'}`
        : 'Ручной крафт';
      card.innerHTML = `<span class="recipe-icon" style="--slot-color:${safeColor(outputProto?.visual?.color)}">${glyphFor(outputProto)}</span><div><h3>${escapeHtml(recipeProto.name)}</h3><p>${escapeHtml(recipeProto.description ?? '')}</p><p class="recipe-cost">${escapeHtml(inputText)}<br>${escapeHtml(station)}</p></div><button class="recipe-button" ${missing || !stationAvailable ? 'disabled' : ''} type="button">СОЗДАТЬ</button>`;
      card.querySelector('button').addEventListener('click', () => state.socket?.emit('craft:request', { recipeId: recipeProto.id, count: 1 }, (result) => {
        if (result?.ok) showNotice(`В очереди: ${recipeProto.name}.`, 'success'); else handleAck(result);
      }));
      dom.recipeList.append(card);
    }
  }

  function hasCraftStation(requiredTags) {
    if (!requiredTags?.length) return true;
    const player = state.entities.get(state.selfId);
    if (!player) return false;
    return [...state.entities.values()].some((entity) => {
      const tags = entity.components?.CraftStation?.tags ?? [];
      return distance(player, entity) <= 4.5 && requiredTags.some((tag) => tags.includes(tag));
    });
  }

  function countInventory(prototypeId) { return (state.inventory?.slots ?? []).reduce((total, slot) => total + (slot?.prototypeId === prototypeId ? slot.count : 0), 0); }

  function renderBuildList() {
    if (!state.prototypeList.length) return;
    const search = dom.buildSearch.value.trim().toLowerCase();
    const buildables = state.prototypeList.filter((item) => item.components?.Buildable && ['structure', 'tile', 'entity'].includes(item.type) && `${item.name} ${item.id}`.toLowerCase().includes(search));
    dom.buildList.replaceChildren();
    if (!buildables.length) { dom.buildList.innerHTML = '<p class="panel-note">Нет подходящих чертежей.</p>'; return; }
    for (const item of buildables) {
      const card = document.createElement('div'); card.className = `prototype-card${state.selectedBuild === item.id ? ' selected' : ''}`;
      const cost = (item.components.Buildable.cost ?? []).map((entry) => `${proto(entry.prototypeId)?.name ?? entry.prototypeId} ×${entry.count}`).join(' · ') || 'без материалов';
      card.innerHTML = `<button type="button"><span class="prototype-icon" style="--slot-color:${safeColor(item.visual?.color)}">${glyphFor(item)}</span><span><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.type.toUpperCase())} · ${escapeHtml(item.id)}</small></span><span class="cost-note">${escapeHtml(cost)}</span></button>`;
      card.querySelector('button').addEventListener('click', () => { state.selectedBuild = state.selectedBuild === item.id ? null : item.id; state.placementMode = null; renderBuildList(); dom.buildSelection.textContent = state.selectedBuild ? item.name.toUpperCase() : 'ЧЕРТЁЖ НЕ ВЫБРАН'; });
      dom.buildList.append(card);
    }
  }
  dom.buildSearch.addEventListener('input', renderBuildList);
  $('#cancel-build').addEventListener('click', () => { state.selectedBuild = null; dom.buildSelection.textContent = 'ЧЕРТЁЖ НЕ ВЫБРАН'; renderBuildList(); });

  function enableAdmin(adminState) {
    state.admin = true;
    if (adminState) updateAdminState(adminState);
    dom.adminToggle.classList.remove('hidden');
    renderAdminPrototypeList();
    showNotice('Права администратора активированы.', 'success');
  }

  function updateAdminState(adminState) {
    if (!adminState) return;
    state.isPvp = Boolean(adminState.pvp);
    dom.pvpToggle.textContent = `PvP: ${state.isPvp ? 'ВКЛ' : 'ВЫКЛ'}`;
    if (Array.isArray(adminState.prototypes)) {
      state.adminPrototypeList = adminState.prototypes;
      renderAdminPrototypeList();
    }
  }

  function renderAdminPrototypeList() {
    if (!state.admin) return;
    const prototypes = state.adminPrototypeList ?? state.prototypeList.filter((item) => item.type !== 'recipe');
    const search = dom.adminSearch.value.trim().toLowerCase();
    const results = prototypes.filter((item) => `${item.name} ${item.id} ${item.type}`.toLowerCase().includes(search));
    dom.adminPrototypeList.replaceChildren();
    for (const item of results) {
      const card = document.createElement('div'); card.className = 'prototype-card';
      card.innerHTML = `<button type="button"><span class="prototype-icon" style="--slot-color:${safeColor(item.visual?.color)}">${glyphFor(item)}</span><span><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.type.toUpperCase())} · ${escapeHtml(item.id)}</small></span><span class="cost-note">SPAWN</span></button>`;
      card.querySelector('button').addEventListener('click', () => adminCommand(`/spawn ${item.id} 1`));
      dom.adminPrototypeList.append(card);
    }
  }
  dom.adminSearch.addEventListener('input', renderAdminPrototypeList);
  dom.adminToggle.addEventListener('click', () => togglePanel(dom.adminPanel));
  $('#pvp-toggle').addEventListener('click', () => adminCommand(`/pvp ${state.isPvp ? 'off' : 'on'}`));
  $$('[data-time]').forEach((button) => button.addEventListener('click', () => adminCommand(`/time ${button.dataset.time}`)));
  dom.giveButton.addEventListener('click', () => {
    const item = selectedPrototype();
    if (!item || item.type !== 'item') return showNotice('Выбери предмет в хотбаре, который нужно выдать.', 'error');
    adminCommand(`/give ${item.id} ${clamp(Number(dom.giveCount.value) || 1, 1, 999)}`);
  });
  function adminCommand(command) {
    if (!state.admin) return showNotice('Нужны права администратора.', 'error');
    state.socket?.emit('admin:command', { command }, (result) => { if (!result?.ok) handleAck(result); });
  }

  $('#sign-close').addEventListener('click', () => dom.signDialog.close());
  dom.signDialog.addEventListener('close', () => { state.signTarget = null; });

  function openSignEditor(packet) {
    const target = state.entities.get(packet.targetId);
    if (!target) return;
    state.signTarget = packet.targetId;
    dom.signPreview.textContent = packet.text || 'Пустая табличка.';
    dom.signText.value = packet.editable ? (packet.text ?? '') : '';
    dom.signText.maxLength = packet.maxLength ?? 280;
    dom.signText.disabled = !packet.editable;
    $('#sign-save').classList.toggle('hidden', !packet.editable);
    dom.signLimit.textContent = `${dom.signText.value.length} / ${dom.signText.maxLength}`;
    dom.signDialog.showModal();
    state.activeModal = 'sign';
  }
  dom.signText.addEventListener('input', () => { dom.signLimit.textContent = `${dom.signText.value.length} / ${dom.signText.maxLength}`; });
  dom.signForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!state.signTarget) return dom.signDialog.close();
    state.socket?.emit('sign:edit', { targetId: state.signTarget, text: dom.signText.value }, (result) => {
      if (result?.ok) { dom.signPreview.textContent = result.text; dom.signDialog.close(); showNotice('Текст таблички обновлён.', 'success'); } else handleAck(result);
    });
  });

  $('#code-close').addEventListener('click', () => dom.codeDialog.close());
  dom.codeDialog.addEventListener('close', () => { state.codeTarget = null; });

  function openCodeDialog(target) {
    state.codeTarget = target.id;
    const lock = target.components?.CodeLock;
    const configured = Boolean(lock?.configured);
    const locked = Boolean(lock?.locked ?? target.components?.AccessControl?.locked);
    dom.codeTitle.textContent = proto(target.prototypeId)?.name ?? 'Кодовый замок';
    dom.codeDescription.textContent = configured
      ? (locked ? 'Введи код, чтобы открыть замок. Если ты его установил, можно сменить код.' : 'Замок открыт. Введи код, чтобы запереть его, или смени код.')
      : 'Задай код из 4–8 цифр. После сохранения замок будет заперт.';
    dom.currentCode.classList.add('hidden');
    dom.currentCodeLabel.classList.add('hidden');
    dom.newCode.classList.toggle('hidden', configured);
    dom.newCodeLabel.classList.toggle('hidden', configured);
    dom.toggleCode.classList.toggle('hidden', !configured); dom.toggleCodeLabel.classList.toggle('hidden', !configured);
    dom.codeConfigure.classList.toggle('hidden', !configured);
    dom.codeConfigure.textContent = 'ЗАДАТЬ / СМЕНИТЬ КОД';
    dom.codeSubmit.textContent = configured ? (locked ? 'ОТКРЫТЬ ЗАМОК' : 'ЗАПЕРЕТЬ ЗАМОК') : 'УСТАНОВИТЬ КОД';
    dom.currentCode.value = ''; dom.newCode.value = ''; dom.toggleCode.value = '';
    dom.codeSubmit.dataset.mode = configured ? 'toggle' : 'configure';
    dom.codeDialog.showModal(); state.activeModal = 'code';
  }

  dom.codeConfigure.addEventListener('click', () => {
    dom.currentCode.classList.remove('hidden'); dom.currentCodeLabel.classList.remove('hidden');
    dom.newCode.classList.remove('hidden'); dom.newCodeLabel.classList.remove('hidden');
    dom.toggleCode.classList.add('hidden'); dom.toggleCodeLabel.classList.add('hidden');
    dom.codeSubmit.dataset.mode = 'configure'; dom.codeSubmit.textContent = 'СОХРАНИТЬ НОВЫЙ КОД';
    dom.codeDescription.textContent = 'Для смены кода введи текущий, затем новый код из 4–8 цифр.';
    dom.codeConfigure.classList.add('hidden');
  });

  dom.codeForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!state.codeTarget) return dom.codeDialog.close();
    const mode = dom.codeSubmit.dataset.mode;
    if (mode === 'configure') {
      const newCode = dom.newCode.value || dom.toggleCode.value;
      state.socket?.emit('access:configure', { targetId: state.codeTarget, newCode, currentCode: dom.currentCode.value }, (result) => {
        if (result?.ok) { dom.codeDialog.close(); showNotice('Код установлен. Замок заперт.', 'success'); } else handleAck(result);
      });
    } else {
      state.socket?.emit('access:toggle', { targetId: state.codeTarget, code: dom.toggleCode.value }, (result) => {
        if (result?.ok) { dom.codeDialog.close(); showNotice(result.locked ? 'Замок заперт.' : 'Замок открыт.', 'success'); } else handleAck(result);
      });
    }
  });

  function openContainer(packet) {
    state.containerTarget = packet.containerId;
    state.containerData = packet.inventory;
    state.containerSelection = null;
    const target = state.entities.get(packet.containerId);
    dom.containerTitle.textContent = proto(target?.prototypeId)?.name ?? 'Контейнер';
    renderContainer();
    dom.containerDialog.showModal(); state.activeModal = 'container';
  }

  function renderContainer() {
    if (!state.containerTarget || !state.containerData) return;
    dom.containerPlayerGrid.replaceChildren();
    (state.inventory?.slots ?? []).forEach((slot, index) => {
      const button = makeInventorySlot(slot, index, 'player');
      if (state.containerSelection?.group === 'player' && state.containerSelection.index === index) button.classList.add('selected');
      dom.containerPlayerGrid.append(button);
    });
    dom.containerStorageGrid.replaceChildren();
    (state.containerData.slots ?? []).forEach((slot, index) => {
      const button = makeInventorySlot(slot, index, 'storage');
      if (state.containerSelection?.group === 'storage' && state.containerSelection.index === index) button.classList.add('selected');
      dom.containerStorageGrid.append(button);
    });
  }

  function transferContainer(direction, from, to) {
    if (!state.containerTarget) return;
    state.socket?.emit('container:move', { targetId: state.containerTarget, direction, from, to }, (result) => {
      if (!result?.ok) handleAck(result);
      else { state.containerSelection = null; renderContainer(); }
    });
  }
  $('#container-close').addEventListener('click', () => { dom.containerDialog.close(); state.containerTarget = null; state.containerData = null; });
  dom.containerDialog.addEventListener('close', () => { state.containerTarget = null; state.containerData = null; state.containerSelection = null; });

  function useSelectedItem() {
    if (!state.inventory || !state.socket) return;
    const slot = selectedSlot();
    if (!slot) return showNotice('Выбранный слот пуст.', 'error');
    const item = proto(slot.prototypeId);
    if (item?.components?.Placeable || item?.components?.Plantable) {
      state.placementMode = { prototypeId: item.components.Placeable?.prototypeId ?? item.components.Plantable?.prototypeId, slot: state.inventory.selected };
      state.selectedBuild = null; showNotice('Кликни по клетке, чтобы разместить предмет.', 'success'); return;
    }
    if (item?.components?.Throwable) { throwSelectedItem(); return; }
    state.socket.emit('item:use', { slot: state.inventory.selected }, handleAck);
  }

  function throwSelectedItem() {
    if (!state.inventory || !state.socket) return;
    const item = selectedPrototype();
    if (!item?.components?.Throwable) return showNotice('Выбранный предмет нельзя метнуть.', 'error');
    const directionX = state.pointer.worldX - state.camera.x;
    const directionY = state.pointer.worldY - state.camera.y;
    state.socket.emit('item:throw', { slot: state.inventory.selected, directionX: directionX || 1, directionY }, handleAck);
  }

  dom.chatChannel.addEventListener('click', () => {
    state.chatChannel = state.chatChannel === 'local' ? 'global' : 'local';
    dom.chatChannel.textContent = state.chatChannel === 'local' ? 'РЯДОМ' : 'МИР';
    dom.chatChannel.title = state.chatChannel === 'local' ? 'Локальный радиус' : 'Глобальный канал';
  });
  dom.chatForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const message = dom.chatInput.value.trim();
    if (!message || !state.socket?.connected) return;
    state.socket.emit('chat:send', { channel: state.chatChannel, message }, (result) => { if (!result?.ok) handleAck(result); });
    dom.chatInput.value = ''; dom.chatInput.blur(); dom.canvas.focus({ preventScroll: true });
  });

  function toggleInventory() {
    if (dom.inventoryPanel.classList.contains('hidden')) { closePanels(); openPanel(dom.inventoryPanel); }
    else dom.inventoryPanel.classList.add('hidden');
  }
  function togglePanel(panel) {
    if (panel.classList.contains('hidden')) { closePanels(); openPanel(panel); }
    else panel.classList.add('hidden');
  }
  function openPanel(panel) { panel.classList.remove('hidden'); }
  function closePanels() { $$('.side-panel').forEach((panel) => panel.classList.add('hidden')); }
  $$('.close-panel').forEach((button) => button.addEventListener('click', () => $( `#${button.dataset.close}` )?.classList.add('hidden')));
  $('#inventory-toggle').addEventListener('click', toggleInventory);
  $('#build-toggle').addEventListener('click', () => togglePanel(dom.buildPanel));
  $$('.tab-button').forEach((button) => button.addEventListener('click', () => switchTab(button.dataset.tab)));
  function switchTab(tabId) {
    state.currentTab = tabId;
    $$('.tab-button').forEach((button) => button.classList.toggle('active', button.dataset.tab === tabId));
    $$('.tab-content').forEach((content) => content.classList.toggle('active', content.id === tabId));
  }

  function safeColor(color) { return isHexColor(color) ? color : '#a7b88f'; }
  function glyphFor(prototype) {
    const icon = String(prototype?.visual?.icon ?? '').toLowerCase();
    if (ICON_GLYPHS[icon]) return ICON_GLYPHS[icon];
    const key = Object.keys(ICON_GLYPHS).find((candidate) => icon.includes(candidate));
    return key ? ICON_GLYPHS[key] : (prototype?.type === 'tile' ? '▧' : prototype?.type === 'structure' ? '▦' : '◆');
  }
  function roundedRect(context, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    context.beginPath(); context.moveTo(x + r, y); context.arcTo(x + width, y, x + width, y + height, r); context.arcTo(x + width, y + height, x, y + height, r); context.arcTo(x, y + height, x, y, r); context.arcTo(x, y, x + width, y, r); context.closePath();
  }
  function parseColor(color) {
    const match = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(color ?? '');
    return match ? [parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16)] : [160, 180, 150];
  }
  function shade(color, amount) {
    const values = parseColor(color).map((value) => clamp(value + amount, 0, 255));
    return `rgb(${values.map((value) => Math.round(value)).join(',')})`;
  }
  function mixColor(a, b, amount) {
    const ca = parseColor(a); const cb = parseColor(b);
    return `rgb(${ca.map((value, index) => Math.round(mix(value, cb[index], amount))).join(',')})`;
  }
  function toRgba(color, alpha) { const [r, g, b] = parseColor(color); return `rgba(${r},${g},${b},${alpha})`; }
  function hashNoise(x, y, seed) { let value = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453; return value - Math.floor(value); }

  // Clean up pointers and tooltips if modal clicks cover the canvas.
  document.addEventListener('pointerdown', (event) => {
    if (event.target.closest('.side-panel, .modal, .topbar, .chat-panel, .hotbar, .right-rail')) state.pointer.inside = false;
  });
  dom.inventoryPanel.addEventListener('pointerdown', () => { state.pointer.inside = false; });
  dom.buildPanel.addEventListener('pointerdown', () => { state.pointer.inside = false; });
  dom.adminPanel.addEventListener('pointerdown', () => { state.pointer.inside = false; });
})();
