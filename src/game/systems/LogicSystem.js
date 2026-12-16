import { distance } from '../../utils/core.js';

export class LogicSystem {
  constructor(inventorySystem, interactionSystem) {
    this.inventorySystem = inventorySystem;
    this.interactionSystem = interactionSystem;
  }

  update(world, emit = () => {}) {
    this.updateTriggers(world);
    this.updateTimers(world);
    this.updatePulses(world);

    const signals = new Map();
    for (const entity of world.entities.values()) {
      if (entity.components.LogicSender) signals.set(entity.id, Boolean(entity.components.LogicSender.signal));
      else if (entity.components.LogicGate) signals.set(entity.id, Boolean(entity.components.LogicGate.output));
    }

    const gateValues = new Map();
    for (const entity of world.entities.values()) {
      const gate = entity.components.LogicGate;
      if (!gate) continue;
      const inputs = gate.inputs.map((id) => Boolean(signals.get(id)));
      const output = evaluateGate(gate.kind, inputs);
      gateValues.set(entity.id, output);
    }
    for (const [entityId, output] of gateValues) {
      const entity = world.getEntity(entityId);
      const gate = entity?.components.LogicGate;
      if (!gate) continue;
      gate.output = output;
      if (entity.components.LogicSender) entity.components.LogicSender.signal = output;
      signals.set(entityId, output);
    }

    for (const entity of world.entities.values()) {
      const receiver = entity.components.LogicReceiver;
      if (!receiver) continue;
      const input = receiver.inputs.some((sourceId) => Boolean(signals.get(sourceId)));
      const previous = Boolean(receiver.input);
      receiver.previousInput = previous;
      receiver.input = input;
      if (previous !== input) {
        this.interactionSystem.signalReceiver(world, entity, input, emit);
        emit({ type: 'logic:signal', entityId: entity.id, input });
      }
    }
  }

  updateTriggers(world) {
    for (const triggerEntity of world.entities.values()) {
      const trigger = triggerEntity.components.Trigger;
      const sender = triggerEntity.components.LogicSender;
      if (!trigger || !sender || trigger.mode !== 'presence') continue;
      const radius = Math.max(0.1, Number(trigger.radius) || 0.5);
      const occupied = [...world.entities.values()].some((candidate) => {
        if (candidate.id === triggerEntity.id || !candidate.components.Physics) return false;
        if (candidate.components.Player && !trigger.includePlayers) return false;
        if (!candidate.components.Player && !trigger.includeEntities) return false;
        const collisionRadius = candidate.components.Physics.radius ?? 0.25;
        return distance(triggerEntity, candidate) <= radius + collisionRadius;
      });
      sender.signal = occupied;
    }
  }

  updateTimers(world) {
    for (const entity of world.entities.values()) {
      const timer = entity.components.Timer;
      const sender = entity.components.LogicSender;
      if (!timer?.enabled || !sender) continue;
      if (world.settings.tick < (timer.nextTick ?? 0)) continue;
      const intervalTicks = Math.max(1, Math.round((Number(timer.intervalSeconds) || 1) * 30));
      sender.signal = !sender.signal;
      timer.nextTick = world.settings.tick + intervalTicks;
    }
  }

  updatePulses(world) {
    for (const entity of world.entities.values()) {
      const sender = entity.components.LogicSender;
      if (!sender || sender.mode !== 'pulse' || !sender.pulseUntilTick) continue;
      if (world.settings.tick >= sender.pulseUntilTick) {
        sender.signal = false;
        sender.pulseUntilTick = 0;
      }
    }
  }

  link(world, actor, sourceId, targetId) {
    const source = world.getEntity(sourceId);
    const target = world.getEntity(targetId);
    if (!source || !target || source.id === target.id) return { ok: false, error: 'Источник или цель не найдены' };
    if (!source.components.LogicSender) return { ok: false, error: 'У источника нет LogicSender' };
    const receiver = target.components.LogicReceiver;
    const gate = target.components.LogicGate;
    if (!receiver && !gate) return { ok: false, error: 'У цели нет LogicReceiver или LogicGate' };
    const selected = this.inventorySystem.selectedTool(actor);
    if (!selected?.tool?.tags?.includes('logic-link')) return { ok: false, error: 'Выберите гаечный ключ или мультитул логики' };
    const range = Math.max(1, Number(selected.tool.range) || 6);
    if (distance(actor, source) > range || distance(actor, target) > range) return { ok: false, error: 'Порт находится слишком далеко' };

    const inputs = receiver?.inputs ?? gate.inputs;
    if (inputs.includes(source.id)) return { ok: false, error: 'Эти порты уже соединены' };
    const maxInputs = Math.max(1, Math.min(32, Number(receiver?.maxInputs ?? gate?.maxInputs ?? 16)));
    if (inputs.length >= maxInputs) return { ok: false, error: 'У цели нет свободных входов' };
    const maxTargets = Math.max(1, Math.min(32, Number(source.components.LogicSender.maxTargets ?? 16)));
    if (source.components.LogicSender.targets.length >= maxTargets) return { ok: false, error: 'У источника нет свободных выходов' };

    inputs.push(source.id);
    source.components.LogicSender.targets.push(target.id);
    return { ok: true, sourceId: source.id, targetId: target.id };
  }

  unlink(world, actor, sourceId, targetId) {
    const source = world.getEntity(sourceId);
    const target = world.getEntity(targetId);
    if (!source || !target || !source.components.LogicSender) return { ok: false, error: 'Источник или цель не найдены' };
    const selected = this.inventorySystem.selectedTool(actor);
    if (!selected?.tool?.tags?.includes('logic-link')) return { ok: false, error: 'Выберите гаечный ключ или мультитул логики' };
    const inputs = target.components.LogicReceiver?.inputs ?? target.components.LogicGate?.inputs;
    if (!inputs) return { ok: false, error: 'У цели нет логического входа' };
    const hadLink = inputs.includes(source.id);
    if (!hadLink) return { ok: false, error: 'Соединение не найдено' };
    target.components.LogicReceiver && (target.components.LogicReceiver.inputs = inputs.filter((id) => id !== source.id));
    target.components.LogicGate && (target.components.LogicGate.inputs = inputs.filter((id) => id !== source.id));
    source.components.LogicSender.targets = source.components.LogicSender.targets.filter((id) => id !== target.id);
    return { ok: true, sourceId: source.id, targetId: target.id };
  }
}

function evaluateGate(kind, inputs) {
  switch (kind) {
    case 'and': return inputs.length > 0 && inputs.every(Boolean);
    case 'or': return inputs.some(Boolean);
    case 'not': return !Boolean(inputs[0]);
    case 'xor': return inputs.filter(Boolean).length % 2 === 1;
    case 'nand': return !(inputs.length > 0 && inputs.every(Boolean));
    case 'nor': return !inputs.some(Boolean);
    case 'buffer': return Boolean(inputs[0]);
    default: return false;
  }
}
