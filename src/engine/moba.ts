/*
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.
 */

import {
  FIXED_DT,
  HERO_CLASSES,
  HERO_SPECS,
  LANE_IDS,
  LANE_WAYPOINTS,
  MAP_SIZE,
  MAX_EFFECTS,
  MAX_HERO_SLOTS,
  MAX_MINIONS,
  MAX_UPGRADES,
  SLOT_DEFAULT_HEROES,
  SLOT_DEFAULT_LANES,
  STRUCTURE_SPECS,
  TACTIC_IDS,
  TEAM_SIZE,
  TEAM_SPAWN,
  UPGRADE_COST,
  WAVE_INTERVAL_SEC,
  clampCoord,
  dist,
  dist2,
  isInBrush,
  type HeroClassId,
  type LaneId,
  type MatchPhase,
  type SkillSpec,
  type TacticId,
  type TeamId,
} from './constants.ts';
import {
  EFFECT_KIND_AOE,
  EFFECT_KIND_AUTO,
  EFFECT_KIND_DASH,
  EFFECT_KIND_PROJECTILE,
  EFFECT_KIND_TURRET_SHOT,
  FEED_KIND_KILL,
  FEED_KIND_NEXUS,
  FEED_KIND_NONE,
  FEED_KIND_TURRET,
  INPUT_FLAG_ATTACK,
  INPUT_FLAG_SKILL_E,
  INPUT_FLAG_SKILL_Q,
  INPUT_FLAG_SKILL_R,
  INPUT_FLAG_SKILL_W,
  INPUT_FLAG_STOP,
  decodePolicyAction,
  encodePolicyObservation,
  encodeWorldSnapshot,
  type ClientInputPacket,
  type PolicyObsHero,
  type PolicySlotCommand,
  type SnapshotFeedHeader,
  type WorldSnapshotPacket,
} from './datagram.ts';

export interface RoomSeatRef {
  seatId: string;
  actorId: string;
  memberId: string;
  displayName: string;
  kind: 'human' | 'agent';
  isSelf?: boolean;
}

export type SlotController = 'empty' | 'bot' | 'human' | 'agent';

export interface HeroSlotState {
  slot: number;
  team: TeamId;
  controller: SlotController;
  seatId: string | null;
  displayName: string;
  heroClass: HeroClassId;
  lane: LaneId;
  tactic: TacticId;
  focusTargetSlot: number | null;
  x: number;
  y: number;
  facing: number;
  hp: number;
  maxHp: number;
  shield: number;
  shieldDecaySec: number;
  level: number;
  xp: number;
  gold: number;
  goldRemainder: number;
  upgrades: number;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  heroDamage: number;
  towerDamage: number;
  alive: boolean;
  respawnSec: number;
  stunSec: number;
  attackCd: number;
  cooldowns: [number, number, number, number];
  moveDirX: number;
  moveDirY: number;
  moveTargetX: number | null;
  moveTargetY: number | null;
  aimX: number;
  aimY: number;
  inputFlags: number;
  lastDamagedEnemyHeroAtSec: number;
  recentDamagers: Record<number, number>;
  multiKillCount: number;
  lastKillAtSec: number;
}

export interface StructureState {
  id: number;
  team: TeamId;
  kind: 'nexus' | 'turret';
  lane: LaneId | 'base';
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  attackRange: number;
  attackDamage: number;
  attackCooldown: number;
  attackCd: number;
  radius: number;
}

export interface MinionState {
  id: number;
  team: TeamId;
  lane: LaneId;
  ranged: boolean;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  attackDamage: number;
  attackRange: number;
  attackCd: number;
  moveSpeed: number;
  waypointIdx: number;
}

export interface EffectEntity {
  id: number;
  team: TeamId;
  ownerSlot: number;
  kind: number;
  skillSlot: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  stunSec: number;
  pierce: boolean;
  hitIds: Set<number>;
  age: number;
  duration: number;
  targetMinionId?: number;
  targetHeroSlot?: number;
  targetStructureId?: number;
}

export interface FeedEventRecord {
  seq: number;
  kind: number;
  timeSec: number;
  actorSlot: number;
  targetSlot: number;
  team: TeamId;
  streak: number;
  actorName: string;
  targetName: string;
}

export interface MobaState {
  matchId: number;
  phase: MatchPhase;
  winner: TeamId | null;
  mvpSlot: number | null;
  aiFill: boolean;
  tick: number;
  matchTimeSec: number;
  nextWaveAtSec: number;
  nextEntityId: number;
  lastSimAtMs: number;
  lastBroadcastTick: number;
  blueKills: number;
  redKills: number;
  feedSeq: number;
  latestFeed: SnapshotFeedHeader;
  feedLog: FeedEventRecord[];
  connectedSeats: Record<string, RoomSeatRef>;
  heroes: HeroSlotState[];
  structures: StructureState[];
  minions: MinionState[];
  effects: EffectEntity[];
}

export interface MobaPolicyParams {
  phase: MatchPhase;
  aiMask: number;
  orders: Record<
    string,
    {
      tactic: TacticId;
      lane: LaneId;
      focusTargetSlot: number | null;
    }
  >;
}

export interface SeatLegalAction {
  action: string;
  description?: string;
  schema?: Record<string, unknown>;
}

export interface MobaSeatView {
  matchId: number;
  phase: MatchPhase;
  winner: TeamId | null;
  mvpSlot: number | null;
  aiFill: boolean;
  tick: number;
  matchTimeSec: number;
  blueKills: number;
  redKills: number;
  blueNexusShielded: boolean;
  redNexusShielded: boolean;
  mySlot: number | null;
  myTeam: TeamId | null;
  heroes: Array<{
    slot: number;
    team: TeamId;
    controller: SlotController;
    seatId: string | null;
    displayName: string;
    heroClass: HeroClassId;
    lane: LaneId;
    tactic: TacticId;
    focusTargetSlot: number | null;
    x: number;
    y: number;
    hp: number;
    maxHp: number;
    shield: number;
    level: number;
    gold: number;
    upgrades: number;
    kills: number;
    deaths: number;
    assists: number;
    cs: number;
    heroDamage: number;
    towerDamage: number;
    alive: boolean;
    respawnSec: number;
    cooldowns: [number, number, number, number];
  }>;
  structures: Array<{
    id: number;
    team: TeamId;
    kind: 'nexus' | 'turret';
    lane: LaneId | 'base';
    x: number;
    y: number;
    hp: number;
    maxHp: number;
  }>;
  minionCount: { blue: number; red: number };
  feedLog: FeedEventRecord[];
}

export interface MobaProjection {
  view: MobaSeatView;
  legalActions: SeatLegalAction[];
  turn: string;
}

const BOT_NAMES = [
  'Atlas-AI', 'Lyra-AI', 'Vex-AI', 'Nova-AI', 'Aegis-AI',
  'Kratos-AI', 'Sera-AI', 'Jinx-AI', 'Nyx-AI', 'Braum-AI',
];

function createHeroSlot(slot: number): HeroSlotState {
  const team: TeamId = slot < TEAM_SIZE ? 'blue' : 'red';
  const heroClass = SLOT_DEFAULT_HEROES[slot];
  const lane = SLOT_DEFAULT_LANES[slot];
  const spec = HERO_SPECS[heroClass];
  const spawn = getSlotSpawn(team, slot % TEAM_SIZE);
  return {
    slot,
    team,
    controller: 'empty',
    seatId: null,
    displayName: BOT_NAMES[slot],
    heroClass,
    lane,
    tactic: 'auto',
    focusTargetSlot: null,
    x: spawn.x,
    y: spawn.y,
    facing: team === 'blue' ? Math.PI / 4 : -Math.PI * 0.75,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    shield: 0,
    shieldDecaySec: 0,
    level: 1,
    xp: 0,
    gold: 150,
    goldRemainder: 0,
    upgrades: 0,
    kills: 0,
    deaths: 0,
    assists: 0,
    cs: 0,
    heroDamage: 0,
    towerDamage: 0,
    alive: true,
    respawnSec: 0,
    stunSec: 0,
    attackCd: 0,
    cooldowns: [0, 0, 0, 0],
    moveDirX: 0,
    moveDirY: 0,
    moveTargetX: null,
    moveTargetY: null,
    aimX: MAP_SIZE / 2,
    aimY: MAP_SIZE / 2,
    inputFlags: 0,
    lastDamagedEnemyHeroAtSec: -99,
    recentDamagers: {},
    multiKillCount: 0,
    lastKillAtSec: -99,
  };
}

export function getSlotSpawn(team: TeamId, idxInTeam: number): { x: number; y: number } {
  const base = TEAM_SPAWN[team];
  const offsets = [
    { x: -2.2, y: 2.2 },
    { x: 0, y: 2.8 },
    { x: 2.4, y: 0 },
    { x: 2.2, y: -2.2 },
    { x: -1.8, y: -1.8 },
  ];
  const off = offsets[idxInTeam % offsets.length];
  return {
    x: clampCoord(base.x + off.x),
    y: clampCoord(base.y + off.y),
  };
}

function createStructures(): StructureState[] {
  return STRUCTURE_SPECS.map((s) => ({
    ...s,
    hp: s.maxHp,
    attackCd: 0,
  }));
}

