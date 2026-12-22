/*
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.
 */

import {
  FIXED_DT,
  HERO_CLASSES,
  LANE_IDS,
  TACTIC_IDS,
  type HeroClassId,
  type LaneId,
  type TacticId,
  type TeamId,
} from './engine/constants.ts';
import {
  decodeClientInput,
} from './engine/datagram.ts';
import {
  applyClientInput,
  applyPolicyActionBytes,
  buildPolicyParams,
  buyUpgrade,
  createInitialMobaState,
  encodePolicyObservationFromState,
  encodeWorldSnapshotFromState,
  findHeroSlotBySeat,
  handleRoomJoin,
  handleRoomLeave,
  joinTeam,
  leaveSlot,
  projectForSeat,
  resetMatch,
  setAiFill,
  setTactic,
  startMatch,
  stepSimulation,
  type MobaProjection,
  type MobaSeatView,
  type MobaState,
  type RoomSeatRef,
} from './engine/moba.ts';
import { runMobaPolicyTick } from './engine/policy.ts';

export type PolicyParams = Record<string, unknown>;

export interface SpaceEvent {
  kind: string;
  payload?: unknown;
  audience?: 'all' | readonly string[];
}

export interface SpaceDatagramPacket {
  recipients: 'all' | string[];
  bytes: Uint8Array;
}

export interface SpaceActionOutcome {
  ok?: boolean;
  result?: unknown;
  error?: string;
  events?: SpaceEvent[];
  wake?: string[];
}

export interface SpaceActionContext {
  roomId: string;
  spaceId: string;
  now(): number;
  emit(kind: string, payload?: unknown, audience?: 'all' | readonly string[]): void;
  sendDatagram(recipients: 'all' | readonly string[], bytes: Uint8Array): void;
}

export interface SpaceActionHandler<State, Input = Record<string, unknown>> {
  description: string;
  schema: Record<string, unknown>;
  handle(
    state: State,
    seat: RoomSeatRef,
    input: Input,
    ctx: SpaceActionContext,
  ): SpaceActionOutcome | void;
}

export interface SpaceDefinition<State = unknown, Config = Record<string, unknown>, View = unknown> {
  id?: string;
  uiRuntime?: 'nsh' | 'webview';
  uiEntry?: string;
  initialState(config: Config): State;
  projectForSeat(state: State, seat: RoomSeatRef): MobaProjection;
  actions: Record<string, SpaceActionHandler<State, Record<string, unknown>>>;
  onJoin?(state: State, seat: RoomSeatRef, ctx: SpaceActionContext): SpaceActionOutcome | void;
  onLeave?(state: State, seat: RoomSeatRef, ctx: SpaceActionContext): SpaceActionOutcome | void;
  onDatagram?(state: State, seat: RoomSeatRef, bytes: Uint8Array, ctx: SpaceActionContext): void;
  onBinaryTick?(state: State, previousAction: Uint8Array): Uint8Array;
  onPolicyTick?(observation: Uint8Array, params: Readonly<PolicyParams>): Uint8Array;
  policyParams?(state: State): PolicyParams;
  agent?: {
    wakeupOn?: string[];
  };
}

export type SpaceActionErrorCode =
  | 'seat_not_found'
  | 'unknown_action'
  | 'stale_turn'
  | 'illegal_action'
  | 'invalid_params'
  | 'rejected';

export interface SpaceHostRuntimeOptions<Config = Record<string, unknown>> {
  roomId: string;
  spaceId: string;
  config?: Config;
  now?: () => number;
}

export interface SpaceActRequest {
  requestId?: string;
  action: string;
  params?: unknown;
  turn?: string;
}

export interface SpaceSnapshotEnvelope<View = unknown> {
  type: 'snapshot';
  spaceId: string;
  seat: RoomSeatRef;
  members: RoomSeatRef[];
  view: View;
  legalActions: MobaProjection['legalActions'];
  turn: string;
}

export interface SpaceActionResultEnvelope {
  type: 'action_result';
  requestId?: string;
  ok: boolean;
  result?: unknown;
  error?: string;
  code?: SpaceActionErrorCode;
  currentTurn?: string;
}

export interface SpaceDispatchEnvelope<View = unknown> {
  snapshots: Map<string, SpaceSnapshotEnvelope<View>>;
  events: Map<string, Array<{ type: 'event'; kind: string; payload?: unknown }>>;
  datagrams: SpaceDatagramPacket[];
  wake: string[];
}

