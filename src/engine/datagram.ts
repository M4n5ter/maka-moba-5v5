/*
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.
 */

export const DATAGRAM_CLIENT_INPUT = 0x01;
export const DATAGRAM_WORLD_SNAPSHOT = 0x02;
export const DATAGRAM_POLICY_OBS = 0x03;
export const DATAGRAM_POLICY_ACT = 0x04;

export const INPUT_FLAG_ATTACK = 1 << 0;
export const INPUT_FLAG_SKILL_Q = 1 << 1;
export const INPUT_FLAG_SKILL_W = 1 << 2;
export const INPUT_FLAG_SKILL_E = 1 << 3;
export const INPUT_FLAG_SKILL_R = 1 << 4;
export const INPUT_FLAG_STOP = 1 << 5;
export const INPUT_FLAG_SYNC = 1 << 6;

export const FEED_KIND_NONE = 0;
export const FEED_KIND_KILL = 1;
export const FEED_KIND_TURRET = 2;
export const FEED_KIND_NEXUS = 3;

export const EFFECT_KIND_AUTO = 0;
export const EFFECT_KIND_PROJECTILE = 1;
export const EFFECT_KIND_AOE = 2;
export const EFFECT_KIND_DASH = 3;
export const EFFECT_KIND_TURRET_SHOT = 4;

export interface ClientInputPacket {
  seq: number;
  moveDirX: number; // -1..1
  moveDirY: number; // -1..1
  moveTargetX: number | null; // 0..120 or null
  moveTargetY: number | null;
  aimX: number; // 0..120
  aimY: number; // 0..120
  flags: number;
}

export interface SnapshotHeroFrame {
  slot: number;
  x: number;
  y: number;
  facing: number;
  hp: number;
  maxHp: number;
  shield: number;
  level: number;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  gold: number;
  alive: boolean;
  inBrush: boolean;
  stunned: boolean;
  team: 'blue' | 'red';
  classIdx: number;
  tacticIdx: number;
  upgrades: number;
  respawnSec: number;
  cooldowns: [number, number, number, number];
}

export interface SnapshotStructureFrame {
  id: number;
  hp: number;
  maxHp: number;
}

export interface SnapshotMinionFrame {
  id: number;
  x: number;
  y: number;
  hpPct: number; // 0..100
  team: 'blue' | 'red';
  ranged: boolean;
  laneIdx: number;
}

export interface SnapshotEffectFrame {
  id: number;
  x: number;
  y: number;
  dx: number; // velocity x or radius
  dy: number; // velocity y
  team: 'blue' | 'red';
  kind: number;
  skillSlot: number;
  progress: number; // 0..1
}

export interface SnapshotFeedHeader {
  seq: number;
  kind: number;
  actorSlot: number;
  targetSlot: number;
  teamIdx: number; // 0=blue, 1=red
  streak: number;
}

export interface WorldSnapshotPacket {
  matchId?: number;
  phase: 'lobby' | 'playing' | 'ended';
  winner: 'blue' | 'red' | null;
  blueNexusShielded: boolean;
  redNexusShielded: boolean;
  tick: number;
  matchTimeSec: number;
  blueKills: number;
  redKills: number;
  feed: SnapshotFeedHeader;
  structures: SnapshotStructureFrame[];
  heroes: SnapshotHeroFrame[];
  minions: SnapshotMinionFrame[];
  effects: SnapshotEffectFrame[];
}

export interface PolicyObsHero {
  slot: number;
  x: number;
  y: number;
  hpPct: number;
  alive: boolean;
  stunned: boolean;
  team: 'blue' | 'red';
  classIdx: number;
  readyMask: number; // bit0..3 Q/W/E/R
  level: number;
  underEnemyTurret: boolean;
  hasAlliedMinionNearTurret: boolean;
  nearestEnemyHeroSlot: number; // 255 = none
  nearestEnemyHeroDist: number;
  nearestMinionX: number;
  nearestMinionY: number;
  nearestMinionLowHp: boolean;
  hasNearestMinion: boolean;
}

export interface PolicyObservationPacket {
  phaseIdx: number; // 0=lobby, 1=playing, 2=ended
  tick: number;
  aiMask: number; // 10-bit bitmask of AI-controlled slots
  structureHpPct: Uint8Array; // 8 entries (0..100)
  heroes: PolicyObsHero[];
}

export interface PolicySlotCommand {
  slot: number;
  moveX: number;
  moveY: number;
  aimX: number;
  aimY: number;
  flags: number; // INPUT_FLAG_*
}