export function createInitialMobaState(config?: { aiFill?: boolean }): MobaState {
  const heroes: HeroSlotState[] = [];
  for (let i = 0; i < MAX_HERO_SLOTS; i++) {
    heroes.push(createHeroSlot(i));
  }
  return {
    matchId: 1,
    phase: 'lobby',
    winner: null,
    mvpSlot: null,
    aiFill: config?.aiFill !== false,
    tick: 0,
    matchTimeSec: 0,
    nextWaveAtSec: 0.5,
    nextEntityId: 1,
    lastSimAtMs: 0,
    lastBroadcastTick: -1,
    blueKills: 0,
    redKills: 0,
    feedSeq: 0,
    latestFeed: { seq: 0, kind: FEED_KIND_NONE, actorSlot: 255, targetSlot: 255, teamIdx: 0, streak: 0 },
    feedLog: [],
    connectedSeats: {},
    heroes,
    structures: createStructures(),
    minions: [],
    effects: [],
  };
}

export function getTurnToken(state: MobaState): string {
  return `m${state.matchId}:${state.phase}`;
}

export function isNexusShielded(state: MobaState, team: TeamId): boolean {
  const turretIds = team === 'blue' ? [1, 2, 3] : [5, 6, 7];
  return turretIds.every((id) => state.structures[id].hp > 0);
}

export function findHeroSlotBySeat(state: MobaState, seatId: string): HeroSlotState | null {
  for (let i = 0; i < state.heroes.length; i++) {
    if (state.heroes[i].seatId === seatId) return state.heroes[i];
  }
  return null;
}

export function getHeroMaxHp(h: HeroSlotState): number {
  const spec = HERO_SPECS[h.heroClass];
  return Math.round(spec.maxHp + (h.level - 1) * spec.hpPerLevel + h.upgrades * 130);
}

export function getHeroAttackDamage(h: HeroSlotState): number {
  const spec = HERO_SPECS[h.heroClass];
  const base = spec.attackDamage + (h.level - 1) * spec.adPerLevel;
  return Math.round(base * (1 + h.upgrades * 0.16));
}

export function getHeroSkillDamage(h: HeroSlotState, skill: SkillSpec): number {
  const levelScale = 1 + (h.level - 1) * 0.08 + h.upgrades * 0.16;
  return Math.round(skill.damage * levelScale);
}

export function handleRoomJoin(state: MobaState, seat: RoomSeatRef): void {
  state.connectedSeats[seat.seatId] = {
    seatId: seat.seatId,
    actorId: seat.actorId,
    memberId: seat.memberId,
    displayName: seat.displayName,
    kind: seat.kind,
  };
  const existing = findHeroSlotBySeat(state, seat.seatId);
  if (existing) {
    existing.displayName = seat.displayName;
  }
}

export function handleRoomLeave(state: MobaState, seatId: string): void {
  delete state.connectedSeats[seatId];
  const slot = findHeroSlotBySeat(state, seatId);
  if (slot) {
    slot.seatId = null;
    slot.moveDirX = 0;
    slot.moveDirY = 0;
    slot.moveTargetX = null;
    slot.moveTargetY = null;
    slot.inputFlags = 0;
    if (state.phase === 'playing' && state.aiFill) {
      slot.controller = 'bot';
      slot.displayName = BOT_NAMES[slot.slot];
    } else {
      slot.controller = 'empty';
      slot.displayName = BOT_NAMES[slot.slot];
    }
  }
}

function resetHeroForMatch(h: HeroSlotState): void {
  const spec = HERO_SPECS[h.heroClass];
  const spawn = getSlotSpawn(h.team, h.slot % TEAM_SIZE);
  h.x = spawn.x;
  h.y = spawn.y;
  h.facing = h.team === 'blue' ? Math.PI / 4 : -Math.PI * 0.75;
  h.level = 1;
  h.xp = 0;
  h.gold = 150;
  h.goldRemainder = 0;
  h.upgrades = 0;
  h.maxHp = spec.maxHp;
  h.hp = spec.maxHp;
  h.shield = 0;
  h.shieldDecaySec = 0;
  h.kills = 0;
  h.deaths = 0;
  h.assists = 0;
  h.cs = 0;
  h.heroDamage = 0;
  h.towerDamage = 0;
  h.alive = true;
  h.respawnSec = 0;
  h.stunSec = 0;
  h.attackCd = 0;
  h.cooldowns = [0, 0, 0, 0];
  h.moveDirX = 0;
  h.moveDirY = 0;
  h.moveTargetX = null;
  h.moveTargetY = null;
  h.inputFlags = 0;
  h.lastDamagedEnemyHeroAtSec = -99;
  h.recentDamagers = {};
  h.multiKillCount = 0;
  h.lastKillAtSec = -99;
}

export function joinTeam(
  state: MobaState,
  seat: RoomSeatRef,
  opts: { team?: TeamId; heroClass?: HeroClassId; slotIndex?: number; lane?: LaneId } = {},
): { ok: true; slot: number; team: TeamId; heroClass: HeroClassId; alreadyJoined: boolean } | { ok: false; error: string } {
  if (opts.heroClass && !HERO_CLASSES.includes(opts.heroClass)) {
    return { ok: false, error: 'invalid_hero' };
  }
  handleRoomJoin(state, seat);

  const existing = findHeroSlotBySeat(state, seat.seatId);
  const desiredTeam: TeamId | undefined =
    opts.slotIndex !== undefined
      ? opts.slotIndex < TEAM_SIZE
        ? 'blue'
        : 'red'
      : opts.team;

  if (existing) {
    const wantsSameSlot = opts.slotIndex === undefined || opts.slotIndex === existing.slot;
    const wantsSameTeam = desiredTeam === undefined || desiredTeam === existing.team;
    if (wantsSameSlot && wantsSameTeam) {
      let changed = false;
      if (opts.heroClass && opts.heroClass !== existing.heroClass) {
        existing.heroClass = opts.heroClass;
        const hpRatio = existing.maxHp > 0 ? existing.hp / existing.maxHp : 1;
        existing.maxHp = getHeroMaxHp(existing);
        existing.hp = Math.max(1, Math.round(existing.maxHp * hpRatio));
        changed = true;
      }
      if (opts.lane && LANE_IDS.includes(opts.lane) && opts.lane !== existing.lane) {
        existing.lane = opts.lane;
        changed = true;
      }
      existing.displayName = seat.displayName;
      existing.controller = seat.kind;
      return {
        ok: true,
        slot: existing.slot,
        team: existing.team,
        heroClass: existing.heroClass,
        alreadyJoined: !changed,
      };
    }
    const target = pickTargetSlot(state, desiredTeam, opts.slotIndex, seat.seatId);
    if (!target) {
      return { ok: false, error: 'team_full' };
    }
    existing.seatId = null;
    existing.controller = state.phase === 'playing' && state.aiFill ? 'bot' : 'empty';
    existing.displayName = BOT_NAMES[existing.slot];
    assignSeatToSlot(state, target, seat, opts.heroClass ?? existing.heroClass, opts.lane);
    return {
      ok: true,
      slot: target.slot,
      team: target.team,
      heroClass: target.heroClass,
      alreadyJoined: false,
    };
  }

  const target = pickTargetSlot(state, desiredTeam, opts.slotIndex, seat.seatId);
  if (!target) {
    return { ok: false, error: 'team_full' };
  }
  assignSeatToSlot(state, target, seat, opts.heroClass ?? target.heroClass, opts.lane);
  return {
    ok: true,
    slot: target.slot,
    team: target.team,
    heroClass: target.heroClass,
    alreadyJoined: false,
  };
}

function pickTargetSlot(
  state: MobaState,
  desiredTeam: TeamId | undefined,
  slotIndex: number | undefined,
  seatId: string,
): HeroSlotState | null {
  if (slotIndex !== undefined && Number.isInteger(slotIndex) && slotIndex >= 0 && slotIndex < MAX_HERO_SLOTS) {
    const s = state.heroes[slotIndex];
    if (s.seatId === null || s.seatId === seatId) return s;
    return null;
  }
  const team: TeamId =
    desiredTeam ??
    (() => {
      const blueCount = state.heroes.slice(0, TEAM_SIZE).filter((h) => h.seatId !== null).length;
      const redCount = state.heroes.slice(TEAM_SIZE).filter((h) => h.seatId !== null).length;
      return blueCount <= redCount ? 'blue' : 'red';
    })();
  const start = team === 'blue' ? 0 : TEAM_SIZE;
  const end = start + TEAM_SIZE;
  for (let i = start; i < end; i++) {
    if (state.heroes[i].controller === 'empty') return state.heroes[i];
  }
  for (let i = start; i < end; i++) {
    if (state.heroes[i].controller === 'bot' && state.heroes[i].seatId === null) return state.heroes[i];
  }
  return null;
}

