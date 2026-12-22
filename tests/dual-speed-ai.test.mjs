import test from 'node:test';
import assert from 'node:assert/strict';
import { space } from '../src/room.host.ts';
import { decodePolicyAction } from '../src/engine/datagram.ts';

test('Dual-speed AI: LLM Commander set_tactic drives isolated 60Hz Policy VM micro decisions', () => {
  const initRes = space.__makaHostCall('init', { roomId: 'r-moba', spaceId: 'moba-5v5', config: { aiFill: true } });
  assert.equal(initRes.ok, true);
  assert.ok(initRes.policyParams, 'init must return policyParams for Maka #8505 Policy VM');
  space.__makaSetPolicyParams(initRes.policyParams);

  const commander = {
    seatId: 'agent-cmd',
    actorId: 'agent-1',
    memberId: 'mem-agent',
    displayName: 'Commander-LLM',
    kind: 'agent',
  };
  const joinEnv = space.__makaHostCall('join', { seat: commander });
  assert.ok(joinEnv.policyParams);
  space.__makaSetPolicyParams(joinEnv.policyParams);

  // Join Blue slot 1 as an AI Agent hero and start 5v5 match
  const actJoin = space.__makaHostCall('act', {
    seatId: commander.seatId,
    action: 'join_team',
    params: { team: 'blue', heroClass: 'arcanist', slotIndex: 1 },
  });
  assert.equal(actJoin.reply.ok, true);
  space.__makaSetPolicyParams(actJoin.policyParams);

  const actStart = space.__makaHostCall('act', {
    seatId: commander.seatId,
    action: 'start_match',
    params: {},
  });
  assert.equal(actStart.reply.ok, true);
  space.__makaSetPolicyParams(actStart.policyParams);

  // Run 120 ticks (2 seconds) of push_top command -> Blue team AI marches toward top lane!
  const actTop = space.__makaHostCall('act', {
    seatId: commander.seatId,
    action: 'set_tactic',
    params: { tactic: 'push_top', scope: 'team' },
  });
  assert.equal(actTop.reply.ok, true);
  assert.deepEqual(actTop.reply.result.affectedSlots, [0, 1, 2, 3, 4]);
  space.__makaSetPolicyParams(actTop.policyParams);

  let actionBytes = new Uint8Array(0);
  const t0 = performance.now();
  for (let i = 0; i < 120; i++) {
    const obsBytes = space.__makaBinaryTick(actionBytes);
    actionBytes = space.__makaPolicyTick(obsBytes);
  }
  const elapsedMs = performance.now() - t0;
  assert.ok(elapsedMs / 120 < 4.0, `Policy+Host tick average must stay well below 4ms slice (got ${(elapsedMs / 120).toFixed(3)}ms)`);

  const snapAfterPush = space.__makaHostCall('observe', { seatId: commander.seatId });
  assert.ok(snapAfterPush.view.heroes[1].y > 22, 'Agent hero with push_top should move north along top lane');

  // Now LLM Commander orders team-wide RETREAT -> 60Hz Policy steers heroes back toward Blue spawn (8, 8)
  const actRetreat = space.__makaHostCall('act', {
    seatId: commander.seatId,
    action: 'set_tactic',
    params: { tactic: 'retreat', scope: 'team' },
  });
  assert.equal(actRetreat.reply.ok, true);
  space.__makaSetPolicyParams(actRetreat.policyParams);

  const obsRetreat = space.__makaBinaryTick(actionBytes);
  const retreatAct = decodePolicyAction(space.__makaPolicyTick(obsRetreat));
  assert.ok(retreatAct);
  const blueCmd = retreatAct.commands.find((c) => c.slot === 1);
  assert.ok(blueCmd);
  assert.equal(blueCmd.moveX, 8);
  assert.equal(blueCmd.moveY, 8);
});