export interface PolicyActionPacket {
  tick: number;
  commands: PolicySlotCommand[];
}

function clampU16(v: number): number {
  return Math.max(0, Math.min(0xffff, Math.round(v)));
}

function clampI16(v: number): number {
  return Math.max(-32768, Math.min(32767, Math.round(v)));
}

function clampU8(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

export function encodeClientInput(input: ClientInputPacket): Uint8Array {
  const buf = new Uint8Array(17);
  const view = new DataView(buf.buffer);
  buf[0] = DATAGRAM_CLIENT_INPUT;
  view.setUint16(1, input.seq & 0xffff, true);
  view.setInt16(3, clampI16(input.moveDirX * 1000), true);
  view.setInt16(5, clampI16(input.moveDirY * 1000), true);
  if (input.moveTargetX !== null && input.moveTargetY !== null) {
    view.setUint16(7, clampU16(input.moveTargetX * 100), true);
    view.setUint16(9, clampU16(input.moveTargetY * 100), true);
  } else {
    view.setUint16(7, 0xffff, true);
    view.setUint16(9, 0xffff, true);
  }
  view.setUint16(11, clampU16(input.aimX * 100), true);
  view.setUint16(13, clampU16(input.aimY * 100), true);
  buf[15] = input.flags & 0xff;
  buf[16] = 0;
  return buf;
}

export function decodeClientInput(bytes: Uint8Array): ClientInputPacket | null {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 17) return null;
  if (bytes[0] !== DATAGRAM_CLIENT_INPUT) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const seq = view.getUint16(1, true);
  const moveDirX = Math.max(-1, Math.min(1, view.getInt16(3, true) / 1000));
  const moveDirY = Math.max(-1, Math.min(1, view.getInt16(5, true) / 1000));
  const rawTx = view.getUint16(7, true);
  const rawTy = view.getUint16(9, true);
  const moveTargetX = rawTx === 0xffff ? null : Math.min(120, rawTx / 100);
  const moveTargetY = rawTy === 0xffff ? null : Math.min(120, rawTy / 100);
  const aimX = Math.min(120, view.getUint16(11, true) / 100);
  const aimY = Math.min(120, view.getUint16(13, true) / 100);
  const flags = bytes[15];
  return { seq, moveDirX, moveDirY, moveTargetX, moveTargetY, aimX, aimY, flags };
}