function assignSeatToSlot(
  state: MobaState,
  slot: HeroSlotState,
  seat: RoomSeatRef,
  heroClass: HeroClassId,
  lane?: LaneId,
): void {
  slot.seatId = seat.seatId;
  slot.controller = seat.kind;
  slot.displayName = seat.displayName;
  slot.heroClass = heroClass;
  if (lane && LANE_IDS.includes(lane)) {
    slot.lane = lane;
  }
  if (state.phase === 'lobby') {
    resetHeroForMatch(slot);
  } else {
    const hpRatio = slot.maxHp > 0 ? slot.hp / slot.maxHp : 1;
    slot.maxHp = getHeroMaxHp(slot);
    slot.hp = Math.max(1, Math.round(slot.maxHp * hpRatio));
  }
}

export function leaveSlot(state: MobaState, seat: RoomSeatRef): { ok: true } {
  const existing = findHeroSlotBySeat(state, seat.seatId);
  if (existing) {
    existing.seatId = null;
    existing.moveDirX = 0;
    existing.moveDirY = 0;
    existing.moveTargetX = null;
    existing.moveTargetY = null;
    existing.inputFlags = 0;
    existing.controller = state.phase === 'playing' && state.aiFill ? 'bot' : 'empty';
    existing.displayName = BOT_NAMES[existing.slot];
  }
  return { ok: true };
}

export function setAiFill(state: MobaState, enabled: boolean): void {
  state.aiFill = enabled;
  if (state.phase === 'playing') {
    for (const h of state.heroes) {
      if (h.seatId === null) {
        h.controller = enabled ? 'bot' : 'empty';
      }
    }
  }
}

export function startMatch(state: MobaState, nowMs = Date.now()): { ok: true } | { ok: false; error: string } {
  if (state.phase === 'playing') {
    return { ok: true };
  }
  if (state.phase === 'ended') {
    state.matchId += 1;
  }
  state.phase = 'playing';
  state.winner = null;
  state.mvpSlot = null;
  state.tick = 0;
  state.matchTimeSec = 0;
  state.nextWaveAtSec = 0.5;
  state.lastSimAtMs = nowMs;
  state.lastBroadcastTick = -1;
  state.blueKills = 0;
  state.redKills = 0;
  state.feedLog = [];
  state.latestFeed = {
    seq: state.feedSeq,
    kind: FEED_KIND_NONE,
    actorSlot: 255,
    targetSlot: 255,
    teamIdx: 0,
    streak: 0,
  };
  state.structures = createStructures();
  state.minions = [];
  state.effects = [];

  for (const h of state.heroes) {
    if (h.seatId === null) {
      h.controller = state.aiFill ? 'bot' : 'empty';
      h.displayName = BOT_NAMES[h.slot];
    }
    h.tactic = 'auto';
    h.focusTargetSlot = null;
    resetHeroForMatch(h);
  }
  return { ok: true };
}

export function resetMatch(state: MobaState): void {
  state.matchId += 1;
  state.phase = 'lobby';
  state.winner = null;
  state.mvpSlot = null;
  state.tick = 0;
  state.matchTimeSec = 0;
  state.nextWaveAtSec = 0.5;
  state.lastBroadcastTick = -1;
  state.blueKills = 0;
  state.redKills = 0;
  state.feedLog = [];
  state.structures = createStructures();
  state.minions = [];
  state.effects = [];
  for (const h of state.heroes) {
    if (h.seatId === null) {
      h.controller = 'empty';
      h.displayName = BOT_NAMES[h.slot];
    }
    h.tactic = 'auto';
    h.focusTargetSlot = null;
    resetHeroForMatch(h);
  }
}

export function setTactic(
  state: MobaState,
  seat: RoomSeatRef,
  params: { tactic: TacticId; scope?: 'self' | 'team'; lane?: LaneId; targetSlot?: number | null },
): { ok: true; affectedSlots: number[]; tactic: TacticId } | { ok: false; error: string } {
  if (!TACTIC_IDS.includes(params.tactic)) {
    return { ok: false, error: 'invalid_tactic' };
  }
  const myHero = findHeroSlotBySeat(state, seat.seatId);
  const scope = params.scope ?? (myHero ? 'self' : 'team');
  const team: TeamId = myHero ? myHero.team : 'blue';
  const affected: number[] = [];

  if (scope === 'team' || !myHero) {
    const start = team === 'blue' ? 0 : TEAM_SIZE;
    for (let i = start; i < start + TEAM_SIZE; i++) {
      const h = state.heroes[i];
      if (h.controller === 'bot' || h.controller === 'agent' || h.seatId === seat.seatId) {
        h.tactic = params.tactic;
        if (params.lane && LANE_IDS.includes(params.lane)) h.lane = params.lane;
        if (params.tactic === 'push_top') h.lane = 'top';
        else if (params.tactic === 'push_mid') h.lane = 'mid';
        else if (params.tactic === 'push_bot') h.lane = 'bot';
        h.focusTargetSlot =
          typeof params.targetSlot === 'number' && params.targetSlot >= 0 && params.targetSlot < MAX_HERO_SLOTS
            ? params.targetSlot
            : null;
        affected.push(h.slot);
      }
    }
  } else {
    myHero.tactic = params.tactic;
    if (params.lane && LANE_IDS.includes(params.lane)) myHero.lane = params.lane;
    if (params.tactic === 'push_top') myHero.lane = 'top';
    else if (params.tactic === 'push_mid') myHero.lane = 'mid';
    else if (params.tactic === 'push_bot') myHero.lane = 'bot';
    myHero.focusTargetSlot =
      typeof params.targetSlot === 'number' && params.targetSlot >= 0 && params.targetSlot < MAX_HERO_SLOTS
        ? params.targetSlot
        : null;
    affected.push(myHero.slot);
  }
  return { ok: true, affectedSlots: affected, tactic: params.tactic };
}

export function buyUpgrade(state: MobaState, seat: RoomSeatRef): { ok: true; upgrades: number; gold: number } | { ok: false; error: string } {
  const h = findHeroSlotBySeat(state, seat.seatId);
  if (!h) return { ok: false, error: 'not_in_slot' };
  return buyUpgradeForHero(h);
}

function buyUpgradeForHero(h: HeroSlotState): { ok: true; upgrades: number; gold: number } | { ok: false; error: string } {
  if (h.upgrades >= MAX_UPGRADES) return { ok: false, error: 'max_upgrades' };
  if (h.gold < UPGRADE_COST) return { ok: false, error: 'not_enough_gold' };
  h.gold -= UPGRADE_COST;
  h.upgrades += 1;
  const oldMax = h.maxHp;
  h.maxHp = getHeroMaxHp(h);
  h.hp = Math.min(h.maxHp, h.hp + (h.maxHp - oldMax));
  return { ok: true, upgrades: h.upgrades, gold: h.gold };
}

export function applyClientInput(state: MobaState, seatId: string, input: ClientInputPacket): void {
  const h = findHeroSlotBySeat(state, seatId);
  if (!h || h.controller !== 'human') return;
  h.moveDirX = input.moveDirX;
  h.moveDirY = input.moveDirY;
  if ((input.flags & INPUT_FLAG_STOP) !== 0) {
    h.moveTargetX = null;
    h.moveTargetY = null;
    h.moveDirX = 0;
    h.moveDirY = 0;
  } else if (Math.abs(input.moveDirX) > 0.05 || Math.abs(input.moveDirY) > 0.05) {
    h.moveTargetX = null;
    h.moveTargetY = null;
  } else if (input.moveTargetX !== null && input.moveTargetY !== null) {
    h.moveTargetX = clampCoord(input.moveTargetX);
    h.moveTargetY = clampCoord(input.moveTargetY);
  }
  h.aimX = clampCoord(input.aimX);
  h.aimY = clampCoord(input.aimY);
  h.inputFlags = (h.inputFlags & (INPUT_FLAG_SKILL_Q | INPUT_FLAG_SKILL_W | INPUT_FLAG_SKILL_E | INPUT_FLAG_SKILL_R)) | input.flags;
}

export function applyPolicyActionBytes(state: MobaState, bytes: Uint8Array): void {
  if (!bytes || bytes.byteLength === 0) return;
  const decoded = decodePolicyAction(bytes);
  if (!decoded) return;
  for (let i = 0; i < decoded.commands.length; i++) {
    applyPolicyCommand(state, decoded.commands[i]);
  }
}

export function applyPolicyCommand(state: MobaState, cmd: PolicySlotCommand): void {
  if (cmd.slot < 0 || cmd.slot >= MAX_HERO_SLOTS) return;
  const h = state.heroes[cmd.slot];
  if (h.controller !== 'bot' && h.controller !== 'agent') return;
  h.moveDirX = 0;
  h.moveDirY = 0;
  h.moveTargetX = clampCoord(cmd.moveX);
  h.moveTargetY = clampCoord(cmd.moveY);
  h.aimX = clampCoord(cmd.aimX);
  h.aimY = clampCoord(cmd.aimY);
  h.inputFlags = cmd.flags;
}

export function buildPolicyParams(state: MobaState): MobaPolicyParams {
  let aiMask = 0;
  const orders: MobaPolicyParams['orders'] = {};
  for (let i = 0; i < state.heroes.length; i++) {
    const h = state.heroes[i];
    if (h.controller === 'bot' || h.controller === 'agent') {
      aiMask |= 1 << i;
    }
    orders[String(i)] = {
      tactic: h.tactic,
      lane: h.lane,
      focusTargetSlot: h.focusTargetSlot,
    };
  }
  return {
    phase: state.phase,
    aiMask,
    orders,
  };
}

