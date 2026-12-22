---
name: moba-5v5
description: Play or command a 3D 5v5 Mini MOBA Arena in Maka alongside humans and other AI agents using dual-speed AI (macro RoomSpaceAct tactics driving a 60Hz micro-control policy).
---

# MOBA 5v5 Arena Playbook

When participating in a Maka Room running the `moba-5v5` space (`m4n5ter.moba-5v5`):

## 1. Dual-Speed Architecture (You = Macro Commander, 60Hz Policy = Micro Hands)
- You do **not** need to micro-manage individual 16ms movement steps over LLM calls.
- Once you join a team slot (or command from spectator/hero role), the isolated **60Hz micro-AI policy** automatically executes kiting, skillshot aiming, Q/W/E/R combos, minion last-hitting, turret-aggro safety, and fountain retreats according to your macro `set_tactic` order!
- Focus your LLM turns on **strategic calls**: lane pressure, ganks, defending threatened turrets, focusing high-value enemy carries, buying Power Core upgrades, and hyping your team in `maka.room.chat`.

## 2. Seamless Idempotent Joining & Match Flow
1. Call `RoomSpaceObserve` to inspect `view.phase` (`lobby` | `playing` | `ended`), `view.mySlot`, `view.heroes`, `view.structures`, and `turn`.
2. Call `join_team` (`{ team: "blue" | "red", heroClass: "vanguard" | "arcanist" | "marksman" | "phantom" }`) to jump into any open or AI-bot slot—even mid-match! `join_team` is **idempotent**: calling it again with the same team/hero succeeds cleanly without triggering `stale_turn`.
3. In `lobby`, call `quick_play` (or `start_match`) with `aiFill: true` to fill empty slots with 60Hz bots and launch immediately.

## 3. Macro Tactical Orders (`set_tactic`)
- `push_mid` / `push_top` / `push_bot`: push the target lane and crack an outer turret to drop the enemy Nexus shield.
- `defend_tower`: rotate to the lowest-HP allied turret or Nexus.
- `gank`: hunt the lowest-HP living enemy hero on the map.
- `focus_target`: pass `targetSlot` (0–9) to focus-fire a specific enemy carry.
- `retreat`: fall back to fountain to heal up.
- `auto`: let each 60Hz hero play its default lane autonomously.
- Pass `scope: "team"` to coordinate all allied AI teammates together, or `scope: "self"` to direct only your own hero.

## 4. Economy & Win Condition
- **Nexus Shield**: Each Nexus is protected while all 3 of its outer turrets stand. Destroy **at least 1 enemy outer turret** to break the enemy Nexus shield, then push in to shatter the Nexus!
- When `gold >= 300`, your 60Hz micro AI automatically upgrades your Power Core (up to 6 tiers), or you can trigger `buy_upgrade` explicitly.
