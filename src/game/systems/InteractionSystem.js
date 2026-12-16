import { distance } from '../../utils/core.js';

export class InteractionSystem {
  constructor(registry, inventorySystem, healthSystem, physicsSystem) {
    this.registry = registry;
    this.inventorySystem = inventorySystem;
    this.healthSystem = healthSystem;
    this.physicsSystem = physicsSystem;
    this.actions = new Map();
    this.registerActions();
  }

  registerActions() {
    this.register('toggle_door', {
      interact: (world, target) => {
        const door = target.components.Door;
        if (!door) return { ok: false, error: 'Устройство не содержит Door' };
        if (door.locked || target.components.AccessControl?.locked) return { ok: false, error: 'Дверь заперта' };
        door.open = !door.open;
        target.components.Physics && (target.components.Physics.solid = !door.open);
        target.components.Physics && (target.components.Physics.opaque = !door.open);
        return { ok: true, open: door.open };
      },
      signal: (world, target, active) => {
        if (active && !target.components.Door?.locked && !target.components.AccessControl?.locked) {
          const door = target.components.Door;
          door.open = !door.open;
          target.components.Physics && (target.components.Physics.solid = !door.open);
          target.components.Physics && (target.components.Physics.opaque = !door.open);
        }
      }
    });

    this.register('toggle_switch', {
      interact: (world, target) => {
        const toggle = target.components.Switch;
        if (!toggle) return { ok: false, error: 'Устройство не содержит Switch' };
        toggle.enabled = !toggle.enabled;
        setPowered(target, toggle.enabled);
        return { ok: true, enabled: toggle.enabled };
      },
      signal: (world, target, active) => {
        if (!active || !target.components.Switch) return;
        target.components.Switch.enabled = !target.components.Switch.enabled;
        setPowered(target, target.components.Switch.enabled);
      }
    });

    this.register('toggle_light', {
      interact: (world, target) => {
        if (!target.components.Switch && !target.components.LightEmitter) {
          return { ok: false, error: 'Устройство не содержит переключаемого света' };
        }
        const enabled = !(target.components.Switch?.enabled ?? target.components.LightEmitter?.enabled ?? false);
        if (target.components.Switch) target.components.Switch.enabled = enabled;
        setPowered(target, enabled);
        return { ok: true, enabled };
      },
      signal: (world, target, active) => {
        if (target.components.Switch) target.components.Switch.enabled = active;
        setPowered(target, active);
      }
    });

    this.register('pulse_signal', {
      interact: (world, target) => {
        const sender = target.components.LogicSender;
        if (!sender) return { ok: false, error: 'Устройство не содержит LogicSender' };
        sender.signal = true;
        sender.pulseUntilTick = world.settings.tick + Math.max(1, Math.round((sender.pulseSeconds ?? 0.35) * 30));
        return { ok: true, signal: true };
      },
      signal: () => undefined
    });

    this.register('open_container', {
      interact: (world, target, { actor }) => {
        const container = target.components.Container;
        if (!container) return { ok: false, error: 'У устройства нет хранилища' };
        if (container.locked || target.components.AccessControl?.locked) return { ok: false, error: 'Хранилище заперто' };
        return { ok: true, containerId: target.id, inventory: structuredClone(container) };
      }
    });

    this.register('open_crafting', {
      interact: (world, target) => {
        const station = target.components.CraftStation;
        if (!station) return { ok: false, error: 'Устройство не является рабочей станцией' };
        return { ok: true, stationTags: [...(station.tags ?? [])] };
      }
    });

    this.register('read_sign', {
      interact: (world, target) => {
        const sign = target.components.Sign;
        if (!sign) return { ok: false, error: 'На объекте нет текста' };
        return { ok: true, text: sign.text, editable: Boolean(sign.editable), maxLength: sign.maxLength ?? 280 };
      }
    });

    this.register('harvest', {
      interact: (world, target, { actor, emit }) => this.harvest(world, actor, target, emit)
    });

    this.register('toggle_timer', {
      interact: (world, target) => {
        const timer = target.components.Timer;
        if (!timer || !target.components.LogicSender) return { ok: false, error: 'Устройство не содержит таймер и LogicSender' };
        timer.enabled = !timer.enabled;
        if (timer.enabled) timer.nextTick = world.settings.tick + Math.max(1, Math.round((timer.intervalSeconds ?? 1) * 30));
        return { ok: true, enabled: timer.enabled };
      }
    });

    this.register('set_light', {
      signal: (world, target, active) => {
        if (target.components.Switch) target.components.Switch.enabled = active;
        setPowered(target, active);
      }
    });

    this.register('relay_signal', {
      signal: (world, target, active) => {
        if (target.components.LogicSender) target.components.LogicSender.signal = active;
      }
    });

    this.register('trigger_trap', {
      signal: (world, target, active, { emit }) => {
        if (!active) return;
        const trap = target.components.Trap;
        if (!trap?.armed || world.settings.tick / 30 < (trap.nextTriggerAt ?? 0)) return;
        trap.nextTriggerAt = world.settings.tick / 30 + Math.max(0.1, Number(trap.cooldownSeconds) || 1);
        for (const victim of world.entities.values()) {
          if (victim.id === target.id || distance(target, victim) > (trap.radius ?? 1)) continue;
          if (!victim.components.Health && !victim.components.Destructible) continue;
          this.healthSystem.damage(world, victim, trap.damage ?? 10, { emit });
        }
        emit({ type: 'trap:triggered', entityId: target.id, x: target.x, y: target.y });
      }
    });

    this.register('terminal_refresh', {
      signal: (world, target) => {
        target.components.Terminal && (target.components.Terminal.refreshedAt = world.settings.tick);
      }
    });
  }