export function encodePolicyObservationFromState(state: MobaState): Uint8Array {
  let aiMask = 0;
  const structureHpPct = new Uint8Array(8);
  for (let i = 0; i < 8; i++) {
    const s = state.structures[i];
    structureHpPct[i] = s.maxHp > 0 ? Math.round((s.hp / s.maxHp) * 100) : 0;
  }

  const obsHeroes: PolicyObsHero[] = [];
  for (let i = 0; i < MAX_HERO_SLOTS; i++) {
    const h = state.heroes[i];
    if (h.controller === 'bot' || h.controller === 'agent') {
      aiMask |= 1 << i;
    }
    const enemyTeam: TeamId = h.team === 'blue' ? 'red' : 'blue';
    let nearestEnemyHeroSlot = 255;
    let nearestEnemyHeroDist = 999;
    for (let j = 0; j < MAX_HERO_SLOTS; j++) {
      const e = state.heroes[j];
      if (e.team !== enemyTeam || !e.alive || e.controller === 'empty') continue;
      const d = dist(h.x, h.y, e.x, e.y);
      if (d < nearestEnemyHeroDist) {
        nearestEnemyHeroDist = d;
        nearestEnemyHeroSlot = j;
      }
    }

    let underEnemyTurret = false;
    let hasAlliedMinionNearTurret = false;
    for (let sIdx = 0; sIdx < state.structures.length; sIdx++) {
      const st = state.structures[sIdx];
      if (st.team !== enemyTeam || st.hp <= 0) continue;
      if (dist2(h.x, h.y, st.x, st.y) <= (st.attackRange + 1.5) * (st.attackRange + 1.5)) {
        underEnemyTurret = true;
        for (let mIdx = 0; mIdx < state.minions.length; mIdx++) {
          const m = state.minions[mIdx];
          if (m.team === h.team && dist2(m.x, m.y, st.x, st.y) <= st.attackRange * st.attackRange) {
            hasAlliedMinionNearTurret = true;
            break;
          }
        }
        break;
      }
    }

    let hasNearestMinion = false;
    let nearestMinionDist = 26;
    let nearestMinionX = h.x;
    let nearestMinionY = h.y;
    let nearestMinionLowHp = false;
    for (let mIdx = 0; mIdx < state.minions.length; mIdx++) {
      const m = state.minions[mIdx];
      if (m.team !== enemyTeam) continue;
      const d = dist(h.x, h.y, m.x, m.y);
      if (d < nearestMinionDist) {
        nearestMinionDist = d;
        nearestMinionX = m.x;
        nearestMinionY = m.y;
        nearestMinionLowHp = m.hp <= 95;
        hasNearestMinion = true;
      }
    }

    let readyMask = 0;
    for (let k = 0; k < 4; k++) {
      if (h.cooldowns[k] <= 0.01) readyMask |= 1 << k;
    }

    obsHeroes.push({
      slot: i,
      x: h.x,
      y: h.y,
      hpPct: h.maxHp > 0 ? Math.round((h.hp / h.maxHp) * 100) : 0,
      alive: h.alive && h.controller !== 'empty',
      stunned: h.stunSec > 0,
      team: h.team,
      classIdx: HERO_CLASSES.indexOf(h.heroClass),
      readyMask,
      level: h.level,
      underEnemyTurret,
      hasAlliedMinionNearTurret,
      nearestEnemyHeroSlot,
      nearestEnemyHeroDist: Math.min(200, nearestEnemyHeroDist),
      nearestMinionX,
      nearestMinionY,
      nearestMinionLowHp,
      hasNearestMinion,
    });
  }

  return encodePolicyObservation({
    phaseIdx: state.phase === 'playing' ? 1 : state.phase === 'ended' ? 2 : 0,
    tick: state.tick,
    aiMask,
    structureHpPct,
    heroes: obsHeroes,
  });
}

function recordFeed(
  state: MobaState,
  kind: number,
  team: TeamId,
  actorSlot: number,
  targetSlot: number,
  actorName: string,
  targetName: string,
  streak = 1,
): void {
  state.feedSeq = (state.feedSeq + 1) & 0xffff;
  state.latestFeed = {
    seq: state.feedSeq,
    kind,
    actorSlot,
    targetSlot,
    teamIdx: team === 'red' ? 1 : 0,
    streak,
  };
  state.feedLog.push({
    seq: state.feedSeq,
    kind,
    timeSec: Math.round(state.matchTimeSec * 10) / 10,
    actorSlot,
    targetSlot,
    team,
    streak,
    actorName,
    targetName,
  });
  if (state.feedLog.length > 12) {
    state.feedLog.splice(0, state.feedLog.length - 12);
  }
}

function grantXp(h: HeroSlotState, amount: number): void {
  if (h.level >= 18) return;
  h.xp += amount;
  while (h.level < 18) {
    const needed = 180 + (h.level - 1) * 90;
    if (h.xp < needed) break;
    h.xp -= needed;
    h.level += 1;
    const oldMax = h.maxHp;
    h.maxHp = getHeroMaxHp(h);
    h.hp = Math.min(h.maxHp, h.hp + (h.maxHp - oldMax));
  }
}

function applyDamageToHero(
  state: MobaState,
  victim: HeroSlotState,
  rawDamage: number,
  attackerSlot: number | null,
  attackerTeam: TeamId,
  stunSec = 0,
): void {
  if (!victim.alive || victim.controller === 'empty' || rawDamage <= 0) return;
  let dmg = Math.max(1, Math.round(rawDamage));
  if (victim.shield > 0) {
    const absorbed = Math.min(victim.shield, dmg);
    victim.shield -= absorbed;
    dmg -= absorbed;
  }
  if (dmg > 0) {
    victim.hp = Math.max(0, victim.hp - dmg);
  }
  if (stunSec > 0) {
    victim.stunSec = Math.max(victim.stunSec, stunSec);
  }
  if (attackerSlot !== null && attackerSlot >= 0 && attackerSlot < MAX_HERO_SLOTS) {
    const attacker = state.heroes[attackerSlot];
    attacker.heroDamage += Math.round(rawDamage);
    attacker.lastDamagedEnemyHeroAtSec = state.matchTimeSec;
    victim.recentDamagers[attackerSlot] = state.matchTimeSec;
  }

  if (victim.hp <= 0) {
    victim.alive = false;
    victim.deaths += 1;
    victim.respawnSec = 5.5 + victim.level * 0.7;
    victim.shield = 0;
    victim.stunSec = 0;
    victim.moveTargetX = null;
    victim.moveTargetY = null;
    victim.inputFlags = 0;

    if (attackerTeam === 'blue') state.blueKills += 1;
    else state.redKills += 1;

    let killerSlot = attackerSlot;
    if (killerSlot === null) {
      let bestTime = -1;
      for (const [slotStr, t] of Object.entries(victim.recentDamagers)) {
        if (state.matchTimeSec - t <= 8 && t > bestTime) {
          bestTime = t;
          killerSlot = Number(slotStr);
        }
      }
    }

    let killerName = attackerTeam === 'blue' ? 'Blue Forces' : 'Red Forces';
    let streak = 1;
    if (killerSlot !== null && killerSlot >= 0 && killerSlot < MAX_HERO_SLOTS) {
      const killer = state.heroes[killerSlot];
      killer.kills += 1;
      killer.gold += 250;
      grantXp(killer, 180);
      if (state.matchTimeSec - killer.lastKillAtSec <= 10) {
        killer.multiKillCount = Math.min(5, killer.multiKillCount + 1);
      } else {
        killer.multiKillCount = 1;
      }
      killer.lastKillAtSec = state.matchTimeSec;
      streak = killer.multiKillCount;
      killerName = killer.displayName;
    }

    for (const [slotStr, t] of Object.entries(victim.recentDamagers)) {
      const sIdx = Number(slotStr);
      if (sIdx !== killerSlot && state.matchTimeSec - t <= 8) {
        const assister = state.heroes[sIdx];
        assister.assists += 1;
        assister.gold += 90;
        grantXp(assister, 80);
      }
    }
    victim.recentDamagers = {};

    recordFeed(
      state,
      FEED_KIND_KILL,
      attackerTeam,
      killerSlot ?? 255,
      victim.slot,
      killerName,
      victim.displayName,
      streak,
    );
  }
}

function applyDamageToMinion(
  state: MobaState,
  minion: MinionState,
  damage: number,
  attackerSlot: number | null,
): void {
  if (minion.hp <= 0 || damage <= 0) return;
  minion.hp -= Math.round(damage);
  if (minion.hp <= 0) {
    if (attackerSlot !== null && attackerSlot >= 0 && attackerSlot < MAX_HERO_SLOTS) {
      const killer = state.heroes[attackerSlot];
      killer.cs += 1;
      killer.gold += 35;
      grantXp(killer, 45);
    }
    const enemyTeam: TeamId = minion.team === 'blue' ? 'red' : 'blue';
    for (const h of state.heroes) {
      if (h.team === enemyTeam && h.alive && h.slot !== attackerSlot && dist2(h.x, h.y, minion.x, minion.y) <= 18 * 18) {
        grantXp(h, 25);
      }
    }
  }
}

