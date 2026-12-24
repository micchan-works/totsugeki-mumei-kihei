/* 突撃・槍オーラ・迎撃・騎兵の向き：仕様の数値と処理順の確認 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const CONFIG = require('../js/config.js');
const { Sim } = require('../js/sim.js');

const DT = 1 / 60;
const N = Math.PI, S = 0, E = Math.PI / 2;       // 向き：N=敵陣側(-z) S=手前(+z) E=+x
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≒ ${b}`);
const deg = (d) => d * Math.PI / 180;

function arena() {
  const sim = new Sim(CONFIG, { seed: 1, empty: true, noSchedule: true });
  sim.player.x = 0; sim.player.z = 40; sim.player.heading = N;
  return sim;
}
/** 動かない敵を置く（AI の移動を止めて、当たり方だけを調べる） */
function dummy(sim, type, x, z, heading, men = CONFIG.troops[type]) {
  const u = sim.addUnit('enemy', type, men, x, z);
  u.heading = heading;
  u.frozen = true;
  return u;
}
const realMove = Sim.prototype.moveUnit;
Sim.prototype.moveUnit = function (u, dt, input) { if (!u.frozen) realMove.call(this, u, dt, input); };

function run(sim, input, until, max = 10) {
  const log = [];
  const end = sim.t + max;
  while (sim.t < end && !sim.over) {
    sim.step(DT, typeof input === 'function' ? input(sim) : input);
    log.push(...sim.takeEvents().map((e) => ({ ...e, t: sim.t })));
    if (until && until(sim, log)) break;
  }
  return log;
}
const full = { dir: N, mag: 1 };
function ready(sim) { sim.player.speed = CONFIG.types.player.gallop; sim.player.charged = true; sim.player.chargeT = CONFIG.charge.time; }

test('仕様の数値が設定オブジェクトに入っている', () => {
  assert.equal(CONFIG.charge.time, 0.9);
  assert.equal(CONFIG.charge.multiplier, 3);
  assert.equal(CONFIG.aura.interceptMultiplier, 2.5);
  assert.equal(CONFIG.troops.guard, 12);
  assert.equal(CONFIG.troops.maxTotal, 160);
  assert.equal(CONFIG.reinforce.interval, 30);
  assert.deepEqual([CONFIG.commander.firstAt, CONFIG.commander.stay, CONFIG.commander.respawn], [60, 25, 45]);
  assert.deepEqual(CONFIG.score, { kill: 10, second: 5, commander: 500 });
});

test('突撃：疾走に入ってから約0.9秒で突撃状態になる', () => {
  const sim = arena();
  let start = null;
  run(sim, full, (s) => { if (start === null && s.player.chargeT > 0) start = s.t - DT; return s.player.charged; });
  assert.ok(sim.player.charged);
  near(sim.t - start, 0.9, DT * 1.5);
});

test('突撃：並足（軽く倒す）では何秒走っても溜まらない', () => {
  const sim = arena();
  run(sim, { dir: N, mag: 0.6 }, null, 5);
  assert.equal(sim.player.chargeT, 0);
  assert.equal(sim.player.charged, false);
});

test('突撃：緩いカーブでは維持、急な切り返しでは消える', () => {
  const sim = arena(); sim.player.z = 0; ready(sim);
  run(sim, (s) => ({ dir: s.player.heading + deg(25), mag: 1 }), null, 2);
  assert.equal(sim.player.charged, true, '緩いカーブ');
  const log = run(sim, { dir: sim.player.heading + Math.PI, mag: 1 }, null, 0.6);
  assert.ok(log.some((e) => e.type === 'chargeLost' && e.why === 'turn'), '切り返し');
});

test('突撃：停止すると消える', () => {
  const sim = arena(); ready(sim);
  const log = run(sim, null, null, 1);
  assert.equal(sim.player.charged, false);
  assert.ok(log.some((e) => e.type === 'chargeLost' && e.why === 'stop'));
});

test('突撃の接触：通常攻撃1回分のちょうど3倍を1回だけ与えて解除', () => {
  const sim = arena(); ready(sim);
  const foe = dummy(sim, 'infantry', 0, 10, S);
  const normal = sim.normalHit(sim.player);
  const log = run(sim, full, (s, l) => l.some((e) => e.type === 'chargeHit'));
  const hits = log.filter((e) => e.type === 'damage' && e.from === sim.player.id);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].kind, 'charge');
  near(hits[0].amount, normal * 3);
  near(foe.hp, foe.maxMen * foe.stats.hp - normal * 3);
  assert.equal(sim.player.charged, false);
  // 駆け抜ける間に 2 回目は当たらない
  const more = run(sim, full, null, 0.8).filter((e) => e.kind === 'charge');
  assert.equal(more.length, 0);
});

