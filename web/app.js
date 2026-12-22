/*
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.
 */

import {
  FEED_KIND_KILL,
  FEED_KIND_NEXUS,
  FEED_KIND_TURRET,
  INPUT_FLAG_ATTACK,
  INPUT_FLAG_SKILL_E,
  INPUT_FLAG_SKILL_Q,
  INPUT_FLAG_SKILL_R,
  INPUT_FLAG_SKILL_W,
  INPUT_FLAG_SYNC,
  decodeWorldSnapshot,
  encodeClientInput,
} from './protocol.js';
import { getMessages, normalizeLocale } from './i18n.js';
import { MobaRenderer3D } from './renderer3d.js';

const HERO_IDS = ['vanguard', 'arcanist', 'marksman', 'phantom'];
const HERO_GLYPHS = { vanguard: 'VG', arcanist: 'AR', marksman: 'MK', phantom: 'PH' };
const TACTIC_ORDER = ['auto', 'push_mid', 'push_top', 'push_bot', 'defend_tower', 'gank', 'retreat'];

function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function escapeHtml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function createMobaWebApp(options = {}) {
  const win = options.window ?? (typeof window !== 'undefined' ? window : null);
  const doc = options.document ?? (typeof document !== 'undefined' ? document : null);
  const bridge = options.bridge ?? win?.SpaceBridge ?? null;

  let locale = normalizeLocale(bridge?.hostContext?.locale ?? 'en');
  let msg = getMessages(locale);

  let reliableView = null;
  let currentTurn = '';
  let worldSnapshot = null;
  let selectedHeroClass = 'marksman';
  let activeTactic = 'auto';
  let controlMode = options.controlMode === 'moba' ? 'moba' : 'wasd'; // 'wasd' (WASD+1-4) | 'moba' (RMB+QWER)
  let lobbyOpen = true;
  let camLocked = true;
  let camZoom = 46;
  let camFreeX = 60;
  let camFreeY = 60;
  let aimingSkill = null;
  let aimWorld = { x: 60, y: 60 };
  let moveTarget = null;
  let moveMarker = null;
  let pendingSkillFlags = 0;
  let attackHeld = false;
  let keysHeld = new Set();
  let inputSeq = 0;
  let reqSeq = 0;
  let lastSeenFeedSeq = 0;
  let toastTimer = null;
  let rafId = 0;
  let inputTimer = null;
  let destroyed = false;

  const $ = (id) => (doc ? doc.getElementById(id) : null);

  const glCanvas = $('gl-canvas');
  const overlayCanvas = $('overlay-canvas');
  const minimapCanvas = $('minimap-canvas');

  const renderer =
    options.renderer !== undefined
      ? options.renderer
      : glCanvas && overlayCanvas
        ? new MobaRenderer3D(glCanvas, overlayCanvas, minimapCanvas)
        : null;

  function sendAction(action, params = {}) {
    if (!bridge) return;
    reqSeq += 1;
    bridge.send({
      type: 'action',
      requestId: `moba-${reqSeq}`,
      action,
      params,
      turn: currentTurn || undefined,
    });
  }

  function showToast(text) {
    const el = $('toast');
    if (!el) return;
    el.textContent = text;
    el.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  function pushFeedBanner(text, teamClass) {
    const feedEl = $('kill-feed');
    if (!feedEl || !doc) return;
    const item = doc.createElement('div');
    item.className = `feed-item ${teamClass || ''}`;
    item.textContent = text;
    feedEl.prepend(item);
    while (feedEl.children.length > 5) {
      feedEl.removeChild(feedEl.lastChild);
    }
    setTimeout(() => {
      if (item.parentNode === feedEl) feedEl.removeChild(item);
    }, 5200);
  }

  function getMySlot() {
    return reliableView ? reliableView.mySlot : null;
  }

  function getMyHeroLive() {
    const slot = getMySlot();
    if (slot === null) return null;
    if (worldSnapshot?.heroes?.[slot]) return worldSnapshot.heroes[slot];
    return reliableView?.heroes?.[slot] ?? null;
  }

  function applyStaticStrings() {
    if (!doc) return;
    const setText = (id, val) => {
      const el = $(id);
      if (el) el.textContent = val;
    };
    setText('lobby-title', msg.title);
    setText('lobby-subtitle', msg.subtitle);
    setText('hero-picker-label', msg.pickHero);
    setText('blue-team-title', msg.blueTeam);
    setText('red-team-title', msg.redTeam);
    setText('btn-join-blue', msg.joinBlue);
    setText('btn-join-red', msg.joinRed);
    setText('btn-leave-slot', msg.leaveSlot);
    setText('btn-start-match', msg.startMatch);
    setText('btn-quick-play', msg.quickPlay);
    setText('btn-rematch', msg.rematch);
    setText('btn-back-lobby', msg.lobby);
    setText('btn-scoreboard', msg.scoreboard);
    setText('tactics-label', msg.tacticsTitle);
    setText('upgrade-label', `${msg.upgradePower} (${msg.upgradeCost})`);
    setText('controls-hint', controlMode === 'moba' ? msg.controlsHintMoba : msg.controlsHint);
    setText('sb-title', msg.scoreboard);

    const btnLobby = $('btn-lobby-toggle');
    if (btnLobby) btnLobby.textContent = msg.lobby;
    const btnMode = $('btn-control-mode');
    if (btnMode) btnMode.textContent = controlMode === 'moba' ? msg.modeMoba : msg.modeWasd;
    const btnCam = $('btn-cam-lock');
    if (btnCam) btnCam.textContent = camLocked ? msg.camLock : msg.camFree;

    const keyLabels = controlMode === 'moba' ? ['Q', 'W', 'E', 'R'] : ['1', '2', '3', '4'];
    doc.querySelectorAll('.skill-btn').forEach((btn, idx) => {
      const keyEl = btn.querySelector('.skill-key');
      if (keyEl) keyEl.textContent = keyLabels[idx] ?? '';
    });

    renderHeroCards();
    renderTacticButtons();
    renderLobbySlots();
    renderAllUI();
  }

  function renderHeroCards() {
    const container = $('hero-cards');
    if (!container || !doc) return;
    container.innerHTML = '';
    for (const id of HERO_IDS) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = `hero-card ${selectedHeroClass === id ? 'selected' : ''}`;
      btn.innerHTML = `<div class="hero-card-title">${msg.heroes[id]}</div><div class="hero-card-role">${msg.heroRoles[id]}</div>`;
      btn.addEventListener('click', () => {
        selectedHeroClass = id;
        renderHeroCards();
        if (getMySlot() !== null) {
          sendAction('join_team', { heroClass: id });
        }
      });
      container.appendChild(btn);
    }
  }

  function renderTacticButtons() {
    const container = $('tactics-buttons');
    if (!container || !doc) return;
    container.innerHTML = '';
    for (const tid of TACTIC_ORDER) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = `tactic-btn ${activeTactic === tid ? 'active' : ''}`;
      btn.textContent = msg.tactics[tid];
      btn.addEventListener('click', () => {
        activeTactic = tid;
        renderTacticButtons();
        sendAction('set_tactic', { tactic: tid, scope: 'team' });
      });
      container.appendChild(btn);
    }
  }

  function renderLobbySlots() {
    if (!doc || !reliableView) return;
    const blueBox = $('blue-slots');
    const redBox = $('red-slots');
    if (!blueBox || !redBox) return;

    const mySlot = reliableView.mySlot;
    const renderTeam = (box, start, end) => {
      box.innerHTML = '';
      for (let i = start; i < end; i++) {
        const h = reliableView.heroes[i];
        const row = doc.createElement('div');
        row.className = `slot-row ${mySlot === i ? 'mine' : ''}`;

        const tagClass =
          mySlot === i
            ? 'you'
            : h.controller === 'agent'
              ? 'agent'
              : h.controller === 'bot'
                ? 'bot'
                : h.controller === 'human'
                  ? 'human'
                  : 'empty';
        const tagText =
          mySlot === i
            ? msg.youTag
            : h.controller === 'agent'
              ? msg.aiTag
              : h.controller === 'bot'
                ? msg.botTag
                : h.controller === 'human'
                  ? msg.humanTag
                  : msg.emptySlot;

        const nameText = h.controller === 'empty' ? `#${(i % 5) + 1} ${msg.emptySlot}` : h.displayName;
        const heroLabel = msg.heroes[h.heroClass] ?? h.heroClass;
        row.innerHTML = `
          <div class="slot-left">
            <span class="tag ${tagClass}">${escapeHtml(tagText)}</span>
            <span class="slot-name">${escapeHtml(nameText)}</span>
          </div>
          <span class="slot-hero">${escapeHtml(heroLabel)}</span>
        `;
        row.addEventListener('click', () => {
          sendAction('join_team', { slotIndex: i, heroClass: selectedHeroClass });
        });
        box.appendChild(row);
      }
    };
    renderTeam(blueBox, 0, 5);
    renderTeam(redBox, 5, 10);

    const btnAi = $('btn-ai-fill');
    if (btnAi) {
      btnAi.textContent = reliableView.aiFill ? msg.aiFillOn : msg.aiFillOff;
      btnAi.classList.toggle('active', Boolean(reliableView.aiFill));
    }
    const btnLeave = $('btn-leave-slot');
    if (btnLeave) btnLeave.classList.toggle('hidden', mySlot === null);
    const btnClose = $('btn-lobby-close');
    if (btnClose) btnClose.classList.toggle('hidden', reliableView.phase !== 'playing');
  }

  function renderScoreboardModal() {
    const content = $('sb-content');
    if (!content || !reliableView || !doc) return;
    const blueKills = worldSnapshot?.blueKills ?? reliableView.blueKills;
    const redKills = worldSnapshot?.redKills ?? reliableView.redKills;
    const sbScore = $('sb-score');
    if (sbScore) sbScore.textContent = `${blueKills} — ${redKills}`;

    const buildTable = (start, end, teamTitle) => {
      let rows = '';
      for (let i = start; i < end; i++) {
        const meta = reliableView.heroes[i];
        const live = worldSnapshot?.heroes?.[i];
        const lv = live?.level ?? meta.level;
        const k = live?.kills ?? meta.kills;
        const d = live?.deaths ?? meta.deaths;
        const a = live?.assists ?? meta.assists;
        const cs = live?.cs ?? meta.cs;
        const gold = live?.gold ?? meta.gold;
        rows += `<tr>
          <td><strong>${escapeHtml(meta.displayName)}</strong> <span class="slot-hero">${escapeHtml(msg.heroes[meta.heroClass])}</span></td>
          <td>${lv}</td>
          <td>${k}/${d}/${a}</td>
          <td>${cs}</td>
          <td>${gold}</td>
        </tr>`;
      }
      return `<div>
        <div class="section-label">${teamTitle}</div>
        <table class="sb-team-table">
          <thead><tr><th>Hero</th><th>${msg.level}</th><th>${msg.kills}/${msg.deaths}/${msg.assists}</th><th>${msg.cs}</th><th>${msg.gold}</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
    };
    content.innerHTML = buildTable(0, 5, msg.blueTeam) + buildTable(5, 10, msg.redTeam);
  }

  function renderVictoryModal() {
    const modal = $('victory-modal');
    if (!modal || !reliableView) return;
    const phase = worldSnapshot?.phase ?? reliableView.phase;
    if (phase !== 'ended') {
      modal.classList.add('hidden');
      return;
    }
    modal.classList.remove('hidden');
    const winner = worldSnapshot?.winner ?? reliableView.winner ?? 'blue';
    const banner = $('victory-banner');
    if (banner) {
      const myTeam = reliableView.myTeam;
      banner.textContent = myTeam ? (myTeam === winner ? msg.victory : msg.defeat) : winner === 'blue' ? msg.blueWins : msg.redWins;
      banner.className = `victory-banner ${winner}`;
    }
    const sub = $('victory-sub');
    if (sub) sub.textContent = winner === 'blue' ? msg.blueWins : msg.redWins;

    const mvpBox = $('mvp-box');
    if (mvpBox && reliableView.mvpSlot !== null) {
      const mvp = reliableView.heroes[reliableView.mvpSlot];
      if (mvp) {
        mvpBox.innerHTML = `<div class="section-label">${escapeHtml(msg.mvp)}</div>
          <div style="font-size:16px;font-weight:800;margin:4px 0;">${escapeHtml(mvp.displayName)} · ${escapeHtml(msg.heroes[mvp.heroClass])}</div>
          <div style="color:#cbd5e1;">${mvp.kills}/${mvp.deaths}/${mvp.assists} · ${msg.cs} ${mvp.cs} · ${msg.gold} ${mvp.gold}</div>`;
      }
    }
  }

  function renderAllUI() {
    if (!doc) return;
    const phase = worldSnapshot?.phase ?? reliableView?.phase ?? 'lobby';
    const blueKills = worldSnapshot?.blueKills ?? reliableView?.blueKills ?? 0;
    const redKills = worldSnapshot?.redKills ?? reliableView?.redKills ?? 0;
    const timerSec = worldSnapshot?.matchTimeSec ?? reliableView?.matchTimeSec ?? 0;

    const bk = $('score-blue-kills');
    const rk = $('score-red-kills');
    const mt = $('match-timer');
    const pb = $('phase-badge');
    if (bk) bk.textContent = String(blueKills);
    if (rk) rk.textContent = String(redKills);
    if (mt) mt.textContent = formatClock(timerSec);
    if (pb) pb.textContent = phase === 'playing' ? msg.playing : phase === 'ended' ? msg.ended : msg.lobby;

    // Turret pips
    const structs = worldSnapshot?.structures ?? reliableView?.structures ?? [];
    const renderPips = (el, ids, cls) => {
      if (!el) return;
      el.innerHTML = ids
        .map((id) => `<span class="turret-pip ${structs[id]?.hp > 0 ? cls : 'dead'}"></span>`)
        .join('');
    };
    renderPips($('score-blue-turrets'), [1, 2, 3], 'blue');
    renderPips($('score-red-turrets'), [5, 6, 7], 'red');

    // Nexus shield status banner when playing
    const nexusBanner = $('nexus-banner');
    if (nexusBanner) {
      if (phase === 'playing') {
        const myTeam = reliableView?.myTeam ?? 'blue';
        const enemyShielded = myTeam === 'blue'
          ? (worldSnapshot?.redNexusShielded ?? reliableView?.redNexusShielded)
          : (worldSnapshot?.blueNexusShielded ?? reliableView?.blueNexusShielded);
        nexusBanner.textContent = enemyShielded ? msg.nexusShielded : msg.nexusExposed;
        nexusBanner.classList.remove('hidden');
      } else {
        nexusBanner.classList.add('hidden');
      }
    }

    // Lobby modal visibility
    const lobbyModal = $('lobby-modal');
    if (lobbyModal) {
      const showLobby = phase === 'lobby' || (phase === 'playing' && lobbyOpen);
      lobbyModal.classList.toggle('hidden', !showLobby);
    }

    // Bottom hero action bar
    const mySlot = getMySlot();
    const myLive = getMyHeroLive();
    const myMeta = mySlot !== null ? reliableView?.heroes?.[mySlot] : null;
    const badge = $('my-hero-badge');
    const nameEl = $('my-hero-name');
    const lvEl = $('my-hero-level');
    const hpFill = $('my-hp-fill');
    const shieldFill = $('my-shield-fill');
    const hpText = $('my-hp-text');
    const goldEl = $('my-gold');
    const upgBtn = $('btn-upgrade');
    const upgCount = $('upgrade-count');
    const respawnBanner = $('respawn-banner');

    if (myLive && myMeta) {
      const hClass = myMeta.heroClass;
      if (badge) {
        badge.textContent = HERO_GLYPHS[hClass] ?? 'H';
        badge.className = `hero-class-badge ${myMeta.team}`;
      }
      if (nameEl) nameEl.textContent = `${myMeta.displayName} · ${msg.heroes[hClass]}`;
      if (lvEl) lvEl.textContent = `${msg.level} ${myLive.level}`;
      const pct = Math.max(0, Math.min(100, (myLive.hp / Math.max(1, myLive.maxHp)) * 100));
      const spct = Math.max(0, Math.min(100, ((myLive.shield || 0) / Math.max(1, myLive.maxHp)) * 100));
      if (hpFill) hpFill.style.width = `${pct}%`;
      if (shieldFill) shieldFill.style.width = `${spct}%`;
      if (hpText) hpText.textContent = `${Math.round(myLive.hp)} / ${Math.round(myLive.maxHp)}`;
      if (goldEl) goldEl.textContent = String(myLive.gold);
      const upgrades = myLive.upgrades ?? myMeta.upgrades ?? 0;
      if (upgCount) upgCount.textContent = `${upgrades}/6`;
      if (upgBtn) upgBtn.disabled = phase !== 'playing' || myLive.gold < 300 || upgrades >= 6;

      const skillNames = msg.skills[hClass] ?? ['Q', 'W', 'E', 'R'];
      const skillBtns = doc.querySelectorAll('.skill-btn');
      skillBtns.forEach((btn, idx) => {
        const nm = btn.querySelector('.skill-name');
        const cdEl = btn.querySelector('.skill-cd');
        if (nm) nm.textContent = skillNames[idx] ?? '';
        const cd = myLive.cooldowns?.[idx] ?? 0;
        btn.classList.toggle('on-cd', cd > 0.05);
        btn.classList.toggle('aiming', aimingSkill === idx);
        if (cdEl) {
          if (cd > 0.05) {
            cdEl.textContent = cd >= 1 ? String(Math.ceil(cd)) : cd.toFixed(1);
            cdEl.classList.remove('hidden');
          } else {
            cdEl.classList.add('hidden');
          }
        }
      });

      if (respawnBanner) {
        if (!myLive.alive && phase === 'playing') {
          respawnBanner.textContent = `${msg.respawning} ${(myLive.respawnSec || 0).toFixed(1)}s`;
          respawnBanner.classList.remove('hidden');
        } else {
          respawnBanner.classList.add('hidden');
        }
      }
    } else {
      if (badge) badge.textContent = '👁';
      if (nameEl) nameEl.textContent = msg.spectator;
      if (lvEl) lvEl.textContent = '';
      if (hpText) hpText.textContent = '-- / --';
      if (upgBtn) upgBtn.disabled = true;
      if (respawnBanner) respawnBanner.classList.add('hidden');
    }

    renderVictoryModal();
  }

  function handleFeedFromSnapshot(snap) {
    if (!snap?.feed || snap.feed.seq === 0 || snap.feed.seq === lastSeenFeedSeq) return;
    lastSeenFeedSeq = snap.feed.seq;
    const f = snap.feed;
    const heroes = reliableView?.heroes ?? [];
    if (f.kind === FEED_KIND_KILL) {
      const killer = heroes[f.actorSlot]?.displayName ?? (f.teamIdx === 0 ? msg.blueTeam : msg.redTeam);
      const victim = heroes[f.targetSlot]?.displayName ?? `Hero #${f.targetSlot + 1}`;
      const base = msg.killedEvent.replace('{killer}', killer).replace('{victim}', victim);
      const suffix = f.streak >= 3 ? ` · ${msg.tripleKill}` : f.streak === 2 ? ` · ${msg.doubleKill}` : '';
      pushFeedBanner(base + suffix, f.teamIdx === 0 ? 'blue' : 'red');
    } else if (f.kind === FEED_KIND_TURRET) {
      const teamLabel = f.teamIdx === 0 ? msg.blueTeam : msg.redTeam;
      pushFeedBanner(msg.turretDestroyed.replace('{team}', teamLabel), f.teamIdx === 0 ? 'red' : 'blue');
    } else if (f.kind === FEED_KIND_NEXUS) {
      const teamLabel = f.teamIdx === 0 ? msg.blueTeam : msg.redTeam;
      pushFeedBanner(msg.nexusDestroyed.replace('{team}', teamLabel), f.teamIdx === 0 ? 'red' : 'blue');
    }
  }

  function sendInputDatagram() {
    if (!bridge || !reliableView || reliableView.phase !== 'playing') return;
    let dx = 0;
    let dy = 0;
    // Camera looks along (+X, +Z) with screen-right = (-X, +Z) in right-handed WebGL space.
    // In 'wasd' mode both WASD and Arrow keys move; in 'moba' mode only Arrow keys & RMB move (Q/W/E/R cast skills).
    const useWasd = controlMode === 'wasd';
    const up = (useWasd && keysHeld.has('KeyW')) || keysHeld.has('ArrowUp');
    const down = (useWasd && keysHeld.has('KeyS')) || keysHeld.has('ArrowDown');
    const left = (useWasd && keysHeld.has('KeyA')) || keysHeld.has('ArrowLeft');
    const right = (useWasd && keysHeld.has('KeyD')) || keysHeld.has('ArrowRight');
    if (up) { dx += 0.707; dy += 0.707; }
    if (down) { dx -= 0.707; dy -= 0.707; }
    if (right) { dx -= 0.707; dy += 0.707; }
    if (left) { dx += 0.707; dy -= 0.707; }
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }

    let flags = pendingSkillFlags | INPUT_FLAG_SYNC;
    if (attackHeld) flags |= INPUT_FLAG_ATTACK;
    pendingSkillFlags = 0;

    if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
      moveTarget = null;
    }

    inputSeq = (inputSeq + 1) & 0xffff;
    const pkt = encodeClientInput({
      seq: inputSeq,
      moveDirX: dx,
      moveDirY: dy,
      moveTargetX: moveTarget ? moveTarget.x : null,
      moveTargetY: moveTarget ? moveTarget.y : null,
      aimX: aimWorld.x,
      aimY: aimWorld.y,
      flags,
    });
    bridge.sendBinary(pkt);
  }

  function onHostMessage(message) {
    if (!message || typeof message !== 'object') return;
    if (message.type === 'host_context') {
      if (typeof message.locale === 'string') {
        locale = normalizeLocale(message.locale);
        msg = getMessages(locale);
        applyStaticStrings();
      }
      return;
    }
    if (message.type === 'snapshot') {
      const prevPhase = reliableView?.phase;
      const prevMatchId = reliableView?.matchId;
      reliableView = message.view;
      currentTurn = message.turn ?? '';

      // Evict stale binary snapshot whenever phase or matchId transitions (prevents ended->lobby lockup).
      if (
        reliableView?.phase === 'lobby' ||
        prevPhase !== reliableView?.phase ||
        prevMatchId !== reliableView?.matchId
      ) {
        worldSnapshot = null;
        if (reliableView?.phase === 'lobby' || prevMatchId !== reliableView?.matchId) {
          lastSeenFeedSeq = 0;
          moveTarget = null;
          pendingSkillFlags = 0;
        }
      }

      if (prevPhase !== 'playing' && reliableView?.phase === 'playing') {
        lobbyOpen = false;
        const mine = getMyHeroLive();
        if (mine && renderer) renderer.updateCamera(mine.x, mine.y, camZoom, true);
      }
      if (reliableView?.phase === 'lobby') {
        lobbyOpen = true;
      }
      const myMeta = reliableView?.mySlot !== null ? reliableView?.heroes?.[reliableView.mySlot] : null;
      if (myMeta) {
        selectedHeroClass = myMeta.heroClass;
        activeTactic = myMeta.tactic;
      }
      renderHeroCards();
      renderTacticButtons();
      renderLobbySlots();
      renderAllUI();
      return;
    }
    if (message.type === 'action_result') {
      if (!message.ok) {
        const errKey = message.error;
        const mapped =
          errKey === 'team_full'
            ? msg.errors.teamFull
            : errKey === 'not_enough_gold'
              ? msg.errors.notEnoughGold
              : errKey === 'max_upgrades'
                ? msg.errors.maxUpgrades
                : errKey === 'not_in_slot'
                  ? msg.errors.notInSlot
                  : message.code === 'stale_turn'
                    ? msg.errors.staleTurn
                    : message.error || 'Action failed';
        showToast(mapped);
      }
      return;
    }
    if (message.type === 'event') {
      if (message.kind === 'tactic_changed' && message.payload?.tactic) {
        const label = msg.tactics[message.payload.tactic] ?? message.payload.tactic;
        showToast(`${message.payload.by}: ${label}`);
      }
    }
  }

  function onHostBinary(bytes) {
    const snap = decodeWorldSnapshot(bytes);
    if (!snap) return;
    if (reliableView) {
      // Drop stale binary frames from an older match, or non-matching phases once reliable state is lobby/ended.
      if (typeof snap.matchId === 'number' && snap.matchId !== (reliableView.matchId & 0xff)) {
        return;
      }
      if (reliableView.phase === 'lobby' && snap.phase !== 'lobby') {
        return;
      }
      if (reliableView.phase === 'ended' && snap.phase !== 'ended') {
        return;
      }
    }
    if (worldSnapshot && worldSnapshot.matchId === snap.matchId) {
      if (worldSnapshot.phase === 'ended' && snap.phase !== 'ended') {
        return;
      }
      if (snap.tick < worldSnapshot.tick) {
        return;
      }
    }
    const prevPhase = worldSnapshot?.phase ?? reliableView?.phase;
    worldSnapshot = snap;
    handleFeedFromSnapshot(snap);
    if (prevPhase && prevPhase !== snap.phase && bridge) {
      bridge.send({ type: 'observe' });
    }
    renderAllUI();
  }

  function setControlMode(nextMode) {
    controlMode = nextMode === 'moba' ? 'moba' : 'wasd';
    applyStaticStrings();
  }

  function castSkillIndex(idx) {
    const bit = [INPUT_FLAG_SKILL_Q, INPUT_FLAG_SKILL_W, INPUT_FLAG_SKILL_E, INPUT_FLAG_SKILL_R][idx];
    if (!bit) return;
    pendingSkillFlags |= bit;
    aimingSkill = null;
    sendInputDatagram();
  }

  function bindEvents() {
    if (!doc || !win) return;

    const onResize = () => {
      if (renderer) renderer.resize(win.innerWidth, win.innerHeight);
    };
    win.addEventListener('resize', onResize);
    onResize();

    $('btn-join-blue')?.addEventListener('click', () => sendAction('join_team', { team: 'blue', heroClass: selectedHeroClass }));
    $('btn-join-red')?.addEventListener('click', () => sendAction('join_team', { team: 'red', heroClass: selectedHeroClass }));
    $('btn-leave-slot')?.addEventListener('click', () => sendAction('leave_slot', {}));
    $('btn-ai-fill')?.addEventListener('click', () => sendAction('toggle_ai_fill', { enabled: !(reliableView?.aiFill ?? true) }));
    $('btn-start-match')?.addEventListener('click', () => {
      lobbyOpen = false;
      sendAction('start_match', {});
    });
    $('btn-quick-play')?.addEventListener('click', () => {
      lobbyOpen = false;
      sendAction('quick_play', { heroClass: selectedHeroClass });
    });
    $('btn-rematch')?.addEventListener('click', () => {
      lobbyOpen = false;
      sendAction('start_match', {});
    });
    $('btn-back-lobby')?.addEventListener('click', () => {
      lobbyOpen = true;
      sendAction('reset_match', {});
    });
    $('btn-upgrade')?.addEventListener('click', () => sendAction('buy_upgrade', {}));
    $('btn-lobby-toggle')?.addEventListener('click', () => {
      lobbyOpen = !lobbyOpen;
      renderAllUI();
    });
    $('btn-lobby-close')?.addEventListener('click', () => {
      lobbyOpen = false;
      renderAllUI();
    });
    $('btn-control-mode')?.addEventListener('click', () => {
      setControlMode(controlMode === 'wasd' ? 'moba' : 'wasd');
    });
    $('btn-cam-lock')?.addEventListener('click', () => {
      camLocked = !camLocked;
      const btn = $('btn-cam-lock');
      if (btn) btn.textContent = camLocked ? msg.camLock : msg.camFree;
    });
    $('btn-scoreboard')?.addEventListener('click', () => {
      const m = $('scoreboard-modal');
      if (!m) return;
      m.classList.toggle('hidden');
      if (!m.classList.contains('hidden')) renderScoreboardModal();
    });

    doc.querySelectorAll('.skill-btn').forEach((btn, idx) => {
      btn.addEventListener('mouseenter', () => { aimingSkill = idx; });
      btn.addEventListener('mouseleave', () => { if (aimingSkill === idx) aimingSkill = null; });
      btn.addEventListener('click', () => castSkillIndex(idx));
    });

    // Canvas mouse controls (Right-click move, Left-click attack/cast, Wheel zoom)
    if (glCanvas) {
      glCanvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
      glCanvas.addEventListener('mousemove', (ev) => {
        if (!renderer) return;
        const rect = glCanvas.getBoundingClientRect();
        aimWorld = renderer.screenToWorld(ev.clientX - rect.left, ev.clientY - rect.top);
      });
      glCanvas.addEventListener('mousedown', (ev) => {
        if (!renderer) return;
        const rect = glCanvas.getBoundingClientRect();
        const worldPt = renderer.screenToWorld(ev.clientX - rect.left, ev.clientY - rect.top);
        aimWorld = worldPt;
        if (ev.button === 2) {
          moveTarget = worldPt;
          moveMarker = { x: worldPt.x, y: worldPt.y, at: performance.now() / 1000 };
          sendInputDatagram();
        } else if (ev.button === 0) {
          if (aimingSkill !== null) {
            castSkillIndex(aimingSkill);
          } else {
            attackHeld = true;
            sendInputDatagram();
          }
        }
      });
      win.addEventListener('mouseup', (ev) => {
        if (ev.button === 0) attackHeld = false;
      });
      glCanvas.addEventListener('wheel', (ev) => {
        ev.preventDefault();
        camZoom = Math.max(26, Math.min(76, camZoom + ev.deltaY * 0.04));
      }, { passive: false });
    }

    // Minimap click-pan & right-click move
    if (minimapCanvas) {
      minimapCanvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
      minimapCanvas.addEventListener('mousedown', (ev) => {
        const rect = minimapCanvas.getBoundingClientRect();
        const wx = ((ev.clientX - rect.left) / rect.width) * 120;
        const wy = (1 - (ev.clientY - rect.top) / rect.height) * 120;
        if (ev.button === 2) {
          moveTarget = { x: wx, y: wy };
          moveMarker = { x: wx, y: wy, at: performance.now() / 1000 };
          sendInputDatagram();
        } else {
          camLocked = false;
          camFreeX = wx;
          camFreeY = wy;
          const btn = $('btn-cam-lock');
          if (btn) btn.textContent = msg.camFree;
        }
      });
    }

    // Keyboard controls
    win.addEventListener('keydown', (ev) => {
      if (ev.code === 'Tab') {
        ev.preventDefault();
        const m = $('scoreboard-modal');
        if (m) {
          m.classList.remove('hidden');
          renderScoreboardModal();
        }
        return;
      }
      if (ev.repeat) return;
      keysHeld.add(ev.code);
      if (ev.code === 'KeyM') {
        setControlMode(controlMode === 'wasd' ? 'moba' : 'wasd');
        return;
      }
      if (controlMode === 'moba') {
        if (ev.code === 'KeyQ' || ev.code === 'Digit1') castSkillIndex(0);
        else if (ev.code === 'KeyW' || ev.code === 'Digit2') castSkillIndex(1);
        else if (ev.code === 'KeyE' || ev.code === 'Digit3') castSkillIndex(2);
        else if (ev.code === 'KeyR' || ev.code === 'Digit4') castSkillIndex(3);
      } else {
        // WASD mode: W/A/S/D strictly move (zero conflict with skills); 1/2/3/4 cast skills.
        if (ev.code === 'Digit1') castSkillIndex(0);
        else if (ev.code === 'Digit2') castSkillIndex(1);
        else if (ev.code === 'Digit3') castSkillIndex(2);
        else if (ev.code === 'Digit4') castSkillIndex(3);
      }
      if (ev.code === 'KeyB') sendAction('buy_upgrade', {});
      else if (ev.code === 'KeyY') {
        camLocked = !camLocked;
        const btn = $('btn-cam-lock');
        if (btn) btn.textContent = camLocked ? msg.camLock : msg.camFree;
      } else if (ev.code === 'Space') {
        const mine = getMyHeroLive();
        if (mine) {
          camFreeX = mine.x;
          camFreeY = mine.y;
          if (renderer) renderer.updateCamera(mine.x, mine.y, camZoom, false);
        }
      }
    });

    win.addEventListener('keyup', (ev) => {
      keysHeld.delete(ev.code);
      if (ev.code === 'Tab') {
        $('scoreboard-modal')?.classList.add('hidden');
      }
    });
  }

  function frameLoop() {
    if (destroyed) return;
    const nowSec = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    const myHero = getMyHeroLive();
    if (renderer) {
      let targetX = camFreeX;
      let targetY = camFreeY;
      if (reliableView?.phase === 'lobby') {
        // Gentle orbital vista over mid-lane river while in lobby
        targetX = 60 + Math.cos(nowSec * 0.16) * 14;
        targetY = 60 + Math.sin(nowSec * 0.16) * 14;
      } else if (camLocked && myHero) {
        targetX = myHero.x;
        targetY = myHero.y;
        camFreeX = targetX;
        camFreeY = targetY;
      }
      renderer.updateCamera(targetX, targetY, camZoom);
      renderer.render(
        worldSnapshot ?? reliableView,
        {
          mySlot: getMySlot(),
          metaHeroes: reliableView?.heroes ?? [],
          aimingSkill,
          aimWorld,
          moveMarker,
          msg,
        },
        nowSec,
      );
    }
    if (win && typeof win.requestAnimationFrame === 'function') {
      rafId = win.requestAnimationFrame(frameLoop);
    }
  }

  const unsubMsg = bridge ? bridge.onMessage(onHostMessage) : null;
  const unsubBin = bridge ? bridge.onBinary(onHostBinary) : null;

  applyStaticStrings();
  bindEvents();

  if (bridge) {
    bridge.ready();
    bridge.send({ type: 'ready' });
  }

  if (win && typeof win.setInterval === 'function' && !options.disableLoops) {
    inputTimer = win.setInterval(sendInputDatagram, 16);
  }
  if (win && typeof win.requestAnimationFrame === 'function' && !options.disableLoops) {
    rafId = win.requestAnimationFrame(frameLoop);
  }

  return {
    getLocale: () => locale,
    getControlMode: () => controlMode,
    setControlMode,
    getView: () => reliableView,
    getSnapshot: () => worldSnapshot,
    sendAction,
    sendInputDatagram,
    castSkillIndex,
    destroy() {
      destroyed = true;
      if (inputTimer && win) win.clearInterval(inputTimer);
      if (rafId && win && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(rafId);
      if (typeof unsubMsg === 'function') unsubMsg();
      if (typeof unsubBin === 'function') unsubBin();
    },
  };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && !window.__MOBA_TEST_MODE__) {
  createMobaWebApp();
}