function applyDamageToStructure(
  state: MobaState,
  st: StructureState,
  damage: number,
  attackerSlot: number | null,
  attackerTeam: TeamId,
): void {
  if (st.hp <= 0 || damage <= 0) return;
  if (st.kind === 'nexus' && isNexusShielded(state, st.team)) {
    return;
  }
  const applied = Math.min(st.hp, Math.round(damage));
  st.hp -= applied;
  if (attackerSlot !== null && attackerSlot >= 0 && attackerSlot < MAX_HERO_SLOTS) {
    state.heroes[attackerSlot].towerDamage += applied;
  }

  if (st.hp <= 0) {
    const actorName =
      attackerSlot !== null && attackerSlot >= 0 && attackerSlot < MAX_HERO_SLOTS
        ? state.heroes[attackerSlot].displayName
        : attackerTeam === 'blue'
          ? 'Blue Forces'
          : 'Red Forces';
    if (st.kind === 'turret') {
      for (const h of state.heroes) {
        if (h.team === attackerTeam && h.controller !== 'empty') {
          h.gold += h.slot === attackerSlot ? 200 : 100;
          grantXp(h, 120);
        }
      }
      recordFeed(state, FEED_KIND_TURRET, st.team, attackerSlot ?? 255, st.id, actorName, `${st.team}:${st.lane}`);
    } else if (st.kind === 'nexus') {
      state.phase = 'ended';
      state.winner = attackerTeam;
      state.mvpSlot = computeMvpSlot(state, attackerTeam);
      recordFeed(state, FEED_KIND_NEXUS, st.team, attackerSlot ?? 255, st.id, actorName, `${st.team}:nexus`);
    }
  }
}

export function computeMvpSlot(state: MobaState, winningTeam: TeamId): number {
  let bestSlot = winningTeam === 'blue' ? 0 : TEAM_SIZE;
  let bestScore = -Infinity;
  for (const h of state.heroes) {
    if (h.controller === 'empty') continue;
    const winBonus = h.team === winningTeam ? 12 : 0;
    const score =
      winBonus +
      h.kills * 5 +
      h.assists * 2.5 -
      h.deaths * 1.5 +
      h.cs * 0.35 +
      h.towerDamage / 300 +
      h.heroDamage / 500;
    if (score > bestScore) {
      bestScore = score;
      bestSlot = h.slot;
    }
  }
  return bestSlot;
}

function pushEffect(state: MobaState, effect: Omit<EffectEntity, 'id' | 'hitIds' | 'age'>): void {
  if (state.effects.length >= MAX_EFFECTS) {
    state.effects.shift();
  }
  state.effects.push({
    ...effect,
    id: state.nextEntityId++,
    hitIds: new Set<number>(),
    age: 0,
  });
}

function spawnMinionWave(state: MobaState): void {
  for (const team of ['blue', 'red'] as const) {
    const base = team === 'blue' ? { x: 16, y: 16 } : { x: 104, y: 104 };
    for (const lane of LANE_IDS) {
      for (const ranged of [false, true]) {
        if (state.minions.length >= MAX_MINIONS) return;
        const jitter = ranged ? (team === 'blue' ? -1.4 : 1.4) : 0;
        const laneOff = lane === 'top' ? { x: -1, y: 1.5 } : lane === 'bot' ? { x: 1.5, y: -1 } : { x: 0.5, y: 0.5 };
        state.minions.push({
          id: state.nextEntityId++,
          team,
          lane,
          ranged,
          x: clampCoord(base.x + laneOff.x + jitter),
          y: clampCoord(base.y + laneOff.y + jitter),
          hp: ranged ? 190 : 270,
          maxHp: ranged ? 190 : 270,
          attackDamage: ranged ? 24 : 18,
          attackRange: ranged ? 8.5 : 3.2,
          attackCd: 0,
          moveSpeed: 7.4,
          waypointIdx: team === 'blue' ? 1 : LANE_WAYPOINTS[lane].length - 2,
        });
      }
    }
  }
}

function castSkill(state: MobaState, h: HeroSlotState, skillSlot: 0 | 1 | 2 | 3): void {
  if (!h.alive || h.stunSec > 0) return;
  if (h.cooldowns[skillSlot] > 0) return;
  const spec = HERO_SPECS[h.heroClass];
  const skill = spec.skills[skillSlot];
  h.cooldowns[skillSlot] = skill.cooldown;

  const dx = h.aimX - h.x;
  const dy = h.aimY - h.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = dx / len;
  const ny = dy / len;
  h.facing = Math.atan2(ny, nx);
  const dmg = getHeroSkillDamage(h, skill);

  if (skill.shield) {
    h.shield = Math.max(h.shield, Math.round(skill.shield * (1 + h.upgrades * 0.14)));
    h.shieldDecaySec = 3.5;
  }

  if (skill.kind === 'projectile') {
    pushEffect(state, {
      team: h.team,
      ownerSlot: h.slot,
      kind: EFFECT_KIND_PROJECTILE,
      skillSlot,
      x: h.x + nx * 1.4,
      y: h.y + ny * 1.4,
      vx: nx * skill.speed,
      vy: ny * skill.speed,
      radius: skill.radius,
      damage: dmg,
      stunSec: skill.stunSec ?? 0,
      pierce: Boolean(skill.pierce),
      duration: Math.max(0.25, skill.range / Math.max(1, skill.speed)),
    });
  } else if (skill.kind === 'volley') {
    const baseAngle = Math.atan2(ny, nx);
    for (const spread of [-0.22, 0, 0.22]) {
      const a = baseAngle + spread;
      pushEffect(state, {
        team: h.team,
        ownerSlot: h.slot,
        kind: EFFECT_KIND_PROJECTILE,
        skillSlot,
        x: h.x + Math.cos(a) * 1.3,
        y: h.y + Math.sin(a) * 1.3,
        vx: Math.cos(a) * skill.speed,
        vy: Math.sin(a) * skill.speed,
        radius: skill.radius,
        damage: dmg,
        stunSec: 0,
        pierce: false,
        duration: skill.range / Math.max(1, skill.speed),
      });
    }
  } else if (skill.kind === 'aoe' || skill.kind === 'self_buff') {
    const castDist = skill.kind === 'self_buff' ? 0 : Math.min(skill.range, len);
    const tx = clampCoord(h.x + nx * castDist);
    const ty = clampCoord(h.y + ny * castDist);
    applyAoeBurst(state, h, tx, ty, skill.radius, dmg, skill.stunSec ?? 0);
    pushEffect(state, {
      team: h.team,
      ownerSlot: h.slot,
      kind: EFFECT_KIND_AOE,
      skillSlot,
      x: tx,
      y: ty,
      vx: skill.radius,
      vy: 0,
      radius: skill.radius,
      damage: 0,
      stunSec: 0,
      pierce: true,
      duration: 0.45,
    });
  } else if (skill.kind === 'dash' || skill.kind === 'blink_strike') {
    const dashDist = Math.min(skill.range, Math.max(3.5, len));
    const destX = clampCoord(h.x + nx * dashDist);
    const destY = clampCoord(h.y + ny * dashDist);
    h.x = destX;
    h.y = destY;
    h.moveTargetX = null;
    h.moveTargetY = null;
    applyAoeBurst(state, h, destX, destY, skill.radius, dmg, skill.stunSec ?? 0);
    pushEffect(state, {
      team: h.team,
      ownerSlot: h.slot,
      kind: EFFECT_KIND_DASH,
      skillSlot,
      x: destX,
      y: destY,
      vx: skill.radius,
      vy: 0,
      radius: skill.radius,
      damage: 0,
      stunSec: 0,
      pierce: true,
      duration: 0.35,
    });
  }
}

function applyAoeBurst(
  state: MobaState,
  caster: HeroSlotState,
  cx: number,
  cy: number,
  radius: number,
  damage: number,
  stunSec: number,
): void {
  const enemyTeam: TeamId = caster.team === 'blue' ? 'red' : 'blue';
  for (const e of state.heroes) {
    if (e.team !== enemyTeam || !e.alive || e.controller === 'empty') continue;
    const hitR = radius + HERO_SPECS[e.heroClass].radius;
    if (dist2(cx, cy, e.x, e.y) <= hitR * hitR) {
      applyDamageToHero(state, e, damage, caster.slot, caster.team, stunSec);
    }
  }
  for (const m of state.minions) {
    if (m.team !== enemyTeam || m.hp <= 0) continue;
    if (dist2(cx, cy, m.x, m.y) <= (radius + 1.0) * (radius + 1.0)) {
      applyDamageToMinion(state, m, damage, caster.slot);
    }
  }
  for (const st of state.structures) {
    if (st.team !== enemyTeam || st.hp <= 0) continue;
    if (dist2(cx, cy, st.x, st.y) <= (radius + st.radius) * (radius + st.radius)) {
      applyDamageToStructure(state, st, Math.round(damage * 0.55), caster.slot, caster.team);
    }
  }
}

