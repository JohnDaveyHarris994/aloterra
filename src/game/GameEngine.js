import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { CommandService } from './CommandService.js';
import { World } from './World.js';
import { InventorySystem } from './systems/InventorySystem.js';
import { HealthSystem } from './systems/HealthSystem.js';
import { PhysicsSystem } from './systems/PhysicsSystem.js';
import { InteractionSystem } from './systems/InteractionSystem.js';
import { LogicSystem } from './systems/LogicSystem.js';
import { LightSystem } from './systems/LightSystem.js';
import { CraftSystem } from './systems/CraftSystem.js';
import { ConstructionSystem } from './systems/ConstructionSystem.js';
import { NatureSystem } from './systems/NatureSystem.js';
import { AccessControlSystem } from './systems/AccessControlSystem.js';
import { clamp, deepClone, distance, isFiniteNumber, isValidColor, normalizeVector, sanitizeText } from '../utils/core.js';
import { makeRng } from '../utils/rng.js';

const PUBLIC_COMPONENTS = [
  'Physics', 'Health', 'Hunger', 'Destructible', 'Door', 'Switch', 'LightEmitter', 'LogicSender', 'LogicReceiver', 'LogicGate',
  'Sign', 'Growth', 'Harvestable', 'Trap', 'Timer', 'Player', 'Appearance', 'CraftStation', 'Container',
  'AccessControl', 'CodeLock', 'Pickupable'
];

export class GameEngine extends EventEmitter {
  constructor({ registry, world, worldGenerator, worldStore, tickRate = 30, logger = console }) {
    super();
    this.registry = registry;
    this.world = world;
    this.worldGenerator = worldGenerator;
    this.worldStore = worldStore;
    this.tickRate = tickRate;
    this.deltaSeconds = 1 / tickRate;
    this.logger = logger;
    this.sessions = new Map();
    this.pendingEvents = [];
    this.timer = null;
    this.autosaveTimer = null;
    this.lastTickAt = performance.now();
    this.installSystems(world);
    this.commandService = new CommandService(this, worldStore);
  }

  installSystems(world) {
    this.random = makeRng((world.seed ^ 0xa10e77a) >>> 0);
    this.inventorySystem = new InventorySystem(this.registry);
    this.healthSystem = new HealthSystem(this.registry, this.inventorySystem, this.random);
    this.physicsSystem = new PhysicsSystem(this.registry, this.healthSystem, this.random);
    this.interactionSystem = new InteractionSystem(this.registry, this.inventorySystem, this.healthSystem, this.physicsSystem);
    this.logicSystem = new LogicSystem(this.inventorySystem, this.interactionSystem);
    this.lightSystem = new LightSystem(this.registry);
    this.craftSystem = new CraftSystem(this.registry, this.inventorySystem);
    this.constructionSystem = new ConstructionSystem(this.registry, this.inventorySystem, this.physicsSystem);
    this.natureSystem = new NatureSystem(this.random, this.registry.worldgen);
    this.accessControlSystem = new AccessControlSystem();
  }

