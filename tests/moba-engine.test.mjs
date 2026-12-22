import test from 'node:test';
import assert from 'node:assert/strict';
import { FIXED_DT } from '../src/engine/constants.ts';
import { FEED_KIND_NEXUS, INPUT_FLAG_ATTACK, INPUT_FLAG_SKILL_Q } from '../src/engine/datagram.ts';
import {
  applyClientInput,
  buyUpgrade,
  createInitialMobaState,
  isNexusShielded,
  joinTeam,
  startMatch,
  stepSimulation,
} from '../src/engine/moba.ts';

const humanBlue = { seatId: 'seat-blue', actorId: 'a1', memberId: 'm1', displayName: 'Alice', kind: 'human' };
const humanRed = { seatId: 'seat-red', actorId: 'a2', memberId: 'm2', displayName: 'Bob', kind: 'human' };

test('Minion waves spawn across all 3 lanes and advance into combat', () => {
  const state = createInitialMobaState({ aiFill: false });
  joinTeam(state, humanBlue, { team: 'blue', heroClass: 'marksman' });
  startMatch(state, 1000);

  // Step 1 second -> first wave spawns at t=0.5s (3 lanes * 2 minions * 2 teams = 12)
  for (let i = 0; i < 60; i++) stepSimulation(state, FIXED_DT);
  assert.equal(state.minions.length, 12);

  const initialMidBlue = state.minions.find((m) => m.team === 'blue' && m.lane === 'mid');
  assert.ok(initialMidBlue);
  const startX = initialMidBlue.x;

  // Advance 5 seconds -> mid minions march forward
  for (let i = 0; i < 300; i++) stepSimulation(state, FIXED_DT);
  assert.ok(initialMidBlue.x > startX + 10, 'Blue mid minion should advance down mid lane');
});

test('Turret aggro prioritizes enemy minions first, then switches to diving enemy hero', () => {
  const state = createInitialMobaState({ aiFill: false });
  joinTeam(state, humanBlue, { team: 'blue', heroClass: 'vanguard', slotIndex: 0 });
  joinTeam(state, humanRed, { team: 'red', heroClass: 'marksman', slotIndex: 5 });
  startMatch(state, 1000);

  const redMidTurret = state.structures[6]; // Red mid turret at (80, 80)
  const blueHero = state.heroes[0];
  const redHero = state.heroes[5];

  // Put blue hero and a blue minion inside red mid turret range, with red hero safely behind turret
  blueHero.x = 74;
  blueHero.y = 74;
  redHero.x = 85;
  redHero.y = 85;
  redHero.attackCd = 99; // Keep redHero passive so we isolate turret aggro rules
  const tankMinion = {
    id: 9001,
    team: 'blue',
    lane: 'mid',
    ranged: false,
    x: 75,
    y: 75,
    hp: 500,
    maxHp: 500,
    attackDamage: 18,
    attackRange: 3.2,
    attackCd: 0,
    moveSpeed: 0,
    waypointIdx: 3,
  };
  state.minions.push(tankMinion);

  const heroHpBefore = blueHero.hp;
  // Step 1.2s without blue hero attacking red hero -> turret must shoot the minion, not blueHero!
  for (let i = 0; i < 72; i++) stepSimulation(state, FIXED_DT);
  assert.ok(tankMinion.hp < 500, 'Turret should target enemy minion first');
  assert.equal(blueHero.hp, heroHpBefore, 'Turret should not shoot passive hero while minion is in range');

  // Now blue hero dives and damages red hero under turret -> turret immediately retaliates against blueHero!
  blueHero.lastDamagedEnemyHeroAtSec = state.matchTimeSec;
  redMidTurret.attackCd = 0;
  for (let i = 0; i < 60; i++) stepSimulation(state, FIXED_DT);
  assert.ok(blueHero.hp < heroHpBefore, 'Turret must switch aggro onto diving enemy hero');
});

test('Nexus shield, outer turret destruction, Nexus shatter, MVP calculation, and rematch loop', () => {
  const state = createInitialMobaState({ aiFill: true });
  joinTeam(state, humanBlue, { team: 'blue', heroClass: 'marksman', slotIndex: 0 });
  startMatch(state, 1000);

  const hero = state.heroes[0];
  const redNexus = state.structures[4]; // (106, 106)
  const redMidTurret = state.structures[6]; // (80, 80)

  // Verify Nexus is shielded while all 3 outer turrets stand
  assert.equal(isNexusShielded(state, 'red'), true);
  hero.x = 100;
  hero.y = 100;
  hero.gold = 900;
  assert.equal(buyUpgrade(state, humanBlue).ok, true);
  assert.equal(hero.upgrades, 1);

  applyClientInput(state, humanBlue.seatId, {
    seq: 1,
    moveDirX: 0,
    moveDirY: 0,
    moveTargetX: null,
    moveTargetY: null,
    aimX: redNexus.x,
    aimY: redNexus.y,
    flags: INPUT_FLAG_ATTACK,
  });
  for (let i = 0; i < 60; i++) stepSimulation(state, FIXED_DT);
  assert.equal(redNexus.hp, redNexus.maxHp, 'Shielded Nexus must take 0 damage while all 3 turrets stand');

  // Destroy red mid turret -> Nexus shield drops!
  redMidTurret.hp = 80;
  hero.x = 72;
  hero.y = 72;
  applyClientInput(state, humanBlue.seatId, {
    seq: 2,
    moveDirX: 0,
    moveDirY: 0,
    moveTargetX: null,
    moveTargetY: null,
    aimX: redMidTurret.x,
    aimY: redMidTurret.y,
    flags: INPUT_FLAG_ATTACK,
  });
  for (let i = 0; i < 90; i++) stepSimulation(state, FIXED_DT);
  assert.equal(redMidTurret.hp, 0, 'Mid turret should be destroyed');
  assert.equal(isNexusShielded(state, 'red'), false, 'Nexus shield must break after 1 outer turret falls');

  // Shatter exposed Red Nexus -> Victory + MVP!
  redNexus.hp = 120;
  hero.x = 98;
  hero.y = 98;
  applyClientInput(state, humanBlue.seatId, {
    seq: 3,
    moveDirX: 0,
    moveDirY: 0,
    moveTargetX: null,
    moveTargetY: null,
    aimX: redNexus.x,
    aimY: redNexus.y,
    flags: INPUT_FLAG_ATTACK | INPUT_FLAG_SKILL_Q,
  });
  for (let i = 0; i < 120 && state.phase === 'playing'; i++) {
    stepSimulation(state, FIXED_DT);
  }
  assert.equal(state.phase, 'ended');
  assert.equal(state.winner, 'blue');
  assert.ok(state.mvpSlot !== null && state.mvpSlot >= 0 && state.mvpSlot < 10);
  assert.equal(state.latestFeed.kind, FEED_KIND_NEXUS);

  // One-click rematch resets cleanly
  const prevMatchId = state.matchId;
  startMatch(state, 9999);
  assert.equal(state.phase, 'playing');
  assert.equal(state.matchId, prevMatchId + 1);
  assert.equal(state.structures[4].hp, state.structures[4].maxHp);
});