export interface SpaceActDispatchResult<View = unknown> extends SpaceDispatchEnvelope<View> {
  reply: SpaceActionResultEnvelope;
}

export interface DefinedSpace<State = unknown, Config = Record<string, unknown>, View = unknown> {
  readonly __makaSpace: true;
  readonly definition: SpaceDefinition<State, Config, View>;
  createRuntime(options: SpaceHostRuntimeOptions<Config>): SpaceHostRuntime<State, Config, View>;
  __makaBinaryTick(previousAction: Uint8Array): Uint8Array;
  __makaPolicyTick(observation: Uint8Array): Uint8Array;
  __makaSetPolicyParams(next: PolicyParams): null;
  __makaHostCall(op: string, payload?: unknown): unknown;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cloneBoundary<T>(value: T): T {
  if (value === undefined) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

function validateAgainstSchema(
  value: unknown,
  schema: Record<string, unknown>,
  path: string,
): string | null {
  if (!isPlainRecord(schema)) return null;

  if (Array.isArray(schema.enum) && !schema.enum.some((c) => Object.is(c, value))) {
    return `${path} must be one of the allowed values`;
  }
  if (Object.hasOwn(schema, 'const') && !Object.is(schema.const, value)) {
    return `${path} does not match expected constant`;
  }

  const expectedTypes = Array.isArray(schema.type)
    ? schema.type.filter((item): item is string => typeof item === 'string')
    : typeof schema.type === 'string'
      ? [schema.type]
      : [];

  if (expectedTypes.length > 0) {
    const matchesType = expectedTypes.some((type) => {
      switch (type) {
        case 'null':
          return value === null;
        case 'boolean':
          return typeof value === 'boolean';
        case 'integer':
          return typeof value === 'number' && Number.isInteger(value);
        case 'number':
          return typeof value === 'number' && Number.isFinite(value);
        case 'string':
          return typeof value === 'string';
        case 'array':
          return Array.isArray(value);
        case 'object':
          return isPlainRecord(value);
        default:
          return true;
      }
    });
    if (!matchesType) {
      return `${path} must be of type ${expectedTypes.join(' | ')}`;
    }
  }

  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      return `${path} must be >= ${schema.minimum}`;
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      return `${path} must be <= ${schema.maximum}`;
    }
  }

  if (isPlainRecord(value)) {
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (typeof key === 'string' && !Object.hasOwn(value, key)) {
          return `${path}.${key} is required`;
        }
      }
    }
    const properties = isPlainRecord(schema.properties) ? schema.properties : null;
    if (properties) {
      for (const [key, propSchema] of Object.entries(properties)) {
        if (Object.hasOwn(value, key) && isPlainRecord(propSchema)) {
          const err = validateAgainstSchema(value[key], propSchema, `${path}.${key}`);
          if (err) return err;
        }
      }
    }
  }
  return null;
}

export class SpaceHostRuntime<State = unknown, Config = Record<string, unknown>, View = unknown> {
  readonly roomId: string;
  readonly spaceId: string;
  private readonly def: SpaceDefinition<State, Config, View>;
  private readonly nowFn: () => number;
  private readonly seats = new Map<string, RoomSeatRef>();
  private readonly lastDigestBySeat = new Map<string, string>();
  private readonly lastTurnBySeat = new Map<string, string>();
  private state: State;

  constructor(definition: SpaceDefinition<State, Config, View>, options: SpaceHostRuntimeOptions<Config>) {
    this.def = definition;
    this.roomId = options.roomId;
    this.spaceId = options.spaceId;
    this.nowFn = options.now ?? (() => Date.now());
    this.state = definition.initialState((options.config ?? {}) as Config);
  }

  getState(): State {
    return this.state;
  }

  listSeats(): RoomSeatRef[] {
    return Array.from(this.seats.values(), (seat) => ({ ...seat }));
  }

  policyParams(): PolicyParams {
    if (!this.def.policyParams) return {};
    return cloneBoundary(this.def.policyParams(this.state));
  }

  binaryTick(previousAction: Uint8Array): Uint8Array {
    if (!this.def.onBinaryTick) {
      throw new Error('Missing onBinaryTick');
    }
    return this.def.onBinaryTick(this.state, new Uint8Array(previousAction));
  }

