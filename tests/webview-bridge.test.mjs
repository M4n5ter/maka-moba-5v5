import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { space } from '../src/room.host.ts';
import {
  INPUT_FLAG_SKILL_W,
  decodeClientInput,
  encodeWorldSnapshot,
} from '../src/engine/datagram.ts';

const ROOT = path.resolve(import.meta.dirname, '..');

function createMockSpaceBridge(runtime, seat) {
  const msgListeners = [];
  const binListeners = [];
  const hostContext = { locale: 'en', theme: 'dark', spaceId: 'moba-5v5', roomId: 'room-wv', runtime: 'webview' };
  let readyCalled = false;

  const deliverEnvelope = (env) => {
    const snap = env.snapshots?.get(seat.seatId);
    if (snap) msgListeners.forEach((cb) => cb(snap));
    const evs = env.events?.get(seat.seatId) ?? [];
    for (const ev of evs) msgListeners.forEach((cb) => cb(ev));
    for (const pkt of env.datagrams ?? []) {
      if (pkt.recipients === 'all' || pkt.recipients.includes(seat.seatId)) {
        binListeners.forEach((cb) => cb(new Uint8Array(pkt.bytes)));
      }
    }
  };

  return {
    get readyCalled() { return readyCalled; },
    get hostContext() { return { ...hostContext }; },
    ready() { readyCalled = true; },
    send(payload) {
      if (payload.type === 'ready' || payload.type === 'observe') {
        const snap = runtime.observe(seat.seatId);
        if (snap) msgListeners.forEach((cb) => cb(snap));
      } else if (payload.type === 'action') {
        const res = runtime.act(seat.seatId, {
          requestId: payload.requestId,
          action: payload.action,
          params: payload.params,
          turn: payload.turn,
        });
        msgListeners.forEach((cb) => cb(res.reply));
        deliverEnvelope(res);
      }
    },
    sendBinary(bytes) {
      const packets = runtime.datagram(seat.seatId, bytes);
      for (const pkt of packets) {
        if (pkt.recipients === 'all' || pkt.recipients.includes(seat.seatId)) {
          binListeners.forEach((cb) => cb(new Uint8Array(pkt.bytes)));
        }
      }
    },
    onMessage(cb) {
      msgListeners.push(cb);
      return () => {};
    },
    onBinary(cb) {
      binListeners.push(cb);
      return () => {};
    },
    pushHostContext(locale) {
      hostContext.locale = locale;
      msgListeners.forEach((cb) => cb({ type: 'host_context', locale }));
    },
  };
}

test('WebView app.js integrates end-to-end with window.SpaceBridge (reliable, 60Hz binary, locale, skills)', async () => {
  if (!fs.existsSync(path.join(ROOT, 'web/protocol.js'))) {
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/build.mjs')], {
      cwd: ROOT,
      env: { ...process.env, MAKA_STANDALONE_PACK: '1' },
      stdio: 'pipe',
    });
  }

  const { createMobaWebApp } = await import('../web/app.js');

  let clock = 10000;
  const runtime = space.createRuntime({
    roomId: 'room-wv',
    spaceId: 'moba-5v5',
    config: { aiFill: true },
    now: () => clock,
  });
  const humanSeat = {
    seatId: 'wv-human',
    actorId: 'a-wv',
    memberId: 'm-wv',
    displayName: 'PlayerOne',
    kind: 'human',
  };
  runtime.join(humanSeat);

  const bridge = createMockSpaceBridge(runtime, humanSeat);
  const app = createMobaWebApp({
    bridge,
    window: null,
    document: null,
    renderer: null,
    disableLoops: true,
  });

  // 1. Handshake & initial lobby snapshot
  assert.equal(bridge.readyCalled, true);
  assert.equal(app.getView()?.phase, 'lobby');
  assert.equal(app.getLocale(), 'en');

  // 2. Live host_context locale switch
  bridge.pushHostContext('zh-CN');
  assert.equal(app.getLocale(), 'zh-CN');
  bridge.pushHostContext('ja');
  assert.equal(app.getLocale(), 'ja');

  // 3. Quick Play 5v5 transitions to playing & streams binary WorldSnapshotPacket
  app.sendAction('quick_play', { team: 'blue', heroClass: 'arcanist' });
  assert.equal(app.getView()?.phase, 'playing');
  assert.equal(app.getView()?.myTeam, 'blue');
  assert.ok(app.getSnapshot(), 'WebView must receive binary WorldSnapshotPacket');
  assert.equal(app.getSnapshot().heroes.length, 10);

  // 4. Casting Q skill sends ClientInputPacket over binary lane and triggers authoritative cooldown
  clock += 50;
  app.castSkillIndex(0);
  const snapAfterCast = app.getSnapshot();
  const mySlot = app.getView().mySlot;
  assert.ok(snapAfterCast.heroes[mySlot].cooldowns[0] > 0, 'Casting Q over SpaceBridge.sendBinary must trigger cooldown');

  app.destroy();
});

