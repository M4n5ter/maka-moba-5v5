/*
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.
 */

import {
  HERO_CLASSES,
  HERO_SPECS,
  LANE_WAYPOINTS,
  SLOT_DEFAULT_LANES,
  STRUCTURE_SPECS,
  TEAM_SPAWN,
  clampCoord,
  dist,
  type LaneId,
  type TacticId,
} from './constants.ts';
import {
  INPUT_FLAG_ATTACK,
  INPUT_FLAG_SKILL_E,
  INPUT_FLAG_SKILL_Q,
  INPUT_FLAG_SKILL_R,
  INPUT_FLAG_SKILL_W,
  decodePolicyObservation,
  encodePolicyAction,
  type PolicyObsHero,
  type PolicySlotCommand,
} from './datagram.ts';

interface PolicyOrder {
  tactic?: TacticId;
  lane?: LaneId;
  focusTargetSlot?: number | null;
}

interface PolicyRuntimeParams {
  phase?: string;
  aiMask?: number;
  orders?: Record<string, PolicyOrder>;
}

function getLaneTarget(team: 'blue' | 'red', lane: LaneId, heroX: number, heroY: number): { x: number; y: number } {
  const wps = LANE_WAYPOINTS[lane];
  const ordered = team === 'blue' ? wps : [...wps].reverse();
  // Project hero onto each directed lane segment so heroes always advance forward
  // along their lane and never oscillate back toward behind/distant waypoints.
  let bestSeg = 0;
  let bestT = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < ordered.length - 1; i++) {
    const a = ordered[i];
    const b = ordered[i + 1];
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const abLenSq = abx * abx + aby * aby;
    const t = abLenSq > 1e-6
      ? Math.max(0, Math.min(1, ((heroX - a.x) * abx + (heroY - a.y) * aby) / abLenSq))
      : 0;
    const px = a.x + abx * t;
    const py = a.y + aby * t;
    const dSq = (heroX - px) * (heroX - px) + (heroY - py) * (heroY - py);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestSeg = i;
      bestT = t;
    }
  }
  const targetIdx = bestT > 0.82
    ? Math.min(ordered.length - 1, bestSeg + 2)
    : Math.min(ordered.length - 1, bestSeg + 1);
  return ordered[targetIdx];
}

function getDefendPoint(team: 'blue' | 'red', lane: LaneId, structureHpPct: Uint8Array): { x: number; y: number } {
  const turretIds = team === 'blue' ? [1, 2, 3] : [5, 6, 7];
  let lowestIdx = -1;
  let lowestHp = 101;
  for (const id of turretIds) {
    const hp = structureHpPct[id];
    if (hp > 0 && hp < lowestHp) {
      lowestHp = hp;
      lowestIdx = id;
    }
  }
  if (lowestIdx >= 0) {
    const st = STRUCTURE_SPECS[lowestIdx];
    const dir = team === 'blue' ? 4 : -4;
    return { x: clampCoord(st.x + dir), y: clampCoord(st.y + dir) };
  }
  const nexus = STRUCTURE_SPECS[team === 'blue' ? 0 : 4];
  const offset = lane === 'top' ? -5 : lane === 'bot' ? 5 : 0;
  return { x: clampCoord(nexus.x + offset), y: clampCoord(nexus.y - offset) };
}

/**
 * Isolated 60Hz micro-control policy executed in Maka's Policy QuickJS VM (4ms CPU slice).
 * Translates high-level LLM Commander tactics (params.orders) into smooth 60Hz positioning,
 * kiting, turret-aggro discipline, last-hitting, and Q/W/E/R skill combos.
 */
