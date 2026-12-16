import { createId, deepClone, mergeDeep } from '../utils/core.js';

export const SAVE_VERSION = 1;

export class World {
  constructor({ width, height, seed, worldId, settings, tiles, entities, nextEntityNumber, playerTokens, registry }) {
    this.width = width;
    this.height = height;
    this.seed = Number(seed) >>> 0;
    this.worldId = worldId ?? `world-${this.seed.toString(36)}`;
    this.registry = registry;
    this.tiles = tiles ?? Array.from({ length: height }, () => Array(width).fill('grass_tile'));
    this.entities = new Map();
    this.nextEntityNumber = Math.max(1, Number(nextEntityNumber) || 1);
    this.playerTokens = new Map(Object.entries(playerTokens ?? {}));
    this.settings = {
      timeOfDay: 0.28,
      dayLengthSeconds: registry.worldgen.world.dayLengthSeconds,
      pvp: false,
      weather: registry.worldgen.weather?.states?.[0]?.id ?? 'clear',
      weatherChangedAt: 0,
      tick: 0,
      spawnX: Math.floor(width / 2) + 0.5,
      spawnY: Math.floor(height / 2) + 0.5,
      ...(settings ?? {})
    };

    for (const entity of entities ?? []) this.addEntity(entity);
  }

  static fromSnapshot(snapshot, registry) {
    if (!snapshot || snapshot.version !== SAVE_VERSION || !snapshot.world) {
      throw new Error(`Несовместимая версия сохранения (ожидалась ${SAVE_VERSION})`);
    }
    const saved = snapshot.world;
    if (!Number.isInteger(saved.width) || !Number.isInteger(saved.height)
      || saved.width < 16 || saved.height < 16 || saved.width > 512 || saved.height > 512) {
      throw new Error('Сохранение содержит некорректный размер мира');
    }
    if (!Array.isArray(saved.tiles) || saved.tiles.length !== saved.height
      || saved.tiles.some((row) => !Array.isArray(row) || row.length !== saved.width)) {
      throw new Error('Сохранение содержит некорректную сетку тайлов');
    }
    for (const row of saved.tiles) {
      for (const tileId of row) {
        if (registry.get(tileId)?.type !== 'tile') throw new Error(`Сохранение ссылается на неизвестный тайл "${tileId}"`);
      }
    }
    const world = new World({
      width: saved.width,
      height: saved.height,
      seed: saved.seed,
      worldId: saved.worldId,
      settings: saved.settings,
      tiles: deepClone(saved.tiles),
      nextEntityNumber: saved.nextEntityNumber,
      playerTokens: saved.playerTokens,
      registry
    });
    for (const entry of saved.entities ?? []) {
      const prototype = registry.get(entry.prototypeId);
      if (!prototype || !['entity', 'structure', 'item'].includes(prototype.type)) {
        throw new Error(`Сохранение ссылается на неизвестную сущность "${entry.prototypeId}"`);
      }
      world.addEntity(entry);
    }
    return world;
  }

  addEntity(entity) {
    if (!entity || typeof entity.id !== 'string' || typeof entity.prototypeId !== 'string') {
      throw new Error('Некорректная запись сущности');
    }
    const prototype = this.registry.require(entity.prototypeId);
    if (!['entity', 'structure', 'item'].includes(prototype.type)) {
      throw new Error(`Прототип ${prototype.id} нельзя добавить как сущность`);
    }
    if (this.entities.has(entity.id)) throw new Error(`Повторяющийся entity id ${entity.id}`);
    const normalized = {
      id: entity.id,
      prototypeId: entity.prototypeId,
      x: finiteOr(entity.x, this.settings.spawnX),
      y: finiteOr(entity.y, this.settings.spawnY),
      rotation: finiteOr(entity.rotation, 0),
      components: mergeDeep(prototype.components, entity.components ?? {})
    };
    initializeRuntimeComponents(normalized.components);
    this.entities.set(normalized.id, normalized);
    const counter = parseEntityCounter(normalized.id);
    if (counter >= this.nextEntityNumber) this.nextEntityNumber = counter + 1;
    return normalized;
  }

  createEntity(prototypeId, x, y, options = {}) {
    const prototype = this.registry.require(prototypeId);
    if (!['entity', 'structure', 'item'].includes(prototype.type)) {
      throw new Error(`${prototypeId} нельзя создать как мировую сущность`);
    }
    const id = options.id ?? createId('e', this.nextEntityNumber++);
    const entity = {
      id,
      prototypeId,
      x: Number(x),
      y: Number(y),
      rotation: Number(options.rotation ?? 0),
      components: mergeDeep(prototype.components, options.components ?? {})
    };
    initializeRuntimeComponents(entity.components);
    this.entities.set(id, entity);
    return entity;
  }

  removeEntity(entityId) {
    const entity = this.entities.get(entityId);
    if (!entity) return false;
    this.entities.delete(entityId);
    for (const other of this.entities.values()) {
      const sender = other.components.LogicSender;
      const receiver = other.components.LogicReceiver;
      const gate = other.components.LogicGate;
      if (sender?.targets) sender.targets = sender.targets.filter((id) => id !== entityId);
      if (receiver?.inputs) receiver.inputs = receiver.inputs.filter((id) => id !== entityId);
      if (gate?.inputs) gate.inputs = gate.inputs.filter((id) => id !== entityId);
    }
    for (const [token, id] of this.playerTokens) {
      if (id === entityId) this.playerTokens.delete(token);
    }
    return true;
  }