  private createContext(): {
    ctx: SpaceActionContext;
    events: SpaceEvent[];
    datagrams: SpaceDatagramPacket[];
  } {
    const events: SpaceEvent[] = [];
    const datagrams: SpaceDatagramPacket[] = [];
    const ctx: SpaceActionContext = {
      roomId: this.roomId,
      spaceId: this.spaceId,
      now: () => this.nowFn(),
      emit: (kind, payload, audience = 'all') => {
        events.push({ kind, payload: cloneBoundary(payload), audience });
      },
      sendDatagram: (recipients, bytes) => {
        datagrams.push({
          recipients: recipients === 'all' ? 'all' : [...recipients],
          bytes: new Uint8Array(bytes),
        });
      },
    };
    return { ctx, events, datagrams };
  }

  private buildSnapshot(seat: RoomSeatRef): SpaceSnapshotEnvelope<View> {
    const projection = this.def.projectForSeat(this.state, { ...seat, isSelf: true });
    const members = this.listSeats().map((m) => ({
      ...m,
      isSelf: m.seatId === seat.seatId,
    }));
    return {
      type: 'snapshot',
      spaceId: this.spaceId,
      seat: { ...seat, isSelf: true },
      members,
      view: cloneBoundary(projection.view) as View,
      legalActions: cloneBoundary(projection.legalActions),
      turn: String(projection.turn),
    };
  }

  private collectDeltas(
    forceSeatIds: ReadonlySet<string>,
    rawEvents: SpaceEvent[],
    datagrams: SpaceDatagramPacket[],
    wake: string[],
  ): SpaceDispatchEnvelope<View> {
    const snapshots = new Map<string, SpaceSnapshotEnvelope<View>>();
    for (const [seatId, seat] of this.seats) {
      const snap = this.buildSnapshot(seat);
      const digest = JSON.stringify(snap);
      this.lastTurnBySeat.set(seatId, snap.turn);
      if (forceSeatIds.has(seatId) || this.lastDigestBySeat.get(seatId) !== digest) {
        this.lastDigestBySeat.set(seatId, digest);
        snapshots.set(seatId, snap);
      }
    }

    const events = new Map<string, Array<{ type: 'event'; kind: string; payload?: unknown }>>();
    for (const ev of rawEvents) {
      const recipients =
        ev.audience === undefined || ev.audience === 'all'
          ? Array.from(this.seats.keys())
          : ev.audience.filter((id) => this.seats.has(id));
      for (const seatId of recipients) {
        let list = events.get(seatId);
        if (!list) {
          list = [];
          events.set(seatId, list);
        }
        list.push({ type: 'event', kind: ev.kind, payload: ev.payload });
      }
    }

    return { snapshots, events, datagrams, wake: Array.from(new Set(wake)) };
  }

  join(seat: RoomSeatRef): SpaceDispatchEnvelope<View> {
    const alreadySeated = this.seats.has(seat.seatId);
    const normalized: RoomSeatRef = {
      seatId: seat.seatId,
      actorId: seat.actorId,
      memberId: seat.memberId,
      displayName: seat.displayName,
      kind: seat.kind,
    };
    this.seats.set(normalized.seatId, normalized);
    const { ctx, events, datagrams } = this.createContext();
    const outcome = this.def.onJoin?.(this.state, { ...normalized, isSelf: true }, ctx);
    if (outcome?.events) {
      for (const ev of outcome.events) {
        events.push({ kind: ev.kind, payload: cloneBoundary(ev.payload), audience: ev.audience });
      }
    }
    const forceSeats = alreadySeated ? new Set<string>() : new Set<string>([normalized.seatId]);
    return this.collectDeltas(forceSeats, events, datagrams, outcome?.wake ?? []);
  }

  leave(seatId: string): SpaceDispatchEnvelope<View> {
    const existing = this.seats.get(seatId);
    if (!existing) {
      return { snapshots: new Map(), events: new Map(), datagrams: [], wake: [] };
    }
    this.seats.delete(seatId);
    this.lastDigestBySeat.delete(seatId);
    this.lastTurnBySeat.delete(seatId);
    const { ctx, events, datagrams } = this.createContext();
    const outcome = this.def.onLeave?.(this.state, { ...existing, isSelf: true }, ctx);
    if (outcome?.events) {
      for (const ev of outcome.events) {
        events.push({ kind: ev.kind, payload: cloneBoundary(ev.payload), audience: ev.audience });
      }
    }
    return this.collectDeltas(new Set(), events, datagrams, outcome?.wake ?? []);
  }

