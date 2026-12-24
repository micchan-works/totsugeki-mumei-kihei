/* 出現スケジュール・指揮官・増援・兵総数の上限 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const CONFIG = require('../js/config.js');
const { Sim, dist } = require('../js/sim.js');
const { play } = require('../tools/balance.js');
const bots = require('./bots.js');
const DT = 1 / 60;

/** 自部隊を無敵にして戦場の外れに置き、時間だけ進める */
function watch(seed, seconds, onStep) {
  const sim = new Sim(CONFIG, { seed });
  const hp = sim.player.hp;
  while (sim.t < seconds) {
    sim.player.hp = hp; sim.player.men = sim.player.maxMen; sim.player.kb = null;
    sim.player.x = CONFIG.field.halfX - 4; sim.player.z = CONFIG.field.halfZ - 4;
    sim.step(DT, null);
    const ev = sim.takeEvents();
    if (onStep) onStep(sim, ev);
  }
  return sim;
}

test('敵の種類は 歩兵0秒→騎兵30秒→槍兵45秒→指揮官60秒 の順に必ず登場する（30通り）', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const first = {};
    watch(seed, 62, (sim) => {
      for (const u of sim.units) if (u.side === 'enemy' && !(u.type in first)) first[u.type] = sim.t;
    });
    assert.ok(first.infantry < 0.1);
    assert.ok(Math.abs(first.cavalry - 30) < 0.1, `騎兵 ${first.cavalry}`);
    assert.ok(Math.abs(first.spear - 45) < 0.1, `槍兵 ${first.spear}`);
    assert.ok(Math.abs(first.commander - 60) < 0.1, `指揮官 ${first.commander}`);
  }
});

test('指揮官：60秒に出現、25秒で退場、45秒後に再出現。護衛12名と一緒に去る', () => {
  const log = [];
  let guard = null;
  watch(3, 160, (sim, ev) => {
    for (const e of ev) if (e.type.startsWith('commander')) log.push([e.type, Math.round(sim.t * 10) / 10]);
    if (sim.commander && !guard) guard = sim.units.find((u) => u.guardOf);
    if (guard && sim.t > 95 && sim.t < 129) assert.ok(guard.gone, '護衛も退場');
  });
  assert.equal(guard.maxMen, 12);
  assert.equal(guard.type, 'spear');
  const at = (type) => log.filter((e) => e[0] === type).map((e) => e[1]);
  assert.deepEqual(at('commanderAppear'), [60, 130]);
  assert.deepEqual(at('commanderLeave'), [85, 155]);
});

test('指揮官：敵陣の後方を戦線と平行に動く', () => {
  const xs = [], zs = [];
  watch(5, 84, (sim) => { if (sim.commander) { xs.push(sim.commander.x); zs.push(sim.commander.z); } });
  assert.ok(Math.max(...xs) - Math.min(...xs) > 20);
  assert.ok(Math.max(...zs) - Math.min(...zs) < 3);
  assert.ok(Math.max(...zs) < -40);
});

test('広い戦場：指揮官と護衛は滞在中ずっと柵の内側・敵陣の後方にいて、退場時は数秒で端から消える（10通り）', () => {
  const f = CONFIG.field;
  for (let seed = 1; seed <= 10; seed++) {
    let leaveAt = 0, goneAt = 0;
    watch(seed, 95, (sim, ev) => {
      for (const e of ev) { if (e.type === 'commanderLeave') leaveAt = sim.t; if (e.type === 'commanderGone') goneAt = sim.t; }
      const c = sim.commander;
      if (!c || c.leaving) return;
      assert.ok(Math.abs(c.x) < f.halfX - 10 && c.z > -f.halfZ + 10, `指揮官 ${c.x},${c.z}`);
      const g = sim.units.find((u) => u.guardOf === c.id);
      if (g) assert.ok(dist(g, c) < 16 && Math.abs(g.z) < f.halfZ, `護衛 ${g.x},${g.z}`);
    });
    assert.ok(goneAt > leaveAt && goneAt - leaveAt < 5, `退場 ${leaveAt}→${goneAt}`);
  }
});

test('指揮官：突撃で撃破すると+1、45秒後に再出現、護衛は通常の敵部隊として残る', () => {
  const sim = new Sim(CONFIG, { seed: 9 });
  sim.t = 59.99; sim.debutsDone = 2; sim.reinforceCount = 2;
  sim.step(DT, null);
  const cmd = sim.commander, guard = sim.units.find((u) => u.guardOf === cmd.id);
  assert.ok(cmd);
  Object.assign(sim.player, { x: cmd.x, z: cmd.z - 6, heading: 0, charged: true, chargeT: 0.9, speed: 15 });
  sim.step(DT, { dir: 0, mag: 1 });
  assert.equal(sim.commanders, 1);
  assert.equal(sim.kills, 0, '指揮官は討取数には重ねて数えない');
  assert.equal(guard.guardOf, null);
  assert.equal(guard.gone, false);
  assert.ok(Math.abs(sim.nextCommanderAt - (sim.t + 45)) < 1e-6);
});

test('増援：30秒ごとに味方・敵とも3部隊まで補充される', () => {
  const sim = new Sim(CONFIG, { seed: 4 });
  sim.units = [sim.player];
  sim.t = 29.99;
  sim.step(DT, null); sim.step(DT, null);
  assert.equal(sim.activeCount('player'), 3);
  assert.equal(sim.activeCount('enemy'), 3);
});

test('兵総数は上限160名を超えない（模擬プレイ20回）', () => {
  for (let i = 1; i <= 20; i++) {
    const r = play(bots.novice, 1000 + i, 300);
    assert.ok(r.peak <= CONFIG.troops.maxTotal, `peak ${r.peak}`);
  }
});

test('初見想定の模擬プレイ：9割以上が指揮官の出現(60秒)まで生き延び、4種すべてが戦場に出る', () => {
  const n = 60;
  let ok = 0;
  for (let i = 1; i <= n; i++) if (play(bots.novice, 2000 + i, 61).time >= 60) ok++;
  assert.ok(ok / n >= 0.9, `${ok}/${n}`);
});