test('B2: Isometric WASD aligns with 3D camera screen axes (D->right, A->left, W->up, S->down) and W has zero skill conflict', async () => {
  const { createMobaWebApp } = await import('../web/app.js');
  const { MobaRenderer3D } = await import('../web/renderer3d.js');

  const renderer = new MobaRenderer3D(null, null, null);
  renderer.resize(1280, 720);
  renderer.updateCamera(60, 60, 46, true);
  const center = renderer.worldToScreen(60, 0, 60);

  const listeners = new Map();
  const fakeWin = {
    innerWidth: 1280,
    innerHeight: 720,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    emit(type, ev) {
      for (const fn of listeners.get(type) ?? []) fn(ev);
    },
  };
  const fakeDoc = {
    getElementById: () => null,
    querySelectorAll: () => [],
  };

  const sentInputs = [];
  const msgListeners = [];
  const fakeBridge = {
    hostContext: { locale: 'en' },
    ready() {},
    send() {},
    sendBinary(bytes) { sentInputs.push(decodeClientInput(bytes)); },
    onMessage(cb) { msgListeners.push(cb); return () => {}; },
    onBinary() { return () => {}; },
  };

  const app = createMobaWebApp({
    bridge: fakeBridge,
    window: fakeWin,
    document: fakeDoc,
    renderer: null,
    disableLoops: true,
  });
  msgListeners.forEach((cb) => cb({
    type: 'snapshot',
    turn: 'm1:playing',
    view: { matchId: 1, phase: 'playing', mySlot: 0, myTeam: 'blue', heroes: [], structures: [] },
  }));

  // Helper to press a key, flush input if keydown did not already send one, and release key
  const sampleKey = (code) => {
    sentInputs.length = 0;
    fakeWin.emit('keydown', { code, repeat: false, shiftKey: false, preventDefault() {} });
    if (sentInputs.length === 0) app.sendInputDatagram();
    fakeWin.emit('keyup', { code });
    return sentInputs[0];
  };

  // WASD mode (default): verify all 4 cardinal screen directions via real 3D projection!
  assert.equal(app.getControlMode(), 'wasd');
  const rightIn = sampleKey('KeyD');
  const rightScr = renderer.worldToScreen(60 + rightIn.moveDirX * 5, 0, 60 + rightIn.moveDirY * 5);
  assert.ok(rightScr.x > center.x + 10, `KeyD must move screen-right (${rightScr.x} vs ${center.x})`);

  const leftIn = sampleKey('KeyA');
  const leftScr = renderer.worldToScreen(60 + leftIn.moveDirX * 5, 0, 60 + leftIn.moveDirY * 5);
  assert.ok(leftScr.x < center.x - 10, `KeyA must move screen-left (${leftScr.x} vs ${center.x})`);

  const upIn = sampleKey('KeyW');
  const upScr = renderer.worldToScreen(60 + upIn.moveDirX * 5, 0, 60 + upIn.moveDirY * 5);
  assert.ok(upScr.y < center.y - 10, `KeyW must move screen-up (${upScr.y} vs ${center.y})`);
  assert.equal(upIn.flags & INPUT_FLAG_SKILL_W, 0, 'KeyW in WASD mode must NEVER misfire skill W');

  const downIn = sampleKey('KeyS');
  const downScr = renderer.worldToScreen(60 + downIn.moveDirX * 5, 0, 60 + downIn.moveDirY * 5);
  assert.ok(downScr.y > center.y + 10, `KeyS must move screen-down (${downScr.y} vs ${center.y})`);

  // Digit2 casts skill W cleanly in WASD mode
  const d2 = sampleKey('Digit2');
  assert.notEqual(d2.flags & INPUT_FLAG_SKILL_W, 0, 'Digit2 must cast skill W in WASD mode');

  // Switch to Classic MOBA mode (M key): KeyW casts skill W and does NOT move!
  fakeWin.emit('keydown', { code: 'KeyM', repeat: false, shiftKey: false, preventDefault() {} });
  assert.equal(app.getControlMode(), 'moba');
  const mobaW = sampleKey('KeyW');
  assert.notEqual(mobaW.flags & INPUT_FLAG_SKILL_W, 0, 'KeyW must cast skill W in MOBA mode');
  assert.equal(mobaW.moveDirX, 0);
  assert.equal(mobaW.moveDirY, 0);

  app.destroy();
});

