import crypto from 'node:crypto';
import { distance, isFiniteNumber, isValidColor, sanitizeText } from '../utils/core.js';

export class SocketGateway {
  constructor({ io, engine, adminKey, logger = console }) {
    this.io = io;
    this.engine = engine;
    this.adminKey = adminKey;
    this.logger = logger;
    this.onTick = this.onTick.bind(this);
    this.onWorldReplaced = this.onWorldReplaced.bind(this);
    this.engine.on('tick', this.onTick);
    this.engine.on('world:replaced', this.onWorldReplaced);
    this.io.on('connection', (socket) => this.bindSocket(socket));
  }

  bindSocket(socket) {
    socket.data.rateLimits = new Map();
    socket.data.joined = false;

    socket.on('player:join', (payload, ack) => {
      if (!this.allow(socket, 'join', 4, 10_000)) return this.fail(socket, ack, 'Слишком много попыток подключения');
      if (socket.data.joined) return this.fail(socket, ack, 'Сессия уже присоединена');
      if (!payload || typeof payload !== 'object') return this.fail(socket, ack, 'Некорректные данные входа');
      const nickname = sanitizeText(payload.nickname, 20).replace(/\s+/g, ' ');
      if (nickname.length < 2) return this.fail(socket, ack, 'Имя должно содержать не менее двух символов');
      const appearance = payload.appearance && typeof payload.appearance === 'object' ? payload.appearance : {};
      const safeAppearance = {
        ...(isValidColor(appearance.color) ? { color: appearance.color } : {}),
        ...(typeof appearance.style === 'string' ? { style: sanitizeText(appearance.style, 24) } : {})
      };
      const token = typeof payload.playerToken === 'string' && payload.playerToken.length <= 128 ? payload.playerToken : undefined;
      const result = this.engine.join(socket.id, { nickname, appearance: safeAppearance, playerToken: token });
      if (!result.ok) return this.fail(socket, ack, result.error);
      socket.data.joined = true;
      socket.data.playerToken = result.playerToken;
      socket.emit('player:joined', {
        id: result.entityId,
        playerToken: result.playerToken,
        tickRate: result.tickRate,
        worldId: result.worldId
      });
      socket.emit('server:info', { title: 'ALOTERRA', tickRate: result.tickRate, worldId: result.worldId, localChatRadius: 22 });
      socket.emit('world:init', this.engine.createWorldInit(socket.id));
      this.sendInventory(socket);
      this.succeed(ack, { ok: true, id: result.entityId, playerToken: result.playerToken, worldId: result.worldId });
    });

    socket.on('player:input', (payload, ack) => {
      if (!this.requireJoined(socket, ack)) return;
      if (!this.allow(socket, 'input', 120, 1_000)) return this.fail(socket, ack, 'Слишком частые пакеты управления');
      const result = this.engine.setInput(socket.id, payload);
      if (ack) this.succeed(ack, result);
    });

    socket.on('player:appearance', (payload, ack) => {
      if (!this.requireJoined(socket, ack)) return;
      const player = this.engine.getPlayer(socket.id);
      if (isValidColor(payload?.color)) player.components.Appearance.color = payload.color;
      if (typeof payload?.style === 'string') player.components.Appearance.style = sanitizeText(payload.style, 24);
      this.succeed(ack, { ok: true });
      this.io.emit('world:events', [{ type: 'entity:updated', entityId: player.id }]);
    });

    socket.on('world:request', (ack) => {
      if (!this.requireJoined(socket, ack)) return;
      socket.emit('world:init', this.engine.createWorldInit(socket.id));
      this.sendInventory(socket);
      this.succeed(ack, { ok: true });
    });

    socket.on('world:interact', (payload, ack) => {
      if (!this.requireJoined(socket, ack)) return;
      if (!this.requireRate(socket, 'interaction', 18, 1_000, ack, 'Слишком частые взаимодействия')) return;
      const result = this.engine.interact(socket.id, payload?.targetId);
      if (result.ok && result.containerId) socket.emit('container:opened', result);
      if (result.ok && result.stationTags) {
        const recipes = this.engine.registry.list('recipe')
          .filter((recipe) => {
            const required = recipe.components.Recipe.stationTags ?? [];
            return required.length === 0 || required.some((tag) => result.stationTags.includes(tag));
          })
          .map((recipe) => ({ ...recipe }));
        socket.emit('craft:available', { stationTags: result.stationTags, recipes });
      }
      if (result.ok && typeof result.text === 'string') socket.emit('sign:read', { targetId: payload.targetId, text: result.text, editable: result.editable, maxLength: result.maxLength });
      this.finishMutation(socket, ack, result);
    });

    socket.on('world:attack', (payload, ack) => {
      if (!this.requireJoined(socket, ack)) return;
      if (!this.requireRate(socket, 'combat', 12, 1_000, ack, 'Слишком частые атаки')) return;
      const result = this.engine.attack(socket.id, payload?.targetId);
      this.finishMutation(socket, ack, result);
    });

    socket.on('world:pickup', (payload, ack) => {
      if (!this.requireJoined(socket, ack)) return;
      if (!this.requireRate(socket, 'pickup', 12, 1_000, ack, 'Слишком частые попытки подбора')) return;
      const result = this.engine.pickup(socket.id, payload?.targetId);
      this.finishMutation(socket, ack, result);
    });

    socket.on('world:build', (payload, ack) => {
      if (!this.requireJoined(socket, ack)) return;
      if (!this.requireRate(socket, 'build', 10, 1_000, ack, 'Слишком частые попытки строительства')) return;
      const { prototypeId, x, y, rotation } = payload ?? {};
      if (typeof prototypeId !== 'string' || !isFiniteNumber(x) || !isFiniteNumber(y)
        || (rotation !== undefined && !isFiniteNumber(rotation))) return this.fail(socket, ack, 'Некорректные координаты или prototypeId');
      const result = this.engine.build(socket.id, prototypeId, x, y, rotation ?? 0);
      this.finishMutation(socket, ack, result);
    });

    socket.on('logic:link', (payload, ack) => {
      if (!this.requireJoined(socket, ack)) return;
      if (!this.requireRate(socket, 'logic', 12, 1_000, ack, 'Слишком частые операции с логикой')) return;
      const result = this.engine.linkLogic(socket.id, payload?.sourceId, payload?.targetId);
      this.finishMutation(socket, ack, result);
    });

    socket.on('logic:unlink', (payload, ack) => {
      if (!this.requireJoined(socket, ack)) return;
      if (!this.requireRate(socket, 'logic', 12, 1_000, ack, 'Слишком частые операции с логикой')) return;
      const result = this.engine.unlinkLogic(socket.id, payload?.sourceId, payload?.targetId);
      this.finishMutation(socket, ack, result);
    });

    socket.on('inventory:select', (payload, ack) => {
      if (!this.requireJoined(socket, ack)) return;
      const result = this.engine.selectSlot(socket.id, payload?.slot);
      this.finishMutation(socket, ack, result);
    });

    socket.on('inventory:move', (payload, ack) => {
      if (!this.requireJoined(socket, ack)) return;
      if (!this.requireRate(socket, 'inventory', 20, 1_000, ack, 'Слишком частые операции с инвентарём')) return;
      const result = this.engine.moveInventory(socket.id, payload?.from, payload?.to, payload?.count);
      this.finishMutation(socket, ack, result);
    });

    socket.on('inventory:drop', (payload, ack) => {
      if (!this.requireJoined(socket, ack)) return;
      if (!this.requireRate(socket, 'inventory', 12, 1_000, ack, 'Слишком частые операции с инвентарём')) return;
      const result = this.engine.dropItem(socket.id, payload?.slot, payload?.count);
      this.finishMutation(socket, ack, result);
    });

    socket.on('item:use', (payload, ack) => {
      if (!this.requireJoined(socket, ack)) return;
      if (!this.requireRate(socket, 'item-use', 10, 1_000, ack, 'Слишком частое использование предметов')) return;
      const result = this.engine.useItem(socket.id, payload?.slot, payload?.x, payload?.y);
      this.finishMutation(socket, ack, result);
    });

    socket.on('item:throw', (payload, ack) => {
      if (!this.requireJoined(socket, ack)) return;
      if (!this.requireRate(socket, 'item-use', 10, 1_000, ack, 'Слишком частое использование предметов')) return;
      const result = this.engine.throwItem(socket.id, payload?.slot, payload?.directionX, payload?.directionY);
      this.finishMutation(socket, ack, result);
    });

    socket.on('craft:request', (payload, ack) => {
      if (!this.requireJoined(socket, ack)) return;
      if (!this.requireRate(socket, 'craft', 8, 1_000, ack, 'Слишком частые запросы крафта')) return;
      const result = this.engine.craft(socket.id, payload?.recipeId, payload?.count);
      this.finishMutation(socket, ack, result);
    });

    socket.on('sign:edit', (payload, ack) => {
      if (!this.requireJoined(socket, ack)) return;
      if (!this.requireRate(socket, 'sign-edit', 8, 1_000, ack, 'Слишком частое редактирование табличек')) return;
      const result = this.engine.editSign(socket.id, payload?.targetId, payload?.text);
      this.finishMutation(socket, ack, result);
    });

    socket.on('access:configure', (payload, ack) => {
      if (!this.requireJoined(socket, ack)) return;
      if (!this.requireRate(socket, 'access-code', 5, 5_000, ack, 'Слишком частые операции с кодовым замком')) return;
      const result = this.engine.configureAccessCode(socket.id, payload?.targetId, payload?.newCode, payload?.currentCode);
      this.finishMutation(socket, ack, result);
    });

    socket.on('access:toggle', (payload, ack) => {
      if (!this.requireJoined(socket, ack)) return;
      if (!this.requireRate(socket, 'access-code', 8, 5_000, ack, 'Слишком частые операции с кодовым замком')) return;
      const result = this.engine.toggleAccessCode(socket.id, payload?.targetId, payload?.code);
      this.finishMutation(socket, ack, result);
    });

    socket.on('container:move', (payload, ack) => {
      if (!this.requireJoined(socket, ack)) return;
      if (!this.requireRate(socket, 'container', 20, 1_000, ack, 'Слишком частые операции с контейнером')) return;
      const result = this.engine.moveContainer(
        socket.id,
        payload?.targetId,
        payload?.direction,
        payload?.from,
        payload?.to,
        payload?.count
      );
      if (result.ok) {
        const target = this.engine.world.getEntity(payload.targetId);
        if (target?.components.Container) socket.emit('container:updated', { targetId: target.id, container: structuredClone(target.components.Container) });
      }
      this.finishMutation(socket, ack, result);
    });

    socket.on('chat:send', (payload, ack) => this.handleChat(socket, payload, ack));

    socket.on('admin:authenticate', (payload, ack) => {
      if (!this.requireJoined(socket, ack)) return;
      if (!this.allow(socket, 'admin-auth', 5, 30_000)) return this.fail(socket, ack, 'Слишком много попыток авторизации');
      const supplied = typeof payload?.key === 'string' ? payload.key : '';
      if (!constantTimeEquals(supplied, this.adminKey)) return this.fail(socket, ack, 'Неверный ключ администратора');
      this.engine.setAdmin(socket.id, true);
      const state = this.engine.getAdminState();
      socket.emit('admin:authenticated', { ok: true, state });
      this.succeed(ack, { ok: true, state });
    });

    socket.on('admin:command', async (payload, ack) => {
      if (!this.requireJoined(socket, ack)) return;
      if (!this.engine.findAdmin(socket.id)) return this.fail(socket, ack, 'Недостаточно прав администратора');
      if (!this.allow(socket, 'admin-command', 8, 5_000)) return this.fail(socket, ack, 'Слишком много административных команд');
      const command = sanitizeText(payload?.command, 300);
      const result = await this.engine.commandService.executeChat(socket.id, command.startsWith('/') ? command : `/${command}`);
      socket.emit('server:notice', { ok: result.ok, message: result.message });
      socket.emit('admin:state', this.engine.getAdminState());
      this.succeed(ack, result);
    });

    socket.on('disconnect', (reason) => {
      if (socket.data.joined) this.engine.disconnect(socket.id);
      this.logger.info?.(`[ALOTERRA] Клиент отключён ${socket.id}: ${reason}`);
    });
  }