export function encodeWorldSnapshot(snap: WorldSnapshotPacket): Uint8Array {
  const structCount = Math.min(8, snap.structures.length);
  const heroCount = Math.min(10, snap.heroes.length);
  const minionCount = Math.min(36, snap.minions.length);
  const effectCount = Math.min(24, snap.effects.length);

  // Header 18B + structs(8*4) + heroes(10*26) + 1 + minions*8 + 1 + effects*10
  const totalBytes = 18 + structCount * 4 + heroCount * 26 + 1 + minionCount * 8 + 1 + effectCount * 10;
  const buf = new Uint8Array(totalBytes);
  const view = new DataView(buf.buffer);

  buf[0] = DATAGRAM_WORLD_SNAPSHOT;
  const phaseBits = snap.phase === 'playing' ? 1 : snap.phase === 'ended' ? 2 : 0;
  const winnerBits = snap.winner === 'blue' ? 1 : snap.winner === 'red' ? 2 : 0;
  const shieldBits = (snap.blueNexusShielded ? 1 : 0) | (snap.redNexusShielded ? 2 : 0);
  buf[1] = phaseBits | (winnerBits << 2) | (shieldBits << 4);
  view.setUint32(2, snap.tick >>> 0, true);
  view.setUint16(6, clampU16(snap.matchTimeSec * 10), true);
  buf[8] = clampU8(snap.blueKills);
  buf[9] = clampU8(snap.redKills);
  buf[10] = heroCount;
  buf[11] = structCount;
  // Feed summary (6 bytes: offset 12..17)
  view.setUint16(12, snap.feed.seq & 0xffff, true);
  buf[14] = (snap.feed.kind & 0x0f) | ((snap.feed.teamIdx & 0x01) << 4) | ((snap.feed.streak & 0x07) << 5);
  buf[15] = clampU8(snap.feed.actorSlot);
  buf[16] = clampU8(snap.feed.targetSlot);
  buf[17] = (snap.matchId ?? 1) & 0xff;

  let off = 18;
  for (let i = 0; i < structCount; i++) {
    const s = snap.structures[i];
    view.setUint16(off, clampU16(s.hp), true);
    view.setUint16(off + 2, clampU16(s.maxHp), true);
    off += 4;
  }

  for (let i = 0; i < heroCount; i++) {
    const h = snap.heroes[i];
    view.setUint16(off, clampU16(h.x * 100), true);
    view.setUint16(off + 2, clampU16(h.y * 100), true);
    view.setInt16(off + 4, clampI16(h.facing * 1000), true);
    view.setUint16(off + 6, clampU16(h.hp), true);
    view.setUint16(off + 8, clampU16(h.maxHp), true);
    view.setUint16(off + 10, clampU16(h.shield), true);
    buf[off + 12] = clampU8(h.level);
    buf[off + 13] = clampU8(h.kills);
    buf[off + 14] = clampU8(h.deaths);
    buf[off + 15] = clampU8(h.assists);
    view.setUint16(off + 16, clampU16(h.gold), true);
    buf[off + 18] = clampU8(h.cs);
    const flags1 =
      (h.alive ? 1 : 0) |
      (h.inBrush ? 2 : 0) |
      (h.stunned ? 4 : 0) |
      (h.team === 'red' ? 8 : 0) |
      ((h.classIdx & 0x03) << 4) |
      ((h.upgrades & 0x03) << 6);
    buf[off + 19] = flags1;
    buf[off + 20] = (h.tacticIdx & 0x0f) | (((h.upgrades >> 2) & 0x03) << 4);
    buf[off + 21] = clampU8(h.respawnSec * 10);
    buf[off + 22] = clampU8(h.cooldowns[0] * 10);
    buf[off + 23] = clampU8(h.cooldowns[1] * 10);
    buf[off + 24] = clampU8(h.cooldowns[2] * 10);
    buf[off + 25] = clampU8(h.cooldowns[3] * 10);
    off += 26;
  }

  buf[off++] = minionCount;
  for (let i = 0; i < minionCount; i++) {
    const m = snap.minions[i];
    view.setUint16(off, m.id & 0xffff, true);
    view.setUint16(off + 2, clampU16(m.x * 100), true);
    view.setUint16(off + 4, clampU16(m.y * 100), true);
    buf[off + 6] = clampU8(m.hpPct);
    buf[off + 7] = (m.team === 'red' ? 1 : 0) | (m.ranged ? 2 : 0) | ((m.laneIdx & 0x03) << 2);
    off += 8;
  }

  buf[off++] = effectCount;
  for (let i = 0; i < effectCount; i++) {
    const e = snap.effects[i];
    view.setUint16(off, e.id & 0xffff, true);
    view.setUint16(off + 2, clampU16(e.x * 100), true);
    view.setUint16(off + 4, clampU16(e.y * 100), true);
    view.setInt16(off + 6, clampI16(e.dx * 100), true);
    buf[off + 8] = clampU8(e.progress * 255);
    buf[off + 9] =
      (e.team === 'red' ? 1 : 0) |
      ((e.kind & 0x07) << 1) |
      ((e.skillSlot & 0x03) << 4);
    off += 10;
  }

  return buf;
}

