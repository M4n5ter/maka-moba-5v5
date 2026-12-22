import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DATAGRAM_CLIENT_INPUT,
  DATAGRAM_WORLD_SNAPSHOT,
  EFFECT_KIND_AOE,
  EFFECT_KIND_PROJECTILE,
  FEED_KIND_KILL,
  INPUT_FLAG_ATTACK,
  INPUT_FLAG_SKILL_Q,
  INPUT_FLAG_SKILL_R,
  decodeClientInput,
  decodePolicyAction,
  decodePolicyObservation,
  decodeWorldSnapshot,
  encodeClientInput,
  encodePolicyAction,
  encodePolicyObservation,
  encodeWorldSnapshot,
} from '../src/engine/datagram.ts';

test('ClientInputPacket round-trip with WASD, click target, and skill flags', () => {
  const pkt = {
    seq: 421,
    moveDirX: -0.707,
    moveDirY: 0.707,
    moveTargetX: 74.25,
    moveTargetY: 31.8,
    aimX: 88.5,
    aimY: 42.1,
    flags: INPUT_FLAG_ATTACK | INPUT_FLAG_SKILL_Q | INPUT_FLAG_SKILL_R,
  };
  const bytes = encodeClientInput(pkt);
  assert.equal(bytes.byteLength, 17);
  assert.equal(bytes[0], DATAGRAM_CLIENT_INPUT);

  const decoded = decodeClientInput(bytes);
  assert.ok(decoded);
  assert.equal(decoded.seq, 421);
  assert.ok(Math.abs(decoded.moveDirX - pkt.moveDirX) < 0.002);
  assert.ok(Math.abs(decoded.moveDirY - pkt.moveDirY) < 0.002);
  assert.ok(Math.abs(decoded.moveTargetX - pkt.moveTargetX) < 0.02);
  assert.ok(Math.abs(decoded.moveTargetY - pkt.moveTargetY) < 0.02);
  assert.ok(Math.abs(decoded.aimX - pkt.aimX) < 0.02);
  assert.ok(Math.abs(decoded.aimY - pkt.aimY) < 0.02);
  assert.equal(decoded.flags, pkt.flags);

  const noTarget = decodeClientInput(encodeClientInput({ ...pkt, moveTargetX: null, moveTargetY: null }));
  assert.equal(noTarget.moveTargetX, null);
  assert.equal(noTarget.moveTargetY, null);
});

test('WorldSnapshotPacket round-trip stays compact under QUIC MTU even at max entities', () => {
  const structures = Array.from({ length: 8 }, (_, id) => ({ id, hp: 1200 + id * 100, maxHp: 3200 }));
  const heroes = Array.from({ length: 10 }, (_, slot) => ({
    slot,
    x: 10 + slot * 9.5,
    y: 12 + slot * 8.2,
    facing: (slot - 5) * 0.4,
    hp: 500 + slot * 30,
    maxHp: 960,
    shield: slot % 2 === 0 ? 120 : 0,
    level: slot + 1,
    kills: slot,
    deaths: 1,
    assists: 2,
    cs: 14,
    gold: 1350,
    alive: slot !== 3,
    inBrush: slot === 2,
    stunned: slot === 4,
    team: slot < 5 ? 'blue' : 'red',
    classIdx: slot % 4,
    tacticIdx: slot % 8,
    upgrades: slot % 7,
    respawnSec: slot === 3 ? 6.4 : 0,
    cooldowns: [1.2, 0, 4.5, 12.8],
  }));
  const minions = Array.from({ length: 36 }, (_, i) => ({
    id: 100 + i,
    x: 20 + (i % 10) * 7,
    y: 25 + Math.floor(i / 10) * 18,
    hpPct: 65,
    team: i % 2 === 0 ? 'blue' : 'red',
    ranged: i % 3 === 0,
    laneIdx: i % 3,
  }));
  const effects = Array.from({ length: 24 }, (_, i) => ({
    id: 500 + i,
    x: 50 + i,
    y: 60 - i,
    dx: i % 2 === 0 ? 6.5 : -24.2,
    dy: 0,
    team: i % 2 === 0 ? 'blue' : 'red',
    kind: i % 2 === 0 ? EFFECT_KIND_AOE : EFFECT_KIND_PROJECTILE,
    skillSlot: i % 4,
    progress: 0.4,
  }));

  const bytes = encodeWorldSnapshot({
    phase: 'playing',
    winner: null,
    blueNexusShielded: true,
    redNexusShielded: false,
    tick: 12345,
    matchTimeSec: 205.7,
    blueKills: 11,
    redKills: 9,
    feed: { seq: 17, kind: FEED_KIND_KILL, actorSlot: 1, targetSlot: 6, teamIdx: 0, streak: 2 },
    structures,
    heroes,
    minions,
    effects,
  });

  assert.equal(bytes[0], DATAGRAM_WORLD_SNAPSHOT);
  assert.ok(bytes.byteLength < 1000, `expected compact datagram <1000B, got ${bytes.byteLength}B`);

  const dec = decodeWorldSnapshot(bytes);
  assert.ok(dec);
  assert.equal(dec.phase, 'playing');
  assert.equal(dec.winner, null);
  assert.equal(dec.blueNexusShielded, true);
  assert.equal(dec.redNexusShielded, false);
  assert.equal(dec.tick, 12345);
  assert.ok(Math.abs(dec.matchTimeSec - 205.7) < 0.15);
  assert.equal(dec.blueKills, 11);
  assert.equal(dec.redKills, 9);
  assert.equal(dec.feed.seq, 17);
  assert.equal(dec.feed.kind, FEED_KIND_KILL);
  assert.equal(dec.feed.actorSlot, 1);
  assert.equal(dec.feed.targetSlot, 6);
  assert.equal(dec.feed.streak, 2);
  assert.equal(dec.heroes.length, 10);
  assert.equal(dec.heroes[2].inBrush, true);
  assert.equal(dec.heroes[3].alive, false);
  assert.equal(dec.heroes[4].stunned, true);
  assert.equal(dec.heroes[6].upgrades, 6);
  assert.equal(dec.minions.length, 36);
  assert.equal(dec.effects.length, 24);
});

