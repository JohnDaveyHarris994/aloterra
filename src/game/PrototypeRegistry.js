import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deepClone } from '../utils/core.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultDataDirectory = path.resolve(__dirname, '../../data');
const prototypeFiles = new Map([
  ['tiles.json', 'tile'],
  ['structures.json', 'structure'],
  ['items.json', 'item'],
  ['entities.json', 'entity'],
  ['recipes.json', 'recipe']
]);

export class PrototypeRegistry {
  constructor(prototypes, worldgen) {
    this.byId = new Map();
    this.byType = new Map();
    this.worldgen = worldgen;
    for (const prototype of prototypes) {
      if (this.byId.has(prototype.id)) throw new Error(`Повторяющийся prototype id: ${prototype.id}`);
      this.byId.set(prototype.id, prototype);
      const group = this.byType.get(prototype.type) ?? [];
      group.push(prototype);
      this.byType.set(prototype.type, group);
    }
    for (const group of this.byType.values()) group.sort((a, b) => a.id.localeCompare(b.id));
    this.validateReferences();
  }

  static async load(dataDirectory = defaultDataDirectory) {
    const prototypes = [];
    for (const [filename, expectedType] of prototypeFiles) {
      const fullPath = path.join(dataDirectory, 'prototypes', filename);
      let document;
      try {
        document = JSON.parse(await readFile(fullPath, 'utf8'));
      } catch (error) {
        throw new Error(`Не удалось загрузить ${fullPath}: ${error.message}`, { cause: error });
      }
      if (!document || !Array.isArray(document.prototypes)) {
        throw new Error(`${filename}: ожидался объект с массивом "prototypes"`);
      }
      for (const [index, prototype] of document.prototypes.entries()) {
        validatePrototype(prototype, expectedType, `${filename}[${index}]`);
        prototypes.push(prototype);
      }
    }

    const worldgenPath = path.join(dataDirectory, 'worldgen.json');
    let worldgen;
    try {
      worldgen = JSON.parse(await readFile(worldgenPath, 'utf8'));
    } catch (error) {
      throw new Error(`Не удалось загрузить ${worldgenPath}: ${error.message}`, { cause: error });
    }
    validateWorldgen(worldgen);
    return new PrototypeRegistry(prototypes, worldgen);
  }

  validateReferences() {
    const requireType = (id, expectedType, owner) => {
      const target = this.byId.get(id);
      if (!target) throw new Error(`${owner}: неизвестный prototype id "${id}"`);
      if (expectedType && target.type !== expectedType) {
        throw new Error(`${owner}: "${id}" имеет тип ${target.type}, ожидался ${expectedType}`);
      }
    };

    for (const prototype of this.byId.values()) {
      const components = prototype.components ?? {};
      for (const [componentName, component] of Object.entries(components)) {
        const lists = componentName === 'Recipe'
          ? [...(component.inputs ?? []), ...(component.outputs ?? [])]
          : ['Buildable', 'Destructible', 'Harvestable'].includes(componentName)
            ? componentName === 'Buildable' ? (component.cost ?? []) : (component.drops ?? [])
            : [];
        for (const entry of lists) requireType(entry.prototypeId, 'item', `${prototype.id}.${componentName}`);
        if (componentName === 'Placeable' || componentName === 'Plantable') {
          requireType(component.prototypeId, componentName === 'Plantable' ? 'entity' : undefined, `${prototype.id}.${componentName}`);
        }
        if (componentName === 'WorldGenerationSpawn') {
          for (const biome of component.biomes ?? []) {
            if (typeof biome !== 'string' || !biome) throw new Error(`${prototype.id}.WorldGenerationSpawn содержит пустой biome`);
          }
        }
      }
    }

    for (const structure of this.worldgen.starterStructures ?? []) {
      requireType(structure.prototypeId, 'structure', 'worldgen.starterStructures');
    }
    for (const ruin of this.worldgen.ruins ?? []) {
      for (const structure of ruin.structures ?? []) {
        requireType(structure.prototypeId, 'structure', 'worldgen.ruins');
      }
    }
    for (const item of this.worldgen.starterItems ?? []) {
      requireType(item.prototypeId, 'item', 'worldgen.starterItems');
    }
    for (const biome of this.worldgen.biomes) {
      if (!this.list('tile').some((tile) => tile.components?.WorldGeneration?.biome === biome.id)) {
        throw new Error(`В биоме "${biome.id}" нет тайла с WorldGeneration.biome`);
      }
    }
  }

