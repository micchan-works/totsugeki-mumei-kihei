/* 画面の流れ（タイトル → 戦闘 → 結果）と、戦闘中の表示 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const C = window.CONFIG, Score = window.Score, { Sim } = window.SimLib;
  const debug = new URLSearchParams(location.search).has('debug');
  const mobile = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;   // 軽量モードの自動適用

  let gfx;
  try { gfx = new window.GameRenderer($('view'), C, mobile); } catch (e) {
    console.error(e);
    $('title').hidden = true;
    $('fatal').hidden = false;
    $('fatal').textContent = 'この端末（またはブラウザ）では 3D 表示を始められませんでした。別のブラウザで開いてみてください。';
    return;
  }
  const stick = new window.Stick($('stage'), $('stick'), C);
  let sim = new Sim(C, {}), state = 'title', endT = 0, last = 0, noticeT = 0;
  gfx.reset(sim);

  /* ---- 自己ベスト（端末内だけ） ---- */
  const best = {
    get() { try { return Number(localStorage.getItem(C.bestKey)) || 0; } catch (_) { return 0; } },
    set(v) { try { localStorage.setItem(C.bestKey, String(v)); } catch (_) { /* 保存できない設定でも遊べる */ } },
  };
  const fmt = (n) => n.toLocaleString('en-US');
  const showBest = () => { const b = best.get(); $('best-title').textContent = b ? `自己ベスト ${fmt(b)}点` : ''; };

  /* ---- 画面の切り替え ---- */
  function start() {
    sim = new Sim(C, {});
    gfx.reset(sim);
    state = 'play'; endT = 0; noticeT = 0;
    $('title').hidden = $('result').hidden = true;
    $('hud').hidden = $('stick').hidden = false;
    $('commander').hidden = $('arrow').hidden = true;
    $('notice').classList.remove('on'); $('pop').className = '';
    stick.release(); stick.enabled = true; stick.used = false;
    if (document.activeElement) document.activeElement.blur();
  }
  function finish() {
    state = 'result';
    stick.enabled = false; stick.release();
    const r = sim.result, score = Score.computeScore(C, r), old = best.get();
    if (score > old) best.set(score);
    $('r-why').textContent = sim.over === 'routed' ? '自部隊は敗走した' : '自部隊は壊滅した';
    $('r-title').textContent = Score.titleFor(C, r.time);
    $('r-score').textContent = fmt(score);
    $('r-best').textContent = score > old ? '自己ベスト更新！' : `自己ベスト ${fmt(old)}点`;
    $('r-time').textContent = `${Math.floor(r.time)}秒`;
    $('r-kills').textContent = `${r.kills}名`;
    $('r-cmd').textContent = `${r.commanders}`;
    $('share').href = Score.shareUrl(C, r);
    $('account').href = C.share.accountUrl;
    $('hud').hidden = $('stick').hidden = true;
    $('result').hidden = false;
    $('result').scrollTop = 0;
  }
  $('play').addEventListener('click', start);
  $('again').addEventListener('click', start);

  /* ---- 戦闘中の表示 ---- */
  function notice(text) { $('notice').textContent = text; $('notice').classList.add('on'); noticeT = 3.6; }
  function pop(text, cls = '') { const p = $('pop'); p.className = ''; void p.offsetWidth; p.textContent = text; p.className = 'on ' + cls; }

  function handle(e) {
    const me = sim.player.id;
    gfx.onEvent(e, sim);
    if (e.type === 'debut' || e.type === 'commanderAppear') notice(e.text);
    else if (e.type === 'commanderLeave') notice('敵指揮官は退いていく…');
    else if (e.type === 'commanderDown') { notice('敵指揮官を討ち取った！'); pop(`+${C.score.commander}点`, 'gold'); }
    else if (e.type === 'charged' && e.id === me) pop('突撃！', 'gold');
    else if (e.type === 'intercept' && e.id === me) pop('迎撃された！', 'bad');
    else if (e.type === 'blocked' && e.id === me) pop('槍に阻まれた', 'bad');
    else if (e.type === 'chargeHit' && e.clash && (e.id === me || e.on === me)) pop('痛み分け');
    else if (e.type === 'chargeHit' && e.on === me) pop('突かれた！', 'bad');
    else if (e.type === 'damage' && e.from === me && e.killed > 0 && sim.units.some((u) => u.id === e.to && u.type !== 'commander')) pop(`討取 ${e.killed}`);
    else if (e.type === 'over') { pop(e.why === 'routed' ? '敗走…' : '壊滅…', 'bad'); endT = 1.5; state = 'ending'; stick.enabled = false; stick.release(); }
  }

  const cache = {};
  const set = (id, v) => { if (cache[id] !== v) { cache[id] = v; $(id).textContent = v; } };
  function updateHud(dt) {
    const p = sim.player, r = sim.result;
    set('score', fmt(Score.computeScore(C, r)));
    set('time', `${Math.floor(r.time)}秒`);
    set('kills', `討取 ${r.kills}`);
    set('men', String(p.men));
    $('men-fill').style.transform = `scaleX(${p.men / p.maxMen})`;
    $('men-box').classList.toggle('low', p.men <= p.maxMen * 0.5);
    const st = $('stick');
    st.style.setProperty('--g', (p.chargeT / C.charge.time).toFixed(3));
    st.classList.toggle('charged', p.charged);
    st.classList.toggle('used', stick.used);
    st.classList.toggle('keys', stick.id === null && stick.keys.size > 0);
    if (noticeT > 0 && (noticeT -= dt) <= 0) $('notice').classList.remove('on');
    updateCommander();
  }

  /** 指揮官：残り時間バーと、画面端の方向矢印（画面内にいる時は頭上から指す） */
  function updateCommander() {
    const c = sim.commander;
    $('commander').hidden = $('arrow').hidden = !c;
    if (!c) return;
    const left = Math.max(0, (sim.commanderLeaveAt - sim.t) / C.commander.stay);
    $('cmd-fill').style.transform = `scaleX(${left})`;
    set('cmd-text', c.leaving ? '敵指揮官 退却中' : `敵指揮官 残り${Math.ceil(left * C.commander.stay)}秒`);
    const w = innerWidth, h = innerHeight, m = 40, top = gfx.portrait ? 130 : 96, bottom = h - (gfx.portrait ? 230 : m);   // 縦画面ではスティックを避ける
    const s = gfx.project(c.x, 6.6, c.z);
    let x = s.x, y = s.y - 34, ang = 90;
    const inside = !s.behind && x > m && x < w - m && y > top && y < bottom;
    if (!inside) {
      // 画面外：カメラから見た方角へ、画面の中心から端まで伸ばす
      const rel = window.SimLib.wrap(Math.atan2(c.x - gfx.camX, c.z - gfx.camZ) - gfx.camYaw);
      const dx = -Math.sin(rel), dy = -Math.cos(rel);
      const cx = w / 2, cy = (top + bottom) / 2;
      const k = Math.min(Math.abs(dx) > 1e-4 ? (w / 2 - m) / Math.abs(dx) : 1e9, Math.abs(dy) > 1e-4 ? (bottom - top) / 2 / Math.abs(dy) : 1e9);
      x = cx + dx * k; y = cy + dy * k;
      ang = Math.atan2(dy, dx) * 180 / Math.PI;
    }
    const a = $('arrow');
    a.style.transform = `translate(${x}px,${y}px)`;
    a.firstElementChild.style.transform = `rotate(${ang}deg)`;
  }

  /* ---- 毎フレーム ---- */
  function advance(dt) {
    if (state !== 'play' && state !== 'ending') return;
    const n = Math.max(1, Math.ceil(dt / (1 / 30)));
    for (let i = 0; i < n && state === 'play'; i++) {
      sim.step(dt / n, stick.read(gfx.camYaw));
      for (const e of sim.takeEvents()) handle(e);
    }
    updateHud(dt);
    if (state === 'ending' && (endT -= dt) <= 0) finish();
  }
  function frame(now) {
    requestAnimationFrame(frame);
    const real = (now - last) / 1000; last = now;
    const dt = Math.min(0.1, Math.max(0, real));
    advance(dt);
    gfx.render(sim, state === 'ending' ? dt * 0.45 : dt, real);
    if (debug) {
      $('debug').textContent = `fps ${gfx.fps.toFixed(0)}  兵 ${sim.totalMen()}  描画 ${gfx.drawn}\n描画命令 ${gfx.r.info.render.calls}  三角形 ${gfx.r.info.render.triangles}\n解像度 x${gfx.pixelRatio.toFixed(2)} ${mobile ? '軽量' : '標準'}`;
    }
  }
  addEventListener('resize', () => gfx.resize());
  showBest();
  if (debug) {                                        // ?debug を付けた時だけ：fps の表示と、確認用の入口
    $('debug').hidden = false;
    window.__game = { get sim() { return sim; }, get state() { return state; }, gfx, stick, start, C };
  }
  requestAnimationFrame((t) => { last = t; frame(t); });
})();