export function runMobaPolicyTick(
  observationBytes: Uint8Array,
  rawParams: Record<string, unknown>,
): Uint8Array {
  const obs = decodePolicyObservation(observationBytes);
  if (!obs || obs.phaseIdx !== 1) {
    return encodePolicyAction({ tick: obs?.tick ?? 0, commands: [] });
  }

  const params = rawParams as PolicyRuntimeParams;
  const orders = params.orders ?? {};
  const commands: PolicySlotCommand[] = [];

  for (let i = 0; i < obs.heroes.length; i++) {
    if ((obs.aiMask & (1 << i)) === 0) continue;
    const h: PolicyObsHero = obs.heroes[i];
    if (!h.alive || h.stunned) continue;

    const order = orders[String(i)] ?? {};
    const tactic: TacticId = order.tactic ?? 'auto';
    const lane: LaneId =
      tactic === 'push_top'
        ? 'top'
        : tactic === 'push_mid'
          ? 'mid'
          : tactic === 'push_bot'
            ? 'bot'
            : order.lane ?? SLOT_DEFAULT_LANES[i];

    const heroClass = HERO_CLASSES[h.classIdx] ?? 'vanguard';
    const spec = HERO_SPECS[heroClass];
    const isRanged = spec.attackRange >= 10;
    const spawn = TEAM_SPAWN[h.team];

    let moveX = h.x;
    let moveY = h.y;
    let aimX = h.team === 'blue' ? 106 : 14;
    let aimY = h.team === 'blue' ? 106 : 14;
    let flags = 0;

    if (tactic === 'retreat' || h.hpPct <= 24) {
      moveX = spawn.x;
      moveY = spawn.y;
      aimX = spawn.x;
      aimY = spawn.y;
      if (h.nearestEnemyHeroDist < 10) {
        if ((h.readyMask & 2) !== 0 && heroClass === 'vanguard') flags |= INPUT_FLAG_SKILL_W;
        if ((h.readyMask & 4) !== 0 && (heroClass === 'arcanist' || heroClass === 'marksman')) {
          flags |= INPUT_FLAG_SKILL_E;
        }
      }
      commands.push({ slot: i, moveX, moveY, aimX, aimY, flags });
      continue;
    }

    if (h.underEnemyTurret && !h.hasAlliedMinionNearTurret) {
      const dx = spawn.x - h.x;
      const dy = spawn.y - h.y;
      const d = Math.hypot(dx, dy) || 1;
      moveX = clampCoord(h.x + (dx / d) * 10);
      moveY = clampCoord(h.y + (dy / d) * 10);
      commands.push({ slot: i, moveX, moveY, aimX: moveX, aimY: moveY, flags: 0 });
      continue;
    }

    let targetEnemy: PolicyObsHero | null = null;
    if (
      tactic === 'focus_target' &&
      typeof order.focusTargetSlot === 'number' &&
      order.focusTargetSlot >= 0 &&
      order.focusTargetSlot < obs.heroes.length
    ) {
      const forced = obs.heroes[order.focusTargetSlot];
      if (forced && forced.alive && forced.team !== h.team) {
        targetEnemy = forced;
      }
    }
    if (!targetEnemy && tactic === 'gank') {
      let bestHp = 101;
      for (let j = 0; j < obs.heroes.length; j++) {
        const cand = obs.heroes[j];
        if (cand.team !== h.team && cand.alive && cand.hpPct < bestHp) {
          bestHp = cand.hpPct;
          targetEnemy = cand;
        }
      }
    }
    if (!targetEnemy && h.nearestEnemyHeroSlot < obs.heroes.length) {
      const near = obs.heroes[h.nearestEnemyHeroSlot];
      if (near && near.alive && h.nearestEnemyHeroDist <= 22) {
        targetEnemy = near;
      }
    }

    if (tactic === 'defend_tower') {
      const def = getDefendPoint(h.team, lane, obs.structureHpPct);
      moveX = def.x;
      moveY = def.y;
      if (targetEnemy && dist(h.x, h.y, targetEnemy.x, targetEnemy.y) <= 18) {
        aimX = targetEnemy.x;
        aimY = targetEnemy.y;
        flags |= INPUT_FLAG_ATTACK;
      } else if (h.hasNearestMinion) {
        aimX = h.nearestMinionX;
        aimY = h.nearestMinionY;
        flags |= INPUT_FLAG_ATTACK;
      }
    } else if (targetEnemy) {
      const dToEnemy = dist(h.x, h.y, targetEnemy.x, targetEnemy.y);
      aimX = targetEnemy.x;
      aimY = targetEnemy.y;
      flags |= INPUT_FLAG_ATTACK;

      if (isRanged) {
        const idealDist = spec.attackRange * 0.82;
        const dx = targetEnemy.x - h.x;
        const dy = targetEnemy.y - h.y;
        const d = Math.hypot(dx, dy) || 1;
        if (dToEnemy < idealDist - 2.5) {
          const strafe = ((obs.tick >> 5) & 1) === 0 ? 1 : -1;
          moveX = clampCoord(h.x - (dx / d) * 6 - (dy / d) * 3 * strafe);
          moveY = clampCoord(h.y - (dy / d) * 6 + (dx / d) * 3 * strafe);
        } else if (dToEnemy > spec.attackRange) {
          moveX = targetEnemy.x;
          moveY = targetEnemy.y;
        } else {
          const strafe = ((obs.tick >> 5) & 1) === 0 ? 1 : -1;
          moveX = clampCoord(h.x - (dy / d) * 4 * strafe);
          moveY = clampCoord(h.y + (dx / d) * 4 * strafe);
        }
      } else {
        moveX = targetEnemy.x;
        moveY = targetEnemy.y;
      }

      if (dToEnemy <= spec.skills[0].range * 0.92 && (h.readyMask & 1) !== 0) {
        flags |= INPUT_FLAG_SKILL_Q;
      }
      if (dToEnemy <= spec.skills[1].range * 0.9 && (h.readyMask & 2) !== 0) {
        flags |= INPUT_FLAG_SKILL_W;
      }
      if (dToEnemy <= spec.skills[2].range * 0.9 && (h.readyMask & 4) !== 0) {
        if (!isRanged || dToEnemy < 6) {
          flags |= INPUT_FLAG_SKILL_E;
        }
      }
      if (
        dToEnemy <= spec.skills[3].range * 0.9 &&
        (h.readyMask & 8) !== 0 &&
        (targetEnemy.hpPct <= 68 || h.hpPct <= 55)
      ) {
        flags |= INPUT_FLAG_SKILL_R;
      }
    } else if (h.hasNearestMinion) {
      const dToMinion = dist(h.x, h.y, h.nearestMinionX, h.nearestMinionY);
      aimX = h.nearestMinionX;
      aimY = h.nearestMinionY;
      flags |= INPUT_FLAG_ATTACK;
      if (dToMinion > spec.attackRange * 0.85) {
        moveX = h.nearestMinionX;
        moveY = h.nearestMinionY;
      } else if (h.nearestMinionLowHp && (h.readyMask & 1) !== 0) {
        flags |= INPUT_FLAG_SKILL_Q;
      }
    } else {
      const wp = getLaneTarget(h.team, lane, h.x, h.y);
      moveX = wp.x;
      moveY = wp.y;
      aimX = wp.x;
      aimY = wp.y;
      flags |= INPUT_FLAG_ATTACK;
    }

    commands.push({ slot: i, moveX, moveY, aimX, aimY, flags });
  }

  return encodePolicyAction({ tick: obs.tick, commands });
}
