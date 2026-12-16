import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { PrototypeRegistry } from '../src/game/PrototypeRegistry.js';
import { WorldGenerator } from '../src/game/WorldGenerator.js';
import { GameEngine } from '../src/game/GameEngine.js';
import { WorldStore } from '../src/persistence/WorldStore.js';
import { createHttpHandler } from '../src/http/HttpHandler.js';

const registry = await PrototypeRegistry.load();

test('HTTP serves the browser client and preserves health/prototype API routes', async (t) => {
  const generator = new WorldGenerator(registry);
  const engine = new GameEngine({
    registry,
    world: generator.generate(16012),
    worldGenerator: generator,
    worldStore: new WorldStore(),
    logger: { info() {}, error() {} }
  });
  const server = http.createServer(createHttpHandler({ registry, engine, version: 'test' }));
  const io = new SocketIOServer(server, { serveClient: true });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise((resolve) => io.close(resolve)));
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}`;

  const page = await fetch(`${base}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  const html = await page.text();
  assert.match(html, /id="join-form"/);
  assert.match(html, /id="world-canvas"/);
  assert.match(html, /src="\/socket\.io\/socket\.io\.js"/);
  const socketClient = await fetch(`${base}/socket.io/socket.io.js`);
  assert.equal(socketClient.status, 200);
  assert.match(socketClient.headers.get('content-type'), /javascript/);

  const css = await fetch(`${base}/app.css`);
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type'), /text\/css/);
  assert.match(await css.text(), /#world-canvas/);

  const js = await fetch(`${base}/app.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);
  assert.match(await js.text(), /player:input/);

  const health = await fetch(`${base}/api/health`).then((response) => response.json());
  assert.equal(health.status, 'ok');
  assert.equal(health.tickRate, 30);
  const recipeList = await fetch(`${base}/api/prototypes/recipe`).then((response) => response.json());
  assert.ok(recipeList.prototypes.some((prototype) => prototype.id === 'recipe_rope'));
  const protocol = await fetch(`${base}/api/protocol`).then((response) => response.json());
  assert.ok(protocol.packets.clientToServer['player:join']);

  const head = await fetch(`${base}/app.js`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.ok(Number(head.headers.get('content-length')) > 0);
  assert.equal(await head.text(), '');

  const missing = await fetch(`${base}/not-a-client-asset.js`);
  assert.equal(missing.status, 404);
  const traversal = await fetch(`${base}/%2e%2e%2fsrc%2fserver.js`);
  assert.equal(traversal.status, 404);
});