function performHeroAutoAttack(state: MobaState, h: HeroSlotState): void {
  const spec = HERO_SPECS[h.heroClass];
  const enemyTeam: TeamId = h.team === 'blue' ? 'red' : 'blue';
  const range = spec.attackRange;
  const dmg = getHeroAttackDamage(h);

  let bestStruct: StructureState | null = null;
  // Honor explicit player aim directly on an attackable enemy turret/Nexus
  for (const st of state.structures) {
    if (st.team !== enemyTeam || st.hp <= 0) continue;
    if (st.kind === 'nexus' && isNexusShielded(state, st.team)) continue;
    if (dist(h.x, h.y, st.x, st.y) <= range + st.radius && dist(h.aimX, h.aimY, st.x, st.y) <= st.radius + 3.0) {
      bestStruct = st;
      break;
    }
  }

  let bestHero: HeroSlotState | null = null;
  let bestHeroScore = Infinity;
  if (!bestStruct) {
    for (const e of state.heroes) {
      if (e.team !== enemyTeam || !e.alive || e.controller === 'empty') continue;
      const d = dist(h.x, h.y, e.x, e.y);
      if (d <= range + HERO_SPECS[e.heroClass].radius) {
        const aimBias = dist(h.aimX, h.aimY, e.x, e.y) * 0.35;
        const score = d + aimBias;
        if (score < bestHeroScore) {
          bestHeroScore = score;
          bestHero = e;
        }
      }
    }
  }

  let bestMinion: MinionState | null = null;
  let bestMinionDist = Infinity;
  if (!bestStruct && !bestHero) {
    for (const m of state.minions) {
      if (m.team !== enemyTeam || m.hp <= 0) continue;
      const d = dist(h.x, h.y, m.x, m.y);
      if (d <= range + 1.0 && d < bestMinionDist) {
        bestMinionDist = d;
        bestMinion = m;
      }
    }
  }

  if (!bestStruct && !bestHero && !bestMinion) {
    for (const st of state.structures) {
      if (st.team !== enemyTeam || st.hp <= 0) continue;
      if (st.kind === 'nexus' && isNexusShielded(state, st.team)) continue;
      const d = dist(h.x, h.y, st.x, st.y);
      if (d <= range + st.radius) {
        bestStruct = st;
        break;
      }
    }
  }

  if (!bestHero && !bestMinion && !bestStruct) return;
  h.attackCd = spec.attackCooldown;

  const tx = bestHero ? bestHero.x : bestMinion ? bestMinion.x : bestStruct!.x;
  const ty = bestHero ? bestHero.y : bestMinion ? bestMinion.y : bestStruct!.y;
  h.facing = Math.atan2(ty - h.y, tx - h.x);

  if (spec.projectileSpeed <= 0) {
    if (bestHero) applyDamageToHero(state, bestHero, dmg, h.slot, h.team);
    else if (bestMinion) applyDamageToMinion(state, bestMinion, dmg, h.slot);
    else if (bestStruct) applyDamageToStructure(state, bestStruct, dmg, h.slot, h.team);
    pushEffect(state, {
      team: h.team,
      ownerSlot: h.slot,
      kind: EFFECT_KIND_AUTO,
      skillSlot: 0,
      x: tx,
      y: ty,
      vx: 2.2,
      vy: 0,
      radius: 2.0,
      damage: 0,
      stunSec: 0,
      pierce: true,
      duration: 0.16,
    });
  } else {
    const dx = tx - h.x;
    const dy = ty - h.y;
    const d = Math.hypot(dx, dy) || 1;
    pushEffect(state, {
      team: h.team,
      ownerSlot: h.slot,
      kind: EFFECT_KIND_AUTO,
      skillSlot: 0,
      x: h.x + (dx / d) * 1.1,
      y: h.y + (dy / d) * 1.1,
      vx: (dx / d) * spec.projectileSpeed,
      vy: (dy / d) * spec.projectileSpeed,
      radius: 1.0,
      damage: dmg,
      stunSec: 0,
      pierce: false,
      duration: Math.max(0.15, (d + 2) / spec.projectileSpeed),
      targetHeroSlot: bestHero?.slot,
      targetMinionId: bestMinion?.id,
      targetStructureId: bestStruct?.id,
    });
  }
}