  handleChat(socket, payload, ack) {
    if (!this.requireJoined(socket, ack)) return;
    if (!this.allow(socket, 'chat', 6, 10_000)) return this.fail(socket, ack, 'Слишком часто отправляете сообщения');
    const message = sanitizeText(payload?.message, 280);
    if (!message) return this.fail(socket, ack, 'Пустое сообщение');
    if (message.startsWith('/')) {
      this.engine.commandService.executeChat(socket.id, message).then((result) => {
        socket.emit('server:notice', { ok: result.ok, message: result.message });
        this.succeed(ack, result);
      }).catch((error) => this.fail(socket, ack, error.message));
      return;
    }
    const channel = payload?.channel === 'global' ? 'global' : 'local';
    const author = this.engine.getPlayer(socket.id);
    if (!author) return this.fail(socket, ack, 'Сессия игрока не найдена');
    const packet = {
      id: crypto.randomUUID(),
      channel,
      authorId: author.id,
      author: author.components.Player.nickname,
      color: author.components.Appearance?.color ?? '#66b6e3',
      message,
      createdAt: Date.now()
    };
    if (channel === 'global') {
      this.io.emit('chat:message', packet);
    } else {
      for (const [socketId, session] of this.engine.sessions) {
        const recipient = this.engine.world.getEntity(session.entityId);
        if (recipient && distance(author, recipient) <= 22) this.io.to(socketId).emit('chat:message', packet);
      }
    }
    this.succeed(ack, { ok: true, id: packet.id });
  }

