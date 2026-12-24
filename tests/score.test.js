/* スコア・称号・X 投稿文 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const CONFIG = require('../js/config.js');
const Score = require('../js/score.js');

test('スコア：討取10点・生存1秒5点・指揮官500点', () => {
  assert.equal(Score.computeScore(CONFIG, { time: 132.9, kills: 102, commanders: 1 }), 2180);
});
test('称号の階段（境界の直前と直後）', () => {
  const t = (s) => Score.titleFor(CONFIG, s);
  assert.deepEqual([0, 59.9, 60, 119.9, 120, 179.9, 180, 239.9, 240, 999].map(t), [
    '戦場見習い', '戦場見習い', '一戦を凌いだ傭兵', '一戦を凌いだ傭兵', '戦場の古参', '戦場の古参',
    '名を残す傭兵', '名を残す傭兵', '伝説の無名騎士', '伝説の無名騎士']);
});
test('X投稿文：承認された文面どおり、スコアと称号が入り、URLとして元に戻せる', () => {
  const r = { time: 132.9, kills: 102, commanders: 1 };
  const want = [
    '『突撃！無名騎兵』で 132秒 生き延びた！', 'スコア：2,180点', '称号：戦場の古参',
    '討取 102名／指揮官撃破 1', '#突撃無名騎兵 @micchan_works',
    'https://micchan-works.github.io/totsugeki-mumei-kihei/'].join('\n');
  assert.equal(Score.shareText(CONFIG, r), want);
  const u = new URL(Score.shareUrl(CONFIG, r));
  assert.equal(u.origin + u.pathname, 'https://x.com/intent/post');
  assert.equal(u.searchParams.get('text'), want);
});
test('X投稿文：全角2・半角1・URL23で数えて280以内（桁が増えても）', () => {
  const text = Score.shareText(CONFIG, { time: 9999, kills: 99999, commanders: 999 });
  const [url] = text.match(/https:\S+/);
  let n = 23;
  for (const ch of text.replace(url, '')) n += ch.codePointAt(0) < 0x1100 ? 1 : 2;
  assert.ok(n <= 280, String(n));
});