  start() {
    if (this.timer) return;
    this.lastTickAt = performance.now();
    this.timer = setInterval(() => this.step(), 1000 / this.tickRate);
    this.autosaveTimer = setInterval(async () => {
      try {
        const saved = await this.worldStore.save(this.world);
        this.logger.info?.(`[ALOTERRA] Автосохранение: ${saved.bytes} байт`);
      } catch (error) {
        this.logger.error?.(`[ALOTERRA] Ошибка автосохранения: ${error.message}`);
      }
    }, Math.max(10, Number(this.registry.worldgen.world.autosaveSeconds) || 120) * 1000);
    this.autosaveTimer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.autosaveTimer) clearInterval(this.autosaveTimer);
    this.timer = null;
    this.autosaveTimer = null;
  }

  step() {
    const world = this.world;
    world.settings.tick += 1;
    this.lastTickAt = performance.now();
    const deltaSeconds = this.deltaSeconds;
    const events = this.pendingEvents.splice(0);
    const emitEvent = (event) => events.push(event);
    const inputs = new Map();
    const now = performance.now();
    for (const session of this.sessions.values()) {
      if (now - session.lastInputAt > 600) session.input = { x: 0, y: 0 };
      if (world.getEntity(session.entityId)) inputs.set(session.entityId, session.input);
    }

    this.lightSystem.update(world, this.deltaSeconds);
    this.physicsSystem.update(world, inputs, deltaSeconds, emitEvent);
    this.logicSystem.update(world, emitEvent);
    this.craftSystem.update(world, emitEvent);
    this.natureSystem.update(world);
    this.emit('tick', { tick: world.settings.tick, events, snapshot: world.settings.tick % 2 === 0 });
  }

  join(socketId, { nickname, appearance = {}, playerToken } = {}) {
    if (this.sessions.has(socketId)) return { ok: false, error: 'Сессия уже присоединена' };
    const safeNickname = sanitizeText(nickname, 20).replace(/\s+/g, ' ');
    if (safeNickname.length < 2) return { ok: false, error: 'Имя должно содержать не менее двух символов' };
    const tokenInUse = [...this.sessions.values()].some((session) => session.playerToken === playerToken && playerToken);
    if (tokenInUse) return { ok: false, error: 'Этот профиль уже подключён' };

    let token = typeof playerToken === 'string' && this.world.playerTokens.has(playerToken) ? playerToken : null;
    let player = token ? this.world.getEntity(this.world.playerTokens.get(token)) : null;
    if (!player?.components.Player) {
      token = crypto.randomBytes(24).toString('base64url');
      player = this.createPlayer(safeNickname, appearance, token, true);
    } else {
      player.components.Player.nickname = safeNickname;
      player.components.Player.connected = true;
      player.components.Appearance ??= { color: '#66b6e3', style: 'wanderer' };
      if (isValidColor(appearance.color)) player.components.Appearance.color = appearance.color;
      this.world.playerTokens.set(token, player.id);
      if (!this.physicsSystem.isLocationFree(this.world, player, player.x, player.y)) this.movePlayerToSafeSpawn(player);
    }
    player.components.Player.nickname = safeNickname;
    player.components.Player.connected = true;
    const session = {
      entityId: player.id,
      playerToken: token,
      isAdmin: false,
      input: { x: 0, y: 0 },
      inputSeq: -1,
      lastInputAt: performance.now(),
      connectedAt: Date.now()
    };
    this.sessions.set(socketId, session);
    this.queueEvent({ type: 'player:joined', entityId: player.id });
    return {
      ok: true,
      entityId: player.id,
      playerToken: token,
      worldId: this.world.worldId,
      tickRate: this.tickRate
    };
  }

  createPlayer(nickname, appearance, token, giveStarterItems) {
    const player = this.world.createEntity('player_avatar', this.world.settings.spawnX, this.world.settings.spawnY);
    player.components.Player.nickname = nickname;
    player.components.Player.connected = true;
    if (isValidColor(appearance.color)) player.components.Appearance.color = appearance.color;
    if (typeof appearance.style === 'string') player.components.Appearance.style = sanitizeText(appearance.style, 24);
    player.components.Crafting ??= { queue: [] };
    this.world.playerTokens.set(token, player.id);
    this.movePlayerToSafeSpawn(player);
    if (giveStarterItems) {
      for (const starter of this.registry.worldgen.starterItems ?? []) {
        this.inventorySystem.add(player, starter.prototypeId, starter.count ?? 1);
      }
    }
    return player;
  }

  movePlayerToSafeSpawn(player) {
    const spawnX = this.world.settings.spawnX;
    const spawnY = this.world.settings.spawnY;
    for (let radius = 0; radius <= 10; radius += 1) {
      for (let y = -radius; y <= radius; y += 1) {
        for (let x = -radius; x <= radius; x += 1) {
          if (radius > 0 && Math.max(Math.abs(x), Math.abs(y)) !== radius) continue;
          const candidateX = Math.floor(spawnX) + x + 0.5;
          const candidateY = Math.floor(spawnY) + y + 0.5;
          if (this.physicsSystem.isLocationFree(this.world, player, candidateX, candidateY)) {
            player.x = candidateX;
            player.y = candidateY;
            return true;
          }
        }
      }
    }
    player.x = spawnX;
    player.y = spawnY;
    return false;
  }

  disconnect(socketId) {
    const session = this.sessions.get(socketId);
    if (!session) return;
    const player = this.world.getEntity(session.entityId);
    if (player?.components.Player) player.components.Player.connected = false;
    this.sessions.delete(socketId);
    this.queueEvent({ type: 'player:left', entityId: session.entityId });
  }

  setAdmin(socketId, enabled) {
    const session = this.sessions.get(socketId);
    if (!session) return false;
    session.isAdmin = Boolean(enabled);
    return true;
  }

  setInput(socketId, input) {
    const session = this.sessions.get(socketId);
    if (!session) return { ok: false, error: 'Сначала войдите в мир' };
    if (!isFiniteNumber(input?.x) || !isFiniteNumber(input?.y)) return { ok: false, error: 'Некорректный инпут' };
    if (input.seq !== undefined) {
      if (!Number.isSafeInteger(input.seq) || input.seq <= session.inputSeq) return { ok: false, error: 'Устаревший номер инпута' };
      session.inputSeq = input.seq;
    }
    session.input = normalizeVector(clamp(input.x, -1, 1), clamp(input.y, -1, 1));
    session.lastInputAt = performance.now();
    return { ok: true, seq: session.inputSeq };
  }

  getSession(socketId) {
    return this.sessions.get(socketId);
  }

  getPlayer(socketId) {
    const session = this.sessions.get(socketId);
    return session ? this.world.getEntity(session.entityId) : undefined;
  }

  getPlayerList() {
    return [...this.sessions.values()].map((session) => {
      const entity = this.world.getEntity(session.entityId);
      if (!entity) return null;
      return {
        id: entity.id,
        nickname: entity.components.Player.nickname,
        color: entity.components.Appearance?.color ?? '#66b6e3',
        x: entity.x,
        y: entity.y,
        isAdmin: Boolean(session.isAdmin)
      };
    }).filter(Boolean);
  }

  getInventory(socketId) {
    const player = this.getPlayer(socketId);
    return player ? this.inventorySystem.snapshot(player) : undefined;
  }

  interact(socketId, targetId) {
    const actor = this.getPlayer(socketId);
    const result = this.interactionSystem.interact(this.world, actor, targetId, (event) => this.queueEvent(event));
    if (result.ok) {
      this.queueEvent({ type: 'entity:updated', entityId: targetId });
      if (result.inventory) this.queueEvent({ type: 'container:opened', playerId: actor.id, targetId });
    }
    return result;
  }

  attack(socketId, targetId) {
    const actor = this.getPlayer(socketId);
    return this.interactionSystem.attack(this.world, actor, targetId, (event) => this.queueEvent(event));
  }

  pickup(socketId, targetId) {
    const actor = this.getPlayer(socketId);
    const result = this.interactionSystem.pickup(this.world, actor, targetId);
    if (result.ok) {
      this.queueEvent({ type: 'entity:picked_up', entityId: targetId, playerId: actor.id });
      this.queueEvent({ type: 'inventory:changed', entityId: actor.id });
    }
    return result;
  }

  build(socketId, prototypeId, x, y, rotation = 0) {
    const actor = this.getPlayer(socketId);
    const result = this.constructionSystem.place(this.world, actor, prototypeId, { x, y }, rotation);
    if (result.ok) {
      this.queueEvent(result.type === 'tile'
        ? { type: 'tile:changed', x: result.x, y: result.y, prototypeId: result.prototypeId }
        : { type: 'entity:spawned', entityId: result.entityId, prototypeId, x: result.x, y: result.y });
      this.queueEvent({ type: 'inventory:changed', entityId: actor.id });
    }
    return result;
  }

  linkLogic(socketId, sourceId, targetId) {
    const actor = this.getPlayer(socketId);
    const result = this.logicSystem.link(this.world, actor, sourceId, targetId);
    if (result.ok) this.queueEvent({ type: 'logic:linked', sourceId, targetId });
    return result;
  }

  unlinkLogic(socketId, sourceId, targetId) {
    const actor = this.getPlayer(socketId);
    const result = this.logicSystem.unlink(this.world, actor, sourceId, targetId);
    if (result.ok) this.queueEvent({ type: 'logic:unlinked', sourceId, targetId });
    return result;
  }

  selectSlot(socketId, slot) {
    const actor = this.getPlayer(socketId);
    if (!actor) return { ok: false, error: 'Сначала войдите в мир' };
    const ok = this.inventorySystem.select(actor, slot);
    if (ok) this.queueEvent({ type: 'inventory:changed', entityId: actor.id });
    return ok ? { ok: true, selected: slot } : { ok: false, error: 'Недопустимая ячейка хотбара' };
  }

  moveInventory(socketId, from, to, count) {
    const actor = this.getPlayer(socketId);
    if (!actor) return { ok: false, error: 'Сначала войдите в мир' };
    const ok = this.inventorySystem.move(actor, from, to, count);
    if (ok) this.queueEvent({ type: 'inventory:changed', entityId: actor.id });
    return ok ? { ok: true } : { ok: false, error: 'Нельзя переместить этот стек' };
  }

  useItem(socketId, slot, x, y) {
    const actor = this.getPlayer(socketId);
    if (!actor) return { ok: false, error: 'Сначала войдите в мир' };
    const index = Number.isInteger(slot) ? slot : actor.components.Inventory.selected;
    const current = actor.components.Inventory.slots[index];
    if (!current) return { ok: false, error: 'Выбранная ячейка пуста' };
    const item = this.registry.get(current.prototypeId);
    let result;
    if (item?.components.Placeable) {
      result = this.constructionSystem.placeFromItem(this.world, actor, index, { x, y });
    } else {
      result = this.interactionSystem.useItem(this.world, actor, index, { x, y }, (event) => this.queueEvent(event));
    }
    if (result.ok) this.queueEvent({ type: 'inventory:changed', entityId: actor.id });
    if (result.ok && result.entityId) this.queueEvent({ type: 'entity:spawned', entityId: result.entityId, prototypeId: result.prototypeId, x: result.x, y: result.y });
    return result;
  }

  throwItem(socketId, slot, directionX, directionY) {
    const actor = this.getPlayer(socketId);
    if (!actor) return { ok: false, error: 'Сначала войдите в мир' };
    const index = Number.isInteger(slot) ? slot : actor.components.Inventory.selected;
    const inventorySlot = actor.components.Inventory.slots[index];
    if (!inventorySlot) return { ok: false, error: 'Выбранная ячейка пуста' };
    const prototype = this.registry.get(inventorySlot.prototypeId);
    const throwable = prototype?.components.Throwable;
    if (!throwable) return { ok: false, error: 'Предмет нельзя метнуть' };
    if (!isFiniteNumber(directionX) || !isFiniteNumber(directionY) || Math.hypot(directionX, directionY) < 0.01) {
      return { ok: false, error: 'Некорректное направление броска' };
    }
    const direction = normalizeVector(directionX, directionY);
    this.inventorySystem.removeFromSlots(actor.components.Inventory.slots, inventorySlot.prototypeId, 1);
    const projectile = this.world.createEntity(inventorySlot.prototypeId, actor.x + direction.x * 0.45, actor.y + direction.y * 0.45, {
      components: {
        Thrown: { ownerId: actor.id, damage: throwable.damage ?? 8, lifetimeSeconds: throwable.lifetimeSeconds ?? 1, remainingSeconds: throwable.lifetimeSeconds ?? 1 },
        Velocity: { x: direction.x * (throwable.speed ?? 9), y: direction.y * (throwable.speed ?? 9) }
      }
    });
    delete projectile.components.Pickupable;
    this.queueEvent({ type: 'projectile:thrown', entityId: projectile.id, prototypeId: projectile.prototypeId, x: projectile.x, y: projectile.y });
    this.queueEvent({ type: 'inventory:changed', entityId: actor.id });
    return { ok: true, entityId: projectile.id };
  }

  craft(socketId, recipeId, count = 1) {
    const actor = this.getPlayer(socketId);
    if (!actor) return { ok: false, error: 'Сначала войдите в мир' };
    const result = this.craftSystem.craft(this.world, actor, recipeId, count);
    if (result.ok) this.queueEvent({ type: 'inventory:changed', entityId: actor.id });
    return result;
  }

  editSign(socketId, targetId, text) {
    const actor = this.getPlayer(socketId);
    const target = this.world.getEntity(targetId);
    if (!actor || !target) return { ok: false, error: 'Игрок или табличка не найдены' };
    const sign = target.components.Sign;
    if (!sign?.editable) return { ok: false, error: 'Текст этого объекта нельзя редактировать' };
    if (distance(actor, target) > 3.2) return { ok: false, error: 'Табличка слишком далеко' };
    if (target.components.AccessControl?.locked) return { ok: false, error: 'Объект заперт' };
    sign.text = sanitizeText(text, Math.max(1, Math.min(1000, sign.maxLength ?? 280)));
    sign.updatedAt = this.world.settings.tick;
    this.queueEvent({ type: 'entity:updated', entityId: targetId });
    return { ok: true, text: sign.text };
  }

  configureAccessCode(socketId, targetId, newCode, currentCode = '') {
    const actor = this.getPlayer(socketId);
    const target = this.world.getEntity(targetId);
    const result = this.accessControlSystem.setCode(actor, target, newCode, currentCode);
    if (result.ok) this.queueEvent({ type: 'entity:updated', entityId: targetId });
    return result;
  }

  toggleAccessCode(socketId, targetId, code) {
    const actor = this.getPlayer(socketId);
    const target = this.world.getEntity(targetId);
    const result = this.accessControlSystem.toggle(actor, target, code);
    if (result.ok) this.queueEvent({ type: 'entity:updated', entityId: targetId });
    return result;
  }

  moveContainer(socketId, targetId, direction, from, to, count) {
    const actor = this.getPlayer(socketId);
    const target = this.world.getEntity(targetId);
    const container = target?.components.Container;
    if (!actor || !container) return { ok: false, error: 'Хранилище не найдено' };
    if (distance(actor, target) > 3.2) return { ok: false, error: 'Хранилище слишком далеко' };
    if (container.locked || target.components.AccessControl?.locked) return { ok: false, error: 'Хранилище заперто' };
    if (!['toContainer', 'toPlayer'].includes(direction)) return { ok: false, error: 'Некорректное направление перемещения' };
    const sourceSlots = direction === 'toContainer' ? actor.components.Inventory.slots : container.slots;
    const destinationSlots = direction === 'toContainer' ? container.slots : actor.components.Inventory.slots;
    const result = transferSlot(sourceSlots, destinationSlots, from, to, count, this.registry);
    if (!result.ok) return result;
    this.queueEvent({ type: 'container:updated', entityId: targetId });
    this.queueEvent({ type: 'inventory:changed', entityId: actor.id });
    return { ok: true, moved: result.moved };
  }

  dropItem(socketId, slot, count = 1) {
    const actor = this.getPlayer(socketId);
    if (!actor) return { ok: false, error: 'Сначала войдите в мир' };
    const index = Number.isInteger(slot) ? slot : actor.components.Inventory.selected;
    const inventorySlot = actor.components.Inventory.slots[index];
    if (!inventorySlot) return { ok: false, error: 'Ячейка пуста' };
    const amount = Math.max(1, Math.min(inventorySlot.count, Math.floor(Number(count) || 1)));
    const prototypeId = inventorySlot.prototypeId;
    this.inventorySystem.removeFromSlots(actor.components.Inventory.slots, prototypeId, amount);
    const entity = this.world.createEntity(prototypeId, actor.x + 0.35, actor.y + 0.1, { components: { Pickupable: { count: amount } } });
    this.queueEvent({ type: 'entity:spawned', entityId: entity.id, prototypeId, x: entity.x, y: entity.y });
    this.queueEvent({ type: 'inventory:changed', entityId: actor.id });
    return { ok: true, entityId: entity.id, count: amount };
  }

  giveItem(actor, prototypeId, count) {
    const prototype = this.registry.get(prototypeId);
    if (!actor || prototype?.type !== 'item') return { ok: false, error: 'Указанный прототип не является предметом' };
    const remainder = this.inventorySystem.add(actor, prototypeId, count);
    const added = count - remainder;
    if (added > 0) this.queueEvent({ type: 'inventory:changed', entityId: actor.id });
    return added > 0 ? { ok: true, added, remainder } : { ok: false, error: 'В инвентаре нет места' };
  }

  spawnPrototype(actor, prototypeId, count = 1) {
    const prototype = this.registry.get(prototypeId);
    if (!prototype || prototype.type === 'recipe') return { ok: false, error: 'Прототип не найден или не может быть создан' };
    const amount = Math.max(1, Math.min(20, Math.floor(count)));
    let created = 0;
    let remainingItems = amount;
    const baseX = Math.floor(actor?.x ?? this.world.settings.spawnX) + 0.5;
    const baseY = Math.floor(actor?.y ?? this.world.settings.spawnY) + 0.5;
    const attempts = prototype.type === 'item'
      ? Math.ceil(amount / Math.max(1, prototype.components.Stackable?.maxStack ?? 1))
      : amount;
    for (let index = 0; index < attempts; index += 1) {
      const x = baseX + (index % 5) - 2;
      const y = baseY + Math.floor(index / 5) + 2;
      if (prototype.type === 'tile') {
        if (x < 0 || y < 0 || x >= this.world.width || y >= this.world.height) continue;
        this.world.setTile(Math.floor(x), Math.floor(y), prototypeId);
        this.queueEvent({ type: 'tile:changed', x: Math.floor(x), y: Math.floor(y), prototypeId });
        created += 1;
        continue;
      }
      const position = this.findFreeSpawnPosition(prototypeId, x, y);
      if (!position) continue;
      const itemCount = prototype.type === 'item'
        ? Math.min(remainingItems, prototype.components.Stackable?.maxStack ?? 1)
        : undefined;
      const entity = this.world.createEntity(prototypeId, position.x, position.y, {
        components: prototype.type === 'item' ? { Pickupable: { count: itemCount } } : {}
      });
      if (prototype.type === 'item') remainingItems -= itemCount;
      this.queueEvent({ type: 'entity:spawned', entityId: entity.id, prototypeId, x: entity.x, y: entity.y });
      created += 1;
    }
    return created > 0 ? { ok: true, count: prototype.type === 'item' ? amount - remainingItems : created } : { ok: false, error: 'Не удалось найти свободное место' };
  }

  findFreeSpawnPosition(prototypeId, x, y) {
    const prototype = this.registry.get(prototypeId);
    if (!prototype) return null;
    const solid = Boolean(prototype.components.Physics?.solid);
    const originX = Math.floor(x) + 0.5;
    const originY = Math.floor(y) + 0.5;
    for (let radius = 0; radius <= 4; radius += 1) {
      for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          if (radius > 0 && Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
          const candidateX = originX + dx;
          const candidateY = originY + dy;
          if (candidateX < 0.5 || candidateY < 0.5 || candidateX >= this.world.width - 0.5 || candidateY >= this.world.height - 0.5) continue;
          if (!solid || this.physicsSystem.isPlacementFree(this.world, prototypeId, candidateX, candidateY)) {
            return { x: candidateX, y: candidateY };
          }
        }
      }
    }
    return null;
  }

  replaceWorld(world, reason = 'load') {
    const previousWorld = this.world;
    this.world = world;
    this.installSystems(world);
    let offset = 0;
    for (const session of this.sessions.values()) {
      const oldPlayer = previousWorld.getEntity(session.entityId);
      const savedId = world.playerTokens.get(session.playerToken);
      let player = savedId ? world.getEntity(savedId) : null;
      if (!player?.components.Player) {
        player = this.createPlayer(
          oldPlayer?.components.Player?.nickname ?? 'Игрок',
          oldPlayer?.components.Appearance ?? {},
          session.playerToken,
          true
        );
      } else {
        player.components.Player.connected = true;
        player.components.Player.nickname ||= oldPlayer?.components.Player?.nickname ?? 'Игрок';
        if (oldPlayer?.components.Appearance) player.components.Appearance = structuredClone(oldPlayer.components.Appearance);
        player.components.Crafting ??= { queue: [] };
        if (!this.physicsSystem.isLocationFree(world, player, player.x, player.y)) this.movePlayerToSafeSpawn(player);
      }
      if (offset > 0 && reason === 'reset') {
        const candidate = this.findFreeSpawnPosition('player_avatar', world.settings.spawnX + offset, world.settings.spawnY + offset);
        if (candidate) { player.x = candidate.x; player.y = candidate.y; }
      }
      session.entityId = player.id;
      session.input = { x: 0, y: 0 };
      session.lastInputAt = performance.now();
      offset += 1;
    }
    this.pendingEvents.length = 0;
    this.emit('world:replaced', { reason, worldId: world.worldId });
  }

  findAdmin(socketId) {
    return Boolean(this.sessions.get(socketId)?.isAdmin);
  }

  queueEvent(event) {
    this.pendingEvents.push(event);
  }

  createWorldInit(socketId) {
    const session = this.sessions.get(socketId);
    if (!session) return undefined;
    const player = this.world.getEntity(session.entityId);
    return {
      world: {
        id: this.world.worldId,
        width: this.world.width,
        height: this.world.height,
        seed: this.world.seed,
        tick: this.world.settings.tick,
        settings: deepClone(this.world.settings),
        tiles: deepClone(this.world.tiles)
      },
      entities: [...this.world.entities.values()].map((entity) => serializeEntity(entity, this.registry)),
      prototypes: this.registry.toPublicJSON(),
      self: player ? serializeEntity(player, this.registry, true) : null,
      inventory: player ? this.inventorySystem.snapshot(player) : null,
      players: this.getPlayerList()
    };
  }

  createSnapshot(socketId, viewRadius = 38) {
    const player = this.getPlayer(socketId);
    if (!player) return undefined;
    const entities = [...this.world.entities.values()]
      .filter((entity) => entity.id === player.id || distance(player, entity) <= viewRadius)
      .map((entity) => serializeEntity(entity, this.registry, entity.id === player.id));
    return {
      tick: this.world.settings.tick,
      serverTime: Date.now(),
      entities,
      lighting: this.lightSystem.snapshot(this.world, player, viewRadius),
      players: this.getPlayerList()
    };
  }

  getAdminState() {
    return {
      pvp: Boolean(this.world.settings.pvp),
      timeOfDay: this.world.settings.timeOfDay,
      tick: this.world.settings.tick,
      worldId: this.world.worldId,
      prototypes: this.registry.list('tile').concat(this.registry.list('structure'), this.registry.list('item'), this.registry.list('entity'))
        .map(({ id, type, name, description, visual }) => ({ id, type, name, description, visual }))
    };
  }
}