  register(name, handlers) {
    if (this.actions.has(name)) throw new Error(`Повторяющееся действие InteractionSystem: ${name}`);
    this.actions.set(name, handlers);
  }

  interact(world, actor, targetId, emit = () => {}) {
    const target = world.getEntity(targetId);
    if (!actor || !target) return { ok: false, error: 'Игрок или цель не найдены' };
    const interactable = target.components.Interactable;
    if (!interactable?.action) return { ok: false, error: 'С этим объектом нельзя взаимодействовать' };
    const range = Math.max(0.5, Number(interactable.range) || 2.8);
    if (distance(actor, target) > range) return { ok: false, error: 'Слишком далеко' };
    if (this.physicsSystem && !this.physicsSystem.hasLineOfSight(world, actor, target, target.id)) return { ok: false, error: 'Путь к объекту перекрыт' };
    const handler = this.actions.get(interactable.action);
    if (!handler?.interact) return { ok: false, error: `Неизвестное действие: ${interactable.action}` };
    return handler.interact(world, target, { actor, emit, action: interactable.action });
  }

  signalReceiver(world, target, active, emit = () => {}) {
    const action = target.components.LogicReceiver?.action;
    if (!action) return;
    const handler = this.actions.get(action);
    handler?.signal?.(world, target, Boolean(active), { emit, action });
  }

  harvest(world, actor, target, emit) {
    const harvestable = target.components.Harvestable;
    if (!harvestable) return { ok: false, error: 'Эту сущность нельзя собрать' };
    const nowSeconds = world.settings.tick / 30;
    if (nowSeconds < (harvestable.readyAt ?? 0)) return { ok: false, error: 'Ресурс ещё восстанавливается' };
    if ((harvestable.remaining ?? 0) <= 0) return { ok: false, error: 'Здесь пока нечего собирать' };
    const growth = target.components.Growth;
    if (harvestable.requiresMature && growth && growth.stage < growth.maxStage) {
      return { ok: false, error: 'Растение ещё не созрело' };
    }

    const loot = [];
    for (const drop of harvestable.drops ?? []) {
      if (this.healthSystem.random() > (drop.chance ?? 1)) continue;
      const count = Math.max(1, Math.floor(drop.count ?? 1));
      const remainder = this.inventorySystem.add(actor, drop.prototypeId, count);
      const added = count - remainder;
      if (remainder > 0) loot.push({ prototypeId: drop.prototypeId, count: remainder });
      if (added > 0) emit({ type: 'inventory:changed', entityId: actor.id });
    }
    for (const drop of loot) this.healthSystem.spawnDrops(world, target.x, target.y, [drop]);

    harvestable.remaining -= 1;
    const cooldown = Math.max(0, Number(harvestable.cooldownSeconds) || 0);
    if (harvestable.remaining <= 0 && cooldown > 0) {
      harvestable.readyAt = nowSeconds + cooldown;
    } else if (harvestable.remaining <= 0 && !cooldown) {
      world.removeEntity(target.id);
      emit({ type: 'entity:harvested', entityId: target.id, x: target.x, y: target.y });
    }
    return { ok: true, remaining: harvestable.remaining, readyAt: harvestable.readyAt, collected: true };
  }

  attack(world, actor, targetId, emit = () => {}) {
    const target = world.getEntity(targetId);
    if (!target || !actor) return { ok: false, error: 'Игрок или цель не найдены' };
    const selected = this.inventorySystem.selectedTool(actor);
    const tool = selected?.tool;
    const weapon = selected?.weapon;
    const range = Math.max(0.7, Number(weapon?.range ?? tool?.range ?? 1.55));
    if (distance(actor, target) > range) return { ok: false, error: 'Цель находится слишком далеко' };
    if (this.physicsSystem && !this.physicsSystem.hasLineOfSight(world, actor, target, target.id)) return { ok: false, error: 'Путь к цели перекрыт' };
    const toolTags = tool?.tags ?? [];
    const amount = Number(weapon?.damage ?? tool?.power ?? 5);
    const result = this.healthSystem.damage(world, target, amount, {
      sourceEntityId: actor.id,
      toolTags,
      emit
    });
    if (!result.ok) return result;
    if (weapon?.knockback) this.healthSystem.applyKnockback(target, actor, weapon.knockback);
    this.consumeDurability(actor, selected, tool?.durability ?? weapon?.durability);
    emit({ type: 'combat:hit', attackerId: actor.id, targetId, damage: result.damage, hp: result.hp });
    return result;
  }

