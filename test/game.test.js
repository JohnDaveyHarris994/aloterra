import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PrototypeRegistry } from '../src/game/PrototypeRegistry.js';
import { WorldGenerator } from '../src/game/WorldGenerator.js';
import { GameEngine } from '../src/game/GameEngine.js';
import { WorldStore } from '../src/persistence/WorldStore.js';

const registry = await PrototypeRegistry.load();
const generator = new WorldGenerator(registry);

test('prototype registry loads unique, referenced prototypes for all game types', () => {
  assert.ok(registry.list('tile').length >= 10);
  assert.ok(registry.list('structure').length >= 10);
  assert.ok(registry.list('item').length >= 15);
  assert.ok(registry.list('entity').some((prototype) => prototype.id === 'player_avatar'));
  assert.ok(registry.list('recipe').length >= 5);
  assert.equal(registry.get('airlock_door').components.LogicReceiver.action, 'toggle_door');
  assert.equal(registry.get('oak_tree').components.Interactable.action, 'harvest');
  assert.equal(registry.getRecipe('recipe_wood_planks').components.Recipe.outputs[0].prototypeId, 'wood_plank');
});

test('world generation is deterministic and creates a plaza, terrain and resource entities', () => {
  const first = generator.generate(481516);
  const second = generator.generate(481516);
  assert.equal(first.worldId, second.worldId);
  assert.deepEqual(first.tiles, second.tiles);
  assert.deepEqual([...first.entities.values()], [...second.entities.values()]);
  assert.equal(first.width, registry.worldgen.world.width);
  assert.ok(first.entities.size > 100);
  assert.ok(first.tiles.flat().includes('starter_paving'));
  assert.ok(first.tiles.flat().includes('deep_water'));
  assert.ok([...first.entities.values()].some((entity) => entity.prototypeId === 'workbench'));
  assert.ok([...first.entities.values()].some((entity) => entity.prototypeId === 'stone_wall' && entity.components.Destructible.currentHp < entity.components.Destructible.maxHp));
});

test('server-side inventory, crafting, building, signals and save/load work together', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'aloterra-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = new WorldStore({ directory });
  const world = generator.generate(20261216);
  const engine = new GameEngine({ registry, world, worldGenerator: generator, worldStore: store, logger: { info() {}, error() {} } });

  const joined = engine.join('socket-test', { nickname: 'Тестовый игрок', appearance: { color: '#44aa99' } });
  assert.equal(joined.ok, true);
  const player = engine.getPlayer('socket-test');
  assert.equal(player.components.Player.nickname, 'Тестовый игрок');
  assert.ok(engine.inventorySystem.count(player, 'building_hammer') >= 1);
  const previousX = player.x;
  assert.equal(engine.setInput('socket-test', { seq: 1, x: 1, y: 0 }).ok, true);
  engine.step();
  assert.ok(player.x > previousX, 'сервер применяет валидированный инпут в fixed tick');
  engine.setInput('socket-test', { seq: 2, x: 0, y: 0 });

  engine.giveItem(player, 'fiber_bundle', 3);
  const craft = engine.craft('socket-test', 'recipe_rope', 1);
  assert.equal(craft.ok, true);
  player.components.Crafting.queue[0].readyAt = world.settings.tick + 1;
  world.settings.tick += 2;
  engine.craftSystem.update(world, () => {});
  assert.equal(engine.inventorySystem.count(player, 'fiber_rope'), 1);

  engine.selectSlot('socket-test', 1);
  const wallX = player.x + 4;
  const wallY = player.y + 1;
  const build = engine.build('socket-test', 'wooden_wall', wallX, wallY);
  assert.equal(build.ok, true, build.error);
  assert.ok([...world.entities.values()].some((entity) => entity.prototypeId === 'wooden_wall'));

  engine.selectSlot('socket-test', 2);
  const source = world.createEntity('logic_lever', player.x - 4.5, player.y + 4.5);
  const receiver = world.createEntity('street_lamp', player.x + 4.5, player.y + 4.5);
  const link = engine.logicSystem.link(world, player, source.id, receiver.id);
  assert.equal(link.ok, true, link.error);
  source.components.LogicSender.signal = true;
  engine.logicSystem.update(world, () => {});
  assert.equal(receiver.components.LightEmitter.enabled, true);

  const codedDoor = world.createEntity('keypad_door', player.x + 1.5, player.y + 1.5);
  assert.equal(engine.configureAccessCode('socket-test', codedDoor.id, '7391').ok, true);
  assert.equal(codedDoor.components.AccessControl.locked, true);
  assert.equal(engine.toggleAccessCode('socket-test', codedDoor.id, '1111').ok, false);
  assert.equal(engine.toggleAccessCode('socket-test', codedDoor.id, '7391').locked, false);
  assert.equal(engine.interact('socket-test', codedDoor.id).open, true);
  assert.equal(engine.toggleAccessCode('socket-test', codedDoor.id, '7391').locked, true);
  assert.equal(codedDoor.components.Door.open, false);
  const publicLock = engine.createWorldInit('socket-test').entities.find((entity) => entity.id === codedDoor.id).components.CodeLock;
  assert.deepEqual(publicLock, { enabled: true, configured: true, locked: true });
  assert.equal(Object.hasOwn(publicLock, 'codeHash'), false);

  const saved = await store.save(world);
  assert.ok(saved.bytes > 1000);
  const loaded = await store.load(registry);
  assert.equal(loaded.worldId, world.worldId);
  assert.deepEqual(loaded.tiles, world.tiles);
  assert.ok([...loaded.entities.values()].some((entity) => entity.prototypeId === 'wooden_wall'));
  assert.equal(loaded.playerTokens.get(joined.playerToken), player.id);
  engine.disconnect('socket-test');
});
