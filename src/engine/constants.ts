/*
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.
 */

export const MAP_SIZE = 120;
export const TICK_RATE = 60;
export const FIXED_DT = 1 / TICK_RATE;
export const MAX_HERO_SLOTS = 10;
export const TEAM_SIZE = 5;
export const MAX_MINIONS = 36;
export const MAX_EFFECTS = 24;
export const UPGRADE_COST = 300;
export const MAX_UPGRADES = 6;
export const WAVE_INTERVAL_SEC = 12;

export type TeamId = 'blue' | 'red';
export type LaneId = 'top' | 'mid' | 'bot';
export type HeroClassId = 'vanguard' | 'arcanist' | 'marksman' | 'phantom';
export type MatchPhase = 'lobby' | 'playing' | 'ended';
export type TacticId =
  | 'auto'
  | 'push_mid'
  | 'push_top'
  | 'push_bot'
  | 'defend_tower'
  | 'gank'
  | 'retreat'
  | 'focus_target';

export const HERO_CLASSES: readonly HeroClassId[] = [
  'vanguard',
  'arcanist',
  'marksman',
  'phantom',
];

export const TACTIC_IDS: readonly TacticId[] = [
  'auto',
  'push_mid',
  'push_top',
  'push_bot',
  'defend_tower',
  'gank',
  'retreat',
  'focus_target',
];

export const LANE_IDS: readonly LaneId[] = ['top', 'mid', 'bot'];

export interface Vec2 {
  x: number;
  y: number;
}

export interface BrushZone {
  id: number;
  x: number;
  y: number;
  radius: number;
}

export interface StructureSpec {
  id: number;
  team: TeamId;
  kind: 'nexus' | 'turret';
  lane: LaneId | 'base';
  x: number;
  y: number;
  maxHp: number;
  attackRange: number;
  attackDamage: number;
  attackCooldown: number;
  radius: number;
}

export interface SkillSpec {
  slot: 0 | 1 | 2 | 3; // Q, W, E, R
  key: 'Q' | 'W' | 'E' | 'R';
  kind: 'projectile' | 'aoe' | 'dash' | 'self_buff' | 'volley' | 'blink_strike';
  cooldown: number;
  range: number;
  radius: number;
  speed: number;
  damage: number;
  stunSec?: number;
  shield?: number;
  pierce?: boolean;
}

export interface HeroClassSpec {
  id: HeroClassId;
  maxHp: number;
  hpPerLevel: number;
  attackDamage: number;
  adPerLevel: number;
  attackRange: number;
  attackCooldown: number;
  moveSpeed: number;
  radius: number;
  projectileSpeed: number; // 0 = melee
  skills: readonly [SkillSpec, SkillSpec, SkillSpec, SkillSpec];
}

export const TEAM_SPAWN: Record<TeamId, Vec2> = {
  blue: { x: 8, y: 8 },
  red: { x: 112, y: 112 },
};

export const SLOT_DEFAULT_LANES: readonly LaneId[] = [
  'top', 'mid', 'mid', 'bot', 'bot',
  'top', 'mid', 'mid', 'bot', 'bot',
];

export const SLOT_DEFAULT_HEROES: readonly HeroClassId[] = [
  'vanguard', 'arcanist', 'phantom', 'marksman', 'vanguard',
  'vanguard', 'arcanist', 'phantom', 'marksman', 'vanguard',
];

export const LANE_WAYPOINTS: Record<LaneId, readonly Vec2[]> = {
  top: [
    { x: 14, y: 14 },
    { x: 14, y: 62 },
    { x: 14, y: 106 },
    { x: 58, y: 106 },
    { x: 106, y: 106 },
  ],
  mid: [
    { x: 14, y: 14 },
    { x: 40, y: 40 },
    { x: 60, y: 60 },
    { x: 80, y: 80 },
    { x: 106, y: 106 },
  ],
  bot: [
    { x: 14, y: 14 },
    { x: 62, y: 14 },
    { x: 106, y: 14 },
    { x: 106, y: 58 },
    { x: 106, y: 106 },
  ],
};

export const BRUSH_ZONES: readonly BrushZone[] = [
  { id: 0, x: 34, y: 74, radius: 5.5 },
  { id: 1, x: 74, y: 34, radius: 5.5 },
  { id: 2, x: 46, y: 86, radius: 5.0 },
  { id: 3, x: 86, y: 46, radius: 5.0 },
  { id: 4, x: 45, y: 57, radius: 4.5 },
  { id: 5, x: 75, y: 63, radius: 4.5 },
];

export const STRUCTURE_SPECS: readonly StructureSpec[] = [
  // Blue structures (0..3)
  { id: 0, team: 'blue', kind: 'nexus', lane: 'base', x: 14, y: 14, maxHp: 3200, attackRange: 13.5, attackDamage: 120, attackCooldown: 1.0, radius: 3.4 },
  { id: 1, team: 'blue', kind: 'turret', lane: 'top', x: 14, y: 62, maxHp: 1800, attackRange: 12.5, attackDamage: 135, attackCooldown: 1.0, radius: 2.3 },
  { id: 2, team: 'blue', kind: 'turret', lane: 'mid', x: 40, y: 40, maxHp: 1800, attackRange: 12.5, attackDamage: 135, attackCooldown: 1.0, radius: 2.3 },
  { id: 3, team: 'blue', kind: 'turret', lane: 'bot', x: 62, y: 14, maxHp: 1800, attackRange: 12.5, attackDamage: 135, attackCooldown: 1.0, radius: 2.3 },
  // Red structures (4..7)
  { id: 4, team: 'red', kind: 'nexus', lane: 'base', x: 106, y: 106, maxHp: 3200, attackRange: 13.5, attackDamage: 120, attackCooldown: 1.0, radius: 3.4 },
  { id: 5, team: 'red', kind: 'turret', lane: 'top', x: 58, y: 106, maxHp: 1800, attackRange: 12.5, attackDamage: 135, attackCooldown: 1.0, radius: 2.3 },
  { id: 6, team: 'red', kind: 'turret', lane: 'mid', x: 80, y: 80, maxHp: 1800, attackRange: 12.5, attackDamage: 135, attackCooldown: 1.0, radius: 2.3 },
  { id: 7, team: 'red', kind: 'turret', lane: 'bot', x: 106, y: 58, maxHp: 1800, attackRange: 12.5, attackDamage: 135, attackCooldown: 1.0, radius: 2.3 },
];