  observe(seatId: string): SpaceSnapshotEnvelope<View> | null {
    const seat = this.seats.get(seatId);
    if (!seat) return null;
    const snap = this.buildSnapshot(seat);
    this.lastDigestBySeat.set(seatId, JSON.stringify(snap));
    this.lastTurnBySeat.set(seatId, snap.turn);
    return snap;
  }

  act(seatId: string, request: SpaceActRequest): SpaceActDispatchResult<View> {
    const empty = (reply: SpaceActionResultEnvelope): SpaceActDispatchResult<View> => ({
      reply,
      snapshots: new Map(),
      events: new Map(),
      datagrams: [],
      wake: [],
    });

    const seat = this.seats.get(seatId);
    if (!seat) {
      return empty({
        type: 'action_result',
        requestId: request.requestId,
        ok: false,
        code: 'seat_not_found',
        error: `Seat "${seatId}" is not seated in space "${this.spaceId}"`,
      });
    }

    const actionName = request.action;
    if (!actionName || !Object.hasOwn(this.def.actions, actionName)) {
      return empty({
        type: 'action_result',
        requestId: request.requestId,
        ok: false,
        code: 'unknown_action',
        error: `Unknown action "${actionName}"`,
      });
    }

    const currentProjection = this.buildSnapshot(seat);
    const currentTurn = currentProjection.turn;
    if (request.turn !== undefined && request.turn !== '' && request.turn !== currentTurn) {
      return empty({
        type: 'action_result',
        requestId: request.requestId,
        ok: false,
        code: 'stale_turn',
        error: `Stale turn "${request.turn}"; current turn is "${currentTurn}"`,
        currentTurn,
      });
    }

    if (!currentProjection.legalActions.some((entry) => entry.action === actionName)) {
      return empty({
        type: 'action_result',
        requestId: request.requestId,
        ok: false,
        code: 'illegal_action',
        error: `Action "${actionName}" is not legal in turn "${currentTurn}"`,
        currentTurn,
      });
    }

    const handler = this.def.actions[actionName];
    const params = request.params === undefined ? {} : request.params;
    const validationError = validateAgainstSchema(params, handler.schema, 'params');
    if (validationError) {
      return empty({
        type: 'action_result',
        requestId: request.requestId,
        ok: false,
        code: 'invalid_params',
        error: validationError,
        currentTurn,
      });
    }
    const validatedParams: Record<string, unknown> = isPlainRecord(params) ? cloneBoundary(params) : {};

    const { ctx, events, datagrams } = this.createContext();
    let outcome: SpaceActionOutcome | void;
    try {
      outcome = handler.handle(this.state, { ...seat, isSelf: true }, validatedParams, ctx);
    } catch (error) {
      return empty({
        type: 'action_result',
        requestId: request.requestId,
        ok: false,
        code: 'rejected',
        error: error instanceof Error ? error.message : String(error),
        currentTurn,
      });
    }

    if (outcome?.ok === false) {
      return empty({
        type: 'action_result',
        requestId: request.requestId,
        ok: false,
        code: 'rejected',
        error: outcome.error ?? 'Action rejected',
        currentTurn,
      });
    }

    if (outcome?.events) {
      for (const ev of outcome.events) {
        events.push({ kind: ev.kind, payload: cloneBoundary(ev.payload), audience: ev.audience });
      }
    }

    const deltas = this.collectDeltas(new Set(), events, datagrams, outcome?.wake ?? []);
    return {
      ...deltas,
      reply: {
        type: 'action_result',
        requestId: request.requestId,
        ok: true,
        result: outcome?.result !== undefined ? cloneBoundary(outcome.result) : undefined,
        currentTurn: this.lastTurnBySeat.get(seatId) ?? currentTurn,
      },
    };
  }

  datagram(seatId: string, bytes: Uint8Array): SpaceDatagramPacket[] {
    const seat = this.seats.get(seatId);
    if (!seat) return [];
    if (!this.def.onDatagram) {
      const others = Array.from(this.seats.keys()).filter((id) => id !== seatId);
      return others.length > 0 ? [{ recipients: others, bytes: new Uint8Array(bytes) }] : [];
    }
    const { ctx, datagrams } = this.createContext();
    this.def.onDatagram(this.state, { ...seat, isSelf: true }, new Uint8Array(bytes), ctx);
    return datagrams;
  }
}

