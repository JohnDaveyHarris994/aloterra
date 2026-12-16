import { distance } from '../../utils/core.js';

export class CraftSystem {
  constructor(registry, inventorySystem) {
    this.registry = registry;
    this.inventorySystem = inventorySystem;
  }

  craft(world, actor, recipeId, requestedCount = 1) {
    const prototype = this.registry.getRecipe(recipeId);
    if (!prototype) return { ok: false, error: 'Рецепт не найден' };
    const recipe = prototype.components.Recipe;
    const count = Math.max(1, Math.min(20, Math.floor(Number(requestedCount) || 1)));
    const queue = actor.components.Crafting ?? (actor.components.Crafting = { queue: [] });
    if (queue.queue.length >= 8) return { ok: false, error: 'Очередь изготовления заполнена' };

    const stationTags = recipe.stationTags ?? [];
    let stationId = null;
    if (stationTags.length) {
      const station = [...world.entities.values()].find((entity) => {
        const stationComponent = entity.components.CraftStation;
        return stationComponent && distance(actor, entity) <= 4.5 && stationTags.some((tag) => stationComponent.tags?.includes(tag));
      });
      if (!station) return { ok: false, error: `Нужна рабочая станция: ${stationTags.join(' или ')}` };
      stationId = station.id;
    }

    const required = new Map();
    for (const input of recipe.inputs ?? []) {
      required.set(input.prototypeId, (required.get(input.prototypeId) ?? 0) + input.count * count);
    }
    for (const [itemId, amount] of required) {
      if (this.inventorySystem.count(actor, itemId) < amount) {
        return { ok: false, error: `Не хватает: ${this.registry.get(itemId)?.name ?? itemId}` };
      }
    }
    for (const [itemId, amount] of required) {
      this.inventorySystem.remove(actor, itemId, amount);
    }

    const duration = Math.max(0.1, Number(recipe.craftSeconds) || 1) * count;
    const job = {
      recipeId,
      count,
      stationId,
      startedAt: world.settings.tick,
      readyAt: world.settings.tick + Math.max(1, Math.round(duration * 30))
    };
    queue.queue.push(job);
    return { ok: true, job: { ...job }, queueLength: queue.queue.length };
  }

  update(world, emit = () => {}) {
    for (const entity of world.entities.values()) {
      const queue = entity.components.Crafting?.queue;
      if (!Array.isArray(queue) || queue.length === 0) continue;
      const job = queue[0];
      if (world.settings.tick < job.readyAt) continue;
      const recipe = this.registry.getRecipe(job.recipeId)?.components.Recipe;
      if (!recipe) {
        queue.shift();
        emit({ type: 'craft:failed', entityId: entity.id, recipeId: job.recipeId, reason: 'Рецепт удалён' });
        continue;
      }
      let canFit = true;
      const temporarySlots = structuredClone(entity.components.Inventory?.slots ?? []);
      for (const output of recipe.outputs ?? []) {
        const remaining = this.inventorySystem.addToSlots(temporarySlots, output.prototypeId, output.count * job.count);
        if (remaining > 0) {
          canFit = false;
          break;
        }
      }
      if (!canFit) continue;
      entity.components.Inventory.slots = temporarySlots;
      queue.shift();
      emit({ type: 'craft:completed', entityId: entity.id, recipeId: job.recipeId, count: job.count });
    }
  }
}
