import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { space } from '../src/room.host.ts';
import { encodeClientInput, INPUT_FLAG_SYNC } from '../src/engine/datagram.ts';
import { computePackageDigest } from '../scripts/build.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

test('Idempotent join & join_team never trigger stale_turn across repeated RoomSpaceObserve + RoomSpaceAct calls', () => {
  const runtime = space.createRuntime({ roomId: 'room-1', spaceId: 'moba-5v5', config: { aiFill: true } });
  const agent = {
    seatId: 'agent-alpha',
    actorId: 'act-alpha',
    memberId: 'mem-alpha',
    displayName: 'AlphaBot',
    kind: 'agent',
  };
  const human = {
    seatId: 'human-1',
    actorId: 'act-h1',
    memberId: 'mem-h1',
    displayName: 'M4n5ter',
    kind: 'human',
  };

  runtime.join(human);
  runtime.join(agent);
  const obs1 = runtime.observe(agent.seatId);
  assert.ok(obs1);

  // Repeated ensure_seat_joined calls must NOT bump turn or fail
  runtime.join(agent);
  runtime.join(agent);
  const act1 = runtime.act(agent.seatId, {
    action: 'join_team',
    params: { team: 'red', heroClass: 'phantom' },
    turn: obs1.turn,
  });
  assert.equal(act1.reply.ok, true);
  assert.equal(act1.reply.result.alreadyJoined, false);

  // Calling join_team again with same team/hero is idempotent and keeps same turn
  const act2 = runtime.act(agent.seatId, {
    action: 'join_team',
    params: { team: 'red', heroClass: 'phantom' },
    turn: obs1.turn,
  });
  assert.equal(act2.reply.ok, true);
  assert.equal(act2.reply.result.alreadyJoined, true);

  // Human starts match -> turn transitions cleanly to m1:playing
  const startRes = runtime.act(human.seatId, { action: 'quick_play', params: { team: 'blue', heroClass: 'marksman' } });
  assert.equal(startRes.reply.ok, true);
  assert.equal(startRes.reply.currentTurn, 'm1:playing');

  // Another human joins mid-match and hot-swaps seamlessly into a bot slot!
  const lateHuman = {
    seatId: 'human-2',
    actorId: 'act-h2',
    memberId: 'mem-h2',
    displayName: 'LateJoiner',
    kind: 'human',
  };
  runtime.join(lateHuman);
  const lateObs = runtime.observe(lateHuman.seatId);
  const hotSwap = runtime.act(lateHuman.seatId, {
    action: 'join_team',
    params: { team: 'blue', heroClass: 'vanguard' },
    turn: lateObs.turn,
  });
  assert.equal(hotSwap.reply.ok, true);
  assert.equal(hotSwap.reply.result.team, 'blue');

  // Disconnect returns slot back to 60Hz AI bot so 5v5 continues unbroken
  runtime.leave(lateHuman.seatId);
  const afterLeave = runtime.observe(human.seatId);
  assert.equal(afterLeave.view.heroes[hotSwap.reply.result.slot].controller, 'bot');
});

test('Build script produces valid offline WebView assets, runnable dist/room.host.js, and verified plugin.maka-plugin', async () => {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/build.mjs')], {
    cwd: ROOT,
    env: { ...process.env, MAKA_STANDALONE_PACK: '1' },
    stdio: 'pipe',
  });

  const hostBundlePath = path.join(ROOT, 'dist/room.host.js');
  const pkgBundlePath = path.join(ROOT, 'dist/plugin.maka-plugin');
  assert.ok(fs.existsSync(hostBundlePath));
  assert.ok(fs.existsSync(pkgBundlePath));

  // Verify bundled host module loads cleanly and exports default + space with #8505 hooks
  const mod = await import(`${pathToFileURL(hostBundlePath).href}?t=${Date.now()}`);
  assert.equal(mod.default.__makaSpace, true);
  assert.equal(mod.space.__makaSpace, true);
  const initOut = mod.default.__makaHostCall('init', { roomId: 'r-dist', spaceId: 'moba-5v5', config: {} });
  assert.equal(initOut.ok, true);
  assert.equal(initOut.hasDatagram, true);
  assert.ok(initOut.policyParams);

  // Verify plugin.maka-plugin structure, manifest uiRuntime: webview, digest, and offline web/ assets
  const archive = JSON.parse(fs.readFileSync(pkgBundlePath, 'utf8'));
  assert.equal(archive.schemaVersion, 1);
  assert.equal(archive.digest, computePackageDigest(archive.files));

  const filePaths = new Set(archive.files.map((f) => f.path));
  for (const required of [
    'maka.extension.json',
    'dist/room.host.js',
    'web/index.html',
    'web/styles.css',
    'web/renderer3d.js',
    'web/app.js',
    'web/protocol.js',
    'web/i18n.js',
    'skills/moba-5v5/SKILL.md',
  ]) {
    assert.ok(filePaths.has(required), `Missing packed file: ${required}`);
  }

  const manifestEntry = archive.files.find((f) => f.path === 'maka.extension.json');
  const packedManifest = JSON.parse(Buffer.from(manifestEntry.content, 'base64').toString('utf8'));
  assert.equal(packedManifest.roomSpaces[0].uiRuntime, 'webview');
  assert.equal(packedManifest.roomSpaces[0].uiEntry, 'web/index.html');
});

test('Host coalesces datagram world broadcasts to at most one per simulation tick across 10 clients', () => {
  let clock = 50000;
  const runtime = space.createRuntime({
    roomId: 'room-coalesce',
    spaceId: 'moba-5v5',
    config: { aiFill: false },
    now: () => clock,
  });

  const seats = Array.from({ length: 10 }, (_, idx) => ({
    seatId: `seat-${idx}`,
    actorId: `act-${idx}`,
    memberId: `mem-${idx}`,
    displayName: `Player${idx}`,
    kind: 'human',
  }));
  for (let i = 0; i < seats.length; i++) {
    runtime.join(seats[i]);
    runtime.act(seats[i].seatId, {
      action: 'join_team',
      params: { team: i < 5 ? 'blue' : 'red', slotIndex: i },
    });
  }
  runtime.act(seats[0].seatId, { action: 'start_match', params: {} });

  // Advance one 60Hz tick via binaryTick
  runtime.binaryTick(new Uint8Array(0));
  clock = Date.now(); // Keep elapsed < 40ms so onDatagram does not trigger fallback step

  const inputBytes = encodeClientInput({
    seq: 1,
    moveDirX: 0.7,
    moveDirY: 0.7,
    moveTargetX: null,
    moveTargetY: null,
    aimX: 60,
    aimY: 60,
    flags: INPUT_FLAG_SYNC,
  });

  // All 10 clients send inputs during the same simulation tick -> only 1 broadcast total!
  let broadcastsThisTick = 0;
  for (const s of seats) {
    const out = runtime.datagram(s.seatId, inputBytes);
    broadcastsThisTick += out.length;
  }
  assert.equal(broadcastsThisTick, 1, '10 inputs in the same tick must coalesce into exactly 1 broadcast');

  // Next simulation tick advances -> next client datagram emits 1 new broadcast
  runtime.binaryTick(new Uint8Array(0));
  clock = Date.now();
  let nextTickBroadcasts = 0;
  for (const s of seats) {
    const out = runtime.datagram(s.seatId, inputBytes);
    nextTickBroadcasts += out.length;
  }
  assert.equal(nextTickBroadcasts, 1, 'Advancing 1 tick should emit exactly 1 coalesced broadcast');
});