test('B3: Returning to lobby clears cached ended binary snapshot and drops delayed stale-match datagrams', async () => {
  const { createMobaWebApp } = await import('../web/app.js');

  const msgListeners = [];
  const binListeners = [];
  const fakeBridge = {
    hostContext: { locale: 'en' },
    ready() {},
    send() {},
    sendBinary() {},
    onMessage(cb) { msgListeners.push(cb); return () => {}; },
    onBinary(cb) { binListeners.push(cb); return () => {}; },
  };

  const app = createMobaWebApp({
    bridge: fakeBridge,
    window: null,
    document: null,
    renderer: null,
    disableLoops: true,
  });

  // Match 1 ends and WebView has cached the ended binary snapshot
  msgListeners.forEach((cb) => cb({
    type: 'snapshot',
    turn: 'm1:ended',
    view: { matchId: 1, phase: 'ended', winner: 'blue', mySlot: 0, myTeam: 'blue', heroes: [], structures: [] },
  }));
  const endedBinary = encodeWorldSnapshot({
    matchId: 1,
    phase: 'ended',
    winner: 'blue',
    blueNexusShielded: true,
    redNexusShielded: false,
    tick: 900,
    matchTimeSec: 15,
    blueKills: 5,
    redKills: 2,
    feed: { seq: 1, kind: 0, actorSlot: 255, targetSlot: 255, teamIdx: 0, streak: 0 },
    structures: [],
    heroes: [],
    minions: [],
    effects: [],
  });
  binListeners.forEach((cb) => cb(endedBinary));
  assert.equal(app.getSnapshot()?.phase, 'ended');

  // Reliable reset_match snapshot arrives for matchId 2 lobby, while reset datagram is dropped!
  msgListeners.forEach((cb) => cb({
    type: 'snapshot',
    turn: 'm2:lobby',
    view: { matchId: 2, phase: 'lobby', winner: null, mySlot: 0, myTeam: 'blue', heroes: [], structures: [] },
  }));
  assert.equal(app.getView()?.phase, 'lobby');
  assert.equal(app.getSnapshot(), null, 'Stale ended binary snapshot must be cleared immediately on return to lobby');

  // Even if a delayed stale binary datagram from match 1 arrives later, it MUST be ignored!
  binListeners.forEach((cb) => cb(endedBinary));
  assert.equal(app.getSnapshot(), null, 'Delayed stale-match binary frame must not overwrite lobby state');

  app.destroy();
});