test('歩兵：同じ時間とどまって戦うと、歩兵の方が多く与える（突撃なしで居座ると不利）', () => {
  const dps = (t) => Math.min(CONFIG.troops[t], CONFIG.types[t].fighters) * CONFIG.types[t].atk / CONFIG.types[t].interval;
  assert.ok(dps('infantry') > dps('cavalry'));
  assert.ok(dps('infantry') > dps('spear'));
});

test('槍オーラ：接触するまでは構えていて扇があり、白兵交戦に入った瞬間に消える', () => {
  const sim = arena();
  const sp = dummy(sim, 'spear', 0, 0, S);
  sim.player.z = 12; sim.player.frozen = true;
  sim.step(DT, null);
  assert.ok(sim.inAura(sp, sim.player) && !sim.inContact(sp, sim.player), '扇の中だが未接触');
  sim.player.z = 7;
  sim.step(DT, null);
  assert.equal(sim.hasAura(sp), false);
  assert.equal(sp.warn, false);
});

test('槍兵との白兵戦：正面・側面・背後のどこからでも自部隊の通常攻撃が通る', () => {
  for (const heading of [S, E, N]) {
    const sim = arena();
    const sp = dummy(sim, 'spear', 0, 0, heading);
    sim.player.z = 7; sim.player.frozen = true;
    const log = run(sim, null, null, CONFIG.types.player.interval + 0.1);
    assert.ok(!log.some((e) => e.type === 'blocked' || e.type === 'intercept'));
    near(sp.maxMen * sp.stats.hp - sp.hp, sim.normalHit(sim.player));
  }
});

test('構え直し：交戦が終わって1.5秒後に扇が戻り、正面の突撃は再び迎撃される', () => {
  const sim = arena();
  const sp = dummy(sim, 'spear', 0, 0, S);
  const ally = sim.addUnit('player', 'infantry', 16, 0, 6);
  ally.frozen = true;
  run(sim, null, null, 0.5);
  assert.equal(sim.hasAura(sp), false);
  ally.x = 60;                                   // 味方が離れて交戦終了
  const t0 = sim.t;
  run(sim, null, () => sim.hasAura(sp), 5);
  near(sim.t - t0, CONFIG.aura.rebrace, DT * 2);
  sim.player.x = 0; sim.player.z = 22; ready(sim);
  const log = run(sim, full, (s, l) => l.some((e) => e.type === 'chargeHit' || e.type === 'intercept'), 2);
  assert.ok(log.some((e) => e.type === 'intercept') && !log.some((e) => e.type === 'chargeHit'));
});

test('迎撃：突撃で正面から入ると、突撃消去＋2.5倍ダメージ＋ノックバック。槍兵は無傷', () => {
  const sim = arena(); ready(sim);
  const sp = dummy(sim, 'spear', 0, 5, S);
  const normal = sim.normalHit(sp), hp0 = sim.player.hp;
  const log = run(sim, full, (s, l) => l.some((e) => e.type === 'intercept'));
  assert.equal(sim.player.charged, false);
  near(hp0 - sim.player.hp, normal * 2.5);
  assert.equal(sp.hp, sp.maxMen * sp.stats.hp);
  assert.ok(!log.some((e) => e.type === 'chargeHit'));
  const z0 = sim.player.z;
  run(sim, full, null, CONFIG.aura.knockbackTime);
  near(sim.player.z - z0, CONFIG.aura.knockback, 0.6);
});

test('処理順：同じ瞬間に「扇の内側」かつ「接触」でも、迎撃が先で突撃は当たらない', () => {
  const sim = arena(); ready(sim);
  const sp = dummy(sim, 'spear', 0, 0, S);
  const inf = dummy(sim, 'infantry', 3, 0, S);
  sim.player.z = 6;                              // 1 フレーム目から両方に重なっている
  assert.ok(sim.inAura(sp, sim.player) && sim.inContact(sp, sim.player) && sim.inContact(inf, sim.player));
  sim.step(DT, full);
  const ev = sim.takeEvents().map((e) => e.type);
  assert.ok(ev.includes('intercept'));
  assert.ok(!ev.includes('chargeHit'));
  assert.equal(sp.hp, sp.maxMen * sp.stats.hp);
  assert.equal(inf.hp, inf.maxMen * inf.stats.hp);
});

