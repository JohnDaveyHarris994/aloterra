import { clamp, distance } from '../../utils/core.js';

export class LightSystem {
  constructor(registry) {
    this.registry = registry;
  }

  update(world, deltaSeconds) {
    const dayLength = Math.max(60, Number(world.settings.dayLengthSeconds) || 900);
    world.settings.timeOfDay = (world.settings.timeOfDay + deltaSeconds / dayLength) % 1;
    const sun = Math.max(0, Math.sin(world.settings.timeOfDay * Math.PI * 2));
    world.settings.daylight = Number(sun.toFixed(3));
    world.settings.ambient = Number((0.16 + sun * 0.78).toFixed(3));
  }

  snapshot(world, center, radius = 40) {
    const lights = [];
    for (const entity of world.entities.values()) {
      const emitter = entity.components.LightEmitter;
      if (emitter?.enabled && distance(center, entity) <= radius) {
        lights.push(toLight(entity.id, entity.x, entity.y, emitter));
      }
      const inventory = entity.components.Inventory;
      if (!entity.components.Player || !inventory) continue;
      const selected = inventory.slots[inventory.selected];
      const heldEmitter = selected && this.registry?.get(selected.prototypeId)?.components.LightEmitter;
      if (heldEmitter?.enabled && distance(center, entity) <= radius) {
        lights.push(toLight(`${entity.id}:held`, entity.x, entity.y, heldEmitter));
      }
    }
    return {
      timeOfDay: world.settings.timeOfDay,
      daylight: world.settings.daylight ?? 0,
      ambient: world.settings.ambient ?? 0.16,
      weather: world.settings.weather,
      lights
    };
  }
}

function toLight(entityId, x, y, emitter) {
  return {
    entityId,
    x,
    y,
    color: emitter.color ?? '#ffffff',
    range: Math.max(0, Number(emitter.range) || 0),
    intensity: clamp(Number(emitter.intensity) || 0, 0, 2),
    flicker: clamp(Number(emitter.flicker) || 0, 0, 1)
  };
}