test('Endgame sync: terminal playing->ended tick broadcasts final snapshot, syncs reliable MVP, and ignores delayed playing frames', async () => {
  const { createMobaWebApp } = await import('../web/app.js');

  let clock = 20000;
  const runtime = space.createRuntime({
    roomId: 'room-endgame',
    spaceId: 'moba-5v5',
    config: { aiFill: false },
    now: () => clock,
  });
  const human = {
    seatId: 'end-human',
    actorId: 'a-end',
    memberId: 'm-end',
    displayName: 'Finisher',
    kind: 'human',
  };
  runtime.join(human);

  const bridge = createMockSpaceBridge(runtime, human);
  const app = createMobaWebApp({
    bridge,
    window: null,
    document: null,
    renderer: null,
    disableLoops: true,
  });

  app.sendAction('join_team', { team: 'blue', heroClass: 'marksman', slotIndex: 0 });
  app.sendAction('start_match', {});
  assert.equal(app.getView()?.phase, 'playing');

  // Position hero next to an exposed low-HP Red Nexus so next binaryTick shatters it (playing -> ended)
  const state = runtime.getState();
  state.structures[6].hp = 0; // Break Red mid turret -> drops Nexus shield
  state.structures[4].hp = 40; // Red Nexus at (106, 106)
  state.heroes[0].x = 98;
  state.heroes[0].y = 98;
  state.heroes[0].aimX = 106;
  state.heroes[0].aimY = 106;
  state.heroes[0].inputFlags = 1; // INPUT_FLAG_ATTACK

  // Advance authoritative ticks until Nexus shatters during binaryTick
  let delayedPlayingBytes = null;
  for (let i = 0; i < 60 && state.phase === 'playing'; i++) {
    runtime.binaryTick(new Uint8Array(0));
    if (i === 0 && state.phase === 'playing') {
      // Capture an earlier in-flight playing frame from the same matchId
      delayedPlayingBytes = encodeWorldSnapshot({
        matchId: state.matchId & 0xff,
        phase: 'playing',
        winner: null,
        blueNexusShielded: true,
        redNexusShielded: false,
        tick: state.tick,
        matchTimeSec: state.matchTimeSec,
        blueKills: 0,
        redKills: 0,
        feed: { seq: 0, kind: 0, actorSlot: 255, targetSlot: 255, teamIdx: 0, streak: 0 },
        structures: [],
        heroes: [],
        minions: [],
        effects: [],
      });
    }
  }
  assert.equal(state.phase, 'ended');

  // Client sends normal input datagram -> host MUST still emit the terminal ended binary snapshot once,
  // and WebView MUST auto-observe the authoritative reliable ended state (winner + mvpSlot)!
  clock = Date.now();
  app.sendInputDatagram();
  assert.equal(app.getView()?.phase, 'ended', 'Reliable view must auto-sync to ended after terminal binary tick');
  assert.equal(app.getView()?.winner, 'blue');
  assert.equal(app.getView()?.mvpSlot, 0);

  // Subsequent input in ended phase unicasts ONLY to that seat (never room-wide 'all') for loss recovery
  const extraPackets = runtime.datagram(human.seatId, new Uint8Array(17).fill(0, 1).map((v, i) => (i === 0 ? 1 : v)));
  assert.equal(extraPackets.length, 1);
  assert.deepEqual(extraPackets[0].recipients, [human.seatId]);

  // A delayed same-match playing binary frame arriving after ended MUST be dropped (never revert victory screen!)
  assert.ok(delayedPlayingBytes);
  bridge.sendBinary = () => {};
  // Inject delayed playing frame directly into onBinary listeners via a fresh bridge hook
  const msgListeners2 = [];
  const binListeners2 = [];
  const bridge2 = {
    hostContext: { locale: 'en' },
    ready() {},
    send() {},
    sendBinary() {},
    onMessage(cb) { msgListeners2.push(cb); return () => {}; },
    onBinary(cb) { binListeners2.push(cb); return () => {}; },
  };
  const app2 = createMobaWebApp({ bridge: bridge2, window: null, document: null, renderer: null, disableLoops: true });
  msgListeners2.forEach((cb) => cb({
    type: 'snapshot',
    turn: 'm1:ended',
    view: { matchId: 1, phase: 'ended', winner: 'blue', mvpSlot: 0, mySlot: 0, myTeam: 'blue', heroes: [], structures: [] },
  }));
  binListeners2.forEach((cb) => cb(delayedPlayingBytes));
  assert.equal(app2.getSnapshot(), null, 'Delayed playing binary frame must be ignored when reliable view is ended');
  assert.equal(app2.getView()?.phase, 'ended');

  app2.destroy();
  app.destroy();
});

