import { clamp, normalizeVector } from '../../utils/core.js';

export class PhysicsSystem {
  constructor(registry, healthSystem, random = Math.random) {
    this.registry = registry;
    this.healthSystem = healthSystem;
    this.random = random;
  }

  update(world, inputs, deltaSeconds, emit = () => {}) {
    for (const entity of world.entities.values()) {
      const physics = entity.components.Physics;
      if (!physics) continue;
      let movement = inputs.get(entity.id);
      if (!movement && entity.components.Wanderer) movement = this.getWanderMovement(world, entity);
      if (!movement && !entity.components.Velocity) continue;

      const speed = Math.max(0, Number(entity.components.Movement?.speed) || 0);
      const direction = movement ? normalizeVector(clamp(movement.x, -1, 1), clamp(movement.y, -1, 1)) : { x: 0, y: 0 };
      const tile = world.tilePrototypeAt(entity.x, entity.y);
      const movementMultiplier = Math.max(0, Number(tile?.components.Terrain?.movementMultiplier ?? tile?.components.Physics?.movementMultiplier ?? 1));
      const velocity = entity.components.Velocity ?? { x: 0, y: 0 };
      const targetX = direction.x * speed * movementMultiplier + (velocity.x ?? 0);
      const targetY = direction.y * speed * movementMultiplier + (velocity.y ?? 0);
      const dx = targetX * deltaSeconds;
      const dy = targetY * deltaSeconds;
      const previous = { x: entity.x, y: entity.y };

      if (dx) {
        const nextX = entity.x + dx;
        if (this.isLocationFree(world, entity, nextX, entity.y)) entity.x = nextX;
        else if (entity.components.Velocity) velocity.x = 0;
      }
      if (dy) {
        const nextY = entity.y + dy;
        if (this.isLocationFree(world, entity, entity.x, nextY)) entity.y = nextY;
        else if (entity.components.Velocity) velocity.y = 0;
      }

      if (entity.components.Velocity) {
        const decay = Math.exp(-7 * deltaSeconds);
        velocity.x = (velocity.x ?? 0) * decay;
        velocity.y = (velocity.y ?? 0) * decay;
        if (Math.hypot(velocity.x, velocity.y) < 0.03) {
          delete entity.components.Velocity;
        } else {
          entity.components.Velocity = velocity;
        }
      }

      if (entity.components.Thrown) this.updateThrown(world, entity, deltaSeconds, emit);
      if (previous.x !== entity.x || previous.y !== entity.y) entity.components.Transform ??= {};
    }
  }

  getWanderMovement(world, entity) {
    const wanderer = entity.components.Wanderer;
    const nowSeconds = world.settings.tick / 30;
    if (nowSeconds >= (wanderer.nextChangeAt ?? 0)) {
      const angle = this.random() * Math.PI * 2;
      const moving = this.random() > 0.28;
      wanderer.directionX = moving ? Math.cos(angle) : 0;
      wanderer.directionY = moving ? Math.sin(angle) : 0;
      wanderer.nextChangeAt = nowSeconds + Math.max(0.25, Number(wanderer.intervalSeconds) || 2);
    }
    return { x: wanderer.directionX ?? 0, y: wanderer.directionY ?? 0 };
  }

  isLocationFree(world, entity, x, y) {
    const physics = entity.components.Physics ?? {};
    const halfWidth = Math.max(0.05, Number(physics.width ?? (physics.radius ?? 0.25) * 2) / 2);
    const halfHeight = Math.max(0.05, Number(physics.height ?? (physics.radius ?? 0.25) * 2) / 2);
    const minTileX = Math.floor(x - halfWidth + 0.001);
    const maxTileX = Math.floor(x + halfWidth - 0.001);
    const minTileY = Math.floor(y - halfHeight + 0.001);
    const maxTileY = Math.floor(y + halfHeight - 0.001);

    for (let tileY = minTileY; tileY <= maxTileY; tileY += 1) {
      for (let tileX = minTileX; tileX <= maxTileX; tileX += 1) {
        if (tileX < 0 || tileY < 0 || tileX >= world.width || tileY >= world.height) return false;
        const tileId = world.tiles[tileY][tileX];
        if (this.registry.get(tileId)?.components.Physics?.solid) return false;
      }
    }

    if (!physics.solid && !entity.components.Thrown) return true;
    for (const other of world.entities.values()) {
      if (other.id === entity.id || !other.components.Physics?.solid) continue;
      if (Math.abs(other.x - x) > halfWidth + entityHalfWidth(other) + 0.05) continue;
      if (Math.abs(other.y - y) > halfHeight + entityHalfHeight(other) + 0.05) continue;
      if (overlaps(entity, x, y, other)) return false;
    }
    return true;
  }