  finishMutation(socket, ack, result) {
    if (result?.ok) this.sendInventory(socket);
    if (!result?.ok) socket.emit('server:error', { message: result?.error ?? 'Действие не выполнено' });
    this.succeed(ack, result);
  }

  sendInventory(socket) {
    const inventory = this.engine.getInventory(socket.id);
    if (inventory) socket.emit('player:inventory', { inventory });
  }

  requireJoined(socket, ack) {
    if (socket.data.joined && this.engine.getSession(socket.id)) return true;
    this.fail(socket, ack, 'Сначала войдите в мир');
    return false;
  }

  requireRate(socket, bucket, limit, windowMs, ack, message) {
    if (this.allow(socket, bucket, limit, windowMs)) return true;
    this.fail(socket, ack, message);
    return false;
  }

  allow(socket, bucket, limit, windowMs) {
    const now = Date.now();
    const entry = socket.data.rateLimits.get(bucket) ?? { startedAt: now, count: 0 };
    if (now - entry.startedAt >= windowMs) {
      entry.startedAt = now;
      entry.count = 0;
    }
    entry.count += 1;
    socket.data.rateLimits.set(bucket, entry);
    return entry.count <= limit;
  }

  fail(socket, ack, error) {
    const result = { ok: false, error };
    socket.emit('server:error', { message: error });
    if (typeof ack === 'function') ack(result);
    return result;
  }

