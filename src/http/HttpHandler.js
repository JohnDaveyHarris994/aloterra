import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const publicDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const contentTypes = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.ico', 'image/x-icon'],
  ['.jpeg', 'image/jpeg'],
  ['.jpg', 'image/jpeg'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.webp', 'image/webp'],
  ['.woff2', 'font/woff2']
]);

export function createHttpHandler({ registry, engine, version }) {
  const allowedPrototypeFiles = new Set(['tiles.json', 'structures.json', 'items.json', 'entities.json', 'recipes.json']);
  return async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Cache-Control', 'no-store');

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return sendJson(response, request.method, 405, { error: 'Method not allowed' });
    }

    let url;
    try {
      url = new URL(request.url ?? '/', 'http://localhost');
    } catch {
      return sendJson(response, request.method, 400, { error: 'Invalid request URL' });
    }

    if (url.pathname === '/api/health') {
      return sendJson(response, request.method, 200, {
        status: 'ok',
        title: 'ALOTERRA',
        version,
        worldId: engine.world.worldId,
        tick: engine.world.settings.tick,
        tickRate: engine.tickRate,
        players: engine.sessions.size,
        uptimeSeconds: Math.floor(process.uptime())
      });
    }
    if (url.pathname === '/api/prototypes') return sendJson(response, request.method, 200, registry.toPublicJSON());
    if (url.pathname.startsWith('/api/prototypes/')) {
      let type;
      try {
        type = decodeURIComponent(url.pathname.slice('/api/prototypes/'.length));
      } catch {
        return sendJson(response, request.method, 400, { error: 'Invalid prototype type' });
      }
      if (!['tile', 'structure', 'item', 'entity', 'recipe'].includes(type)) {
        return sendJson(response, request.method, 404, { error: 'Unknown prototype type' });
      }
      return sendJson(response, request.method, 200, { prototypes: registry.list(type) });
    }
    if (url.pathname === '/api/world') {
      return sendJson(response, request.method, 200, {
        id: engine.world.worldId,
        width: engine.world.width,
        height: engine.world.height,
        seed: engine.world.seed,
        tick: engine.world.settings.tick,
        settings: engine.world.settings,
        players: engine.getPlayerList()
      });
    }
    if (url.pathname === '/api/protocol') return sendJson(response, request.method, 200, protocolDocument());
    if (url.pathname === '/data/worldgen.json') return sendJson(response, request.method, 200, registry.worldgen);
    if (url.pathname.startsWith('/data/prototypes/')) {
      const filename = url.pathname.slice('/data/prototypes/'.length);
      if (!allowedPrototypeFiles.has(filename)) return sendJson(response, request.method, 404, { error: 'Prototype file not found' });
      const typeByFile = {
        'tiles.json': 'tile',
        'structures.json': 'structure',
        'items.json': 'item',
        'entities.json': 'entity',
        'recipes.json': 'recipe'
      };
      return sendJson(response, request.method, 200, { prototypes: registry.list(typeByFile[filename]) });
    }

    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return sendJson(response, request.method, 400, { error: 'Invalid path encoding' });
    }
    if (pathname.includes(String.fromCharCode(0)) || pathname.includes(String.fromCharCode(92))) {
      return sendJson(response, request.method, 400, { error: 'Invalid path' });
    }
    if (pathname === '/') pathname = '/index.html';
    return sendStaticFile(pathname, request.method, response);
  };
}

async function sendStaticFile(pathname, method, response) {
  const filePath = path.resolve(publicDirectory, `.${pathname}`);
  const relativePath = path.relative(publicDirectory, filePath);
  if (!relativePath || relativePath.startsWith(`..${path.sep}`) || relativePath === '..' || path.isAbsolute(relativePath)) {
    return sendJson(response, method, 404, { error: 'Not found' });
  }

  try {
    const resolvedPath = await realpath(filePath);
    const resolvedRelativePath = path.relative(publicDirectory, resolvedPath);
    if (resolvedRelativePath.startsWith(`..${path.sep}`) || resolvedRelativePath === '..' || path.isAbsolute(resolvedRelativePath)) {
      return sendJson(response, method, 404, { error: 'Not found' });
    }
    const metadata = await stat(resolvedPath);
    if (!metadata.isFile()) return sendJson(response, method, 404, { error: 'Not found' });
    const body = method === 'HEAD' ? null : await readFile(resolvedPath);
    response.writeHead(200, {
      'Content-Type': contentTypes.get(path.extname(resolvedPath).toLowerCase()) ?? 'application/octet-stream',
      'Content-Length': metadata.size
    });
    return response.end(body);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return sendJson(response, method, 404, { error: 'Not found' });
    response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    return response.end('Internal server error');
  }
}

function sendJson(response, method, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  response.end(method === 'HEAD' ? undefined : body);
}

function protocolDocument() {
  return {
    transport: 'Socket.IO over HTTP/WebSocket',
    coordinateSystem: 'World-space tile units; entity coordinates are floating point cell centers.',
    tickRate: 30,
    snapshotRate: 15,
    packets: {
      clientToServer: {
        'player:join': '{ nickname, appearance: { color, style }, playerToken? }',
        'player:input': '{ seq, x, y }',
        'world:interact': '{ targetId }',
        'world:attack': '{ targetId }',
        'world:pickup': '{ targetId }',
        'world:build': '{ prototypeId, x, y, rotation? }',
        'logic:link': '{ sourceId, targetId }',
        'logic:unlink': '{ sourceId, targetId }',
        'inventory:select': '{ slot }',
        'inventory:move': '{ from, to, count? }',
        'inventory:drop': '{ slot?, count? }',
        'item:use': '{ slot?, x?, y? }',
        'item:throw': '{ slot?, directionX, directionY }',
        'craft:request': '{ recipeId, count? }',
        'sign:edit': '{ targetId, text }',
        'access:configure': '{ targetId, newCode, currentCode? }',
        'access:toggle': '{ targetId, code }',
        'container:move': '{ targetId, direction: "toContainer"|"toPlayer", from, to, count? }',
        'chat:send': '{ channel: "local"|"global", message }',
        'admin:authenticate': '{ key }',
        'admin:command': '{ command }'
      },
      serverToClient: {
        'player:joined': '{ id, playerToken, tickRate, worldId }',
        'world:init': '{ world, entities, prototypes, self, inventory, players }',
        'world:state': '{ tick, serverTime, entities, lighting, players }',
        'world:events': 'Array<world event>',
        'world:tile': '{ x, y, prototypeId }',
        'player:inventory': '{ inventory }',
        'chat:message': '{ id, channel, authorId, author, color, message, createdAt }',
        'server:error': '{ message }'
      },
      acknowledgement: '{ ok: boolean, ...result }'
    }
  };
}