export function decodeWorldSnapshot(bytes: Uint8Array): WorldSnapshotPacket | null {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 20) return null;
  if (bytes[0] !== DATAGRAM_WORLD_SNAPSHOT) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const meta = bytes[1];
  const phaseBits = meta & 0x03;
  const winnerBits = (meta >> 2) & 0x03;
  const shieldBits = (meta >> 4) & 0x03;
  const phase: WorldSnapshotPacket['phase'] =
    phaseBits === 1 ? 'playing' : phaseBits === 2 ? 'ended' : 'lobby';
  const winner: WorldSnapshotPacket['winner'] =
    winnerBits === 1 ? 'blue' : winnerBits === 2 ? 'red' : null;
  const blueNexusShielded = (shieldBits & 1) !== 0;
  const redNexusShielded = (shieldBits & 2) !== 0;

  const tick = view.getUint32(2, true);
  const matchTimeSec = view.getUint16(6, true) / 10;
  const blueKills = bytes[8];
  const redKills = bytes[9];
  const heroCount = bytes[10];
  const structCount = bytes[11];

  const feedMeta = bytes[14];
  const feed: SnapshotFeedHeader = {
    seq: view.getUint16(12, true),
    kind: feedMeta & 0x0f,
    teamIdx: (feedMeta >> 4) & 0x01,
    streak: (feedMeta >> 5) & 0x07,
    actorSlot: bytes[15],
    targetSlot: bytes[16],
  };
  const matchId = bytes[17];

  let off = 18;
  if (off + structCount * 4 + heroCount * 26 + 2 > bytes.byteLength) return null;

  const structures: SnapshotStructureFrame[] = [];
  for (let i = 0; i < structCount; i++) {
    structures.push({
      id: i,
      hp: view.getUint16(off, true),
      maxHp: view.getUint16(off + 2, true),
    });
    off += 4;
  }

  const heroes: SnapshotHeroFrame[] = [];
  for (let i = 0; i < heroCount; i++) {
    const flags1 = bytes[off + 19];
    const flags2 = bytes[off + 20];
    heroes.push({
      slot: i,
      x: view.getUint16(off, true) / 100,
      y: view.getUint16(off + 2, true) / 100,
      facing: view.getInt16(off + 4, true) / 1000,
      hp: view.getUint16(off + 6, true),
      maxHp: view.getUint16(off + 8, true),
      shield: view.getUint16(off + 10, true),
      level: bytes[off + 12],
      kills: bytes[off + 13],
      deaths: bytes[off + 14],
      assists: bytes[off + 15],
      gold: view.getUint16(off + 16, true),
      cs: bytes[off + 18],
      alive: (flags1 & 1) !== 0,
      inBrush: (flags1 & 2) !== 0,
      stunned: (flags1 & 4) !== 0,
      team: (flags1 & 8) !== 0 ? 'red' : 'blue',
      classIdx: (flags1 >> 4) & 0x03,
      upgrades: ((flags1 >> 6) & 0x03) | (((flags2 >> 4) & 0x03) << 2),
      tacticIdx: flags2 & 0x0f,
      respawnSec: bytes[off + 21] / 10,
      cooldowns: [
        bytes[off + 22] / 10,
        bytes[off + 23] / 10,
        bytes[off + 24] / 10,
        bytes[off + 25] / 10,
      ],
    });
    off += 26;
  }

  const minionCount = bytes[off++];
  if (off + minionCount * 8 + 1 > bytes.byteLength) return null;
  const minions: SnapshotMinionFrame[] = [];
  for (let i = 0; i < minionCount; i++) {
    const f = bytes[off + 7];
    minions.push({
      id: view.getUint16(off, true),
      x: view.getUint16(off + 2, true) / 100,
      y: view.getUint16(off + 4, true) / 100,
      hpPct: bytes[off + 6],
      team: (f & 1) !== 0 ? 'red' : 'blue',
      ranged: (f & 2) !== 0,
      laneIdx: (f >> 2) & 0x03,
    });
    off += 8;
  }

  const effectCount = bytes[off++];
  if (off + effectCount * 10 > bytes.byteLength) return null;
  const effects: SnapshotEffectFrame[] = [];
  for (let i = 0; i < effectCount; i++) {
    const f = bytes[off + 9];
    effects.push({
      id: view.getUint16(off, true),
      x: view.getUint16(off + 2, true) / 100,
      y: view.getUint16(off + 4, true) / 100,
      dx: view.getInt16(off + 6, true) / 100,
      dy: 0,
      progress: bytes[off + 8] / 255,
      team: (f & 1) !== 0 ? 'red' : 'blue',
      kind: (f >> 1) & 0x07,
      skillSlot: (f >> 4) & 0x03,
    });
    off += 10;
  }

  return {
    matchId,
    phase,
    winner,
    blueNexusShielded,
    redNexusShielded,
    tick,
    matchTimeSec,
    blueKills,
    redKills,
    feed,
    structures,
    heroes,
    minions,
    effects,
  };
}

