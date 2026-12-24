/* スコア・称号・X 投稿文（画面に依存しない計算だけ） */
(function (root) {
  'use strict';
  function computeScore(cfg, r) {
    return Math.floor(r.time) * cfg.score.second
      + r.kills * cfg.score.kill
      + r.commanders * cfg.score.commander;
  }
  function titleFor(cfg, time) {
    let name = cfg.titles[0].name;
    for (const t of cfg.titles) if (time >= t.from) name = t.name;
    return name;
  }
  function shareText(cfg, r) {
    const s = cfg.share;
    return [
      `『突撃！無名騎兵』で ${Math.floor(r.time)}秒 生き延びた！`,
      `スコア：${computeScore(cfg, r).toLocaleString('en-US')}点`,
      `称号：${titleFor(cfg, r.time)}`,
      `討取 ${r.kills}名／指揮官撃破 ${r.commanders}`,
      `${s.hashtag} ${s.mention}`,
      s.gameUrl,
    ].join('\n');
  }
  function shareUrl(cfg, r) {
    return cfg.share.intentUrl + '?text=' + encodeURIComponent(shareText(cfg, r));
  }
  const api = { computeScore, titleFor, shareText, shareUrl };
  root.Score = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
