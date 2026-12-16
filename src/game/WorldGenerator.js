import crypto from 'node:crypto';
import { World } from './World.js';
import { clamp } from '../utils/core.js';
import { fractalNoise, makeRng } from '../utils/rng.js';

export class WorldGenerator {
  constructor(registry) {
    this.registry = registry;
    this.config = registry.worldgen;
  }

  generate(seed = crypto.randomBytes(4).readUInt32LE(0)) {
    const { width, height, dayLengthSeconds } = this.config.world;
    const world = new World({
      width,
      height,
      seed,
      worldId: `world-${(Number(seed) >>> 0).toString(36)}`,
      registry: this.registry,
      settings: { dayLengthSeconds }
    });
    const random = makeRng(seed);
    const center = { x: Math.floor(width / 2), y: Math.floor(height / 2) };
    const tileGroups = this.collectGroundTiles();

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const fields = this.sampleFields(x, y, seed, width, height);
        const biome = this.resolveBiome(fields);
        const tile = this.chooseWeighted(tileGroups.get(biome) ?? [], random)
          ?? this.chooseWeighted(tileGroups.get('grassland') ?? [], random);
        if (!tile) throw new Error(`Нет ground-тайла для биома ${biome}`);
        world.tiles[y][x] = tile.id;
      }
    }

    this.paintStarterPlaza(world, center);
    world.settings.spawnX = center.x + 0.5;
    world.settings.spawnY = center.y + 0.5;
    this.placeStarterStructures(world, center);
    this.placeRuins(world, center);
    this.spawnNaturalResources(world, random, center);
    return world;
  }

  collectGroundTiles() {
    const groups = new Map();
    for (const tile of this.registry.list('tile')) {
      const worldGeneration = tile.components.WorldGeneration;
      if (worldGeneration?.role !== 'ground' || !worldGeneration.biome) continue;
      const group = groups.get(worldGeneration.biome) ?? [];
      group.push(tile);
      groups.set(worldGeneration.biome, group);
    }
    return groups;
  }

  sampleFields(x, y, seed, width, height) {
    const terrain = this.config.terrain;
    const scale = Math.max(4, terrain.elevationScale ?? 22);
    const detailScale = Math.max(2, terrain.detailScale ?? 8);
    const moistureScale = Math.max(4, terrain.moistureScale ?? 17);
    const broad = fractalNoise(seed + 101, x, y, scale, 3);
    const detail = fractalNoise(seed + 313, x, y, detailScale, 2);
    const edgeDistance = Math.min(x, y, width - 1 - x, height - 1 - y) / (Math.min(width, height) * 0.5);
    const edgeFalloff = clamp(edgeDistance / Math.max(0.08, terrain.edgeWaterStrength ?? 0.24), 0, 1);
    const elevation = clamp((broad * 0.78 + detail * 0.22) * edgeFalloff, 0, 1);
    const moisture = clamp(fractalNoise(seed + 733, x, y, moistureScale, 3), 0, 1);
    return { elevation, moisture };
  }

  resolveBiome(fields) {
    for (const rule of this.config.biomes) {
      if (Object.entries(rule.when ?? {}).every(([field, range]) => {
        const value = fields[field];
        if (!Number.isFinite(value)) return false;
        return (range.min === undefined || value >= range.min) && (range.max === undefined || value < range.max);
      })) return rule.id;
    }
    return this.config.biomes.at(-1).id;
  }

  chooseWeighted(candidates, random) {
    if (!candidates.length) return undefined;
    const weights = candidates.map((candidate) => Math.max(0.001, Number(candidate.components.WorldGeneration.weight) || 1));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let point = random() * total;
    for (let index = 0; index < candidates.length; index += 1) {
      point -= weights[index];
      if (point <= 0) return candidates[index];
    }
    return candidates.at(-1);
  }

  paintStarterPlaza(world, center) {
    const { radius, tileTag } = this.config.plaza;
    const plazaTiles = this.registry.list('tile').filter((tile) => tile.components.WorldGeneration?.tags?.includes(tileTag));
    if (!plazaTiles.length) throw new Error(`Нет тайлов с тегом WorldGeneration.tags="${tileTag}"`);
    const plazaTile = plazaTiles[0];
    for (let y = center.y - radius; y <= center.y + radius; y += 1) {
      for (let x = center.x - radius; x <= center.x + radius; x += 1) {
        if (Math.abs(x - center.x) + Math.abs(y - center.y) <= radius * 1.65) {
          world.setTile(x, y, plazaTile.id);
        }
      }
    }
  }

  placeStarterStructures(world, center) {
    for (const placement of this.config.starterStructures ?? []) {
      world.createEntity(
        placement.prototypeId,
        center.x + 0.5 + Number(placement.dx ?? 0),
        center.y + 0.5 + Number(placement.dy ?? 0),
        { rotation: placement.rotation ?? 0, components: placement.components ?? {} }
      );
    }
  }

  placeRuins(world, center) {
    for (const ruin of this.config.ruins ?? []) {
      const desiredX = center.x + Math.floor(Number(ruin.dx) || 0);
      const desiredY = center.y + Math.floor(Number(ruin.dy) || 0);
      const pieces = ruin.structures ?? [];
      let anchor = null;
      for (let radius = 0; radius <= 6 && !anchor; radius += 1) {
        for (let offsetY = -radius; offsetY <= radius && !anchor; offsetY += 1) {
          for (let offsetX = -radius; offsetX <= radius && !anchor; offsetX += 1) {
            if (radius > 0 && Math.max(Math.abs(offsetX), Math.abs(offsetY)) !== radius) continue;
            const candidateX = desiredX + offsetX;
            const candidateY = desiredY + offsetY;
            const fits = pieces.every((piece) => {
              const tileX = candidateX + Math.floor(Number(piece.dx) || 0);
              const tileY = candidateY + Math.floor(Number(piece.dy) || 0);
              if (tileX < 1 || tileY < 1 || tileX >= world.width - 1 || tileY >= world.height - 1) return false;
              return !this.registry.get(world.tiles[tileY][tileX])?.components.Physics?.solid;
            });
            if (fits) anchor = { x: candidateX, y: candidateY };
          }
        }
      }
      if (!anchor) continue;
      for (const piece of pieces) {
        world.createEntity(
          piece.prototypeId,
          anchor.x + 0.5 + Number(piece.dx ?? 0),
          anchor.y + 0.5 + Number(piece.dy ?? 0),
          { rotation: piece.rotation ?? 0, components: piece.components ?? {} }
        );
      }
    }
  }

  spawnNaturalResources(world, random, center) {
    const spawnable = this.registry.list('entity')
      .filter((prototype) => prototype.components.WorldGenerationSpawn)
      .map((prototype) => ({ prototype, rule: prototype.components.WorldGenerationSpawn }));
    const counts = new Map(spawnable.map(({ prototype }) => [prototype.id, 0]));
    const positions = new Map(spawnable.map(({ prototype }) => [prototype.id, []]));
    const occupiedCells = new Set([...world.entities.values()].map((entity) => `${Math.floor(entity.x)},${Math.floor(entity.y)}`));

    for (const { prototype, rule } of spawnable) {
      const allowedBiomes = new Set(rule.biomes ?? []);
      const chance = clamp(Number(rule.chance) || 0, 0, 1);
      const maxPerWorld = Math.max(0, Math.floor(rule.maxPerWorld ?? Number.MAX_SAFE_INTEGER));
      const minSpacing = Math.max(0, Number(rule.minSpacing) || 0);
      const minDistance = Math.max(0, Number(rule.minDistanceFromSpawn) || 0);
      for (let y = 1; y < world.height - 1 && counts.get(prototype.id) < maxPerWorld; y += 1) {
        for (let x = 1; x < world.width - 1 && counts.get(prototype.id) < maxPerWorld; x += 1) {
          const tilePrototype = this.registry.get(world.tiles[y][x]);
          const biome = tilePrototype?.components.WorldGeneration?.biome;
          if (allowedBiomes.size && !allowedBiomes.has(biome)) continue;
          const position = { x: x + 0.5, y: y + 0.5 };
          if (Math.hypot(position.x - center.x - 0.5, position.y - center.y - 0.5) < minDistance) continue;
          if (occupiedCells.has(`${x},${y}`)) continue;
          if (random() >= chance) continue;
          const previous = positions.get(prototype.id);
          if (previous.some((entry) => Math.hypot(entry.x - position.x, entry.y - position.y) < minSpacing)) continue;
          world.createEntity(prototype.id, position.x, position.y);
          previous.push(position);
          occupiedCells.add(`${x},${y}`);
          counts.set(prototype.id, counts.get(prototype.id) + 1);
        }
      }
    }
  }
}
