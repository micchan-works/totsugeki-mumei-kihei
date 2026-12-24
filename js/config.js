/*
 * 『突撃！無名騎兵』の調整数字は、すべてこの 1 つのオブジェクトにあります。
 *  [仕様] … SPEC.md に書かれている数字（変えるなら SPEC.md も一緒に）
 *  [仮]   … SPEC.md に無いため仮置きした数字（自由に調整してよい）
 * 距離の単位は「歩」相当（兵 1 人の幅 ≒ 1）、時間は秒、角度は度。
 */
(function (root) {
  'use strict';
  const CONFIG = {
    /* ---- 部隊の兵数 ---- */
    troops: {
      player: 20,          // [仮] 自部隊（騎兵）
      ally: 16,            // [仮] 味方 AI 部隊（歩兵）
      infantry: 16,        // [仮] 敵歩兵
      cavalry: 12,         // [仮] 敵騎兵
      spear: 14,           // [仮] 敵槍兵
      guard: 12,           // [仕様] 指揮官の護衛（槍兵）
      allyUnits: 3,        // [仕様] 味方 AI 部隊の数
      enemyUnits: 3,       // [仕様] 敵 AI 部隊の数
      maxTotal: 160,       // [仕様] 同時に出る兵の総数の上限
      minSpawn: 6,         // [仮] 上限で削られてこれ未満になる部隊は出さない
    },

    /* 残り兵数がこの割合以下になった部隊は敗走する（自部隊なら終了） */
    routRatio: 0.25,       // [決定] 制作者回答：残り25%で敗走・回復なし

    /* ---- 増援 ---- */
    reinforce: {
      interval: 30,        // [仕様] 増援の間隔
      // 必ず 1 部隊登場させる時刻（空き枠がなければ一時的に 1 部隊追加）
      debuts: [            // [仕様] 時刻／[決定] 追加の方式
        { at: 30, type: 'cavalry', notice: '敵騎兵が来た！ 側面か背後から突け' },
        { at: 45, type: 'spear', notice: '槍兵が来た！ 正面の突撃は危険' },
      ],
      // 増援の兵種構成（from 秒以降に適用。数字は出やすさの重み）
      mix: [               // [仕様] 時間帯の考え方／[仮] 重み
        { from: 0, infantry: 1, cavalry: 0, spear: 0 },
        { from: 30, infantry: 6, cavalry: 4, spear: 0 },
        { from: 45, infantry: 5, cavalry: 3, spear: 2 },
        { from: 120, infantry: 4, cavalry: 3, spear: 3 },
        { from: 180, infantry: 2, cavalry: 4, spear: 4 },
      ],
    },

    /* ---- 指揮官 ---- */
    commander: {
      firstAt: 60,         // [仕様] 初回出現
      stay: 25,            // [仕様] 滞在
      respawn: 45,         // [仕様] 退場または撃破から再出現まで
      z: -60,              // [仮] 敵陣後方の位置（戦線は z=0、敵陣はマイナス側）
      range: 46,           // [仮] 横移動の幅（中央から左右に）
      speed: 3,            // [仮] 横移動の速さ
      leaveSpeed: 9,       // [仮] 退場の速さ
      guardAhead: 8,       // [仮] 護衛が指揮官の前に立つ距離
      notice: '敵指揮官あらわる！ 討てば +500点',
    },

    /* ---- スコアと称号 ---- */
    score: { kill: 10, second: 5, commander: 500 },   // [仕様]
    titles: [                                         // [仕様]
      { from: 0, name: '戦場見習い' },
      { from: 60, name: '一戦を凌いだ傭兵' },
      { from: 120, name: '戦場の古参' },
      { from: 180, name: '名を残す傭兵' },
      { from: 240, name: '伝説の無名騎士' },
    ],

    /* ---- 突撃 ---- */
    charge: {
      time: 0.9,           // [仕様] 疾走をこの秒数続けると突撃状態
      multiplier: 3,       // [仕様] 接触で「通常攻撃 1 回分」の何倍か
      gallopRatio: 0.8,    // [仮] 最高速のこの割合以上を「疾走」とみなす
      sharpTurnDeg: 60,    // [仮] sharpTurnWindow 秒でこれ以上向きが変わると「急な切り返し」
      sharpTurnWindow: 0.5,
      frontHalfDeg: 60,    // [仮] 正面とみなす片側の角度（突撃の当たり／正面衝突の判定）
    },

    /* ---- 槍オーラ（扇）：構えている槍兵への突撃に対する迎撃専用。通常攻撃には影響しない ---- */
    aura: {
      halfDeg: 50,         // [仮] 扇の片側の角度
      rebrace: 1.5,        // [仮] 白兵交戦が終わってから構え直して扇が戻るまでの秒数（交戦中は扇なし＝[仕様]）
      range: 13.5,         // [仮] 扇の半径（部隊の中心から相手部隊の中心まで）
      interceptMultiplier: 2.5, // [仕様] 迎撃は槍兵の「通常攻撃 1 回分」の何倍か
      knockback: 10,       // [仮] ノックバックの距離
      knockbackTime: 0.45, // [仮]
      warnRange: 36,       // [仮] 強い警告表示を出す距離
      warnHalfDeg: 65,     // [仮] 警告を出す正面の片側の角度（扇より少し広い）
      warnAimDeg: 40,      // [仮] 自部隊が槍兵の方へ向かっているとみなす角度
    },

    /*
     * 兵種の基礎数値 [仮]。兵種どうしの相性倍率は無い（相性はアクションで決まる）。
     *  hp：兵 1 人の体力 ／ atk：兵 1 人が 1 回の攻撃で与えるダメージ
     *  fighters：同時に戦える人数の上限 ／ interval：通常攻撃の間隔（接触してから初撃までも同じ）
     */
    types: {
      infantry: { hp: 12, atk: 0.65, fighters: 16, interval: 1.4, walk: 4.2, gallop: 4.2, turn: 2.0, spacing: 0.85 },
      spear: { hp: 12, atk: 1.5, fighters: 12, interval: 2.8, walk: 3.8, gallop: 3.8, turn: 0.75, spacing: 0.85 },
      cavalry: { hp: 14, atk: 1.7, fighters: 12, interval: 3.0, walk: 7, gallop: 13, turn: 1.1, spacing: 1.1 },
      commander: { hp: 60, atk: 8, fighters: 1, interval: 3.0, walk: 3, gallop: 9, turn: 2.0, spacing: 1.1 },
      player: { hp: 20, atk: 1.7, fighters: 12, interval: 3.0, walk: 7, gallop: 15, turn: 2.6, spacing: 1.1 },
    },

    /* ---- 動き ---- */
    move: {
      deadzone: 0.12,      // [仮] スティックの遊び
      deep: 0.7,           // [仮] ここから先の倒し量が「疾走」
      accel: 15,
      brake: 24,
      steer: 3.2,          // 向きの追従の強さ
      meleeSlow: 0.6,      // 敵と接触中の速度（突き抜け中は除く）
      breakthrough: 1.0,   // 突撃を当てた直後、減速せずに突き抜けられる秒数
      spearMeleeTurn: 0.45, // 乱戦中の槍兵の向き直り速度の倍率（槍が逸れた隙）
      fleeSpeed: 1.25,     // 敗走中の速度の倍率
    },
    cavalryAI: {
      preferPlayer: 0.35,  // 敵騎兵が自部隊を狙う割合（駆け抜けるたびに選び直す）
      melee: 5,            // 味方部隊に当たった後、乱戦にとどまる秒数
      ride: 2.6,           // 当たった／外した後に駆け抜ける秒数
      commit: 15,          // この距離まで迫ると狙いを変えられない（横へかわせる）
    },

    /* ---- 戦場 ---- */
    // [仮] 広さは中央から端までの距離。増援は柵際ではなく少し内側に出し、広げても戦線までの行軍を延ばさない
    field: { halfX: 88, halfZ: 77, allySpawnZ: 60, enemySpawnZ: -60 },
    start: { playerZ: 38, allyZ: 14, enemyZ: -14, spreadX: 30 },   // spreadX：部隊を左右に散らす幅

    /* ---- カメラ ---- */
    camera: { distance: 20, height: 13.5, look: 13, follow: 1.9, fov: 52 },

    /* ---- 描画（軽量モード） ---- */
    render: {
      mobilePixelRatio: 1.5,  // スマホの描画解像度の上限
      desktopPixelRatio: 2,
      minPixelRatio: 0.75,    // 重い時に自動で下げる下限
      lowFps: 40,             // この fps を下回り続けたら解像度を下げる
    },

    /* ---- 宣伝・共有 ---- */
    share: {
      gameUrl: 'https://micchan-works.github.io/totsugeki-mumei-kihei/',
      accountUrl: 'https://x.com/micchan_works',
      mention: '@micchan_works',
      hashtag: '#突撃無名騎兵',
      intentUrl: 'https://x.com/intent/post',
    },
    bestKey: 'totsugeki-mumei-kihei.best',
  };
  root.CONFIG = CONFIG;
  if (typeof module !== 'undefined' && module.exports) module.exports = CONFIG;
})(typeof window !== 'undefined' ? window : globalThis);
