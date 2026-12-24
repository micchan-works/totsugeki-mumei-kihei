/* 難度測定： node tools/balance.js [回数] [novice|veteran]  …模擬プレイヤーで多数回プレイし、生存時間などを集計する */
'use strict';
const CONFIG = require('../js/config.js');
const Score = require('../js/score.js');
const { Sim, dist } = require('../js/sim.js');
const bots = require('../tests/bots.js');

function play(make, seed, limit = 600) {
  const sim = new Sim(CONFIG, { seed });
  const bot = make(seed);
  const met = {};
  let peak = 0, n = 0, foes = 0, fights = 0, gap = 0, far = 0;
  while (!sim.over && sim.t < limit) {
    sim.step(1 / 60, bot(sim));
    sim.takeEvents();
    for (const u of sim.units) {
      if (u.side === 'enemy' && !(u.type in met) && dist(u, sim.player) < 45) met[u.type] = sim.t;
    }
    peak = Math.max(peak, sim.totalMen());
    n++;
    foes += sim.activeCount('enemy');
    // 密度の目安：自部隊から最も近い敵までの距離
    const d = Math.min(...sim.units.filter((u) => u.side === 'enemy').map((u) => dist(u, sim.player)), 200);
    gap += d;
    if (d > 45) far++;
    if (sim.units.some((u) => u.touching && !u.isPlayer)) fights++;
  }
  return { ...sim.result, over: sim.over, met, peak, score: Score.computeScore(CONFIG, sim.result), foes: foes / n, fight: fights / n, gap: gap / n, far: far / n };
}
module.exports = { play };

if (require.main === module) {
  const N = Number(process.argv[2] || 200);
  const q = (a, p) => a.slice().sort((x, y) => x - y)[Math.floor((a.length - 1) * p)];
  for (const name of process.argv[3] ? [process.argv[3]] : ['novice', 'veteran']) {
    const rs = [];
    for (let i = 0; i < N; i++) rs.push(play(bots[name], i + 1));
    const T = rs.map((r) => r.time), K = rs.map((r) => r.kills), S = rs.map((r) => r.score);
    console.log(`\n[${name}] ${N}回`);
    console.log('  生存秒 10/50/90%:', [0.1, 0.5, 0.9].map((p) => q(T, p).toFixed(0)).join(' / '), ' 最長', Math.max(...T).toFixed(0));
    console.log('  60秒以上生存:', (T.filter((t) => t >= 60).length / N * 100).toFixed(0) + '%');
    console.log('  4種すべてと遭遇(45以内):', (rs.filter((r) => Object.keys(r.met).length === 4).length / N * 100).toFixed(0) + '%');
    console.log('  討取 中央値:', q(K, 0.5), ' 指揮官 平均:', (rs.reduce((a, r) => a + r.commanders, 0) / N).toFixed(2), ' スコア中央値:', q(S, 0.5));
    console.log('  兵総数の最大:', Math.max(...rs.map((r) => r.peak)), ' 敵部隊の平均:', (rs.reduce((a, r) => a + r.foes, 0) / N).toFixed(1), ' AI 交戦中の割合:', (rs.reduce((a, r) => a + r.fight, 0) / N * 100).toFixed(0) + '%');
    console.log('  最寄りの敵まで 平均:', (rs.reduce((a, r) => a + r.gap, 0) / N).toFixed(1), ' 45より遠い時間:', (rs.reduce((a, r) => a + r.far, 0) / N * 100).toFixed(0) + '%', ' 討取/分:', (rs.reduce((a, r) => a + r.kills, 0) / rs.reduce((a, r) => a + r.time, 0) * 60).toFixed(1));
  }
}