function serializeEntity(entity, registry, self = false) {
  const prototype = registry.get(entity.prototypeId);
  const components = {};
  for (const componentName of PUBLIC_COMPONENTS) {
    const component = entity.components[componentName];
    if (!component) continue;
    if (componentName === 'Harvestable') {
      components.Harvestable = {
        remaining: component.remaining,
        readyAt: component.readyAt,
        maxHarvests: component.maxHarvests,
        requiresMature: component.requiresMature
      };
    } else if (componentName === 'Destructible') {
      components.Destructible = { currentHp: component.currentHp, maxHp: component.maxHp };
    } else if (componentName === 'CraftStation') {
      components.CraftStation = { tags: [...(component.tags ?? [])] };
    } else if (componentName === 'Pickupable') {
      components.Pickupable = { count: component.count ?? 1 };
    } else if (componentName === 'Container') {
      components.Container = { capacity: component.capacity, locked: Boolean(component.locked) };
    } else if (componentName === 'AccessControl') {
      components.AccessControl = { lockable: Boolean(component.lockable), locked: Boolean(component.locked) };
    } else if (componentName === 'CodeLock') {
      components.CodeLock = { enabled: Boolean(component.enabled), configured: Boolean(component.codeHash && component.salt), locked: Boolean(component.locked) };
    } else {
      components[componentName] = deepClone(component);
    }
  }
  if (self && entity.components.Inventory) components.Inventory = deepClone(entity.components.Inventory);
  return {
    id: entity.id,
    prototypeId: entity.prototypeId,
    type: prototype?.type,
    x: entity.x,
    y: entity.y,
    rotation: entity.rotation,
    components
  };
}

