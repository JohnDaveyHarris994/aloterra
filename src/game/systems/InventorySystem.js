import { deepClone } from '../../utils/core.js';

export class InventorySystem {
  constructor(registry) {
    this.registry = registry;
  }

  getSlots(entity, componentName = 'Inventory') {
    const component = entity?.components?.[componentName];
    if (!component || !Array.isArray(component.slots)) throw new Error('У сущности нет инвентаря');
    return component.slots;
  }

  count(entity, prototypeId) {
    return this.getSlots(entity).reduce((sum, slot) => sum + (slot?.prototypeId === prototypeId ? slot.count : 0), 0);
  }

  has(entity, prototypeId, count = 1) {
    return this.count(entity, prototypeId) >= count;
  }

  add(entity, prototypeId, count, options = {}) {
    return this.addToSlots(this.getSlots(entity), prototypeId, count, options);
  }

  addToSlots(slots, prototypeId, count, options = {}) {
    const prototype = this.registry.get(prototypeId);
    if (prototype?.type !== 'item') throw new Error(`${prototypeId} не является предметом`);
    let remaining = Math.max(0, Math.floor(Number(count) || 0));
    if (remaining === 0) return 0;
    const maxStack = Math.max(1, Math.floor(prototype.components.Stackable?.maxStack ?? 1));
    const durability = Number.isFinite(options.durability) ? options.durability : undefined;

    if (maxStack > 1) {
      for (const slot of slots) {
        if (!slot || slot.prototypeId !== prototypeId || (durability !== undefined && slot.durability !== durability)) continue;
        const amount = Math.min(remaining, maxStack - slot.count);
        slot.count += amount;
        remaining -= amount;
        if (remaining === 0) return 0;
      }
    }

    for (let index = 0; index < slots.length && remaining > 0; index += 1) {
      if (slots[index]) continue;
      const amount = Math.min(remaining, maxStack);
      slots[index] = {
        prototypeId,
        count: amount,
        ...(durability !== undefined ? { durability } : {})
      };
      remaining -= amount;
    }
    return remaining;
  }

  remove(entity, prototypeId, count) {
    return this.removeFromSlots(this.getSlots(entity), prototypeId, count);
  }

  removeFromSlots(slots, prototypeId, count) {
    const required = Math.max(0, Math.floor(Number(count) || 0));
    if (this.countInSlots(slots, prototypeId) < required) return false;
    let remaining = required;
    for (let index = 0; index < slots.length && remaining > 0; index += 1) {
      const slot = slots[index];
      if (!slot || slot.prototypeId !== prototypeId) continue;
      const removed = Math.min(slot.count, remaining);
      slot.count -= removed;
      remaining -= removed;
      if (slot.count <= 0) slots[index] = null;
    }
    return remaining === 0;
  }

  countInSlots(slots, prototypeId) {
    return slots.reduce((sum, slot) => sum + (slot?.prototypeId === prototypeId ? slot.count : 0), 0);
  }

  selectedItem(entity) {
    const inventory = entity?.components?.Inventory;
    if (!inventory) return undefined;
    const slot = inventory.slots[inventory.selected];
    if (!slot) return undefined;
    return { slot, prototype: this.registry.get(slot.prototypeId), index: inventory.selected };
  }

  selectedTool(entity) {
    const selected = this.selectedItem(entity);
    if (!selected) return undefined;
    const tool = selected.prototype?.components.Tool;
    const weapon = selected.prototype?.components.Weapon;
    if (!tool && !weapon) return undefined;
    return { ...selected, tool, weapon };
  }

  hasSelectedToolTag(entity, tag) {
    if (!tag) return true;
    return this.selectedTool(entity)?.tool?.tags?.includes(tag) ?? false;
  }

  select(entity, index) {
    const inventory = entity?.components?.Inventory;
    if (!inventory || !Number.isInteger(index) || index < 0 || index >= inventory.hotbarSlots) return false;
    inventory.selected = index;
    return true;
  }

  move(entity, from, to, count) {
    const inventory = entity?.components?.Inventory;
    if (!inventory || !Number.isInteger(from) || !Number.isInteger(to)
      || from < 0 || to < 0 || from >= inventory.capacity || to >= inventory.capacity || from === to) {
      return false;
    }
    const source = inventory.slots[from];
    if (!source) return false;
    const destination = inventory.slots[to];
    const requested = Math.max(1, Math.floor(Number(count) || source.count));
    const amount = Math.min(source.count, requested);
    if (!destination) {
      inventory.slots[to] = { ...source, count: amount };
      source.count -= amount;
      if (source.count <= 0) inventory.slots[from] = null;
      return true;
    }
    if (destination.prototypeId === source.prototypeId && destination.durability === source.durability) {
      const maxStack = Math.max(1, this.registry.get(source.prototypeId)?.components.Stackable?.maxStack ?? 1);
      const transfer = Math.min(amount, Math.max(0, maxStack - destination.count));
      if (transfer <= 0) return false;
      destination.count += transfer;
      source.count -= transfer;
      if (source.count <= 0) inventory.slots[from] = null;
      return true;
    }
    if (amount !== source.count) return false;
    inventory.slots[to] = source;
    inventory.slots[from] = destination;
    return true;
  }

  snapshot(entity) {
    const inventory = entity?.components?.Inventory;
    return inventory ? deepClone(inventory) : undefined;
  }
}
