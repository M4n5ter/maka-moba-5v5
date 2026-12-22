import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { space } from '../src/room.host.ts';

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
