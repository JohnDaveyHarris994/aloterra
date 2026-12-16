import { distance } from '../../utils/core.js';

export class ConstructionSystem {
  constructor(registry, inventorySystem, physicsSystem) {
    this.registry = registry;
    this.inventorySystem = inventorySystem;
    this.physicsSystem = physicsSystem;
  }

  place(world, actor, prototypeId, position, rotation = 0) {
    const prototype = this.registry.get(prototypeId);
    const buildable = prototype?.components.Buildable;
    if (!buildable || !['tile', 'structure', 'entity'].includes(prototype.type)) {
      return { ok: false, error: 'Этот прототип нельзя строить' };
    }
    if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) return { ok: false, error: 'Некорректные координаты' };
    const requiredToolTag = buildable.requiredToolTag ?? 'build';
    if (!this.inventorySystem.hasSelectedToolTag(actor, requiredToolTag)) return { ok: false, error: 'Выберите подходящий инструмент в хотбаре' };
    const tileX = Math.floor(position.x);
    const tileY = Math.floor(position.y);
    if (tileX < 0 || tileY < 0 || tileX >= world.width || tileY >= world.height) return { ok: false, error: 'За границами мира строить нельзя' };
    const targetX = tileX + 0.5;
    const targetY = tileY + 0.5;
    const range = Math.max(1, Number(buildable.range) || 5);
    if (distance(actor, { x: targetX, y: targetY }) > range) return { ok: false, error: 'Точка строительства слишком далеко' };
    if (!this.hasMaterials(actor, buildable.cost ?? [])) return { ok: false, error: 'Не хватает материалов' };

    if (prototype.type === 'tile') {
      if (this.registry.get(world.tiles[tileY][tileX])?.components.Physics?.solid) {
        return { ok: false, error: 'Нельзя заменить непроходимый тайл' };
      }
      this.consumeMaterials(actor, buildable.cost ?? []);
      world.setTile(tileX, tileY, prototype.id);
      return { ok: true, type: 'tile', x: tileX, y: tileY, prototypeId: prototype.id };
    }

    const x = tileX + 0.5;
    const y = tileY + 0.5;
    if (!this.physicsSystem.isPlacementFree(world, prototype.id, x, y)) return { ok: false, error: 'Место занято или недоступно' };
    this.consumeMaterials(actor, buildable.cost ?? []);
    const entity = world.createEntity(prototype.id, x, y, { rotation });
    return { ok: true, type: 'entity', entityId: entity.id, prototypeId: prototype.id, x, y };
  }

  placeFromItem(world, actor, slotIndex, position) {
    const inventory = actor?.components.Inventory;
    const slot = inventory?.slots[slotIndex];
    const item = slot && this.registry.get(slot.prototypeId);
    const placeable = item?.components.Placeable;
    if (!placeable || !position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) {
      return { ok: false, error: 'Предмет нельзя разместить в указанной точке' };
    }
    const prototype = this.registry.get(placeable.prototypeId);
    if (!prototype || !['structure', 'entity'].includes(prototype.type)) return { ok: false, error: 'Прототип размещения недоступен' };
    const tileX = Math.floor(position.x);
    const tileY = Math.floor(position.y);
    const x = tileX + 0.5;
    const y = tileY + 0.5;
    if (distance(actor, { x, y }) > Math.max(1, Number(placeable.range) || 5)) return { ok: false, error: 'Точка размещения слишком далеко' };
    if (tileX < 0 || tileY < 0 || tileX >= world.width || tileY >= world.height
      || !this.physicsSystem.isPlacementFree(world, prototype.id, x, y)) {
      return { ok: false, error: 'Место занято или недоступно' };
    }
    const entity = world.createEntity(prototype.id, x, y);
    this.inventorySystem.removeFromSlots(inventory.slots, slot.prototypeId, 1);
    return { ok: true, type: 'entity', entityId: entity.id, prototypeId: prototype.id, x, y };
  }

  hasMaterials(actor, costs) {
    return costs.every((cost) => this.inventorySystem.count(actor, cost.prototypeId) >= cost.count);
  }

  consumeMaterials(actor, costs) {
    for (const cost of costs) {
      const removed = this.inventorySystem.remove(actor, cost.prototypeId, cost.count);
      if (!removed) throw new Error(`Инвентарная транзакция нарушена для ${cost.prototypeId}`);
    }
  }
}