function transferSlot(sourceSlots, destinationSlots, from, to, count, registry) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0
    || from >= sourceSlots.length || to >= destinationSlots.length) {
    return { ok: false, error: 'Некорректная ячейка' };
  }
  const source = sourceSlots[from];
  if (!source) return { ok: false, error: 'Исходная ячейка пуста' };
  const destination = destinationSlots[to];
  const requested = Math.max(1, Math.floor(Number(count) || source.count));
  const amount = Math.min(source.count, requested);
  const maxStack = Math.max(1, registry.get(source.prototypeId)?.components.Stackable?.maxStack ?? 1);
  if (!destination) {
    const moved = Math.min(amount, maxStack);
    destinationSlots[to] = { ...source, count: moved };
    source.count -= moved;
    if (source.count <= 0) sourceSlots[from] = null;
    return { ok: true, moved };
  }
  if (destination.prototypeId !== source.prototypeId || destination.durability !== source.durability) {
    if (amount !== source.count) return { ok: false, error: 'Нельзя объединить разные предметы' };
    sourceSlots[from] = destination;
    destinationSlots[to] = source;
    return { ok: true, moved: amount };
  }
  const moved = Math.min(amount, Math.max(0, maxStack - destination.count));
  if (moved <= 0) return { ok: false, error: 'Целевой стек заполнен' };
  destination.count += moved;
  source.count -= moved;
  if (source.count <= 0) sourceSlots[from] = null;
  return { ok: true, moved };
}