export function defineSpace<State = unknown, Config = Record<string, unknown>, View = unknown>(
  definition: SpaceDefinition<State, Config, View>,
): DefinedSpace<State, Config, View> {
  if (typeof definition.initialState !== 'function') {
    throw new TypeError('defineSpace requires an initialState(config) function');
  }
  if (typeof definition.projectForSeat !== 'function') {
    throw new TypeError('defineSpace requires a projectForSeat(state, seat) function');
  }
  if (!isPlainRecord(definition.actions)) {
    throw new TypeError('defineSpace requires an actions map');
  }
  if (Boolean(definition.onBinaryTick) !== Boolean(definition.onPolicyTick)) {
    throw new TypeError('onBinaryTick and onPolicyTick must be supplied together');
  }

  let policyParamsCache: PolicyParams = {};
  let hostRuntime: SpaceHostRuntime<State, Config, View> | null = null;
  const serializeEnvelope = (envelope: SpaceDispatchEnvelope<View>) => ({
    snapshots: Object.fromEntries(envelope.snapshots),
    events: Object.fromEntries(envelope.events),
    datagrams: envelope.datagrams.map((packet) => ({
      recipients: packet.recipients,
      bytes: Array.from(packet.bytes),
    })),
    wake: envelope.wake,
  });

  return Object.freeze({
    __makaSpace: true as const,
    definition,
    createRuntime(options: SpaceHostRuntimeOptions<Config>) {
      return new SpaceHostRuntime(definition, options);
    },
    __makaBinaryTick(previousAction: Uint8Array): Uint8Array {
      if (!hostRuntime) throw new Error('Space runtime has not been initialized');
      return hostRuntime.binaryTick(previousAction);
    },
    __makaPolicyTick(observation: Uint8Array): Uint8Array {
      if (!definition.onPolicyTick) throw new Error('Missing onPolicyTick');
      return definition.onPolicyTick(observation, policyParamsCache);
    },
    __makaSetPolicyParams(next: PolicyParams) {
      policyParamsCache = next;
      return null;
    },
    __makaHostCall(op: string, payload?: unknown): unknown {
      const arg = isPlainRecord(payload) ? payload : {};
      if (op === 'init') {
        hostRuntime = new SpaceHostRuntime(definition, {
          roomId: String(arg.roomId ?? ''),
          spaceId: String(arg.spaceId ?? definition.id ?? ''),
          config: (arg.config ?? {}) as Config,
        });
        return {
          ok: true,
          ...(definition.onPolicyTick ? { policyParams: hostRuntime.policyParams() } : {}),
          hasDatagram: typeof definition.onDatagram === 'function',
          wakeupOn: definition.agent?.wakeupOn ?? [],
        };
      }
      if (!hostRuntime) {
        throw new Error('Space runtime has not been initialized');
      }
      if (op === 'join') {
        const env = hostRuntime.join(arg.seat as RoomSeatRef);
        return {
          ...(definition.onPolicyTick ? { policyParams: hostRuntime.policyParams() } : {}),
          ...serializeEnvelope(env),
        };
      }
      if (op === 'leave') {
        const env = hostRuntime.leave(String(arg.seatId ?? ''));
        return {
          ...(definition.onPolicyTick ? { policyParams: hostRuntime.policyParams() } : {}),
          ...serializeEnvelope(env),
        };
      }
      if (op === 'observe') {
        return hostRuntime.observe(String(arg.seatId ?? ''));
      }
      if (op === 'act') {
        const res = hostRuntime.act(String(arg.seatId ?? ''), {
          requestId: typeof arg.requestId === 'string' ? arg.requestId : undefined,
          action: String(arg.action ?? ''),
          params: arg.params,
          turn: typeof arg.turn === 'string' ? arg.turn : undefined,
        });
        return {
          ...(definition.onPolicyTick && res.reply.ok
            ? { policyParams: hostRuntime.policyParams() }
            : {}),
          reply: res.reply,
          ...serializeEnvelope(res),
        };
      }
      if (op === 'datagram') {
        const raw = Array.isArray(arg.bytes) ? arg.bytes : [];
        const packets = hostRuntime.datagram(String(arg.seatId ?? ''), new Uint8Array(raw));
        return packets.map((packet) => ({
          recipients: packet.recipients,
          bytes: Array.from(packet.bytes),
        }));
      }
      throw new Error(`Unknown host op "${op}"`);
    },
  });
}