test('Endgame loss recovery: dropping first terminal datagram recovers immediately on next client input via unicast', async () => {
  const { createMobaWebApp } = await import('../web/app.js');

  let clock = 30000;
  const runtime = space.createRuntime({
    roomId: 'room-endgame-loss',
    spaceId: 'moba-5v5',
    config: { aiFill: false },
    now: () => clock,
  });
  const human = {
    seatId: 'loss-human',
    actorId: 'a-loss',
    memberId: 'm-loss',
    displayName: 'PacketLossPlayer',
    kind: 'human',
  };
  const bystander = {
    seatId: 'bystander',
    actorId: 'a-by',
    memberId: 'm-by',
    displayName: 'Bystander',
    kind: 'human',
  };
  runtime.join(human);
  runtime.join(bystander);

  // Wrap mock bridge so we can simulate dropping the very first terminal datagram
  const msgListeners = [];
  const binListeners = [];
  let dropNextEndedDatagram = true;
  let lastRecipients = null;
  const bridge = {
    hostContext: { locale: 'en' },
    ready() {},
    send(payload) {
      if (payload.type === 'ready' || payload.type === 'observe') {
        const snap = runtime.observe(human.seatId);
        if (snap) msgListeners.forEach((cb) => cb(snap));
      } else if (payload.type === 'action') {
        const res = runtime.act(human.seatId, payload);
        msgListeners.forEach((cb) => cb(res.reply));
        const snap = res.snapshots.get(human.seatId);
        if (snap) msgListeners.forEach((cb) => cb(snap));
      }
    },
    sendBinary(bytes) {
      const packets = runtime.datagram(human.seatId, bytes);
      for (const pkt of packets) {
        lastRecipients = pkt.recipients;
        if (dropNextEndedDatagram && runtime.getState().phase === 'ended') {
          dropNextEndedDatagram = false;
          continue; // Simulate QUIC datagram loss on the first terminal broadcast!
        }
        if (pkt.recipients === 'all' || pkt.recipients.includes(human.seatId)) {
          binListeners.forEach((cb) => cb(new Uint8Array(pkt.bytes)));
        }
      }
    },
    onMessage(cb) { msgListeners.push(cb); return () => {}; },
    onBinary(cb) { binListeners.push(cb); return () => {}; },
  };

  const app = createMobaWebApp({ bridge, window: null, document: null, renderer: null, disableLoops: true });
  app.sendAction('join_team', { team: 'blue', heroClass: 'marksman', slotIndex: 0 });
  app.sendAction('start_match', {});

  const state = runtime.getState();
  state.structures[6].hp = 0;
  state.structures[4].hp = 40;
  state.heroes[0].x = 98;
  state.heroes[0].y = 98;
  state.heroes[0].aimX = 106;
  state.heroes[0].aimY = 106;
  state.heroes[0].inputFlags = 1;
  for (let i = 0; i < 60 && state.phase === 'playing'; i++) runtime.binaryTick(new Uint8Array(0));
  assert.equal(state.phase, 'ended');

  // First client input triggers the room-wide terminal broadcast — simulated as DROPPED
  clock = Date.now();
  app.sendInputDatagram();
  assert.equal(lastRecipients, 'all');
  assert.equal(app.getView()?.phase, 'playing', 'Client has not received the dropped first terminal frame yet');

  // Next client input receives a single-seat unicast ended snapshot and immediately transitions to ended!
  app.sendInputDatagram();
  assert.deepEqual(lastRecipients, [human.seatId], 'Loss-recovery reply must unicast only to the requesting seat');
  assert.equal(app.getView()?.phase, 'ended', 'Client must recover into ended victory state on next input');
  assert.equal(app.getView()?.winner, 'blue');

  app.destroy();
});
