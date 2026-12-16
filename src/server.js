import http from 'node:http';
import os from 'node:os';
import readline from 'node:readline';
import crypto from 'node:crypto';
import { Server as SocketIOServer } from 'socket.io';
import { PrototypeRegistry } from './game/PrototypeRegistry.js';
import { WorldGenerator } from './game/WorldGenerator.js';
import { GameEngine } from './game/GameEngine.js';
import { WorldStore } from './persistence/WorldStore.js';
import { SocketGateway } from './network/SocketGateway.js';
import { createHttpHandler } from './http/HttpHandler.js';

const PORT = readPort(process.env.PORT);
const HOST = '0.0.0.0';
const VERSION = '0.1.0';

const registry = await PrototypeRegistry.load();
const worldGenerator = new WorldGenerator(registry);
const worldStore = new WorldStore();
let world = await worldStore.load(registry);
if (!world) {
  world = worldGenerator.generate();
  const saved = await worldStore.save(world);
  console.info(`[ALOTERRA] Создан новый мир ${world.worldId}; сохранение ${saved.bytes} байт.`);
}

const adminKey = process.env.ALOTERRA_ADMIN_KEY;
const effectiveAdminKey = adminKey || crypto.randomBytes(18).toString('base64url');
const engine = new GameEngine({ registry, world, worldGenerator, worldStore, tickRate: 30, logger: console });
const server = http.createServer(createHttpHandler({ registry, engine, version: VERSION }));
const io = new SocketIOServer(server, {
  serveClient: true,
  maxHttpBufferSize: 1_000_000,
  pingInterval: 25_000,
  pingTimeout: 20_000,
  connectTimeout: 15_000
});
new SocketGateway({ io, engine, adminKey: effectiveAdminKey, logger: console });

await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(PORT, HOST, resolve);
});
engine.start();
printStartupBanner({ port: PORT, adminKey: effectiveAdminKey, hasCustomAdminKey: Boolean(adminKey), world });
setupConsole(engine);

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.info(`\n[ALOTERRA] Получен ${signal}; сохраняю мир и завершаю работу...`);
  engine.stop();
  try {
    const saved = await worldStore.save(engine.world);
    console.info(`[ALOTERRA] Мир сохранён (${saved.bytes} байт).`);
  } catch (error) {
    console.error(`[ALOTERRA] Не удалось сохранить мир: ${error.stack ?? error.message}`);
  }
  await new Promise((resolve) => io.close(() => resolve()));
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('uncaughtException', (error) => {
  console.error(`[ALOTERRA] Необработанная ошибка: ${error.stack ?? error.message}`);
  void shutdown('uncaughtException');
});
process.on('unhandledRejection', (reason) => {
  console.error(`[ALOTERRA] Необработанное отклонение: ${reason?.stack ?? reason}`);
});

function readPort(value) {
  if (value === undefined || value === '') return 3000;
  const port = Number.parseInt(value, 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT должен быть целым числом в диапазоне 1..65535');
  return port;
}

function getLanAddresses() {
  const addresses = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      const isIPv4 = entry.family === 'IPv4' || entry.family === 4;
      if (!isIPv4 || entry.internal || entry.address.startsWith('169.254.')) continue;
      if (!addresses.includes(entry.address)) addresses.push(entry.address);
    }
  }
  return addresses.sort((left, right) => Number(isPrivateIPv4(right)) - Number(isPrivateIPv4(left)));
}

function isPrivateIPv4(address) {
  return address.startsWith('10.') || address.startsWith('192.168.')
    || (address.startsWith('172.') && Number(address.split('.')[1]) >= 16 && Number(address.split('.')[1]) <= 31);
}

function printStartupBanner({ port, adminKey: key, hasCustomAdminKey, world }) {
  const addresses = getLanAddresses();
  console.info(`
╭────────────────────────────────────────────────────────╮
│  ✦  A L O T E R R A   ·   LAN SANDBOX SERVER            │
├────────────────────────────────────────────────────────┤
│  Local:   http://localhost:${String(port).padEnd(5)}                            │
${addresses.length ? addresses.map((address) => `│  LAN:     http://${address}:${port}${' '.repeat(Math.max(0, 32 - address.length - String(port).length))}│`).join('\n') : '│  LAN:     локальный IPv4-адрес не обнаружен              │'}
│  World:   ${world.worldId.padEnd(43)}│
│  TPS:     30                                               │
╰────────────────────────────────────────────────────────╯`);
  console.info(`[ALOTERRA] Ключ администратора ${hasCustomAdminKey ? 'задан через окружение' : '(сохраните его, он новый для этого запуска)'}: ${key}`);
  console.info('[ALOTERRA] Протокол: Socket.IO; HTTP API: /api/health, /api/prototypes, /api/protocol\n');
}

function setupConsole(engine) {
  if (!process.stdin.isTTY) return;
  const input = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: 'aloterra> ' });
  input.prompt();
  input.on('line', async (line) => {
    const command = line.trim();
    if (!command) return input.prompt();
    if (!command.startsWith('/')) {
      console.info('Команды сервера начинаются с /. Используйте /help.');
      return input.prompt();
    }
    const result = await engine.commandService.executeConsole(command);
    console.info(result.message);
    input.prompt();
  });
  input.on('close', () => process.stdin.destroy());
}
