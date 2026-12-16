import { clamp } from '../utils/core.js';

const HELP = [
  '/help — список команд',
  '/save, /load, /backup, /reset — управление миром (администратор)',
  '/spawn <prototype_id> [count] — создать прототип рядом с вами (администратор)',
  '/give <item_id> [count] — выдать предмет (администратор)',
  '/time day|night|0..1 — время суток (администратор)',
  '/pvp on|off — режим PvP (администратор)'
].join('\n');

export class CommandService {
  constructor(engine, worldStore) {
    this.engine = engine;
    this.worldStore = worldStore;
  }

  async executeChat(socketId, line) {
    const session = this.engine.sessions.get(socketId);
    if (!session) return { ok: false, message: 'Сначала войдите в мир.' };
    const player = this.engine.world.getEntity(session.entityId);
    return this.execute(line, { session, player, isConsole: false });
  }

  async executeConsole(line) {
    const session = [...this.engine.sessions.values()][0] ?? null;
    const player = session ? this.engine.world.getEntity(session.entityId) : null;
    return this.execute(line, { session, player, isConsole: true });
  }

  async execute(line, context) {
    const parts = String(line).trim().split(/\s+/).filter(Boolean);
    const command = (parts.shift() ?? '').replace(/^\//, '').toLowerCase();
    const args = parts;
    if (!command) return { ok: false, message: 'Пустая команда.' };
    if (command === 'help') return { ok: true, message: HELP };
    if (!context.isConsole && !context.session?.isAdmin) return { ok: false, message: 'Для этой команды нужны права администратора.' };

    try {
      switch (command) {
        case 'save': {
          const result = await this.worldStore.save(this.engine.world);
          return { ok: true, message: `Мир сохранён (${formatBytes(result.bytes)}).` };
        }
        case 'backup': {
          const backupPath = await this.worldStore.backup(this.engine.world);
          return { ok: true, message: `Резервная копия создана: ${backupPath}` };
        }
        case 'load': {
          const loaded = await this.worldStore.load(this.engine.registry);
          if (!loaded) return { ok: false, message: 'Файл сохранения ещё не создан.' };
          this.engine.replaceWorld(loaded, 'load');
          return { ok: true, message: `Мир загружен: ${loaded.worldId}.` };
        }
        case 'reset': {
          await this.worldStore.backup(this.engine.world);
          const fresh = this.engine.worldGenerator.generate();
          this.engine.replaceWorld(fresh, 'reset');
          const result = await this.worldStore.save(this.engine.world);
          return { ok: true, message: `Создан новый мир ${fresh.worldId} (${formatBytes(result.bytes)}).` };
        }
        case 'spawn': {
          const prototypeId = args[0];
          if (!prototypeId) return { ok: false, message: 'Формат: /spawn <prototype_id> [count]' };
          if (!context.player && !context.isConsole) return { ok: false, message: 'Для /spawn нужен вошедший в мир игрок.' };
          const count = parseCount(args[1], 1, 20);
          const result = this.engine.spawnPrototype(context.player, prototypeId, count);
          return result.ok
            ? { ok: true, message: `Создано ${result.count} × ${prototypeId}.` }
            : { ok: false, message: result.error };
        }
        case 'give': {
          const prototypeId = args[0];
          if (!prototypeId) return { ok: false, message: 'Формат: /give <item_id> [count]' };
          if (!context.player) return { ok: false, message: 'Для /give нужен вошедший в мир игрок.' };
          const count = parseCount(args[1], 1, 999);
          const result = this.engine.giveItem(context.player, prototypeId, count);
          return result.ok
            ? { ok: true, message: `Выдано ${result.added} × ${prototypeId}${result.remainder ? `; не поместилось: ${result.remainder}` : ''}.` }
            : { ok: false, message: result.error };
        }
        case 'time': {
          const value = args[0]?.toLowerCase();
          if (value === undefined) {
            return { ok: true, message: `Время суток: ${this.engine.world.settings.timeOfDay.toFixed(2)} (0..1).` };
          }
          const time = value === 'day' ? 0.25 : value === 'night' ? 0.75 : Number(value);
          if (!Number.isFinite(time) || (value !== 'day' && value !== 'night' && (time < 0 || time > 1))) {
            return { ok: false, message: 'Формат: /time day|night|0..1' };
          }
          this.engine.world.settings.timeOfDay = time % 1;
          return { ok: true, message: `Время суток установлено: ${this.engine.world.settings.timeOfDay.toFixed(2)}.` };
        }
        case 'pvp': {
          const value = args[0]?.toLowerCase();
          if (!['on', 'off'].includes(value)) return { ok: false, message: 'Формат: /pvp on|off' };
          this.engine.world.settings.pvp = value === 'on';
          return { ok: true, message: `PvP ${this.engine.world.settings.pvp ? 'включено' : 'выключено'}.` };
        }
        default:
          return { ok: false, message: `Неизвестная команда: /${command}. Используйте /help.` };
      }
    } catch (error) {
      this.engine.logger?.error?.(`Команда /${command}: ${error.stack ?? error.message}`);
      return { ok: false, message: `Команда не выполнена: ${error.message}` };
    }
  }
}

function parseCount(value, fallback, max) {
  if (value === undefined) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return clamp(parsed, 1, max);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} Б`;
  return `${(bytes / 1024).toFixed(1)} КБ`;
}
