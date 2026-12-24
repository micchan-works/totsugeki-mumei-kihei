/*
 * 合戦の計算（描画・画面に依存しない）。
 * 部隊単位で動き、兵の数は部隊の体力から決まる。
 *
 * 1 フレームの処理順（step）：
 *   出現 → 移動 → 突撃の溜め → 【1】迎撃 → 【2】突撃の接触 → 【3】通常攻撃 → 敗走・退場 → 終了判定
 * 迎撃を必ず突撃の接触より先に処理するのが仕様の肝。
 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2;
  const rad = (d) => d * Math.PI / 180;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const wrap = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
  // 向き h の前方ベクトルは (sin h, cos h)。敵陣（-z）を向くと h = π
  const angleTo = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
  const dist = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);

  function rng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  class Sim {
    constructor(cfg, opt = {}) {
      this.cfg = cfg;
      this.rand = rng(opt.seed === undefined ? (Math.random() * 2 ** 32) : opt.seed);
      this.t = 0;
      this.units = [];
      this.events = [];
      this.nextId = 1;
      this.kills = 0;
      this.commanders = 0;
      this.over = null;               // null | 'annihilated' | 'routed'
      this.reinforceCount = 0;
      this.debutsDone = 0;
      this.nextCommanderAt = cfg.commander.firstAt;
      this.commander = null;
      this.commanderLeaveAt = 0;
      this.player = this.addUnit('player', 'cavalry', cfg.troops.player, 0, cfg.start.playerZ, { isPlayer: true });
      if (!opt.empty) {
        for (let i = 0; i < cfg.troops.allyUnits; i++) {
          this.addUnit('player', 'infantry', cfg.troops.ally, this.laneX(i, cfg.troops.allyUnits), cfg.start.allyZ);
        }
        for (let i = 0; i < cfg.troops.enemyUnits; i++) {
          this.addUnit('enemy', 'infantry', cfg.troops.infantry, this.laneX(i, cfg.troops.enemyUnits), cfg.start.enemyZ);
        }
      }
      this.schedule = !opt.noSchedule;
    }

    laneX(i, n) { return n === 1 ? 0 : (i / (n - 1) * 2 - 1) * this.cfg.start.spreadX; }

    addUnit(side, type, men, x, z, extra = {}) {
      const stats = this.cfg.types[extra.isPlayer ? 'player' : type];
      const u = {
        id: this.nextId++, side, type, stats, men, maxMen: men, hp: men * stats.hp,
        x, z, heading: side === 'player' ? Math.PI : 0, speed: 0,
        chargeT: 0, charged: false, turnLog: [], turnSum: 0,
        cd: stats.interval, touching: false, rebraceT: 0, breakT: 0,
        kb: null, routed: false, gone: false, engaged: null, target: null, retarget: 0,
        ai: null, isPlayer: false, guardOf: null, leaving: false, warn: false, slowed: false,
        ...extra,
      };
      if (type === 'cavalry' && !u.isPlayer) {
        u.ai = { mode: 'charge', t: 0, huntsPlayer: this.rand() < this.cfg.cavalryAI.preferPlayer };
      }
      this.units.push(u);
      return u;
    }

    emit(type, data) { this.events.push({ type, ...data }); }
    takeEvents() { const e = this.events; this.events = []; return e; }

    get result() { return { time: this.t, kills: this.kills, commanders: this.commanders }; }
    totalMen() { let n = 0; for (const u of this.units) n += u.men; return n; }
    radius(u) { return 0.8 + u.stats.spacing * Math.sqrt(Math.max(1, u.men)); }
    contactDist(a, b) { return (this.radius(a) + this.radius(b)) * 0.88; }
    inContact(a, b) { return dist(a, b) <= this.contactDist(a, b); }
    /** other が u の正面（片側 halfDeg 度）にいるか */
    inFront(u, other, halfDeg) { return Math.abs(wrap(angleTo(u, other) - u.heading)) <= rad(halfDeg); }
    /** 槍を構えているか。白兵交戦中と、交戦が終わって構え直すまでの間は扇が無い（迎撃も警告も表示も無し） */
    hasAura(u) {
      return u.type === 'spear' && !u.routed && !u.gone && u.men > 0 && !u.touching && u.rebraceT <= 0;
    }
    inAura(spear, other) {
      return this.hasAura(spear) && dist(spear, other) <= this.cfg.aura.range
        && this.inFront(spear, other, this.cfg.aura.halfDeg);
    }
    /** その部隊の「通常攻撃 1 回分」のダメージ。突撃・迎撃の倍率はこれに掛かる */
    normalHit(u) { return Math.min(u.men, u.stats.fighters) * u.stats.atk; }

    /* ================= 1 フレーム ================= */
    step(dt, input) {
      if (this.over) return;
      this.t += dt;
      if (this.schedule) this.runSchedule();
      for (const u of this.units) this.moveUnit(u, dt, input);
      this.separate(dt);
      for (const u of this.units) this.updateCharge(u, dt);
      this.resolveIntercepts();       // 【1】迎撃
      this.resolveCharges();          // 【2】突撃の接触
      this.resolveNormal(dt);         // 【3】通常攻撃
      this.updateWarnings();
      this.cleanup();
    }

    /* ================= 出現 ================= */
    runSchedule() {
      const c = this.cfg, cc = c.commander;
      // 指揮官（増援より先に処理し、兵総数の枠を確保する）
      if (!this.commander && this.t >= this.nextCommanderAt) this.spawnCommander();
      if (this.commander && !this.commander.leaving && this.t >= this.commanderLeaveAt) {
        this.commander.leaving = true;
        for (const u of this.units) if (u.guardOf === this.commander.id) u.leaving = true;
        this.nextCommanderAt = this.commanderLeaveAt + cc.respawn;
        this.emit('commanderLeave', {});
      }
      // 時刻指定の初登場
      const debuts = c.reinforce.debuts;
      while (this.debutsDone < debuts.length && this.t >= debuts[this.debutsDone].at) {
        const d = debuts[this.debutsDone++];
        this.spawnEnemy(d.type);      // 空き枠があれば枠を埋め、なければ一時的な追加になる
        this.emit('debut', { unitType: d.type, text: d.notice });
      }
      // 30 秒ごとの補充
      const n = Math.floor(this.t / c.reinforce.interval);
      if (n > this.reinforceCount) {
        this.reinforceCount = n;
        this.reinforce();
      }
    }

    activeCount(side) {
      return this.units.filter((u) => u.side === side && !u.isPlayer && !u.routed
        && u.type !== 'commander' && !u.guardOf).length;
    }
    /** 上限までの残り人数。指揮官が不在の間は、その分（指揮官＋護衛）を空けておく */
    room() {
      const reserve = this.commander ? 0 : this.cfg.troops.guard + 1;
      return this.cfg.troops.maxTotal - reserve - this.totalMen();
    }
    spawnX() { return (this.rand() * 2 - 1) * this.cfg.start.spreadX * 1.3; }
    spawnEnemy(type) {
      const men = Math.min(this.cfg.troops[type], this.room());
      if (men < this.cfg.troops.minSpawn) return null;
      return this.addUnit('enemy', type, men, this.spawnX(), this.cfg.field.enemySpawnZ);
    }
    pickType() {
      let m = this.cfg.reinforce.mix[0];
      for (const k of this.cfg.reinforce.mix) if (this.t >= k.from) m = k;
      let r = this.rand() * (m.infantry + m.cavalry + m.spear);
      if ((r -= m.infantry) < 0) return 'infantry';
      if ((r -= m.cavalry) < 0) return 'cavalry';
      return 'spear';
    }
    reinforce() {
      const c = this.cfg;
      for (let i = this.activeCount('player'); i < c.troops.allyUnits; i++) {
        const men = Math.min(c.troops.ally, this.room());
        if (men < c.troops.minSpawn) break;
        this.addUnit('player', 'infantry', men, this.spawnX(), c.field.allySpawnZ);
      }
      for (let i = this.activeCount('enemy'); i < c.troops.enemyUnits; i++) {
        if (!this.spawnEnemy(this.pickType())) break;
      }
    }
    spawnCommander() {
      const cc = this.cfg.commander;
      const dir = this.rand() < 0.5 ? -1 : 1;
      const x = -dir * cc.range * 0.6;
      const cmd = this.addUnit('enemy', 'commander', 1, x, cc.z, { dir });
      this.commander = cmd;
      this.commanderLeaveAt = this.nextCommanderAt + cc.stay;   // 予定時刻を基準にし、フレームの端数を積み重ねない
      this.addUnit('enemy', 'spear', this.cfg.troops.guard, x, cc.z + cc.guardAhead, { guardOf: cmd.id });
      this.emit('commanderAppear', { text: cc.notice });
    }

    /* ================= 移動 ================= */
    /** 目標の向きと速さへ近づける共通処理 */
    drive(u, dt, wantHeading, wantSpeed, turnRate) {
      const m = this.cfg.move;
      let dh = 0;
      if (wantHeading !== null) {
        const diff = wrap(wantHeading - u.heading);
        dh = clamp(diff * Math.min(1, m.steer * dt), -turnRate * dt, turnRate * dt);
        u.heading = wrap(u.heading + dh);
      }
      u.turnLog.push([this.t, dh]);
      u.turnSum += dh;
      const dv = wantSpeed - u.speed;
      u.speed += clamp(dv, -m.brake * dt, m.accel * dt);
      const f = this.cfg.field;
      const nx = u.x + Math.sin(u.heading) * u.speed * dt;
      const nz = u.z + Math.cos(u.heading) * u.speed * dt;
      const free = u.routed || u.leaving || u.guardOf;
      u.x = clamp(nx, -f.halfX, f.halfX);
      u.z = free ? nz : clamp(nz, -f.halfZ, f.halfZ);
      // 柵に正面から突っ込んだら止まる（かすめるだけなら滑る）
      const lost = Math.hypot(nx - u.x, nz - u.z);
      if (lost > u.speed * dt * 0.7) u.speed = Math.min(u.speed, u.stats.gallop * 0.3);
    }

    moveUnit(u, dt, input) {
      if (u.breakT > 0) u.breakT -= dt;
      if (u.kb) {
        const k = Math.min(dt, u.kb.t);
        const f = this.cfg.field;
        u.x = clamp(u.x + u.kb.vx * k, -f.halfX, f.halfX);
        u.z = clamp(u.z + u.kb.vz * k, -f.halfZ, f.halfZ);
        u.kb.t -= dt;
        u.speed = 0;
        if (u.kb.t <= 0) u.kb = null;
        return;
      }
      if (u.isPlayer) return this.movePlayer(u, dt, input);
      if (u.routed) {
        const s = u.stats.gallop * this.cfg.move.fleeSpeed;
        return this.drive(u, dt, u.side === 'enemy' ? Math.PI : 0, s, 2.5);
      }
      if (u.type === 'commander') return this.moveCommander(u, dt);
      if (u.guardOf) return this.moveGuard(u, dt);
      if (u.type === 'cavalry') return this.moveCavalry(u, dt);
      return this.moveFoot(u, dt);
    }

    movePlayer(u, dt, input) {
      const m = this.cfg.move, s = u.stats;
      const mag = input && input.dir !== null && input.dir !== undefined ? clamp(input.mag, 0, 1) : 0;
      let want = 0;
      if (mag >= m.deep) want = s.gallop * (0.9 + 0.1 * (mag - m.deep) / (1 - m.deep));
      else if (mag > m.deadzone) want = s.walk * (0.35 + 0.65 * (mag - m.deadzone) / (m.deep - m.deadzone));
      u.slowed = u.touching && u.breakT <= 0;
      if (u.slowed) want *= m.meleeSlow;
      this.drive(u, dt, mag > m.deadzone ? input.dir : null, want, s.turn);
    }

    moveCommander(u, dt) {
      const cc = this.cfg.commander;
      if (u.leaving) return this.drive(u, dt, Math.PI, cc.leaveSpeed, 2.5);
      if (u.x * u.dir > cc.range) u.dir *= -1;
      this.drive(u, dt, u.dir * Math.PI / 2, 0, 2);
      u.x += u.dir * cc.speed * dt;                                // 戦線と平行にだけ動く
    }

    moveGuard(u, dt) {
      const cc = this.cfg.commander;
      if (u.leaving) return this.drive(u, dt, Math.PI, cc.leaveSpeed, 2.5);
      const cmd = this.commander;
      // 指揮官の前に立ち、近い相手へゆっくり向き直る（横歩きで付いていく）
      const foe = this.nearest(u, (o) => o.side !== u.side && !o.routed, 45);
      const turn = u.stats.turn * (u.touching ? this.cfg.move.spearMeleeTurn : 1);
      this.drive(u, dt, foe ? angleTo(u, foe) : 0, 0, turn);
      const sp = u.stats.walk * dt;
      u.x += clamp(cmd.x - u.x, -sp, sp);
      u.z += clamp(cmd.z + cc.guardAhead - u.z, -sp, sp);
    }

    nearest(u, filter, maxDist = Infinity) {
      let best = null, bd = maxDist;
      for (const o of this.units) {
        if (o === u || o.gone || o.men <= 0 || !filter(o)) continue;
        const d = dist(u, o);
        if (d < bd) { bd = d; best = o; }
      }
      return best;
    }
    validTarget(u, o) {
      if (!o || o.gone || o.men <= 0 || o.routed || o.side === u.side) return false;
      if (o.type === 'commander') return false;                    // 指揮官を討つのは自部隊の役
      if (o.guardOf && dist(u, o) > 18) return false;              // 味方は敵陣の奥まで釣られない
      return true;
    }
    pickTarget(u, dt) {
      u.retarget -= dt;
      if (this.validTarget(u, u.target) && (u.touching || u.retarget > 0)) return u.target;
      u.retarget = 1.5;
      u.target = this.nearest(u, (o) => this.validTarget(u, o));
      return u.target;
    }

    moveFoot(u, dt) {
      const tgt = this.pickTarget(u, dt);
      const s = u.stats;
      if (!tgt) {                                                  // 相手がいなければ戦線で待つ
        const hold = u.side === 'player' ? 6 : -6;
        const far = Math.abs(u.z - hold) > 1.5;
        const facing = u.side === 'player' ? Math.PI : 0;
        const h = far ? (u.z > hold ? Math.PI : 0) : facing;
        return this.drive(u, dt, h, far ? s.walk : 0, s.turn);
      }
      const reach = this.contactDist(u, tgt) * 0.92;
      const near = dist(u, tgt) <= reach;
      const turn = s.turn * (u.type === 'spear' && u.touching ? this.cfg.move.spearMeleeTurn : 1);
      this.drive(u, dt, angleTo(u, tgt), near ? 0 : s.walk, turn);
    }

    moveCavalry(u, dt) {
      const a = u.ai, s = u.stats, c = this.cfg.cavalryAI, f = this.cfg.field;
      a.t -= dt;
      if (a.mode === 'melee') {
        const foe = this.validTarget(u, u.target) ? u.target : null;
        if (a.t <= 0 || !foe) { a.mode = 'ride'; a.t = c.ride; a.dir = u.heading; }
        const near = foe && dist(u, foe) <= this.contactDist(u, foe) * 0.9;
        return this.drive(u, dt, foe ? angleTo(u, foe) : null, near || !foe ? 0 : s.walk, s.turn);
      }
      if (a.mode === 'ride') {
        if (a.t <= 0) { a.mode = 'charge'; a.t = 9; u.target = null; a.huntsPlayer = this.rand() < c.preferPlayer; }
        const out = Math.abs(u.x) > f.halfX - 14 || Math.abs(u.z) > f.halfZ - 10;
        return this.drive(u, dt, out ? angleTo(u, { x: 0, z: 0 }) : a.dir, s.gallop, s.turn);
      }
      // charge：狙いを定めて駆ける
      if (!this.validTarget(u, u.target)) {
        u.target = a.huntsPlayer || !this.nearest(u, (o) => this.validTarget(u, o) && !o.isPlayer)
          ? this.player : this.nearest(u, (o) => this.validTarget(u, o) && !o.isPlayer);
        a.t = 9;
      }
      const tgt = u.target;
      if (this.inContact(u, tgt) && !u.charged) {                  // 勢いのないまま接触：乱戦へ
        a.mode = 'melee'; a.t = tgt.isPlayer ? 1.2 : c.melee;
      } else if (a.t <= 0) {
        a.mode = 'ride'; a.t = c.ride; a.dir = u.heading;
      }
      // 間近では狙いを変えられない＝横へかわせる
      const locked = u.charged && dist(u, tgt) < c.commit && this.inFront(u, tgt, 60);
      if (locked) a.t = Math.min(a.t, 1.2);
      this.drive(u, dt, locked ? null : angleTo(u, tgt), s.gallop, s.turn);
    }

    /** 同じ側の AI 部隊どうしが重ならないように押し離す */
    separate(dt) {
      const us = this.units;
      for (let i = 0; i < us.length; i++) {
        for (let j = i + 1; j < us.length; j++) {
          const a = us[i], b = us[j];
          if (a.side !== b.side || a.isPlayer || b.isPlayer || a.routed || b.routed) continue;
          if (a.type === 'commander' || b.type === 'commander') continue;
          const need = this.radius(a) + this.radius(b);
          const d = dist(a, b);
          if (d >= need) continue;
          const nx = d > 0.01 ? (b.x - a.x) / d : 1, nz = d > 0.01 ? (b.z - a.z) / d : 0;
          const p = Math.min(need - d, 5 * dt) / 2;
          if (!a.guardOf) { a.x -= nx * p; a.z -= nz * p; }
          if (!b.guardOf) { b.x += nx * p; b.z += nz * p; }
        }
      }
    }

    /* ================= 突撃の溜め ================= */
    updateCharge(u, dt) {
      const c = this.cfg.charge;
      while (u.turnLog.length && u.turnLog[0][0] <= this.t - c.sharpTurnWindow) u.turnSum -= u.turnLog.shift()[1];
      if (u.type !== 'cavalry' || u.routed) { u.chargeT = 0; u.charged = false; return; }
      const galloping = !u.kb && u.speed >= u.stats.gallop * c.gallopRatio;
      const sharp = Math.abs(u.turnSum) >= rad(c.sharpTurnDeg);
      if (!galloping || sharp) {
        if (u.charged) this.emit('chargeLost', { id: u.id, why: sharp ? 'turn' : 'stop' });
        u.chargeT = 0;
        u.charged = false;
        return;
      }
      u.chargeT = Math.min(c.time, u.chargeT + dt);
      if (!u.charged && u.chargeT >= c.time - 1e-6) {
        u.charged = true;
        this.emit('charged', { id: u.id });
      }
    }
    dropCharge(u) { u.charged = false; u.chargeT = 0; }

    /* ================= 【1】迎撃 ================= */
    resolveIntercepts() {
      const a = this.cfg.aura;
      for (const s of this.units) {
        if (!this.hasAura(s)) continue;
        for (const u of this.units) {
          if (u.side === s.side || !u.charged || u.gone || u.men <= 0) continue;
          if (!this.inAura(s, u)) continue;
          this.dropCharge(u);                                      // 突撃消去
          this.damage(s, u, this.normalHit(s) * a.interceptMultiplier, 'intercept');
          const d = Math.max(0.01, dist(s, u)), v = a.knockback / a.knockbackTime;
          u.kb = { vx: (u.x - s.x) / d * v, vz: (u.z - s.z) / d * v, t: a.knockbackTime };
          u.speed = 0;
          this.emit('intercept', { id: u.id, by: s.id });
        }
      }
    }

    /* ================= 【2】突撃の接触 ================= */
    resolveCharges() {
      const c = this.cfg.charge;
      const hits = [], done = new Set();
      for (const u of this.units) {
        if (!u.charged || u.gone || done.has(u.id)) continue;
        const foe = this.nearest(u, (o) => o.side !== u.side && this.inContact(u, o) && this.inFront(u, o, c.frontHalfDeg));
        if (!foe) continue;
        done.add(u.id);
        // 正面の突撃どうし＝痛み分け。相手の側面・背後なら一方的（相手の向きで決まる）
        const clash = foe.charged && !done.has(foe.id) && this.inFront(foe, u, c.frontHalfDeg);
        hits.push([u, foe, this.normalHit(u) * c.multiplier, clash]);
        if (clash) { done.add(foe.id); hits.push([foe, u, this.normalHit(foe) * c.multiplier, clash]); }
        else if (foe.charged) { this.dropCharge(foe); }            // 横腹を突かれた側の勢いは消える
      }
      for (const [u, foe, dmg, clash] of hits) {
        this.dropCharge(u);                                        // 1 回与えて解除
        u.breakT = this.cfg.move.breakthrough;
        this.emit('chargeHit', { id: u.id, on: foe.id, clash });
        this.damage(u, foe, dmg, 'charge');
        if (u.ai) {
          if (foe.isPlayer) { u.ai.mode = 'ride'; u.ai.t = this.cfg.cavalryAI.ride; u.ai.dir = u.heading; }
          else { u.ai.mode = 'melee'; u.ai.t = this.cfg.cavalryAI.melee; u.target = foe; }
        }
      }
    }

    /* ================= 【3】通常攻撃 ================= */
    resolveNormal(dt) {
      const hits = [];
      for (const u of this.units) {
        const foe = u.gone || u.men <= 0 ? null
          : this.nearest(u, (o) => o.side !== u.side && this.inContact(u, o)
            && !(o.type === 'commander' && !u.isPlayer));
        u.engaged = foe ? foe.id : null;
        if (!foe) {
          u.touching = false; u.cd = u.stats.interval;
          if (u.rebraceT > 0) u.rebraceT -= dt;
          continue;
        }
        u.touching = true;
        u.rebraceT = this.cfg.aura.rebrace;
        if (u.routed) continue;
        u.cd -= dt;
        if (u.cd > 0) continue;
        u.cd += u.stats.interval;
        if (this.inAura(foe, u)) { this.emit('blocked', { id: u.id, by: foe.id }); continue; } // 槍オーラで無効
        hits.push([u, foe, this.normalHit(u)]);
      }
      for (const [u, foe, dmg] of hits) this.damage(u, foe, dmg, 'normal');
    }

    damage(from, to, amount, kind) {
      if (to.men <= 0) return;
      const before = to.men;
      to.hp = Math.max(0, to.hp - amount);
      to.men = Math.ceil(to.hp / to.stats.hp - 1e-9);
      const killed = before - to.men;
      if (from.isPlayer) {
        if (to.type === 'commander') { if (to.men === 0) this.commanders++; }
        else this.kills += killed;
      }
      this.emit('damage', { from: from.id, to: to.id, amount, killed, kind, x: from.x, z: from.z });
    }

    /* ================= 槍オーラの警告 ================= */
    updateWarnings() {
      const a = this.cfg.aura, p = this.player;
      for (const s of this.units) {
        s.warn = p.charged && s.side !== p.side && this.hasAura(s) && dist(s, p) <= a.warnRange
          && this.inFront(s, p, a.warnHalfDeg) && this.inFront(p, s, a.warnAimDeg);
      }
    }

    /* ================= 敗走・退場・終了 ================= */
    cleanup() {
      const f = this.cfg.field;
      for (const u of this.units) {
        if (u.men <= 0) {
          u.gone = true;
          if (u === this.commander) {
            this.commander = null;
            this.nextCommanderAt = this.t + this.cfg.commander.respawn;
            // 護衛は通常の敵部隊として残る（時間切れの退場なら一緒に去る）
            for (const g of this.units) if (g.guardOf === u.id) { g.guardOf = null; g.leaving = false; }
            this.emit('commanderDown', {});
          }
          continue;
        }
        if (!u.routed && u.type !== 'commander' && u.men <= u.maxMen * this.cfg.routRatio) {
          u.routed = true;
          this.dropCharge(u);
          this.emit('rout', { id: u.id });
        }
        if ((u.routed || u.leaving || u.guardOf) && Math.abs(u.z) > f.halfZ + 5) {
          u.gone = true;
          if (u === this.commander) { this.commander = null; this.emit('commanderGone', {}); }
        }
      }
      if (this.player.men <= 0) this.over = 'annihilated';
      else if (this.player.routed) this.over = 'routed';
      if (this.over) this.emit('over', { why: this.over });
      this.units = this.units.filter((u) => !u.gone || u.isPlayer);
    }
  }

  const api = { Sim, rng, wrap, angleTo, dist, rad };
  root.SimLib = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