  succeed(ack, result) {
    if (typeof ack === 'function') ack(result);
    return result;
  }

  onTick({ tick, events, snapshot }) {
    if (events.length) {
      this.io.emit('world:events', events);
      for (const event of events) {
        if (event.type === 'tile:changed') this.io.emit('world:tile', { x: event.x, y: event.y, prototypeId: event.prototypeId });
        if (event.type === 'craft:completed') {
          const socketId = [...this.engine.sessions.entries()].find(([, session]) => session.entityId === event.entityId)?.[0];
          const socket = socketId ? this.io.sockets.sockets.get(socketId) : null;
          if (socket) this.sendInventory(socket);
        }
      }
    }
    if (!snapshot) return;
    for (const socket of this.io.sockets.sockets.values()) {
      if (!socket.data.joined) continue;
      const state = this.engine.createSnapshot(socket.id);
      if (state) socket.emit('world:state', state);
    }
  }

  onWorldReplaced({ reason, worldId }) {
    for (const socket of this.io.sockets.sockets.values()) {
      if (!socket.data.joined) continue;
      const session = this.engine.getSession(socket.id);
      if (!session) continue;
      socket.emit('world:reloaded', { reason, worldId });
      socket.emit('world:init', this.engine.createWorldInit(socket.id));
      this.sendInventory(socket);
      if (session.isAdmin) socket.emit('admin:state', this.engine.getAdminState());
    }
  }
}

function constantTimeEquals(supplied, expected) {
  if (typeof expected !== 'string' || typeof supplied !== 'string') return false;
  const suppliedHash = crypto.createHash('sha256').update(supplied).digest();
  const expectedHash = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(suppliedHash, expectedHash) && supplied.length > 0;
}