  hasLineOfSight(world, from, to, ignoreEntityId) {
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const steps = Math.max(1, Math.ceil(length * 5));
    for (let index = 1; index < steps; index += 1) {
      const t = index / steps;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      const tile = world.tilePrototypeAt(x, y);
      if (tile?.components.Physics?.opaque) return false;
      for (const entity of world.entities.values()) {
        if (entity.id === ignoreEntityId || entity.id === from.id || !entity.components.Physics) continue;
        const physics = entity.components.Physics;
        if (!physics.solid && !physics.opaque) continue;
        if (Math.abs(entity.x - x) < entityHalfWidth(entity) && Math.abs(entity.y - y) < entityHalfHeight(entity)) return false;
      }
    }
    return true;
  }

  isPlacementFree(world, prototypeId, x, y, ignoreEntityId) {
    const prototype = this.registry.get(prototypeId);
    if (!prototype) return false;
    const probe = {
      id: '__placement_probe__',
      x,
      y,
      components: structuredClone(prototype.components)
    };
    if (!probe.components.Physics?.solid) return true;
    for (const entity of world.entities.values()) {
      if (entity.id === ignoreEntityId || !entity.components.Physics?.solid) continue;
      if (overlaps(probe, x, y, entity)) return false;
    }
    const physics = probe.components.Physics;
    const halfWidth = entityHalfWidth(probe);
    const halfHeight = entityHalfHeight(probe);
    const minTileX = Math.floor(x - halfWidth + 0.001);
    const maxTileX = Math.floor(x + halfWidth - 0.001);
    const minTileY = Math.floor(y - halfHeight + 0.001);
    const maxTileY = Math.floor(y + halfHeight - 0.001);
    for (let tileY = minTileY; tileY <= maxTileY; tileY += 1) {
      for (let tileX = minTileX; tileX <= maxTileX; tileX += 1) {
        if (tileX < 0 || tileY < 0 || tileX >= world.width || tileY >= world.height) return false;
        if (this.registry.get(world.tiles[tileY][tileX])?.components.Physics?.solid) return false;
      }
    }
    return true;
  }

  updateThrown(world, entity, deltaSeconds, emit) {
    const thrown = entity.components.Thrown;
    thrown.remainingSeconds = Math.max(0, (thrown.remainingSeconds ?? thrown.lifetimeSeconds ?? 1) - deltaSeconds);
    const ownerId = thrown.ownerId;
    for (const target of world.entities.values()) {
      if (target.id === entity.id || target.id === ownerId || !target.components.Health && !target.components.Destructible) continue;
      const targetRadius = Math.max(entityHalfWidth(target), entityHalfHeight(target));
      if (Math.hypot(target.x - entity.x, target.y - entity.y) > targetRadius + 0.18) continue;
      const result = this.healthSystem.damage(world, target, thrown.damage ?? 8, { sourceEntityId: ownerId, emit });
      if (result.ok) emit({ type: 'projectile:hit', entityId: entity.id, targetId: target.id, x: entity.x, y: entity.y });
      world.removeEntity(entity.id);
      return;
    }
    if (thrown.remainingSeconds <= 0) {
      delete entity.components.Thrown;
      delete entity.components.Velocity;
      entity.components.Pickupable = { count: 1 };
    }
  }
}

function entityHalfWidth(entity) {
  const physics = entity.components.Physics ?? {};
  return Math.max(0.05, Number(physics.width ?? (physics.radius ?? 0.25) * 2) / 2);
}

function entityHalfHeight(entity) {
  const physics = entity.components.Physics ?? {};
  return Math.max(0.05, Number(physics.height ?? (physics.radius ?? 0.25) * 2) / 2);
}

function overlaps(a, ax, ay, b) {
  const horizontal = Math.abs(b.x - ax) < entityHalfWidth(a) + entityHalfWidth(b);
  const vertical = Math.abs(b.y - ay) < entityHalfHeight(a) + entityHalfHeight(b);
  return horizontal && vertical;
}