export function encodePolicyObservation(obs: PolicyObservationPacket): Uint8Array {
  // Header 8B + 8B structures + 10 * 16B heroes = 176 bytes fixed!
  const buf = new Uint8Array(176);
  const view = new DataView(buf.buffer);
  buf[0] = DATAGRAM_POLICY_OBS;
  buf[1] = obs.phaseIdx & 0xff;
  view.setUint32(2, obs.tick >>> 0, true);
  view.setUint16(6, obs.aiMask & 0x3ff, true);
  for (let i = 0; i < 8; i++) {
    buf[8 + i] = clampU8(obs.structureHpPct[i] ?? 0);
  }
  let off = 16;
  for (let i = 0; i < 10; i++) {
    const h = obs.heroes[i];
    view.setUint16(off, clampU16(h.x * 100), true);
    view.setUint16(off + 2, clampU16(h.y * 100), true);
    buf[off + 4] = clampU8(h.hpPct);
    buf[off + 5] =
      (h.alive ? 1 : 0) |
      (h.stunned ? 2 : 0) |
      (h.team === 'red' ? 4 : 0) |
      ((h.classIdx & 0x03) << 3) |
      (h.underEnemyTurret ? 32 : 0) |
      (h.hasAlliedMinionNearTurret ? 64 : 0) |
      (h.hasNearestMinion ? 128 : 0);
    buf[off + 6] = (h.readyMask & 0x0f) | (h.nearestMinionLowHp ? 16 : 0);
    buf[off + 7] = clampU8(h.level);
    buf[off + 8] = clampU8(h.nearestEnemyHeroSlot);
    view.setUint16(off + 9, clampU16(h.nearestEnemyHeroDist * 100), true);
    view.setUint16(off + 11, clampU16(h.nearestMinionX * 100), true);
    view.setUint16(off + 13, clampU16(h.nearestMinionY * 100), true);
    buf[off + 15] = i;
    off += 16;
  }
  return buf;
}

export function decodePolicyObservation(bytes: Uint8Array): PolicyObservationPacket | null {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 176) return null;
  if (bytes[0] !== DATAGRAM_POLICY_OBS) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const phaseIdx = bytes[1];
  const tick = view.getUint32(2, true);
  const aiMask = view.getUint16(6, true);
  const structureHpPct = new Uint8Array(8);
  for (let i = 0; i < 8; i++) structureHpPct[i] = bytes[8 + i];
  const heroes: PolicyObsHero[] = [];
  let off = 16;
  for (let i = 0; i < 10; i++) {
    const f = bytes[off + 5];
    const g = bytes[off + 6];
    heroes.push({
      slot: i,
      x: view.getUint16(off, true) / 100,
      y: view.getUint16(off + 2, true) / 100,
      hpPct: bytes[off + 4],
      alive: (f & 1) !== 0,
      stunned: (f & 2) !== 0,
      team: (f & 4) !== 0 ? 'red' : 'blue',
      classIdx: (f >> 3) & 0x03,
      underEnemyTurret: (f & 32) !== 0,
      hasAlliedMinionNearTurret: (f & 64) !== 0,
      hasNearestMinion: (f & 128) !== 0,
      readyMask: g & 0x0f,
      nearestMinionLowHp: (g & 16) !== 0,
      level: bytes[off + 7],
      nearestEnemyHeroSlot: bytes[off + 8],
      nearestEnemyHeroDist: view.getUint16(off + 9, true) / 100,
      nearestMinionX: view.getUint16(off + 11, true) / 100,
      nearestMinionY: view.getUint16(off + 13, true) / 100,
    });
    off += 16;
  }
  return { phaseIdx, tick, aiMask, structureHpPct, heroes };
}

export function encodePolicyAction(act: PolicyActionPacket): Uint8Array {
  const count = Math.min(10, act.commands.length);
  const buf = new Uint8Array(6 + count * 10);
  const view = new DataView(buf.buffer);
  buf[0] = DATAGRAM_POLICY_ACT;
  view.setUint32(1, act.tick >>> 0, true);
  buf[5] = count;
  let off = 6;
  for (let i = 0; i < count; i++) {
    const c = act.commands[i];
    buf[off] = c.slot & 0x0f;
    view.setUint16(off + 1, clampU16(c.moveX * 100), true);
    view.setUint16(off + 3, clampU16(c.moveY * 100), true);
    view.setUint16(off + 5, clampU16(c.aimX * 100), true);
    view.setUint16(off + 7, clampU16(c.aimY * 100), true);
    buf[off + 9] = c.flags & 0xff;
    off += 10;
  }
  return buf;
}

export function decodePolicyAction(bytes: Uint8Array): PolicyActionPacket | null {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 6) return null;
  if (bytes[0] !== DATAGRAM_POLICY_ACT) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tick = view.getUint32(1, true);
  const count = bytes[5];
  if (bytes.byteLength < 6 + count * 10) return null;
  const commands: PolicySlotCommand[] = [];
  let off = 6;
  for (let i = 0; i < count; i++) {
    commands.push({
      slot: bytes[off],
      moveX: view.getUint16(off + 1, true) / 100,
      moveY: view.getUint16(off + 3, true) / 100,
      aimX: view.getUint16(off + 5, true) / 100,
      aimY: view.getUint16(off + 7, true) / 100,
      flags: bytes[off + 9],
    });
    off += 10;
  }
  return { tick, commands };
}
