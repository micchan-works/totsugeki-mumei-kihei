/*
 * 実ブラウザ（Chromium のスマホ相当の設定）での通し確認。 要 Playwright： node tests/browser.check.js [画像の保存先] [ui|full]
 * 本物のスマホではないので、手触り・fps はここでは確認できない。
 */
'use strict';
const path = require('node:path');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const CONFIG = require('../js/config.js');
const Score = require('../js/score.js');
const URL0 = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
const OUT = process.argv[2];
const PART = process.argv[3];          // ui＝操作と描画、full＝通しプレイ（省略時は両方）
const LAND = { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const PORT = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const results = [];

async function open(browser, opt, debug = true) {
  const ctx = await browser.newContext(opt);
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
  page.on('request', (q) => { if (!q.url().startsWith('file:') && !q.url().startsWith('data:') && !q.url().startsWith('blob:')) page.errors.push('外部通信: ' + q.url()); });
  await page.goto(URL0 + (debug ? '?debug' : ''));
  if (debug) await page.evaluate(() => { CONFIG.render.lowFps = 0; });     // 確認環境は遅いので自動の解像度下げを止める
  page.shot = async (name) => { if (OUT) await page.screenshot({ path: path.join(OUT, name + '.png') }); };
  page.touch = await ctx.newCDPSession(page);
  page.finger = (type, x, y) => page.touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  return page;
}
async function check(name, fn) {
  try { const info = await fn(); results.push(['OK', name, info || '']); } catch (e) { results.push(['NG', name, e.message]); }
}
const speed = (p) => p.evaluate(() => __game.sim.player.speed);
const simWait = async (p, sec) => { const t = await p.evaluate(() => __game.sim.t); await p.waitForFunction((x) => __game.sim.t >= x || __game.state === 'result', t + sec, { polling: 'raf', timeout: 60000 }); };

async function touchStick(browser) {
  const p = await open(browser, LAND);
  await p.tap('#play');
  await p.evaluate(() => { __game.sim.units = [__game.sim.player]; __game.sim.schedule = false; });
  await check('右半分に触れても動かない', async () => {
    await p.finger('touchStart', 600, 250); await p.finger('touchMove', 600, 150); await simWait(p, 0.5);
    assert.equal(await speed(p), 0); await p.finger('touchEnd');
  });
  await check('左半分：触れた場所が原点になる（2か所）', async () => {
    for (const [x, y] of [[120, 300], [300, 200]]) {
      await p.finger('touchStart', x, y);
      const b = await p.locator('#stick .base').boundingBox();
      assert.ok(Math.abs(b.x + b.width / 2 - x) < 2 && Math.abs(b.y + b.height / 2 - y) < 2, JSON.stringify(b));
      await p.finger('touchEnd');
    }
  });
  await check('軽く倒す＝並足（突撃は溜まらない）', async () => {
    await p.finger('touchStart', 150, 300); await p.finger('touchMove', 150, 272); await simWait(p, 1.6);
    const s = await speed(p);
    assert.ok(s > 1 && s <= CONFIG.types.player.walk, `速さ ${s}`);
    assert.equal(await p.evaluate(() => __game.sim.player.chargeT), 0);
    return `速さ ${s.toFixed(1)}`;
  });
  await check('深く倒す＝疾走し、突撃状態になる（ゲージと演出）', async () => {
    await p.finger('touchMove', 150, 200); await simWait(p, 2);
    assert.equal(await p.evaluate(() => __game.sim.player.charged), true);
    assert.ok(await p.evaluate(() => document.getElementById('stick').classList.contains('charged')));
    await p.shot('charge');
    return `速さ ${(await speed(p)).toFixed(1)}`;
  });
  await check('指を離すと止まり、突撃も消える', async () => {
    await p.finger('touchEnd'); await simWait(p, 1.2);
    assert.equal(await speed(p), 0); assert.equal(await p.evaluate(() => __game.sim.player.charged), false);
  });
  await check('右へ倒すと右へ曲がる', async () => {
    const x0 = await p.evaluate(() => __game.sim.player.x);
    await p.finger('touchStart', 150, 300); await p.finger('touchMove', 190, 260); await simWait(p, 1);
    assert.ok(await p.evaluate(() => __game.sim.player.x) > x0 + 1); await p.finger('touchEnd');
  });
  await check('操作中のエラー・外部通信なし', async () => assert.deepEqual(p.errors, []));
  await p.context().close();
}

async function mouse(browser) {
  const p = await open(browser, { viewport: { width: 1280, height: 720 } });
  await p.click('#play');
  await check('PC：マウスドラッグが同じスティックとして働く', async () => {
    await p.mouse.move(300, 500); await p.mouse.down(); await p.mouse.move(300, 400, { steps: 4 }); await simWait(p, 1);
    assert.ok(await speed(p) > 10); await p.shot('desktop'); await p.mouse.up(); await simWait(p, 0.9); assert.equal(await speed(p), 0);
    assert.deepEqual(p.errors, []);
  });
  await p.context().close();
}

async function stress(browser) {
  const p = await open(browser, LAND);
  await p.tap('#play');
  await check('兵総数160名＋吹き飛び演出でも描画が破綻しない', async () => {
    await p.evaluate(() => {
      const g = __game, s = g.sim;
      s.schedule = false; s.units = [s.player]; s.player.z = 34;
      const add = (side, type, n, x, z) => s.addUnit(side, type, n, x, z);
      for (let i = 0; i < 3; i++) add('player', 'infantry', 16, (i - 1) * 24, 12);
      for (let i = 0; i < 2; i++) add('enemy', 'infantry', 16, (i - 0.5) * 24, -2);
      add('enemy', 'cavalry', 12, -34, -8); add('enemy', 'cavalry', 9, 36, -8);
      add('enemy', 'spear', 14, 0, -10); add('enemy', 'spear', 12, 24, -14);
      const c = add('enemy', 'commander', 1, 0, -26); c.dir = 1; s.commander = c; s.commanderLeaveAt = s.t + 25;
      add('enemy', 'spear', 12, 0, -18).guardOf = c.id;
    });
    assert.equal(await p.evaluate(() => __game.sim.totalMen()), 160);
    await p.waitForTimeout(700);
    await p.shot('stress160');
    const a = await p.evaluate(() => ({ drawn: __game.gfx.drawn, men: __game.sim.totalMen(), fallen: __game.gfx.fallen.length, calls: __game.gfx.r.info.render.calls, tri: __game.gfx.r.info.render.triangles, gl: __game.gfx.r.getContext().getError() }));
    assert.equal(a.drawn, a.men + a.fallen, '生存者と倒れる演出が全員描かれている');
    assert.equal(a.gl, 0);
    // 全員に吹き飛び演出を重ねる最悪の場合
    await p.evaluate(() => { const g = __game; for (let i = 0; i < 80; i++) g.gfx.fallen.push({ key: 'infantry', x: i % 20 - 10, y: 3, z: 10, h: 0, vx: 0, vy: 8, vz: 0, rx: 0, spin: 5, t: 0, down: false }); });
    await p.waitForTimeout(200);
    const b = await p.evaluate(() => ({ calls: __game.gfx.r.info.render.calls, bad: (() => { for (const k in __game.gfx.mesh) { const m = __game.gfx.mesh[k]; for (let i = 0; i < m.count * 16; i++) if (!Number.isFinite(m.instanceMatrix.array[i])) return k; } return null; })() }));
    assert.equal(b.bad, null);
    assert.deepEqual(p.errors, []);
    return `兵160名：描画命令 ${a.calls}、三角形 ${a.tri}`;
  });
  await p.context().close();
}

/** 自動操縦で 60 秒を越えるまで実際に遊び、4 種の登場→終了→結果→投稿リンク→再挑戦まで通す */
async function fullPlay(browser) {
  const p = await open(browser, PORT);
  await p.shot('title');
  await p.tap('#play');
  await p.evaluate(() => {
    const g = __game; g.seen = {};
    // 確認環境は描画が遅いので、描くのは 5 フレームに 1 回だけにする（合戦の計算は毎フレームのまま）
    const draw = g.gfx.render.bind(g.gfx); let n = 0, acc = 0;
    g.gfx.render = (s, dt, real) => { acc += dt; if (++n % 5 === 0) { draw(s, acc, real); acc = 0; } };
    g.stick.read = () => {                                       // 近い歩兵へ突っ込み続けるだけの自動操縦
      const s = g.sim, me = s.player;
      for (const u of s.units) if (u.side === 'enemy' && !(u.type in g.seen)) g.seen[u.type] = s.t;
      if (s.t < 63 && me.men < 9) { me.men = 12; me.hp = 12 * me.stats.hp; }   // 確認用：63秒までは倒れない
      let f = null, d = 1e9;
      for (const u of s.units) if (u.side === 'enemy') { const q = Math.hypot(u.x - me.x, u.z - me.z) * (u.type === 'spear' && s.t < 63 ? 4 : 1); if (q < d) { d = q; f = u; } }
      if (!f) return { dir: Math.atan2(-me.x, -me.z), mag: 1 };
      return { dir: d < 11 ? me.heading : Math.atan2(f.x - me.x, f.z - me.z), mag: 1 };
    };
  });
  await check('1プレイで敵4種すべてが予定時刻に登場する（実ブラウザ）', async () => {
    await p.waitForFunction(() => __game.sim.t > 61, null, { timeout: 280000, polling: 200 });
    assert.equal(await p.locator('#commander').isVisible(), true);
    assert.equal(await p.locator('#arrow').isVisible(), true);
    assert.match(await p.locator('#notice').textContent(), /敵指揮官/);
    await p.shot('commander');
    const s = await p.evaluate(() => __game.seen);
    for (const [k, t] of [['infantry', 0], ['cavalry', 30], ['spear', 45], ['commander', 60]]) assert.ok(Math.abs(s[k] - t) < 0.3, `${k} ${s[k]}`);
    return Object.entries(s).map(([k, t]) => `${k} ${t.toFixed(1)}秒`).join('、');
  });
  await check('敗走→結果画面→X投稿文（スコア・称号入り）', async () => {
    await p.evaluate(() => { const me = __game.sim.player; me.men = Math.min(me.men, 7); me.hp = me.men * me.stats.hp; });   // 確認を早く終えるため兵を減らす
    await p.waitForFunction(() => __game.state === 'result', null, { timeout: 280000, polling: 200 });
    await p.shot('result');
    const r = await p.evaluate(() => __game.sim.result);
    const score = Score.computeScore(CONFIG, r).toLocaleString('en-US');
    assert.equal(await p.locator('#r-score').textContent(), score);
    assert.equal(await p.locator('#r-title').textContent(), Score.titleFor(CONFIG, r.time));
    const u = new URL(await p.locator('#share').getAttribute('href'));
    assert.equal(u.origin + u.pathname, 'https://x.com/intent/post');
    const text = u.searchParams.get('text');
    assert.equal(text, Score.shareText(CONFIG, r));
    assert.ok(text.includes(`スコア：${score}点`) && text.includes(`称号：${Score.titleFor(CONFIG, r.time)}`));
    assert.equal(await p.locator('#account').getAttribute('href'), 'https://x.com/micchan_works');
    return '\n---\n' + text + '\n---';
  });
  await check('自己ベストが端末内に残り、再挑戦できる', async () => {
    const best = await p.evaluate(() => Number(localStorage.getItem(CONFIG.bestKey)));
    assert.equal(best, Score.computeScore(CONFIG, await p.evaluate(() => __game.sim.result)));
    await p.tap('#again');
    const s = await p.evaluate(() => [__game.state, __game.sim.t < 2, __game.sim.player.men]);
    assert.deepEqual(s, ['play', true, CONFIG.troops.player]);
    assert.deepEqual(p.errors, []);
  });
  await p.context().close();
}

async function plain(browser) {
  const p = await open(browser, PORT, false);
  await check('通常の開き方では確認用の入口・表示が出ない／画面からはみ出さない', async () => {
    assert.equal(await p.evaluate(() => typeof window.__game), 'undefined');
    assert.equal(await p.locator('#debug').isVisible(), false);
    assert.equal(await p.locator('.rotate').isVisible(), true, '縦画面では横画面のおすすめが出る');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    for (const w of [320, 360, 390]) {                             // 操作説明は必ず 2 行に収まる
      await p.setViewportSize({ width: w, height: 700 });
      assert.ok(await p.evaluate(() => { const h = document.querySelector('.how').getBoundingClientRect(); return h.left >= 0 && h.right <= innerWidth && h.height < 60; }), `幅${w}`);
    }
    await p.setViewportSize({ width: 568, height: 320 });         // 小さいスマホの横画面
    const b = await p.locator('#play').boundingBox();
    assert.ok(b.y >= 0 && b.y + b.height <= 320);
  });
  await p.context().close();
}

(async () => {
  const browser = await chromium.launch();
  const t0 = Date.now();
  // 描画が CPU 頼みの環境なので、同時に開くのは 2 組まで
  await Promise.all([
    PART !== 'ui' && fullPlay(browser),
    PART !== 'full' && (async () => { await touchStick(browser); await mouse(browser); await stress(browser); await plain(browser); })(),
  ]);
  await browser.close();
  for (const [s, n, i] of results) console.log(`${s}  ${n}${i ? '  … ' + i : ''}`);
  console.log(`所要 ${((Date.now() - t0) / 1000).toFixed(0)}秒`);
  process.exit(results.some((r) => r[0] === 'NG') ? 1 : 0);
})();