  get(id) {
    return this.byId.get(id);
  }

  require(id) {
    const prototype = this.get(id);
    if (!prototype) throw new Error(`Неизвестный прототип: ${id}`);
    return prototype;
  }

  list(type) {
    return [...(this.byType.get(type) ?? [])];
  }

  getRecipe(id) {
    const prototype = this.get(id);
    return prototype?.type === 'recipe' ? prototype : undefined;
  }

  toPublicJSON() {
    return {
      prototypes: [...this.byId.values()].map((prototype) => deepClone(prototype)),
      worldgen: deepClone(this.worldgen)
    };
  }
}

function validatePrototype(prototype, expectedType, location) {
  if (!prototype || typeof prototype !== 'object' || Array.isArray(prototype)) {
    throw new Error(`${location}: прототип должен быть объектом`);
  }
  if (typeof prototype.id !== 'string' || !/^[a-z][a-z0-9_]{1,63}$/.test(prototype.id)) {
    throw new Error(`${location}: id должен соответствовать формату snake_case`);
  }
  if (prototype.type !== expectedType) {
    throw new Error(`${location}: тип должен быть "${expectedType}"`);
  }
  if (typeof prototype.name !== 'string' || !prototype.name.trim()) {
    throw new Error(`${location}: отсутствует name`);
  }
  if (typeof prototype.description !== 'string') {
    throw new Error(`${location}: description должен быть строкой`);
  }
  if (!prototype.visual || typeof prototype.visual !== 'object' || typeof prototype.visual.color !== 'string') {
    throw new Error(`${location}: visual.color обязателен`);
  }
  if (!prototype.components || typeof prototype.components !== 'object' || Array.isArray(prototype.components)) {
    throw new Error(`${location}: components должен быть объектом`);
  }
  for (const [componentName, component] of Object.entries(prototype.components)) {
    if (!componentName || !component || typeof component !== 'object' || Array.isArray(component)) {
      throw new Error(`${location}: компонент "${componentName}" должен быть объектом`);
    }
  }
  if (expectedType === 'recipe' && !prototype.components.Recipe) {
    throw new Error(`${location}: для рецепта обязателен компонент Recipe`);
  }
}

function validateWorldgen(worldgen) {
  if (!worldgen || typeof worldgen !== 'object' || !worldgen.world || !Array.isArray(worldgen.biomes)) {
    throw new Error('worldgen.json: некорректная структура');
  }
  const { width, height, dayLengthSeconds } = worldgen.world;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 32 || height < 32 || width > 512 || height > 512) {
    throw new Error('worldgen.json: размеры мира должны быть целыми числами в диапазоне 32..512');
  }
  if (!(dayLengthSeconds > 0)) throw new Error('worldgen.json: dayLengthSeconds должен быть положительным');
  for (const biome of worldgen.biomes) {
    if (!biome.id || typeof biome.id !== 'string' || !biome.when || typeof biome.when !== 'object') {
      throw new Error('worldgen.json: каждый биом должен иметь id и when');
    }
  }
  if (worldgen.weather && (!Array.isArray(worldgen.weather.states) || worldgen.weather.states.length === 0)) {
    throw new Error('worldgen.json: weather.states должен быть непустым массивом');
  }
  for (const weather of worldgen.weather?.states ?? []) {
    if (typeof weather.id !== 'string' || !(weather.durationSeconds > 0) || Number(weather.weight) < 0) {
      throw new Error('worldgen.json: некорректное описание weather state');
    }
  }
}
