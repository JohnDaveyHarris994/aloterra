import { distance } from '../../utils/core.js';

export class HealthSystem {
  constructor(registry, inventorySystem, random = Math.random) {
    this.registry = registry;
    this.inventorySystem = inventorySystem;
    this.random = random;
  }

  damage(world, target, amount, options = {}) {
    if (!target || !Number.isFinite(amount) || amount <= 0) return { ok: false, error: 'Некорректный урон' };
    const destructible = target.components.Destructible;
    const health = target.components.Health;
    if (!destructible && !health) return { ok: false, error: 'Эту сущность нельзя повредить' };

    if (options.sourceEntityId) {
      const source = world.getEntity(options.sourceEntityId);
      if (source?.components.Player && target.components.Player && source.id !== target.id && !world.settings.pvp) {
        return { ok: false, error: 'PvP отключено' };
      }
    }

    const multiplier = this.getWeaknessMultiplier(destructible, options.toolTags ?? []);
    const damage = Math.max(0.1, amount * multiplier);
    if (destructible) {
      destructible.currentHp = Math.max(0, (destructible.currentHp ?? destructible.maxHp) - damage);
      if (health) health.current = Math.min(health.current ?? health.max, destructible.currentHp);
      if (destructible.currentHp <= 0) {
        this.destroy(world, target, options);
        return { ok: true, damage, destroyed: true };
      }
      return { ok: true, damage, hp: destructible.currentHp, maxHp: destructible.maxHp };
    }

    health.current = Math.max(0, (health.current ?? health.max) - damage);
    if (health.current <= 0) {
      this.handleHealthZero(world, target, options);
      return { ok: true, damage, defeated: true };
    }
    return { ok: true, damage, hp: health.current, maxHp: health.max };
  }

  heal(target, amount) {
    const health = target?.components?.Health;
    if (!health || !Number.isFinite(amount) || amount <= 0) return false;
    const previous = health.current ?? health.max;
    health.current = Math.min(health.max, previous + amount);
    return health.current > previous;
  }

  getWeaknessMultiplier(destructible, toolTags) {
    const weaknesses = destructible?.weaknesses;
    if (!weaknesses || typeof weaknesses !== 'object') return 1;
    let multiplier = 1;
    for (const tag of toolTags) {
      if (Number.isFinite(weaknesses[tag])) multiplier = Math.max(multiplier, weaknesses[tag]);
    }
    return Math.max(0.1, Math.min(5, multiplier));
  }

  destroy(world, entity, options = {}) {
    const drops = entity.components.Destructible?.drops ?? [];
    this.spawnDrops(world, entity.x, entity.y, drops);
    world.removeEntity(entity.id);
    options.emit?.({ type: 'entity:destroyed', entityId: entity.id, prototypeId: entity.prototypeId, x: entity.x, y: entity.y });
  }

  handleHealthZero(world, entity, options = {}) {
    if (entity.components.Player) {
      entity.components.Health.current = entity.components.Health.max;
      entity.components.Hunger && (entity.components.Hunger.current = Math.max(25, entity.components.Hunger.current ?? entity.components.Hunger.max));
      entity.x = world.settings.spawnX;
      entity.y = world.settings.spawnY;
      entity.components.Velocity && (entity.components.Velocity = { x: 0, y: 0 });
      options.emit?.({ type: 'player:respawn', entityId: entity.id, x: entity.x, y: entity.y });
      return;
    }
    if (entity.components.Destructible) {
      this.destroy(world, entity, options);
      return;
    }
    world.removeEntity(entity.id);
    options.emit?.({ type: 'entity:removed', entityId: entity.id, x: entity.x, y: entity.y });
  }

  spawnDrops(world, x, y, drops) {
    for (const drop of drops) {
      if (this.random() > (drop.chance ?? 1)) continue;
      const prototype = this.registry.get(drop.prototypeId);
      if (prototype?.type !== 'item') continue;
      let count = Math.max(1, Math.floor(drop.count ?? 1));
      const maxStack = Math.max(1, prototype.components.Stackable?.maxStack ?? 1);
      while (count > 0) {
        const amount = Math.min(count, maxStack);
        world.createEntity(drop.prototypeId, x + (this.random() - 0.5) * 0.5, y + (this.random() - 0.5) * 0.5, {
          components: { Pickupable: { count: amount } }
        });
        count -= amount;
      }
    }
  }

  applyKnockback(entity, from, strength) {
    if (!entity?.components.Physics || !Number.isFinite(strength) || strength <= 0) return;
    const length = distance(entity, from);
    if (length < 0.001) return;
    const velocity = entity.components.Velocity ?? { x: 0, y: 0 };
    velocity.x = (velocity.x ?? 0) + ((entity.x - from.x) / length) * strength;
    velocity.y = (velocity.y ?? 0) + ((entity.y - from.y) / length) * strength;
    entity.components.Velocity = velocity;
  }
}