  consumeDurability(actor, selected, maximum) {
    if (!selected || !Number.isFinite(maximum)) return;
    const slot = actor.components.Inventory.slots[selected.index];
    slot.durability = Number.isFinite(slot.durability) ? slot.durability - 1 : maximum - 1;
    if (slot.durability <= 0) actor.components.Inventory.slots[selected.index] = null;
  }

  pickup(world, actor, targetId) {
    const target = world.getEntity(targetId);
    if (!target || !actor) return { ok: false, error: 'Игрок или предмет не найдены' };
    if (!target.components.Pickupable) return { ok: false, error: 'Эту сущность нельзя подобрать' };
    if (distance(actor, target) > 2.2) return { ok: false, error: 'Предмет слишком далеко' };
    if (this.physicsSystem && !this.physicsSystem.hasLineOfSight(world, actor, target, target.id)) return { ok: false, error: 'Путь к предмету перекрыт' };
    const prototype = this.registry.get(target.prototypeId);
    if (prototype?.type !== 'item') return { ok: false, error: 'На земле лежит неизвестный предмет' };
    const count = Math.max(1, Math.floor(target.components.Pickupable.count ?? 1));
    const remainder = this.inventorySystem.add(actor, target.prototypeId, count);
    const pickedUp = count - remainder;
    if (remainder === 0) world.removeEntity(target.id);
    else target.components.Pickupable.count = remainder;
    if (pickedUp <= 0) return { ok: false, error: 'Инвентарь заполнен' };
    return { ok: true, prototypeId: target.prototypeId, count: pickedUp, remaining: remainder };
  }

  useItem(world, actor, slotIndex, targetPosition, emit = () => {}) {
    const inventory = actor?.components.Inventory;
    const index = Number.isInteger(slotIndex) ? slotIndex : inventory?.selected;
    const slot = inventory?.slots[index];
    if (!slot) return { ok: false, error: 'Выбранная ячейка пуста' };
    const prototype = this.registry.get(slot.prototypeId);
    if (prototype?.type !== 'item') return { ok: false, error: 'Неизвестный предмет' };

    const consumable = prototype.components.Consumable;
    if (consumable) {
      const hunger = actor.components.Hunger;
      const health = actor.components.Health;
      if (hunger && Number(consumable.hunger) > 0) hunger.current = Math.min(hunger.max, hunger.current + consumable.hunger);
      if (health && Number(consumable.health) > 0) health.current = Math.min(health.max, health.current + consumable.health);
      this.inventorySystem.removeFromSlots(inventory.slots, slot.prototypeId, 1);
      return { ok: true, used: slot.prototypeId };
    }

    const placeable = prototype.components.Placeable;
    const plantable = prototype.components.Plantable;
    if (placeable || plantable) {
      if (!targetPosition || !Number.isFinite(targetPosition.x) || !Number.isFinite(targetPosition.y)) {
        return { ok: false, error: 'Нужны координаты размещения' };
      }
      const distanceToTarget = distance(actor, targetPosition);
      const range = Number(placeable?.range ?? plantable?.range ?? 2.5);
      if (distanceToTarget > range) return { ok: false, error: 'Точка размещения слишком далеко' };
      const targetPrototypeId = placeable?.prototypeId ?? plantable?.prototypeId;
      if (placeable) {
        const targetPrototype = this.registry.get(targetPrototypeId);
        if (!targetPrototype || !['structure', 'entity'].includes(targetPrototype.type)) return { ok: false, error: 'Нельзя разместить этот прототип' };
        if (!this.inventorySystem.hasSelectedToolTag(actor, targetPrototype.components.Buildable?.requiredToolTag)) {
          return { ok: false, error: 'Для размещения выберите подходящий инструмент' };
        }
        const entity = world.createEntity(targetPrototypeId, Math.floor(targetPosition.x) + 0.5, Math.floor(targetPosition.y) + 0.5);
        this.inventorySystem.removeFromSlots(inventory.slots, slot.prototypeId, 1);
        return { ok: true, entityId: entity.id };
      }
      const tile = world.tilePrototypeAt(targetPosition.x, targetPosition.y);
      const fertility = tile?.components.Terrain?.fertility ?? 0;
      const moisture = tile?.components.Terrain?.moisture ?? 0;
      const plant = this.registry.get(targetPrototypeId)?.components.Plant;
      if (fertility < (plant?.requiresFertility ?? 0) || moisture < (plant?.requiresMoisture ?? 0)) {
        return { ok: false, error: 'Земля не подходит для посадки' };
      }
      const planted = world.createEntity(targetPrototypeId, Math.floor(targetPosition.x) + 0.5, Math.floor(targetPosition.y) + 0.5);
      this.inventorySystem.removeFromSlots(inventory.slots, slot.prototypeId, 1);
      return { ok: true, entityId: planted.id };
    }
    return { ok: false, error: 'У предмета нет действия использования' };
  }
}

function setPowered(entity, enabled) {
  if (entity.components.LightEmitter) entity.components.LightEmitter.enabled = Boolean(enabled);
  if (entity.components.LogicSender && entity.components.LogicSender.mode !== 'pulse') {
    entity.components.LogicSender.signal = Boolean(enabled);
  }
}