test('PolicyObservation and PolicyAction codecs round-trip cleanly and reject invalid input', () => {
  const obsBytes = encodePolicyObservation({
    phaseIdx: 1,
    tick: 99,
    aiMask: 0b1111100001,
    structureHpPct: new Uint8Array([100, 80, 0, 100, 100, 90, 50, 100]),
    heroes: Array.from({ length: 10 }, (_, slot) => ({
      slot,
      x: 30 + slot * 4,
      y: 40 + slot * 3,
      hpPct: 75,
      alive: true,
      stunned: false,
      team: slot < 5 ? 'blue' : 'red',
      classIdx: slot % 4,
      readyMask: 0b1011,
      level: 5,
      underEnemyTurret: slot === 1,
      hasAlliedMinionNearTurret: false,
      nearestEnemyHeroSlot: 5,
      nearestEnemyHeroDist: 14.5,
      nearestMinionX: 52,
      nearestMinionY: 53,
      nearestMinionLowHp: true,
      hasNearestMinion: true,
    })),
  });
  assert.equal(obsBytes.byteLength, 176);
  const obs = decodePolicyObservation(obsBytes);
  assert.ok(obs);
  assert.equal(obs.tick, 99);
  assert.equal(obs.aiMask, 0b1111100001);
  assert.equal(obs.heroes[1].underEnemyTurret, true);
  assert.equal(obs.heroes[1].nearestMinionLowHp, true);

  const actBytes = encodePolicyAction({
    tick: 99,
    commands: [{ slot: 5, moveX: 60.5, moveY: 59.2, aimX: 58.1, aimY: 57.9, flags: INPUT_FLAG_ATTACK | INPUT_FLAG_SKILL_Q }],
  });
  const act = decodePolicyAction(actBytes);
  assert.ok(act);
  assert.equal(act.tick, 99);
  assert.equal(act.commands.length, 1);
  assert.equal(act.commands[0].slot, 5);
  assert.equal(act.commands[0].flags, INPUT_FLAG_ATTACK | INPUT_FLAG_SKILL_Q);

  assert.equal(decodeClientInput(new Uint8Array([0x99])), null);
  assert.equal(decodeWorldSnapshot(new Uint8Array([0x02, 0x00])), null);
  assert.equal(decodePolicyObservation(new Uint8Array([0x03])), null);
  assert.equal(decodePolicyAction(new Uint8Array([0x04])), null);
});