export const space = defineSpace<MobaState, { aiFill?: boolean }, MobaSeatView>({
  id: 'moba-5v5',
  uiRuntime: 'webview',
  uiEntry: 'web/index.html',
  initialState(config) {
    return createInitialMobaState(config);
  },
  projectForSeat(state, seat) {
    return projectForSeat(state, seat);
  },
  onJoin(state, seat, ctx) {
    handleRoomJoin(state, seat);
    ctx.sendDatagram([seat.seatId], encodeWorldSnapshotFromState(state));
  },
  onLeave(state, seat) {
    handleRoomLeave(state, seat.seatId);
  },
  onBinaryTick(state, previousAction) {
    if (state.phase === 'playing') {
      applyPolicyActionBytes(state, previousAction);
      stepSimulation(state, FIXED_DT);
      state.lastSimAtMs = Date.now();
    }
    return encodePolicyObservationFromState(state);
  },
  onPolicyTick(observation, params) {
    return runMobaPolicyTick(observation, params);
  },
  policyParams(state) {
    return buildPolicyParams(state) as unknown as PolicyParams;
  },
  onDatagram(state, seat, bytes, ctx) {
    const input = decodeClientInput(bytes);
    if (!input) return;
    applyClientInput(state, seat.seatId, input);

    // If external 60Hz run_policy loop isn't ticking the VM (e.g. standalone test / fallback),
    // smoothly step simulation on client datagram cadence so live gameplay never freezes.
    const now = ctx.now();
    if (state.phase === 'playing') {
      const elapsedMs = state.lastSimAtMs > 0 ? now - state.lastSimAtMs : 17;
      if (elapsedMs >= 40) {
        const obs = encodePolicyObservationFromState(state);
        const policyAct = runMobaPolicyTick(obs, buildPolicyParams(state) as unknown as PolicyParams);
        applyPolicyActionBytes(state, policyAct);
        stepSimulation(state, Math.min(0.05, elapsedMs / 1000));
        state.lastSimAtMs = now;
      }
    }
    // Coalesce broadcasts to at most one world snapshot per simulation tick across all clients,
    // including the terminal tick where a Nexus shatters (playing -> ended).
    if ((state.phase === 'playing' || state.phase === 'ended') && state.tick !== state.lastBroadcastTick) {
      state.lastBroadcastTick = state.tick;
      ctx.sendDatagram('all', encodeWorldSnapshotFromState(state));
    } else if (state.phase === 'ended') {
      // Unicast recovery: if a seat still sends inputs after match end, its terminal datagram
      // was dropped — reply directly to that seat without broadcasting to the whole room.
      ctx.sendDatagram([seat.seatId], encodeWorldSnapshotFromState(state));
    }
  },
  agent: {
    wakeupOn: ['match_started', 'turret_destroyed', 'match_ended'],
  },
  actions: {
    join_team: {
      description: 'Join or switch team/hero slot (idempotent; hot-swaps into bot slots anytime)',
      schema: {
        type: 'object',
        properties: {
          team: { type: 'string', enum: ['blue', 'red'] },
          heroClass: { type: 'string', enum: [...HERO_CLASSES] },
          slotIndex: { type: 'integer', minimum: 0, maximum: 9 },
          lane: { type: 'string', enum: [...LANE_IDS] },
        },
      },
      handle(state, seat, input, ctx) {
        const res = joinTeam(state, seat, {
          team: input.team as TeamId | undefined,
          heroClass: input.heroClass as HeroClassId | undefined,
          slotIndex: typeof input.slotIndex === 'number' ? input.slotIndex : undefined,
          lane: input.lane as LaneId | undefined,
        });
        if (!res.ok) return { ok: false, error: res.error };
        ctx.sendDatagram('all', encodeWorldSnapshotFromState(state));
        return {
          ok: true,
          result: {
            slot: res.slot,
            team: res.team,
            heroClass: res.heroClass,
            alreadyJoined: res.alreadyJoined,
          },
        };
      },
    },
    leave_slot: {
      description: 'Leave hero slot and spectate',
      schema: { type: 'object', properties: {} },
      handle(state, seat, _input, ctx) {
        leaveSlot(state, seat);
        ctx.sendDatagram('all', encodeWorldSnapshotFromState(state));
        return { ok: true };
      },
    },
    toggle_ai_fill: {
      description: 'Enable or disable automatic 5v5 AI bot fill',
      schema: {
        type: 'object',
        required: ['enabled'],
        properties: { enabled: { type: 'boolean' } },
      },
      handle(state, _seat, input, ctx) {
        setAiFill(state, Boolean(input.enabled));
        ctx.sendDatagram('all', encodeWorldSnapshotFromState(state));
        return { ok: true, result: { aiFill: state.aiFill } };
      },
    },
    start_match: {
      description: 'Start the 5v5 match',
      schema: { type: 'object', properties: {} },
      handle(state, _seat, _input, ctx) {
        const res = startMatch(state, ctx.now());
        if (!res.ok) return { ok: false, error: res.error };
        ctx.emit('match_started', { matchId: state.matchId, aiFill: state.aiFill });
        ctx.sendDatagram('all', encodeWorldSnapshotFromState(state));
        const agentSeats = Object.values(state.connectedSeats)
          .filter((s) => s.kind === 'agent')
          .map((s) => s.seatId);
        return { ok: true, result: { matchId: state.matchId, phase: state.phase }, wake: agentSeats };
      },
    },
    quick_play: {
      description: 'Join team if needed, turn on 5v5 AI fill, and start immediately',
      schema: {
        type: 'object',
        properties: {
          team: { type: 'string', enum: ['blue', 'red'] },
          heroClass: { type: 'string', enum: [...HERO_CLASSES] },
        },
      },
      handle(state, seat, input, ctx) {
        setAiFill(state, true);
        if (!findHeroSlotBySeat(state, seat.seatId)) {
          const joined = joinTeam(state, seat, {
            team: input.team as TeamId | undefined,
            heroClass: input.heroClass as HeroClassId | undefined,
          });
          if (!joined.ok) return { ok: false, error: joined.error };
        }
        const res = startMatch(state, ctx.now());
        if (!res.ok) return { ok: false, error: res.error };
        ctx.emit('match_started', { matchId: state.matchId, aiFill: state.aiFill });
        ctx.sendDatagram('all', encodeWorldSnapshotFromState(state));
        const agentSeats = Object.values(state.connectedSeats)
          .filter((s) => s.kind === 'agent')
          .map((s) => s.seatId);
        return { ok: true, result: { matchId: state.matchId, phase: state.phase }, wake: agentSeats };
      },
    },
    reset_match: {
      description: 'Return arena to lobby',
      schema: { type: 'object', properties: {} },
      handle(state, _seat, _input, ctx) {
        resetMatch(state);
        ctx.emit('match_reset', { matchId: state.matchId });
        ctx.sendDatagram('all', encodeWorldSnapshotFromState(state));
        return { ok: true, result: { matchId: state.matchId, phase: state.phase } };
      },
    },
    set_tactic: {
      description: 'Issue macro tactical order to drive 60Hz micro AI (push_mid/push_top/push_bot/defend_tower/gank/retreat/focus_target/auto)',
      schema: {
        type: 'object',
        required: ['tactic'],
        properties: {
          tactic: { type: 'string', enum: [...TACTIC_IDS] },
          scope: { type: 'string', enum: ['self', 'team'] },
          lane: { type: 'string', enum: [...LANE_IDS] },
          targetSlot: { type: ['integer', 'null'], minimum: 0, maximum: 9 },
        },
      },
      handle(state, seat, input, ctx) {
        const res = setTactic(state, seat, {
          tactic: input.tactic as TacticId,
          scope: input.scope as 'self' | 'team' | undefined,
          lane: input.lane as LaneId | undefined,
          targetSlot: typeof input.targetSlot === 'number' ? input.targetSlot : null,
        });
        if (!res.ok) return { ok: false, error: res.error };
        ctx.emit('tactic_changed', {
          by: seat.displayName,
          tactic: res.tactic,
          affectedSlots: res.affectedSlots,
        });
        ctx.sendDatagram('all', encodeWorldSnapshotFromState(state));
        return { ok: true, result: res };
      },
    },
    buy_upgrade: {
      description: 'Spend 300 gold to upgrade Power Core (+16% damage, +130 max HP)',
      schema: { type: 'object', properties: {} },
      handle(state, seat, _input, ctx) {
        const res = buyUpgrade(state, seat);
        if (!res.ok) return { ok: false, error: res.error };
        ctx.sendDatagram('all', encodeWorldSnapshotFromState(state));
        return { ok: true, result: res };
      },
    },
  },
});

export default space;