export const HERO_SPECS: Record<HeroClassId, HeroClassSpec> = {
  vanguard: {
    id: 'vanguard',
    maxHp: 960,
    hpPerLevel: 95,
    attackDamage: 72,
    adPerLevel: 8,
    attackRange: 4.5,
    attackCooldown: 0.95,
    moveSpeed: 10.6,
    radius: 1.55,
    projectileSpeed: 0,
    skills: [
      { slot: 0, key: 'Q', kind: 'dash', cooldown: 5.5, range: 11, radius: 3.4, speed: 34, damage: 115, stunSec: 0.75 },
      { slot: 1, key: 'W', kind: 'self_buff', cooldown: 8.0, range: 6.5, radius: 6.5, speed: 0, damage: 95, shield: 240 },
      { slot: 2, key: 'E', kind: 'aoe', cooldown: 7.0, range: 9.5, radius: 5.2, speed: 0, damage: 135, stunSec: 0.45 },
      { slot: 3, key: 'R', kind: 'aoe', cooldown: 20.0, range: 12.0, radius: 8.5, speed: 0, damage: 270, stunSec: 1.1 },
    ],
  },
  arcanist: {
    id: 'arcanist',
    maxHp: 660,
    hpPerLevel: 64,
    attackDamage: 62,
    adPerLevel: 7,
    attackRange: 11.5,
    attackCooldown: 0.9,
    moveSpeed: 10.9,
    radius: 1.35,
    projectileSpeed: 34,
    skills: [
      { slot: 0, key: 'Q', kind: 'projectile', cooldown: 3.2, range: 20, radius: 1.5, speed: 38, damage: 140 },
      { slot: 1, key: 'W', kind: 'aoe', cooldown: 7.5, range: 15, radius: 5.4, speed: 0, damage: 165, stunSec: 0.6 },
      { slot: 2, key: 'E', kind: 'dash', cooldown: 9.0, range: 11.5, radius: 3.0, speed: 48, damage: 80 },
      { slot: 3, key: 'R', kind: 'aoe', cooldown: 18.0, range: 18, radius: 7.8, speed: 0, damage: 340 },
    ],
  },
  marksman: {
    id: 'marksman',
    maxHp: 620,
    hpPerLevel: 58,
    attackDamage: 78,
    adPerLevel: 10,
    attackRange: 13.5,
    attackCooldown: 0.72,
    moveSpeed: 11.2,
    radius: 1.3,
    projectileSpeed: 42,
    skills: [
      { slot: 0, key: 'Q', kind: 'projectile', cooldown: 4.0, range: 23, radius: 1.3, speed: 46, damage: 155, pierce: true },
      { slot: 1, key: 'W', kind: 'volley', cooldown: 6.5, range: 18, radius: 1.2, speed: 40, damage: 95 },
      { slot: 2, key: 'E', kind: 'dash', cooldown: 7.5, range: 9.5, radius: 2.0, speed: 42, damage: 40, shield: 110 },
      { slot: 3, key: 'R', kind: 'projectile', cooldown: 19.0, range: 34, radius: 2.2, speed: 52, damage: 320, pierce: true },
    ],
  },
  phantom: {
    id: 'phantom',
    maxHp: 700,
    hpPerLevel: 70,
    attackDamage: 84,
    adPerLevel: 10,
    attackRange: 4.8,
    attackCooldown: 0.78,
    moveSpeed: 12.2,
    radius: 1.3,
    projectileSpeed: 0,
    skills: [
      { slot: 0, key: 'Q', kind: 'projectile', cooldown: 3.5, range: 16, radius: 1.25, speed: 44, damage: 130 },
      { slot: 1, key: 'W', kind: 'blink_strike', cooldown: 6.5, range: 13, radius: 3.4, speed: 52, damage: 145 },
      { slot: 2, key: 'E', kind: 'self_buff', cooldown: 5.0, range: 5.8, radius: 5.8, speed: 0, damage: 150, shield: 100 },
      { slot: 3, key: 'R', kind: 'blink_strike', cooldown: 17.0, range: 16, radius: 4.5, speed: 60, damage: 330 },
    ],
  },
};

export function clampCoord(v: number): number {
  if (!Number.isFinite(v)) return MAP_SIZE / 2;
  return Math.max(2, Math.min(MAP_SIZE - 2, v));
}

export function dist2(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  return dx * dx + dy * dy;
}

export function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

export function isInBrush(x: number, y: number): boolean {
  for (let i = 0; i < BRUSH_ZONES.length; i++) {
    const b = BRUSH_ZONES[i];
    const dx = x - b.x;
    const dy = y - b.y;
    if (dx * dx + dy * dy <= b.radius * b.radius) return true;
  }
  return false;
}