  getEntity(entityId) {
    return this.entities.get(entityId);
  }

  getTile(x, y) {
    const tileX = Math.floor(x);
    const tileY = Math.floor(y);
    if (tileX < 0 || tileY < 0 || tileX >= this.width || tileY >= this.height) return undefined;
    return this.tiles[tileY][tileX];
  }

  setTile(x, y, prototypeId) {
    const tileX = Math.floor(x);
    const tileY = Math.floor(y);
    if (tileX < 0 || tileY < 0 || tileX >= this.width || tileY >= this.height) return false;
    if (this.registry.get(prototypeId)?.type !== 'tile') throw new Error(`${prototypeId} не является тайлом`);
    this.tiles[tileY][tileX] = prototypeId;
    return true;
  }

  tilePrototypeAt(x, y) {
    const tileId = this.getTile(x, y);
    return tileId ? this.registry.get(tileId) : undefined;
  }

  entitiesWith(componentName) {
    return [...this.entities.values()].filter((entity) => entity.components[componentName]);
  }

  toSnapshot() {
    return {
      version: SAVE_VERSION,
      world: {
        worldId: this.worldId,
        width: this.width,
        height: this.height,
        seed: this.seed,
        settings: deepClone(this.settings),
        tiles: deepClone(this.tiles),
        entities: [...this.entities.values()].map((entity) => deepClone(entity)),
        nextEntityNumber: this.nextEntityNumber,
        playerTokens: Object.fromEntries(this.playerTokens)
      }
    };
  }
}

function initializeRuntimeComponents(components) {
  if (components.Destructible) {
    const destructible = components.Destructible;
    destructible.currentHp = Number.isFinite(destructible.currentHp) ? destructible.currentHp : destructible.maxHp;
  }
  if (components.Health) {
    const health = components.Health;
    health.current = Number.isFinite(health.current) ? health.current : health.max;
  }
  if (components.Inventory) {
    const inventory = components.Inventory;
    const capacity = Math.max(1, Math.min(100, Math.floor(inventory.capacity ?? 24)));
    inventory.capacity = capacity;
    inventory.slots = normalizeSlots(inventory.slots, capacity);
    inventory.hotbarSlots = Math.max(1, Math.min(9, Math.floor(inventory.hotbarSlots ?? 9)));
    inventory.selected = Math.max(0, Math.min(inventory.hotbarSlots - 1, Math.floor(inventory.selected ?? 0)));
  }
  if (components.Container) {
    const container = components.Container;
    container.capacity = Math.max(1, Math.min(100, Math.floor(container.capacity ?? 12)));
    container.slots = normalizeSlots(container.slots, container.capacity);
  }
  if (components.Harvestable) {
    const harvestable = components.Harvestable;
    harvestable.remaining = Number.isFinite(harvestable.remaining)
      ? harvestable.remaining
      : Math.max(1, Math.floor(harvestable.maxHarvests ?? 1));
    harvestable.readyAt = Number.isFinite(harvestable.readyAt) ? harvestable.readyAt : 0;
  }
  if (components.LogicSender) {
    components.LogicSender.targets = Array.isArray(components.LogicSender.targets) ? components.LogicSender.targets : [];
    components.LogicSender.signal = Boolean(components.LogicSender.signal);
  }
  if (components.LogicReceiver) {
    components.LogicReceiver.inputs = Array.isArray(components.LogicReceiver.inputs) ? components.LogicReceiver.inputs : [];
    components.LogicReceiver.input = Boolean(components.LogicReceiver.input);
    components.LogicReceiver.previousInput = Boolean(components.LogicReceiver.previousInput);
  }
  if (components.LogicGate) {
    components.LogicGate.inputs = Array.isArray(components.LogicGate.inputs) ? components.LogicGate.inputs : [];
    components.LogicGate.output = Boolean(components.LogicGate.output);
  }
  if (components.Sign && typeof components.Sign.text !== 'string') components.Sign.text = '';
  if (components.Player) components.Player.connected = false;
}

function normalizeSlots(slots, capacity) {
  const result = Array.isArray(slots) ? slots.slice(0, capacity) : [];
  while (result.length < capacity) result.push(null);
  return result.map((slot) => {
    if (!slot || typeof slot !== 'object' || typeof slot.prototypeId !== 'string') return null;
    const count = Math.max(1, Math.floor(Number(slot.count) || 1));
    return { prototypeId: slot.prototypeId, count, ...(Number.isFinite(slot.durability) ? { durability: slot.durability } : {}) };
  });
}

function finiteOr(value, fallback) {
  return Number.isFinite(Number(value)) ? Number(value) : fallback;
}

function parseEntityCounter(id) {
  if (!id.startsWith('e')) return 0;
  const parsed = Number.parseInt(id.slice(1), 36);
  return Number.isFinite(parsed) ? parsed : 0;
}