test('槍兵の側面・背後からの突撃は当たる', () => {
  for (const heading of [E, N]) {
    const sim = arena(); ready(sim);
    dummy(sim, 'spear', 0, 5, heading);
    const log = run(sim, full, (s, l) => l.some((e) => e.type === 'chargeHit' || e.type === 'intercept'));
    assert.ok(log.some((e) => e.type === 'chargeHit'));
    assert.ok(!log.some((e) => e.type === 'intercept'));
  }
});

test('槍兵：味方と乱戦中なら、正面からの突撃でも迎撃されずに通る（AI は実物のまま）', () => {
  const sim = arena();
  sim.player.x = 0; sim.player.z = 58;
  const ally = sim.addUnit('player', 'infantry', 16, 0, 9);
  const sp = sim.addUnit('enemy', 'spear', 14, 0, -4);
  run(sim, null, () => ally.touching && sp.touching, 6);
  assert.ok(sp.touching && !sim.hasAura(sp));
  assert.ok(sim.inFront(sp, sim.player, CONFIG.aura.halfDeg), '自部隊は槍の正面にいる');
  const log = run(sim, full, (s, l) => l.some((e) => e.id === s.player.id && (e.type === 'chargeHit' || e.type === 'intercept')), 6);
  const mine = log.filter((e) => e.id === sim.player.id).map((e) => e.type);
  assert.ok(mine.includes('chargeHit') && !mine.includes('intercept'), mine.join());
});

test('警告：突撃状態で正面から近づいた時だけ強く表示する', () => {
  const check = (charged, spearHeading) => {
    const sim = arena();
    const sp = dummy(sim, 'spear', 0, 12, spearHeading);
    if (charged) ready(sim); else sim.player.speed = 5;
    sim.step(DT, charged ? full : { dir: N, mag: 0.5 });
    return sp.warn;
  };
  assert.equal(check(true, S), true);
  assert.equal(check(false, S), false, '並足では出ない');
  assert.equal(check(true, N), false, '背後からは出ない');
});

test('敵騎兵：正面の突撃どうしは痛み分け', () => {
  const sim = arena(); ready(sim);
  const cav = dummy(sim, 'cavalry', 0, 10, S);
  Object.assign(cav, { charged: true });
  const keep = sim.updateCharge;
  sim.updateCharge = function (u, dt) { if (!u.frozen) keep.call(this, u, dt); };
  const a = sim.normalHit(sim.player) * 3, b = sim.normalHit(cav) * 3;
  const p0 = sim.player.hp, c0 = cav.hp;
  const log = run(sim, full, (s, l) => l.some((e) => e.type === 'chargeHit'));
  assert.ok(log.filter((e) => e.type === 'chargeHit').every((e) => e.clash));
  near(c0 - cav.hp, a);
  near(p0 - sim.player.hp, b);
  assert.equal(sim.player.charged || cav.charged, false);
});

test('敵騎兵：側面・背後からの突撃は一方的（相手が突撃状態でも）', () => {
  for (const heading of [E, N]) for (const charged of [true, false]) {
    const sim = arena(); ready(sim);
    const cav = dummy(sim, 'cavalry', 0, 10, heading);
    cav.charged = charged;
    const keep = sim.updateCharge;
    sim.updateCharge = function (u, dt) { if (!u.frozen) keep.call(this, u, dt); };
    const p0 = sim.player.hp, c0 = cav.hp;
    run(sim, full, (s, l) => l.some((e) => e.type === 'chargeHit'));
    assert.ok(cav.hp < c0);
    assert.equal(sim.player.hp, p0);
    assert.equal(cav.charged, false);
  }
});

test('終了：残り25%以下で敗走、0で壊滅', () => {
  const end = (men) => {
    const sim = arena();
    sim.player.men = men; sim.player.hp = men * sim.player.stats.hp;
    sim.step(DT, null);
    return sim.over;
  };
  assert.equal(end(6), null);
  assert.equal(end(5), 'routed');
  assert.equal(end(0), 'annihilated');
});
