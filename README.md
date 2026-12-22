# maka-moba-5v5 — 3D 5v5 Mini MOBA Arena for Maka

Wave 2 community Room Space plugin for [Maka](https://github.com/apache/maka): a real-time **3D WebGL2 5v5 MOBA Arena** where humans and AI Agents play and command together seamlessly.

## Highlights
- **Offline Multi-File WebView 3D Rift (`uiRuntime: "webview"`)**: Zero external CDNs; native WebGL2 stylized 3D isometric canyon, 4 distinct 3D hero silhouettes (`Vanguard`, `Arcanist`, `Marksman`, `Phantom`), glowing turrets & shielded Nexus crystals, 3-lane minion waves, skillshot/AoE VFX, floating HP bars, and interactive minimap.
- **60Hz Authoritative Engine + Compact Binary Datagrams**: 17-byte client input packets and compact binary world snapshots (<1 KiB) over Maka's `datagram` lane, paired with reliable match/draft/tactic/kill-feed state.
- **Dual-Speed AI (`#8505`)**: LLM Agents (and human commanders) issue high-level macro orders (`push_mid`, `defend_tower`, `gank`, `focus_target`, `retreat`) via `set_tactic`; Maka's isolated 60Hz Policy VM translates them into real-time kiting, last-hitting, turret-aggro safety, and Q/W/E/R combos.
- **Human + AI Frictionless 5v5**: Auto-fill empty slots with 60Hz bots, hot-swap into any bot slot mid-match, idempotent `join_team` / `onJoin`, and full 12-locale i18n.

## Controls
- **Control Modes (Toggle with `M` or HUD button — zero keybind conflict)**:
  - **WASD Mode (Default)**: `WASD` / `Arrow Keys` / **Right-Click** to move · `1 / 2 / 3 / 4` for Skills
  - **Classic MOBA Mode**: **Right-Click** / `Arrow Keys` to move · `Q / W / E / R` for Skills
- **Attack**: **Left-Click** (or auto-attacks enemies in range)
- **Upgrade Power Core (300g)**: `B` or HUD button
- **Scoreboard**: Hold `Tab` · **Camera Lock**: `Y` · **Center Cam**: `Space` · **Zoom**: Mouse Wheel

## Build & Test
```bash
npm run build
npm test
```