export function stepSimulation(state: MobaState, dt = FIXED_DT): void {
  if (state.phase !== 'playing') return;
  const clampedDt = Math.max(0.001, Math.min(0.05, dt));
  state.tick += 1;
  state.matchTimeSec += clampedDt;

  if (state.matchTimeSec >= state.nextWaveAtSec) {
    spawnMinionWave(state);
    state.nextWaveAtSec = state.matchTimeSec + WAVE_INTERVAL_SEC;
  }

  for (let i = 0; i < state.heroes.length; i++) {
    const h = state.heroes[i];
    if (h.controller === 'empty') continue;

    h.goldRemainder += 3 * clampedDt;
    if (h.goldRemainder >= 1) {
      const whole = Math.floor(h.goldRemainder);
      h.gold += whole;
      h.goldRemainder -= whole;
    }

    if ((h.controller === 'bot' || h.controller === 'agent') && h.alive && h.gold >= UPGRADE_COST && h.upgrades < MAX_UPGRADES) {
      buyUpgradeForHero(h);
    }

    if (!h.alive) {
      h.respawnSec -= clampedDt;
      if (h.respawnSec <= 0) {
        const spawn = getSlotSpawn(h.team, h.slot % TEAM_SIZE);
        h.x = spawn.x;
        h.y = spawn.y;
        h.hp = h.maxHp;
        h.shield = 0;
        h.alive = true;
        h.respawnSec = 0;
      }
      continue;
    }

    if (h.stunSec > 0) h.stunSec = Math.max(0, h.stunSec - clampedDt);
    if (h.attackCd > 0) h.attackCd = Math.max(0, h.attackCd - clampedDt);
    if (h.shieldDecaySec > 0) {
      h.shieldDecaySec -= clampedDt;
      if (h.shieldDecaySec <= 0) h.shield = 0;
    }
    for (let k = 0; k < 4; k++) {
      if (h.cooldowns[k] > 0) h.cooldowns[k] = Math.max(0, h.cooldowns[k] - clampedDt);
    }

    const spawn = TEAM_SPAWN[h.team];
    if (dist2(h.x, h.y, spawn.x, spawn.y) <= 12 * 12 && h.hp < h.maxHp) {
      h.hp = Math.min(h.maxHp, h.hp + Math.round(130 * clampedDt));
    }

    if (h.stunSec <= 0) {
      const spec = HERO_SPECS[h.heroClass];
      let vx = 0;
      let vy = 0;
      if (Math.abs(h.moveDirX) > 0.05 || Math.abs(h.moveDirY) > 0.05) {
        const len = Math.hypot(h.moveDirX, h.moveDirY) || 1;
        vx = (h.moveDirX / len) * spec.moveSpeed;
        vy = (h.moveDirY / len) * spec.moveSpeed;
      } else if (h.moveTargetX !== null && h.moveTargetY !== null) {
        const dx = h.moveTargetX - h.x;
        const dy = h.moveTargetY - h.y;
        const d = Math.hypot(dx, dy);
        if (d > 0.55) {
          const step = Math.min(d, spec.moveSpeed * clampedDt);
          vx = (dx / d) * (step / clampedDt);
          vy = (dy / d) * (step / clampedDt);
        } else {
          h.moveTargetX = null;
          h.moveTargetY = null;
        }
      }

      if (vx !== 0 || vy !== 0) {
        h.x = clampCoord(h.x + vx * clampedDt);
        h.y = clampCoord(h.y + vy * clampedDt);
        h.facing = Math.atan2(vy, vx);
      }

      if ((h.inputFlags & INPUT_FLAG_SKILL_Q) !== 0) castSkill(state, h, 0);
      if ((h.inputFlags & INPUT_FLAG_SKILL_W) !== 0) castSkill(state, h, 1);
      if ((h.inputFlags & INPUT_FLAG_SKILL_E) !== 0) castSkill(state, h, 2);
      if ((h.inputFlags & INPUT_FLAG_SKILL_R) !== 0) castSkill(state, h, 3);
      h.inputFlags &= ~(INPUT_FLAG_SKILL_Q | INPUT_FLAG_SKILL_W | INPUT_FLAG_SKILL_E | INPUT_FLAG_SKILL_R);

      const wantsAttack = (h.inputFlags & INPUT_FLAG_ATTACK) !== 0 || (vx === 0 && vy === 0);
      if (wantsAttack && h.attackCd <= 0) {
        performHeroAutoAttack(state, h);
      }
    }
  }

  for (let i = 0; i < state.heroes.length; i++) {
    const a = state.heroes[i];
    if (!a.alive || a.controller === 'empty') continue;
    for (let j = i + 1; j < state.heroes.length; j++) {
      const b = state.heroes[j];
      if (!b.alive || b.controller === 'empty') continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const minDist = 2.4;
      if (d > 0.001 && d < minDist) {
        const push = (minDist - d) * 0.45;
        const nx = dx / d;
        const ny = dy / d;
        a.x = clampCoord(a.x - nx * push);
        a.y = clampCoord(a.y - ny * push);
        b.x = clampCoord(b.x + nx * push);
        b.y = clampCoord(b.y + ny * push);
      }
    }
  }

  for (let i = 0; i < state.minions.length; i++) {
    const m = state.minions[i];
    if (m.hp <= 0) continue;
    if (m.attackCd > 0) m.attackCd = Math.max(0, m.attackCd - clampedDt);
    const enemyTeam: TeamId = m.team === 'blue' ? 'red' : 'blue';

    let targetX: number | null = null;
    let targetY: number | null = null;
    let targetDist = 11.0;
    let targetMinion: MinionState | null = null;
    let targetHero: HeroSlotState | null = null;
    let targetStruct: StructureState | null = null;

    for (let j = 0; j < state.minions.length; j++) {
      const em = state.minions[j];
      if (em.team !== enemyTeam || em.hp <= 0) continue;
      const d = dist(m.x, m.y, em.x, em.y);
      if (d < targetDist) {
        targetDist = d;
        targetMinion = em;
        targetX = em.x;
        targetY = em.y;
      }
    }

    if (!targetMinion) {
      for (let j = 0; j < state.heroes.length; j++) {
        const eh = state.heroes[j];
        if (eh.team !== enemyTeam || !eh.alive || eh.controller === 'empty') continue;
        const d = dist(m.x, m.y, eh.x, eh.y);
        if (d < targetDist) {
          targetDist = d;
          targetHero = eh;
          targetX = eh.x;
          targetY = eh.y;
        }
      }
    }

    if (!targetMinion && !targetHero) {
      for (let j = 0; j < state.structures.length; j++) {
        const st = state.structures[j];
        if (st.team !== enemyTeam || st.hp <= 0) continue;
        if (st.kind === 'nexus' && isNexusShielded(state, st.team)) continue;
        const d = dist(m.x, m.y, st.x, st.y) - st.radius;
        if (d < targetDist) {
          targetDist = d;
          targetStruct = st;
          targetX = st.x;
          targetY = st.y;
        }
      }
    }

    if (targetX !== null && targetY !== null) {
      if (targetDist <= m.attackRange) {
        if (m.attackCd <= 0) {
          m.attackCd = 1.15;
          if (targetMinion) applyDamageToMinion(state, targetMinion, m.attackDamage, null);
          else if (targetHero) applyDamageToHero(state, targetHero, m.attackDamage, null, m.team);
          else if (targetStruct) applyDamageToStructure(state, targetStruct, m.attackDamage, null, m.team);
        }
      } else {
        const dx = targetX - m.x;
        const dy = targetY - m.y;
        const d = Math.hypot(dx, dy) || 1;
        m.x = clampCoord(m.x + (dx / d) * m.moveSpeed * clampedDt);
        m.y = clampCoord(m.y + (dy / d) * m.moveSpeed * clampedDt);
      }
    } else {
      const wps = LANE_WAYPOINTS[m.lane];
      const wp = wps[Math.max(0, Math.min(wps.length - 1, m.waypointIdx))];
      const dx = wp.x - m.x;
      const dy = wp.y - m.y;
      const d = Math.hypot(dx, dy);
      if (d < 3.0) {
        if (m.team === 'blue' && m.waypointIdx < wps.length - 1) m.waypointIdx += 1;
        else if (m.team === 'red' && m.waypointIdx > 0) m.waypointIdx -= 1;
      } else {
        m.x = clampCoord(m.x + (dx / d) * m.moveSpeed * clampedDt);
        m.y = clampCoord(m.y + (dy / d) * m.moveSpeed * clampedDt);
      }
    }
  }
  state.minions = state.minions.filter((m) => m.hp > 0);

  for (let i = 0; i < state.structures.length; i++) {
    const st = state.structures[i];
    if (st.hp <= 0) continue;
    if (st.attackCd > 0) {
      st.attackCd = Math.max(0, st.attackCd - clampedDt);
      continue;
    }
    const enemyTeam: TeamId = st.team === 'blue' ? 'red' : 'blue';
    const r2 = st.attackRange * st.attackRange;

    let diveHero: HeroSlotState | null = null;
    let diveDist = Infinity;
    for (const eh of state.heroes) {
      if (eh.team !== enemyTeam || !eh.alive || eh.controller === 'empty') continue;
      const d2 = dist2(st.x, st.y, eh.x, eh.y);
      if (d2 <= r2 && state.matchTimeSec - eh.lastDamagedEnemyHeroAtSec <= 2.5) {
        if (d2 < diveDist) {
          diveDist = d2;
          diveHero = eh;
        }
      }
    }

    let targetMinion: MinionState | null = null;
    let minionDist = Infinity;
    if (!diveHero) {
      for (const em of state.minions) {
        if (em.team !== enemyTeam || em.hp <= 0) continue;
        const d2 = dist2(st.x, st.y, em.x, em.y);
        if (d2 <= r2 && d2 < minionDist) {
          minionDist = d2;
          targetMinion = em;
        }
      }
    }

    let targetHero: HeroSlotState | null = diveHero;
    if (!targetHero && !targetMinion) {
      let heroDist = Infinity;
      for (const eh of state.heroes) {
        if (eh.team !== enemyTeam || !eh.alive || eh.controller === 'empty') continue;
        const d2 = dist2(st.x, st.y, eh.x, eh.y);
        if (d2 <= r2 && d2 < heroDist) {
          heroDist = d2;
          targetHero = eh;
        }
      }
    }

    if (targetHero || targetMinion) {
      st.attackCd = st.attackCooldown;
      const tx = targetHero ? targetHero.x : targetMinion!.x;
      const ty = targetHero ? targetHero.y : targetMinion!.y;
      const dx = tx - st.x;
      const dy = ty - st.y;
      const d = Math.hypot(dx, dy) || 1;
      const speed = 38;
      pushEffect(state, {
        team: st.team,
        ownerSlot: 250,
        kind: EFFECT_KIND_TURRET_SHOT,
        skillSlot: 0,
        x: st.x,
        y: st.y,
        vx: (dx / d) * speed,
        vy: (dy / d) * speed,
        radius: 1.2,
        damage: st.attackDamage,
        stunSec: 0,
        pierce: false,
        duration: Math.max(0.18, (d + 1.5) / speed),
        targetHeroSlot: targetHero?.slot,
        targetMinionId: targetMinion?.id,
      });
    }
  }

  const survivingEffects: EffectEntity[] = [];
  for (let i = 0; i < state.effects.length; i++) {
    const e = state.effects[i];
    e.age += clampedDt;
    if (e.age >= e.duration) {
      if (e.damage > 0 && (e.kind === EFFECT_KIND_AUTO || e.kind === EFFECT_KIND_TURRET_SHOT)) {
        const attackerSlot = e.ownerSlot < MAX_HERO_SLOTS ? e.ownerSlot : null;
        if (e.targetHeroSlot !== undefined) {
          applyDamageToHero(state, state.heroes[e.targetHeroSlot], e.damage, attackerSlot, e.team);
        } else if (e.targetMinionId !== undefined) {
          const tm = state.minions.find((m) => m.id === e.targetMinionId);
          if (tm) applyDamageToMinion(state, tm, e.damage, attackerSlot);
        } else if (e.targetStructureId !== undefined) {
          const ts = state.structures[e.targetStructureId];
          if (ts) applyDamageToStructure(state, ts, e.damage, attackerSlot, e.team);
        }
      }
      continue;
    }

    if (e.kind === EFFECT_KIND_PROJECTILE || e.kind === EFFECT_KIND_AUTO || e.kind === EFFECT_KIND_TURRET_SHOT) {
      if (e.damage > 0 && (e.kind === EFFECT_KIND_AUTO || e.kind === EFFECT_KIND_TURRET_SHOT)) {
        let tx: number | null = null;
        let ty: number | null = null;
        if (e.targetHeroSlot !== undefined && state.heroes[e.targetHeroSlot]?.alive) {
          tx = state.heroes[e.targetHeroSlot].x;
          ty = state.heroes[e.targetHeroSlot].y;
        } else if (e.targetMinionId !== undefined) {
          const tm = state.minions.find((m) => m.id === e.targetMinionId);
          if (tm) {
            tx = tm.x;
            ty = tm.y;
          }
        } else if (e.targetStructureId !== undefined && state.structures[e.targetStructureId]?.hp > 0) {
          tx = state.structures[e.targetStructureId].x;
          ty = state.structures[e.targetStructureId].y;
        }
        if (tx !== null && ty !== null) {
          const dx = tx - e.x;
          const dy = ty - e.y;
          const d = Math.hypot(dx, dy);
          const spd = Math.hypot(e.vx, e.vy) || 36;
          if (d <= spd * clampedDt + 1.2) {
            const attackerSlot = e.ownerSlot < MAX_HERO_SLOTS ? e.ownerSlot : null;
            if (e.targetHeroSlot !== undefined) {
              applyDamageToHero(state, state.heroes[e.targetHeroSlot], e.damage, attackerSlot, e.team);
            } else if (e.targetMinionId !== undefined) {
              const tm = state.minions.find((m) => m.id === e.targetMinionId);
              if (tm) applyDamageToMinion(state, tm, e.damage, attackerSlot);
            } else if (e.targetStructureId !== undefined) {
              const ts = state.structures[e.targetStructureId];
              if (ts) applyDamageToStructure(state, ts, e.damage, attackerSlot, e.team);
            }
            continue;
          }
          e.x += (dx / d) * spd * clampedDt;
          e.y += (dy / d) * spd * clampedDt;
          survivingEffects.push(e);
          continue;
        }
      }

      e.x += e.vx * clampedDt;
      e.y += e.vy * clampedDt;

      if (e.kind === EFFECT_KIND_PROJECTILE && e.damage > 0) {
        const enemyTeam: TeamId = e.team === 'blue' ? 'red' : 'blue';
        const attackerSlot = e.ownerSlot < MAX_HERO_SLOTS ? e.ownerSlot : null;
        let consumed = false;

        for (const eh of state.heroes) {
          if (eh.team !== enemyTeam || !eh.alive || eh.controller === 'empty') continue;
          const key = 1000 + eh.slot;
          if (e.hitIds.has(key)) continue;
          const r = e.radius + HERO_SPECS[eh.heroClass].radius;
          if (dist2(e.x, e.y, eh.x, eh.y) <= r * r) {
            e.hitIds.add(key);
            applyDamageToHero(state, eh, e.damage, attackerSlot, e.team, e.stunSec);
            if (!e.pierce) {
              consumed = true;
              break;
            }
          }
        }

        if (!consumed) {
          for (const em of state.minions) {
            if (em.team !== enemyTeam || em.hp <= 0) continue;
            const key = 2000 + em.id;
            if (e.hitIds.has(key)) continue;
            const r = e.radius + 1.0;
            if (dist2(e.x, e.y, em.x, em.y) <= r * r) {
              e.hitIds.add(key);
              applyDamageToMinion(state, em, e.damage, attackerSlot);
              if (!e.pierce) {
                consumed = true;
                break;
              }
            }
          }
        }

        if (consumed) continue;
      }
    }

    survivingEffects.push(e);
  }
  state.effects = survivingEffects;
  state.minions = state.minions.filter((m) => m.hp > 0);
}

