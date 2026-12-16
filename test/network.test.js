import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Server as SocketIOServer } from 'socket.io';
import { io as createSocketClient } from 'socket.io-client';
import { PrototypeRegistry } from '../src/game/PrototypeRegistry.js';
import { WorldGenerator } from '../src/game/WorldGenerator.js';
import { GameEngine } from '../src/game/GameEngine.js';
import { WorldStore } from '../src/persistence/WorldStore.js';
import { SocketGateway } from '../src/network/SocketGateway.js';

const registry = await PrototypeRegistry.load();

test('Socket.IO gateway joins players, authenticates admins and handles chat commands', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'aloterra-network-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const generator = new WorldGenerator(registry);
  const store = new WorldStore({ directory });
  const engine = new GameEngine({
    registry,
    world: generator.generate(120045),
    worldGenerator: generator,
    worldStore: store,
    logger: { info() {}, error() {} }
  });
  const httpServer = http.createServer();
  const ioServer = new SocketIOServer(httpServer, { transports: ['websocket'] });
  new SocketGateway({ io: ioServer, engine, adminKey: 'test-admin-secret', logger: { info() {} } });
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const address = httpServer.address();
  const client = createSocketClient(`http://127.0.0.1:${address.port}`, { transports: ['websocket'], reconnection: false });
  t.after(async () => {
    client.disconnect();
    engine.stop();
    await new Promise((resolve) => ioServer.close(() => resolve()));
  });

  await once(client, 'connect');
  const joinedPacket = once(client, 'player:joined');
  const joinAck = await emitAck(client, 'player:join', { nickname: 'Network Tester', appearance: { color: '#22bb88' } });
  assert.equal(joinAck.ok, true);
  const joined = await joinedPacket;
  assert.ok(joined.playerToken);
  assert.equal(engine.sessions.size, 1);
  assert.equal(engine.getPlayer(client.id).components.Player.nickname, 'Network Tester');
  const player = engine.getPlayer(client.id);
  const initialX = player.x;
  const inputAck = await emitAck(client, 'player:input', { seq: 1, x: 1, y: 0 });
  assert.equal(inputAck.ok, true);
  engine.step();
  assert.ok(player.x > initialX, 'клиентский ввод применяется серверным fixed tick');
  await emitAck(client, 'player:input', { seq: 2, x: 0, y: 0 });

  const initPacket = once(client, 'world:init');
  client.emit('world:request');
  const init = await initPacket;
  assert.equal(init.world.width, registry.worldgen.world.width);
  assert.ok(init.prototypes.prototypes.length >= 80);
  assert.equal(init.self.components.Hunger.max, 100);

  const selectHammer = await emitAck(client, 'inventory:select', { slot: 1 });
  assert.equal(selectHammer.ok, true);
  const build = await emitAck(client, 'world:build', {
    prototypeId: 'wooden_wall',
    x: player.x + 3,
    y: player.y
  });
  assert.equal(build.ok, true, build.error);
  assert.ok([...engine.world.entities.values()].some((entity) => entity.prototypeId === 'wooden_wall'));

  engine.giveItem(player, 'fiber_bundle', 3);
  const craft = await emitAck(client, 'craft:request', { recipeId: 'recipe_rope', count: 1 });
  assert.equal(craft.ok, true, craft.error);
  player.components.Crafting.queue[0].readyAt = engine.world.settings.tick + 1;
  const craftedInventoryPacket = once(client, 'player:inventory');
  engine.step();
  const craftedInventory = await craftedInventoryPacket;
  assert.ok(craftedInventory.inventory.slots.some((slot) => slot?.prototypeId === 'fiber_rope'));

  const authenticated = await emitAck(client, 'admin:authenticate', { key: 'test-admin-secret' });
  assert.equal(authenticated.ok, true);
  assert.equal(engine.findAdmin(client.id), true);
  const timeStatePacket = once(client, 'admin:state');
  const command = await emitAck(client, 'admin:command', { command: '/time night' });
  assert.equal(command.ok, true);
  assert.equal(engine.world.settings.timeOfDay, 0.75);
  assert.equal((await timeStatePacket).timeOfDay, 0.75);
  const pvpStatePacket = once(client, 'admin:state');
  const pvp = await emitAck(client, 'admin:command', { command: '/pvp on' });
  assert.equal(pvp.ok, true);
  assert.equal((await pvpStatePacket).pvp, true);
  const berriesBefore = engine.inventorySystem.count(player, 'berry');
  const give = await emitAck(client, 'admin:command', { command: '/give berry 2' });
  assert.equal(give.ok, true);
  assert.equal(engine.inventorySystem.count(player, 'berry'), berriesBefore + 2);
  const spawn = await emitAck(client, 'admin:command', { command: '/spawn glass_shard 1' });
  assert.equal(spawn.ok, true);
  assert.ok([...engine.world.entities.values()].some((entity) => entity.prototypeId === 'glass_shard' && entity.components.Pickupable));

  const chatPacket = once(client, 'chat:message');
  const chat = await emitAck(client, 'chat:send', { channel: 'global', message: 'Hello from a network test' });
  assert.equal(chat.ok, true);
  assert.equal((await chatPacket).message, 'Hello from a network test');
});

function once(socket, event) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), 3_000);
    socket.once(event, (payload) => {
      clearTimeout(timeout);
      resolve(payload);
    });
  });
}

function emitAck(socket, event, payload) {
  return new Promise((resolve) => socket.emit(event, payload, resolve));
}
