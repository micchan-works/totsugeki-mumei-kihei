/* 難しさの測定用の模擬プレイヤー（ゲーム本体では使わない） */
'use strict';
const { angleTo, dist, wrap, rng } = require('../js/sim.js');

/** 初見の人のつもり：近い敵へまっすぐ突っ込むだけ。槍も向きも気にしない。反応は遅く、狙いもぶれる */
function novice(seed) {
  const r = rng(seed + 999);
  let next = 0, out = { dir: Math.PI, mag: 1 }, passUntil = 0;
  return (sim) => {
    if (sim.t < next) return out;
    next = sim.t + 0.35 + r() * 0.3;
    const p = sim.player;
    if (sim.t < passUntil) return out;
    const foes = sim.units.filter((u) => u.side === 'enemy');
    if (!foes.length) return (out = { dir: angleTo(p, { x: 0, z: -10 }), mag: 0.5 });
    foes.sort((a, b) => dist(p, a) - dist(p, b));
    const f = foes[0];
    if (sim.inContact(p, f)) passUntil = sim.t + 1.6;      // 当たったらしばらく駆け抜ける
    return (out = { dir: angleTo(p, f) + (r() - 0.5) * 0.4, mag: 1 });
  };
}

/** 慣れた人のつもり：少し先を読み、槍の扇と敵騎兵の正面を避け、緩いカーブで突撃を保ち、側面・背後を選ぶ */
function veteran(seed) {
  const r = rng(seed + 555);
  let next = 0, out = { dir: Math.PI, mag: 1 }, away = null;
  return (sim) => {
    if (sim.t < next) return out;
    next = sim.t + 0.2;
    const p = sim.player, f = sim.cfg.field;
    const foes = sim.units.filter((u) => u.side === 'enemy');
    const touching = foes.find((u) => sim.inContact(p, u));
    if (touching) away = { x: touching.x, z: touching.z };
    if (away && Math.hypot(p.x - away.x, p.z - away.z) > 24) away = null;   // 助走の距離を取ってから戻る
    let goal = null, bs = Infinity;
    for (const u of foes) {
      let s = dist(p, u);
      if (u.type === 'spear' && !u.routed) s += sim.hasAura(u) && sim.inFront(u, p, 70) ? 45 : 5;
      if (u.type === 'cavalry' && u.charged) s += 20;
      if (u.type === 'commander') s -= 25;
      if (s < bs) { bs = s; goal = u; }
    }
    let best = 0, bc = Infinity;
    for (let k = -5; k <= 5; k++) {
      const off = k * 0.22;
      let c = Math.abs(off) * 3, x = p.x, z = p.z, h = p.heading;
      for (let i = 1; i <= 8; i++) {
        h += off * 0.2;
        x += Math.sin(h) * 3.2; z += Math.cos(h) * 3.2;
        const q = { x, z };
        for (const u of foes) {
          const v = u.type === 'cavalry' ? u.speed * 0.22 * i : 0;
          const uu = { x: u.x + Math.sin(u.heading) * v, z: u.z + Math.cos(u.heading) * v, heading: u.heading };
          const d = dist(uu, q);
          if (sim.hasAura(u) && d < 16 && sim.inFront(uu, q, 60)) c += 25;
          if (u.type === 'cavalry' && u.charged && d < 12 && sim.inFront(uu, q, 60)) c += 20;
        }
        if (Math.abs(x) > f.halfX - 4 || Math.abs(z) > f.halfZ - 4) c += 12;
      }
      if (goal && !away) c += Math.abs(wrap(angleTo({ x, z }, goal) - h)) * 10;
      if (c < bc) { bc = c; best = off; }
    }
    // 緩いカーブを保つ（手元のぶれも少し入れる）
    return (out = { dir: p.heading + best * 0.62 + (r() - 0.5) * 0.1, mag: 1 });
  };
}
module.exports = { novice, veteran };