export function buildWorldSnapshot(state: MobaState): WorldSnapshotPacket {
  return {
    matchId: state.matchId & 0xff,
    phase: state.phase,
    winner: state.winner,
    blueNexusShielded: isNexusShielded(state, 'blue'),
    redNexusShielded: isNexusShielded(state, 'red'),
    tick: state.tick,
    matchTimeSec: state.matchTimeSec,
    blueKills: state.blueKills,
    redKills: state.redKills,
    feed: state.latestFeed,
    structures: state.structures.map((s) => ({ id: s.id, hp: s.hp, maxHp: s.maxHp })),
    heroes: state.heroes.map((h) => ({
      slot: h.slot,
      x: h.x,
      y: h.y,
      facing: h.facing,
      hp: h.hp,
      maxHp: h.maxHp,
      shield: h.shield,
      level: h.level,
      kills: h.kills,
      deaths: h.deaths,
      assists: h.assists,
      cs: h.cs,
      gold: h.gold,
      alive: h.alive && h.controller !== 'empty',
      inBrush: h.alive && isInBrush(h.x, h.y),
      stunned: h.stunSec > 0,
      team: h.team,
      classIdx: HERO_CLASSES.indexOf(h.heroClass),
      tacticIdx: TACTIC_IDS.indexOf(h.tactic),
      upgrades: h.upgrades,
      respawnSec: h.respawnSec,
      cooldowns: [h.cooldowns[0], h.cooldowns[1], h.cooldowns[2], h.cooldowns[3]],
    })),
    minions: state.minions.map((m) => ({
      id: m.id,
      x: m.x,
      y: m.y,
      hpPct: m.maxHp > 0 ? Math.round((m.hp / m.maxHp) * 100) : 0,
      team: m.team,
      ranged: m.ranged,
      laneIdx: LANE_IDS.indexOf(m.lane),
    })),
    effects: state.effects.map((e) => ({
      id: e.id,
      x: e.x,
      y: e.y,
      dx: e.kind === EFFECT_KIND_AOE || e.kind === EFFECT_KIND_DASH ? e.radius : e.vx,
      dy: e.vy,
      team: e.team,
      kind: e.kind,
      skillSlot: e.skillSlot,
      progress: Math.min(1, e.age / Math.max(0.05, e.duration)),
    })),
  };
}

export function encodeWorldSnapshotFromState(state: MobaState): Uint8Array {
  return encodeWorldSnapshot(buildWorldSnapshot(state));
}

export function projectForSeat(state: MobaState, seat: RoomSeatRef): MobaProjection {
  const myHero = findHeroSlotBySeat(state, seat.seatId);
  const legalActions: SeatLegalAction[] = [
    {
      action: 'join_team',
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
    },
    {
      action: 'toggle_ai_fill',
      description: 'Enable or disable automatic 60Hz AI bot fill for open 5v5 slots',
      schema: {
        type: 'object',
        required: ['enabled'],
        properties: { enabled: { type: 'boolean' } },
      },
    },
    {
      action: 'set_tactic',
      description: 'Set macro tactic for your hero or your entire AI team (drives 60Hz micro AI)',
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
    },
  ];

  if (myHero) {
    legalActions.push({
      action: 'leave_slot',
      description: 'Step out of your hero slot into spectator mode',
      schema: { type: 'object', properties: {} },
    });
  }

  if (state.phase === 'lobby') {
    legalActions.push(
      {
        action: 'start_match',
        description: 'Start the 5v5 match immediately',
        schema: { type: 'object', properties: {} },
      },
      {
        action: 'quick_play',
        description: 'Auto-join a team if needed, enable AI 5v5 fill, and start immediately',
        schema: {
          type: 'object',
          properties: {
            team: { type: 'string', enum: ['blue', 'red'] },
            heroClass: { type: 'string', enum: [...HERO_CLASSES] },
          },
        },
      },
    );
  } else if (state.phase === 'playing') {
    if (myHero && myHero.gold >= UPGRADE_COST && myHero.upgrades < MAX_UPGRADES) {
      legalActions.push({
        action: 'buy_upgrade',
        description: 'Spend 300 gold to upgrade Power Core (+16% DMG, +130 Max HP)',
        schema: { type: 'object', properties: {} },
      });
    }
    legalActions.push({
      action: 'reset_match',
      description: 'Return arena to lobby',
      schema: { type: 'object', properties: {} },
    });
  } else if (state.phase === 'ended') {
    legalActions.push(
      {
        action: 'start_match',
        description: 'Rematch immediately with current teams',
        schema: { type: 'object', properties: {} },
      },
      {
        action: 'reset_match',
        description: 'Return to lobby for hero/team pick',
        schema: { type: 'object', properties: {} },
      },
    );
  }

  let blueMinions = 0;
  let redMinions = 0;
  for (const m of state.minions) {
    if (m.team === 'blue') blueMinions++;
    else redMinions++;
  }

  const view: MobaSeatView = {
    matchId: state.matchId,
    phase: state.phase,
    winner: state.winner,
    mvpSlot: state.mvpSlot,
    aiFill: state.aiFill,
    tick: state.tick,
    matchTimeSec: Math.round(state.matchTimeSec * 10) / 10,
    blueKills: state.blueKills,
    redKills: state.redKills,
    blueNexusShielded: isNexusShielded(state, 'blue'),
    redNexusShielded: isNexusShielded(state, 'red'),
    mySlot: myHero ? myHero.slot : null,
    myTeam: myHero ? myHero.team : null,
    heroes: state.heroes.map((h) => ({
      slot: h.slot,
      team: h.team,
      controller: h.controller,
      seatId: h.seatId,
      displayName: h.displayName,
      heroClass: h.heroClass,
      lane: h.lane,
      tactic: h.tactic,
      focusTargetSlot: h.focusTargetSlot,
      x: Math.round(h.x * 10) / 10,
      y: Math.round(h.y * 10) / 10,
      hp: h.hp,
      maxHp: h.maxHp,
      shield: h.shield,
      level: h.level,
      gold: h.gold,
      upgrades: h.upgrades,
      kills: h.kills,
      deaths: h.deaths,
      assists: h.assists,
      cs: h.cs,
      heroDamage: h.heroDamage,
      towerDamage: h.towerDamage,
      alive: h.alive,
      respawnSec: Math.round(h.respawnSec * 10) / 10,
      cooldowns: [
        Math.round(h.cooldowns[0] * 10) / 10,
        Math.round(h.cooldowns[1] * 10) / 10,
        Math.round(h.cooldowns[2] * 10) / 10,
        Math.round(h.cooldowns[3] * 10) / 10,
      ],
    })),
    structures: state.structures.map((s) => ({
      id: s.id,
      team: s.team,
      kind: s.kind,
      lane: s.lane,
      x: s.x,
      y: s.y,
      hp: s.hp,
      maxHp: s.maxHp,
    })),
    minionCount: { blue: blueMinions, red: redMinions },
    feedLog: state.feedLog.slice(),
  };

  return {
    view,
    legalActions,
    turn: getTurnToken(state),
  };
}
