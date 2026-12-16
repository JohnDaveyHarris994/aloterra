import { clamp } from '../../utils/core.js';

const DEFAULT_WEATHER = [{ id: 'clear', weight: 1, durationSeconds: 180, growthMultiplier: 1, moistureBonus: false }];

export class NatureSystem {
  constructor(random = Math.random, worldgen = {}) {
    this.random = random;
    this.weatherStates = worldgen.weather?.states?.length ? worldgen.weather.states : DEFAULT_WEATHER;
    this.lastHungerTick = 0;
  }

  update(world) {
    const nowSeconds = world.settings.tick / 30;
    if (nowSeconds - (world.settings.weatherChangedAt ?? 0) >= this.getWeatherDuration(world.settings.weather)) {
      world.settings.weather = this.chooseWeather(world.settings.weather);
      world.settings.weatherChangedAt = nowSeconds;
    }

    if (world.settings.tick - this.lastHungerTick >= 30) {
      this.lastHungerTick = world.settings.tick;
      this.updateHunger(world);
    }

    for (const entity of world.entities.values()) {
      this.updateGrowth(world, entity, nowSeconds);
      this.updateHarvest(world, entity, nowSeconds);
    }
  }

  getWeatherState(weatherId) {
    return this.weatherStates.find((weather) => weather.id === weatherId) ?? this.weatherStates[0];
  }

  getWeatherDuration(weatherId) {
    return this.getWeatherState(weatherId)?.durationSeconds ?? 180;
  }

  chooseWeather(previous) {
    const choices = this.weatherStates.filter((weather) => weather.id !== previous);
    if (choices.length === 0) return this.weatherStates[0]?.id ?? 'clear';
    const total = choices.reduce((sum, entry) => sum + Math.max(0, Number(entry.weight) || 0), 0);
    if (total <= 0) return choices[0].id;
    let value = this.random() * total;
    for (const choice of choices) {
      value -= Math.max(0, Number(choice.weight) || 0);
      if (value <= 0) return choice.id;
    }
    return choices[0].id;
  }

  updateHunger(world) {
    for (const entity of world.entities.values()) {
      const hunger = entity.components.Hunger;
      if (!hunger) continue;
      hunger.current = clamp((hunger.current ?? hunger.max) - (Number(hunger.drainPerMinute) || 0) / 60, 0, hunger.max);
      if (hunger.current <= 0 && entity.components.Health) {
        entity.components.Health.current = Math.max(1, entity.components.Health.current - 1);
      }
    }
  }

  updateGrowth(world, entity, nowSeconds) {
    const growth = entity.components.Growth;
    if (!growth || growth.stage >= growth.maxStage) return;
    const plant = entity.components.Plant;
    const weather = this.getWeatherState(world.settings.weather);
    if (plant) {
      const terrain = world.tilePrototypeAt(entity.x, entity.y)?.components.Terrain;
      if ((terrain?.fertility ?? 0) < (plant.requiresFertility ?? 0)) return;
      if ((terrain?.moisture ?? 0) < (plant.requiresMoisture ?? 0) && !weather?.moistureBonus) return;
    }
    if (!Number.isFinite(growth.nextGrowthAt) || growth.nextGrowthAt <= 0) {
      growth.nextGrowthAt = nowSeconds + Math.max(1, Number(growth.secondsPerStage) || 30);
      return;
    }
    if (nowSeconds < growth.nextGrowthAt) return;
    const growthMultiplier = clamp(Number(this.getWeatherState(world.settings.weather)?.growthMultiplier) || 1, 0.25, 3);
    const period = Math.max(1, Number(growth.secondsPerStage) || 30) * growthMultiplier;
    growth.stage = Math.min(growth.maxStage, growth.stage + 1);
    growth.nextGrowthAt = nowSeconds + period;
  }

  updateHarvest(world, entity, nowSeconds) {
    const harvestable = entity.components.Harvestable;
    if (!harvestable || !Number.isFinite(harvestable.readyAt) || harvestable.readyAt <= 0 || nowSeconds < harvestable.readyAt) return;
    harvestable.remaining = Math.max(1, Math.floor(harvestable.maxHarvests ?? 1));
    harvestable.readyAt = 0;
  }
}
