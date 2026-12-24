/* Three.js による描画。Sim の状態を読むだけで、数値には一切影響しない */
(function (root) {
  'use strict';
  const T = root.THREE;
  const { wrap, rad } = root.SimLib;
  const CAP = 250;                                  // 兵種ごとの描画上限（生存 160 ＋ 倒れる演出）
  const FALLEN_MAX = 80;

  /* ================= 兵の形（箱を組み合わせた 1 つの形にまとめ、兵種ごとに 1 回で描く） ================= */
  class Shape {
    constructor() { this.pos = []; this.nor = []; this.col = []; this.leg = []; }
    add(geo, color, p, r = [0, 0, 0], leg = null) {
      const g = geo.index ? geo.toNonIndexed() : geo;
      g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(...r)).setPosition(...p));
      const c = new T.Color(color), P = g.attributes.position, N = g.attributes.normal;
      for (let i = 0; i < P.count; i++) {
        this.pos.push(P.getX(i), P.getY(i), P.getZ(i));
        this.nor.push(N.getX(i), N.getY(i), N.getZ(i));
        this.col.push(c.r, c.g, c.b);
        if (leg) this.leg.push(Math.max(0, leg.hip - P.getY(i)), leg.phase); else this.leg.push(0, 0);
      }
      return this;
    }
    box(w, h, d, color, p, r, leg) { return this.add(new T.BoxGeometry(w, h, d), color, p, r, leg); }
    cone(rad0, h, color, p, r, seg = 6) { return this.add(new T.ConeGeometry(rad0, h, seg), color, p, r); }
    build() {
      const g = new T.BufferGeometry();
      const f = (a, n) => new T.BufferAttribute(new Float32Array(a), n);
      g.setAttribute('position', f(this.pos, 3));
      g.setAttribute('normal', f(this.nor, 3));
      g.setAttribute('color', f(this.col, 3));
      g.setAttribute('aLeg', f(this.leg, 2));
      return g;
    }
  }
  const SKIN = 0xe0b48c, STEEL = 0xb9c0c8, WOOD = 0x7a5230, DARK = 0x3a3230;

  function footman(cloth, trim, weapon) {
    const s = new Shape();
    s.box(0.24, 0.75, 0.28, DARK, [-0.18, 0.37, 0], undefined, { hip: 0.75, phase: 0 });
    s.box(0.24, 0.75, 0.28, DARK, [0.18, 0.37, 0], undefined, { hip: 0.75, phase: Math.PI });
    s.box(0.72, 0.8, 0.44, cloth, [0, 1.12, 0]);
    s.box(0.76, 0.14, 0.48, trim, [0, 0.8, 0]);
    s.box(0.36, 0.36, 0.36, SKIN, [0, 1.7, 0]);
    s.cone(0.32, 0.36, STEEL, [0, 2.02, 0]);
    if (weapon === 'sword') {
      s.box(0.18, 0.6, 0.18, cloth, [0.46, 1.2, 0.18], [-0.9, 0, 0]);
      s.box(0.09, 1.1, 0.05, STEEL, [0.46, 1.7, 0.62], [0.5, 0, 0]);
      s.box(0.6, 0.78, 0.1, trim, [-0.3, 1.12, 0.36]);
      s.box(0.2, 0.2, 0.06, STEEL, [-0.3, 1.12, 0.43]);
    } else {
      s.box(0.18, 0.18, 0.7, cloth, [0.4, 1.25, 0.3]);
      s.box(0.18, 0.18, 0.6, cloth, [-0.36, 1.2, 0.3], [0, 0.6, 0]);
      s.box(0.1, 0.1, 4.6, WOOD, [0.3, 1.42, 1.7], [-0.1, 0, 0]);
      s.cone(0.16, 0.6, 0xf2f4f6, [0.3, 1.68, 4.2], [Math.PI / 2 - 0.1, 0, 0], 4);
    }
    return s.build();
  }
  function horseman(horse, cloth, trim, opt = {}) {
    const s = new Shape();
    const mane = opt.mane || DARK, barding = opt.barding || cloth;
    for (const [x, z, ph] of [[-0.3, 0.85, 0], [0.3, 0.85, 0.7], [-0.3, -0.85, Math.PI], [0.3, -0.85, Math.PI + 0.7]]) {
      s.box(0.22, 0.95, 0.26, horse, [x, 0.5, z], undefined, { hip: 1.0, phase: ph });
      s.box(0.26, 0.16, 0.32, DARK, [x, 0.08, z + 0.02], undefined, { hip: 1.0, phase: ph });
    }
    s.box(0.86, 0.85, 1.9, horse, [0, 1.35, 0.1]);
    s.box(0.98, 0.95, 0.75, horse, [0, 1.38, -0.85]);
    s.box(0.94, 0.62, 0.7, barding, [0, 1.42, -0.12]);
    s.box(0.92, 0.6, 0.4, barding, [0, 1.42, 0.8]);
    s.box(0.42, 1.0, 0.5, horse, [0, 2.0, 1.25], [0.55, 0, 0]);
    s.box(0.14, 1.0, 0.2, mane, [0, 2.15, 1.0], [0.55, 0, 0]);
    s.box(0.36, 0.4, 0.8, horse, [0, 2.42, 1.7], [0.3, 0, 0]);
    s.box(0.24, 1.0, 0.2, mane, [0, 1.25, -1.36], [0.28, 0, 0]);
    s.box(0.2, 0.7, 0.3, DARK, [-0.5, 1.6, 0.05]);
    s.box(0.2, 0.7, 0.3, DARK, [0.5, 1.6, 0.05]);
    s.box(0.7, 0.85, 0.46, cloth, [0, 2.3, -0.1]);
    s.box(0.36, 0.36, 0.36, opt.skin || SKIN, [0, 2.92, -0.1]);
    s.cone(0.32, 0.4, opt.helm || STEEL, [0, 3.25, -0.1]);
    s.box(0.66, 0.72, 0.1, trim, [0, 2.3, -0.42], [0.22, 0, 0]);
    if (opt.commander) {
      s.box(0.1, 0.6, 0.5, 0xe03020, [0, 3.55, -0.2]);
      s.box(0.12, 1.5, 0.08, 0xf5f0d8, [0.55, 2.9, 0.4], [0.5, 0, 0]);
    } else {
      s.box(0.09, 0.09, 3.6, WOOD, [0.5, 2.15, 1.0], [-0.05, 0, 0]);
      s.cone(0.13, 0.45, 0xf2f4f6, [0.5, 2.24, 2.95], [Math.PI / 2 - 0.05, 0, 0], 4);
      s.box(0.1, 0.62, 0.6, trim, [-0.48, 2.2, 0.1]);
    }
    return s.build();
  }

  /* 足の振りだけ頂点シェーダーに足す */
  function troopMaterial() {
    const m = new T.MeshLambertMaterial({ vertexColors: true });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = 'attribute vec2 aLeg;\nattribute vec2 iMove;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n transformed.z += sin(iMove.x + aLeg.y) * iMove.y * aLeg.x;');
    };
    return m;
  }

  /* ================= 画像（すべてその場で描く。外部ファイルなし） ================= */
  function canvasTex(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    return t;
  }
  const FONT = '"Hiragino Mincho ProN","Yu Mincho","Noto Serif JP","Noto Serif CJK JP",serif';
  /** 部隊の札：味方は丸、敵はひし形。色だけでなく形と文字でも区別する */
  function badge(glyph, side, gold) {
    return canvasTex(128, 128, (g) => {
      g.translate(64, 64);
      g.beginPath();
      if (side === 'enemy') { g.moveTo(0, -60); g.lineTo(60, 0); g.lineTo(0, 60); g.lineTo(-60, 0); g.closePath(); }
      else g.arc(0, 0, 50, 0, Math.PI * 2);
      g.fillStyle = gold ? '#d9a520' : side === 'enemy' ? '#a3261c' : '#2a5fa8';
      g.fill();
      g.lineWidth = 7; g.strokeStyle = '#fff6e0'; g.stroke();
      g.fillStyle = gold ? '#2a1a00' : '#fff'; g.font = `900 58px ${FONT}`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(glyph, 0, 4);
    });
  }
  function warnTex() {
    return canvasTex(128, 128, (g) => {
      g.beginPath(); g.moveTo(64, 8); g.lineTo(122, 114); g.lineTo(6, 114); g.closePath();
      g.lineJoin = 'round'; g.lineWidth = 12; g.strokeStyle = '#1a1208'; g.stroke();
      g.fillStyle = '#ffd21a'; g.fill();
      g.fillStyle = '#1a1208'; g.fillRect(57, 42, 14, 40); g.fillRect(57, 90, 14, 14);
    });
  }

  class Renderer {
    constructor(canvas, cfg, mobile) {
      this.cfg = cfg;
      this.mobile = mobile;
      const r = this.r = new T.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: 'high-performance' });
      r.shadowMap.enabled = false;                                 // 影は常にオフ（丸い影の絵で代用）
      this.pixelRatio = Math.min(root.devicePixelRatio || 1, mobile ? cfg.render.mobilePixelRatio : cfg.render.desktopPixelRatio);
      r.setPixelRatio(this.pixelRatio);
      this.scene = new T.Scene();
      this.camera = new T.PerspectiveCamera(cfg.camera.fov, 1, 0.5, 330);
      this.fpsT = 0; this.fpsN = 0; this.fps = 0; this.slow = 0;
      this.time = 0;
      this.buildWorld();
      this.buildTroops();
      this.buildUnits();
      this.buildEffects();
      this.reset(null);
      this.resize();
    }

    /* ---------------- 戦場 ---------------- */
    buildWorld() {
      const s = this.scene, f = this.cfg.field;
      s.background = canvasTex(4, 256, (g) => {
        const a = g.createLinearGradient(0, 0, 0, 256);
        a.addColorStop(0, '#4d6f9c'); a.addColorStop(0.28, '#b9b6a6'); a.addColorStop(0.42, '#f0c68a'); a.addColorStop(1, '#d9b27c');
        g.fillStyle = a; g.fillRect(0, 0, 4, 256);
      });
      s.fog = new T.Fog(0xe2bd88, 80, 250);
      s.add(new T.HemisphereLight(0xfff0d8, 0x6a6040, 2.0));
      const sun = new T.DirectionalLight(0xffdfae, 2.4);
      sun.position.set(-40, 50, 25);
      s.add(sun);

      const W = 540, rnd = root.SimLib.rng(7);
      const tex = canvasTex(1024, 1024, (g) => {
        g.fillStyle = '#7c8a4a'; g.fillRect(0, 0, 1024, 1024);
        for (let i = 0; i < 5200; i++) {
          const q = rnd();
          g.fillStyle = q < 0.4 ? 'rgba(98,116,56,.28)' : q < 0.75 ? 'rgba(150,152,84,.24)' : 'rgba(134,112,66,.22)';
          const R = 2 + rnd() * 9;
          g.beginPath(); g.ellipse(rnd() * 1024, rnd() * 1024, R * 1.6, R, rnd() * 3, 0, 7); g.fill();
        }
        // 踏み荒らされた戦線
        for (let i = 0; i < 700; i++) {
          g.fillStyle = 'rgba(122,96,60,.16)';
          const R = 4 + rnd() * 13;
          g.beginPath(); g.ellipse(512 + (rnd() - 0.5) * 325, 512 + (rnd() + rnd() - 1) * 60, R * 1.7, R, 0, 0, 7); g.fill();
        }
      });
      const ground = new T.Mesh(new T.PlaneGeometry(W, W), new T.MeshLambertMaterial({ map: tex }));
      ground.rotation.x = -Math.PI / 2;
      s.add(ground);

      const plain = (geo, color) => { const sh = new Shape(); sh.add(geo, color, [0, 0, 0]); return sh; };
      const inst = (geo, list) => {
        const m = new T.InstancedMesh(geo, new T.MeshLambertMaterial({ vertexColors: true }), list.length);
        const M = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler();
        list.forEach((o, i) => m.setMatrixAt(i, M.compose(new T.Vector3(o[0], o[1], o[2]), q.setFromEuler(e.set(0, o[4] || 0, 0)), new T.Vector3(o[3], o[5] || o[3], o[3]))));
        m.frustumCulled = false;
        s.add(m);
      };
      // 草と石：速さが目で分かるように散らす
      const tuft = new Shape();
      for (const [x, z, r] of [[0, 0, 0], [0.25, 0.1, 0.3], [-0.2, 0.15, -0.3]]) tuft.cone(0.1, 0.8, 0x93a04e, [x, 0.35, z], [0, 0, r], 3);
      const area = f.halfX * f.halfZ / 4340;                       // 草や石の密度は広さが変わっても同じにする
      const n = Math.round((this.mobile ? 260 : 420) * area), tufts = [], rocks = [];
      for (let i = 0; i < n; i++) tufts.push([(rnd() * 2 - 1) * f.halfX * 1.15, 0, (rnd() * 2 - 1) * f.halfZ * 1.15, 0.7 + rnd() * 0.9, rnd() * 6]);
      for (let i = 0; i < 46 * area; i++) rocks.push([(rnd() * 2 - 1) * f.halfX, 0.05, (rnd() * 2 - 1) * f.halfZ, 0.25 + rnd() * 0.45, rnd() * 6]);
      inst(tuft.build(), tufts);
      inst(plain(new T.BoxGeometry(1.2, 0.8, 1), 0x8d8573).build(), rocks);
      // 戦場の端の柵
      const post = new Shape().box(0.35, 2, 0.35, 0x6b4a2c, [0, 1, 0]).box(6, 0.22, 0.16, 0x7d5836, [0, 1.45, 0]).box(6, 0.22, 0.16, 0x7d5836, [0, 0.8, 0]).build();
      const fence = [], ex = f.halfX + 4, ez = f.halfZ + 6;
      for (let x = -ex + 3; x < ex; x += 6) { fence.push([x, 0, -ez, 1, 0]); fence.push([x, 0, ez, 1, 0]); }
      for (let z = -ez + 3; z < ez; z += 6) { fence.push([-ex, 0, z, 1, Math.PI / 2]); fence.push([ex, 0, z, 1, Math.PI / 2]); }
      inst(post, fence);
      // 陣幕・木・遠山
      const tent = (c, c2) => new Shape().add(new T.ConeGeometry(4.2, 5, 8), c, [0, 2.5, 0]).add(new T.CylinderGeometry(0.1, 0.1, 3, 4), WOOD, [0, 6, 0]).box(1.8, 0.9, 0.08, c2, [0.95, 6.9, 0]).build();
      inst(tent(0xb0503c, 0x8c1f18), [-72, -53, -35, -17, 2, 20, 38, 56, 74].map((x, i) => [x, 0, -ez - 8 - (i % 2) * 6, 1 + (i % 3) * 0.15, i]));
      inst(tent(0x5e80b4, 0x24508f), [-70, -49, -28, -8, 14, 34, 53, 72].map((x, i) => [x, 0, ez + 9 + (i % 2) * 6, 1 + (i % 3) * 0.15, i]));
      const tree = new Shape().box(0.6, 2.4, 0.6, 0x5c4228, [0, 1.2, 0]).cone(2.4, 4, 0x566b36, [0, 4, 0]).cone(1.7, 3.2, 0x64793d, [0, 6, 0]).build();
      const trees = [];
      for (let i = 0; i < 70; i++) {
        const a = rnd() * Math.PI * 2, R = Math.hypot(ex, ez) + 4 + rnd() * 50;       // 柵の外側だけに生やす
        trees.push([Math.cos(a) * R, 0, Math.sin(a) * R, 1 + rnd() * 1.1, rnd() * 6]);
      }
      inst(tree, trees);
      const hills = [];
      for (let i = 0; i < 26; i++) { const a = i / 26 * Math.PI * 2; hills.push([Math.cos(a) * 220, -4, Math.sin(a) * 220, 26 + rnd() * 22, rnd() * 6, 9 + rnd() * 15]); }
      inst(plain(new T.ConeGeometry(1.4, 2, 7), 0x7d8568).build(), hills);
    }

    /* ---------------- 兵 ---------------- */
    buildTroops() {
      const mat = troopMaterial();
      const mk = (geo) => {
        const m = new T.InstancedMesh(geo, mat, CAP);
        m.instanceMatrix.setUsage(T.DynamicDrawUsage);
        m.iMove = new T.InstancedBufferAttribute(new Float32Array(CAP * 2), 2);
        m.iMove.setUsage(T.DynamicDrawUsage);
        geo.setAttribute('iMove', m.iMove);
        m.frustumCulled = false; m.count = 0;
        this.scene.add(m);
        return m;
      };
      this.mesh = {
        player: mk(horseman(0xd8cdb8, 0x2458a8, 0xe0b030, { mane: 0x8a7a60, barding: 0x2458a8, helm: 0xe6c25a })),
        ally: mk(footman(0x3a72c0, 0xcfd8e6, 'sword')),
        infantry: mk(footman(0xb23a28, 0x5a1812, 'sword')),
        cavalry: mk(horseman(0x4a3226, 0xa02c20, 0x3c1210, { helm: 0x6a6e76 })),
        spear: mk(footman(0xc4661c, 0x4a2408, 'spear')),
        commander: mk(horseman(0x1e1a1c, 0x7a1430, 0xe6b422, { barding: 0xe6b422, helm: 0xf0c840, commander: true })),
      };
      const sh = new T.CircleGeometry(1, 10); sh.rotateX(-Math.PI / 2);
      this.shadow = new T.InstancedMesh(sh, new T.MeshBasicMaterial({ color: 0x2a2410, transparent: true, opacity: 0.32, depthWrite: false }), CAP);
      this.shadow.frustumCulled = false; this.shadow.renderOrder = 1;
      this.scene.add(this.shadow);
    }
    meshKey(u) { return u.isPlayer ? 'player' : u.side === 'player' ? 'ally' : u.type; }

    /* ---------------- 部隊ごとの飾り（札・槍の扇・旗） ---------------- */
    buildUnits() {
      this.badges = {
        ally: badge('歩', 'player'), infantry: badge('歩', 'enemy'), cavalry: badge('騎', 'enemy'),
        spear: badge('槍', 'enemy'), commander: badge('将', 'enemy', true),
      };
      this.warnMap = warnTex();
      // 槍オーラの扇
      const a = this.cfg.aura, half = rad(a.halfDeg), R = a.range;
      const fill = new T.RingGeometry(1.5, R, 28, 1, -Math.PI / 2 - half, half * 2); fill.rotateX(-Math.PI / 2);
      const edge = new Shape();
      const arc = new T.RingGeometry(R - 0.35, R, 28, 1, -Math.PI / 2 - half, half * 2); arc.rotateX(-Math.PI / 2);
      edge.add(arc, 0xffffff, [0, 0, 0]);
      for (const sgn of [-1, 1]) {
        const p = new T.PlaneGeometry(0.35, R - 1.5); p.rotateX(-Math.PI / 2);
        const m = (R + 1.5) / 2;
        edge.add(p, 0xffffff, [Math.sin(sgn * half) * m, 0, Math.cos(sgn * half) * m], [0, sgn * half, 0]);
      }
      this.fanGeo = { fill, edge: edge.build() };
      const stripes = canvasTex(64, 64, (g) => {
        g.fillStyle = '#d01808'; g.fillRect(0, 0, 64, 64);
        g.fillStyle = '#ffd21a';
        for (let i = -64; i < 128; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 26, 0); g.lineTo(i + 90, 64); g.lineTo(i + 64, 64); g.fill(); }
      });
      stripes.wrapS = stripes.wrapT = T.RepeatWrapping; stripes.repeat.set(7, 7);
      const basic = (o) => new T.MeshBasicMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, fog: false, ...o });
      this.fanMat = {
        weak: basic({ color: 0xffa060, opacity: 0.17 }), weakEdge: basic({ color: 0xffc890, opacity: 0.42 }),
        strong: basic({ map: stripes, opacity: 0.6 }), strongEdge: basic({ color: 0xffffff, opacity: 1 }),
      };
      // 自部隊の旗
      this.flagGeo = new T.PlaneGeometry(3.4, 2, 12, 3); this.flagGeo.translate(1.7, 0, 0);
      const flagTex = (bg, ink) => canvasTex(256, 150, (g) => {
        g.fillStyle = bg; g.fillRect(0, 0, 256, 150);
        g.strokeStyle = ink; g.lineWidth = 12; g.strokeRect(6, 6, 244, 138);
        g.fillStyle = ink; g.font = `900 84px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('無名', 128, 80);
      });
      this.flagTex = { calm: flagTex('#2458a8', '#f2c94c'), lit: flagTex('#ffd23c', '#8c1f18') };
      this.flagMat = new T.MeshBasicMaterial({ map: this.flagTex.calm, side: T.DoubleSide });
      this.flag = new T.Mesh(this.flagGeo, this.flagMat);
      this.flag.frustumCulled = false;
      this.pole = new T.Mesh(new T.CylinderGeometry(0.07, 0.07, 6.4, 5), new T.MeshLambertMaterial({ color: 0x5c4228 }));
      this.scene.add(this.flag, this.pole);
      this.flagWave = 0;
    }

    /* ---------------- 演出 ---------------- */
    buildEffects() {
      const n = this.pN = this.mobile ? 170 : 260;
      const g = this.pGeo = new T.BufferGeometry();
      this.pPos = new Float32Array(n * 3); this.pCol = new Float32Array(n * 4); this.pSize = new Float32Array(n);
      g.setAttribute('position', new T.BufferAttribute(this.pPos, 3));
      g.setAttribute('aCol', new T.BufferAttribute(this.pCol, 4));
      g.setAttribute('aSize', new T.BufferAttribute(this.pSize, 1));
      this.pMat = new T.ShaderMaterial({
        transparent: true, depthWrite: false, uniforms: { uScale: { value: 400 } },
        vertexShader: 'attribute vec4 aCol; attribute float aSize; uniform float uScale; varying vec4 vCol;'
          + 'void main(){ vCol=aCol; vec4 p=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*p; gl_PointSize=min(150.0,aSize*uScale/max(1.0,-p.z)); vCol.a*=smoothstep(8.0,16.0,-p.z); }',
        fragmentShader: 'varying vec4 vCol; void main(){ float d=length(gl_PointCoord-0.5)*2.0; float a=vCol.a*smoothstep(1.0,0.35,d); if(a<0.01) discard; gl_FragColor=vec4(vCol.rgb,a);\n#include <colorspace_fragment>\n}',
      });
      this.points = new T.Points(g, this.pMat);
      this.points.frustumCulled = false; this.points.renderOrder = 6;
      this.scene.add(this.points);
      // 突撃状態の穂先の光
      const arc = new T.RingGeometry(5.0, 7.4, 28, 1, -Math.PI / 2 - 1.05, 2.1); arc.rotateX(-Math.PI / 2);
      this.arcMat = new T.MeshBasicMaterial({ color: 0xffc83a, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false });
      this.arc = new T.Mesh(arc, this.arcMat);
      this.arc.renderOrder = 5; this.arc.frustumCulled = false;
      this.scene.add(this.arc);
    }

    reset(sim) {
      if (this.views) for (const v of this.views.values()) this.dropView(v);
      this.views = new Map();
      this.fallen = [];
      this.parts = []; this.pNext = 0;
      for (let i = 0; i < this.pN; i++) this.parts.push({ life: 0 });
      this.shake = 0;
      if (sim) {
        this.camYaw = sim.player.heading;
        this.camX = sim.player.x; this.camZ = sim.player.z;
        this.fovNow = null;
      }
    }

    resize() {
      const w = root.innerWidth, h = root.innerHeight;
      this.r.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.portrait = w < h;
      // 縦画面では横の視野が狭くなりすぎないよう縦の画角を広げる
      const v = this.cfg.camera.fov;
      const need = 2 * Math.atan(Math.tan(rad(44) / 2) / this.camera.aspect) * 180 / Math.PI;
      this.baseFov = Math.min(76, Math.max(v, need));
      this.fovNow = null;
      this.pMat.uniforms.uScale.value = h * this.pixelRatio * 0.9;
    }

    /* ---------------- 部隊の見た目の生成と片付け ---------------- */
    slots(u) {
      const cav = u.type === 'cavalry', gx = cav ? 2.2 : 1.7, gz = cav ? 3.1 : 1.6;
      const cols = Math.max(1, Math.round(Math.sqrt(u.men * (cav ? 1.5 : 1.7))));
      const rows = Math.ceil(u.men / cols), out = [];
      for (let i = 0; i < u.men; i++) {
        const r = Math.floor(i / cols), inRow = r === rows - 1 ? u.men - r * cols : cols;
        out.push([((i % cols) - (inRow - 1) / 2) * gx, ((rows - 1) / 2 - r) * gz]);
      }
      return out;
    }
    viewOf(u) {
      let v = this.views.get(u.id);
      if (v) return v;
      v = { men: [], n: -1, seen: true };
      const s = Math.sin(u.heading), c = Math.cos(u.heading);
      for (const [lx, lz] of this.slots(u)) {
        v.men.push({ x: u.x + lx * c + lz * s, z: u.z - lx * s + lz * c, h: u.heading, ph: Math.random() * 6.28, j: Math.random() - 0.5, sp: 0 });
      }
      if (!u.isPlayer) {
        const key = this.meshKey(u);
        v.badge = new T.Sprite(new T.SpriteMaterial({ map: this.badges[key], transparent: true, depthTest: false, depthWrite: false, fog: false }));
        v.badge.renderOrder = 8;
        this.scene.add(v.badge);
      }
      if (u.type === 'spear') {
        v.fan = new T.Group();
        v.fill = new T.Mesh(this.fanGeo.fill, this.fanMat.weak);
        v.edge = new T.Mesh(this.fanGeo.edge, this.fanMat.weakEdge);
        v.fill.renderOrder = 2; v.edge.renderOrder = 3; v.edge.position.y = 0.02;
        v.fan.add(v.fill, v.edge);
        v.mark = new T.Sprite(new T.SpriteMaterial({ map: this.warnMap, transparent: true, depthTest: false, depthWrite: false, fog: false }));
        v.mark.renderOrder = 9; v.mark.visible = false;
        this.scene.add(v.fan, v.mark);
      }
      this.views.set(u.id, v);
      return v;
    }
    dropView(v) {
      if (v.badge) { this.scene.remove(v.badge); v.badge.material.dispose(); }
      if (v.fan) { this.scene.remove(v.fan, v.mark); v.mark.material.dispose(); }
    }

    /* ---------------- 出来事に応じた演出 ---------------- */
    puff(x, y, z, o) {
      const p = this.parts[this.pNext]; this.pNext = (this.pNext + 1) % this.pN;
      Object.assign(p, { x, y, z, vx: 0, vy: 0, vz: 0, g: 0, life: 0.6, max: o.life || 0.6, size: 1, grow: 0, r: 1, gr: 1, b: 1, a: 0.5 }, o);
      p.life = p.max;
    }
    dust(x, z, n, s = 1) {
      for (let i = 0; i < n; i++) this.puff(x + (Math.random() - 0.5) * 5 * s, 0.5, z + (Math.random() - 0.5) * 5 * s,
        { vx: (Math.random() - 0.5) * 5, vy: 1 + Math.random() * 2, vz: (Math.random() - 0.5) * 5, size: 1.6 * s, grow: 2.4, r: 0.62, gr: 0.5, b: 0.34, a: 0.42, life: 0.7 });
    }
    sparks(x, z, n, col = [1, 0.8, 0.35]) {
      for (let i = 0; i < n; i++) this.puff(x, 1.7, z, { vx: (Math.random() - 0.5) * 16, vy: 3 + Math.random() * 8, vz: (Math.random() - 0.5) * 16,
        g: 20, size: 0.5, r: col[0], gr: col[1], b: col[2], a: 1, life: 0.45 });
    }
    onEvent(e, sim) {
      const byId = (id) => sim.units.find((u) => u.id === id);
      const p = sim.player;
      if (e.type === 'damage' && e.killed > 0) {
        const v = this.views.get(e.to);
        if (!v) return;
        const key = v.key;
        // 攻撃してきた側に近い兵から倒れる
        for (let i = 0; i < e.killed && v.men.length; i++) {
          let at = 0, bd = Infinity;
          for (let j = key === 'player' && v.men.length > 1 ? 1 : 0; j < v.men.length; j++) {   // 旗持ちは最後まで残す
            const d = Math.hypot(v.men[j].x - e.x, v.men[j].z - e.z);
            if (d < bd) { bd = d; at = j; }
          }
          const m = v.men.splice(at, 1)[0];
          const d = Math.max(0.5, Math.hypot(m.x - e.x, m.z - e.z));
          const nx = (m.x - e.x) / d, nz = (m.z - e.z) / d;
          const fly = e.kind === 'charge';                         // 突撃ならまとめて吹き飛ぶ（演出のみ）
          const foot = key !== 'player' && key !== 'cavalry' && key !== 'commander';
          const pw = fly ? (foot ? 9 + Math.random() * 7 : 6) : 2.5;
          if (this.fallen.length >= FALLEN_MAX) this.fallen.shift();
          this.fallen.push({ key, x: m.x, y: 0, z: m.z, h: m.h, vx: nx * pw + (Math.random() - 0.5) * 6, vz: nz * pw + (Math.random() - 0.5) * 6,
            vy: fly ? (foot ? 9 + Math.random() * 6 : 5) : 2, rx: 0, spin: fly ? 5 + Math.random() * 6 : 4, t: 0, down: false });
        }
        if (e.kind !== 'charge') this.sparks(v.x, v.z, 3);
      }
      if (e.type === 'chargeHit') {
        const u = byId(e.id), f = byId(e.on);
        if (u && f) {
          const x = (u.x + f.x) / 2, z = (u.z + f.z) / 2;
          this.dust(x, z, u.isPlayer ? 16 : 7, 1.3); this.sparks(x, z, u.isPlayer ? 14 : 5);
        }
        if (e.id === p.id) this.shake = Math.max(this.shake, 0.7);
        if (e.on === p.id) this.shake = Math.max(this.shake, 0.9);
      }
      if (e.type === 'intercept') {
        const u = byId(e.id);
        if (u) { this.sparks(u.x, u.z, 20, [1, 0.35, 0.2]); this.dust(u.x, u.z, 8); }
        if (e.id === p.id) this.shake = 1.2;
      }
      if (e.type === 'blocked') { const u = byId(e.id), b = byId(e.by); if (u && b) this.sparks((u.x + b.x) / 2, (u.z + b.z) / 2, 3, [0.8, 0.9, 1]); }
      if (e.type === 'charged' && e.id === p.id) { this.flash = 1; for (let i = 0; i < 12; i++) this.puff(p.x + (Math.random() - 0.5) * 7, 1.5, p.z + (Math.random() - 0.5) * 7, { vy: 5, size: 0.8, r: 1, gr: 0.75, b: 0.2, a: 0.9, life: 0.6 }); }
    }

    /* ---------------- 毎フレーム ---------------- */
    render(sim, dt, realDt) {
      this.time += dt;
      const n = { player: 0, ally: 0, infantry: 0, cavalry: 0, spear: 0, commander: 0 };
      let shadows = 0;
      const M = this._m || (this._m = new T.Matrix4()), Q = this._q || (this._q = new T.Quaternion()), E = this._e || (this._e = new T.Euler(0, 0, 0, 'YXZ'));
      const V = this._v || (this._v = new T.Vector3()), ONE = this._one || (this._one = new T.Vector3(1, 1, 1)), SV = this._sv || (this._sv = new T.Vector3());
      const put = (key, x, y, z, rx, ry, rz, phase, amp) => {
        const m = this.mesh[key], i = n[key];
        if (i >= CAP) return;
        n[key]++;
        m.setMatrixAt(i, M.compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), ONE));
        m.iMove.setXY(i, phase, amp);
        if (shadows < CAP) {
          const s = (key === 'player' || key === 'cavalry' || key === 'commander' ? 1.25 : 0.7) * Math.max(0.3, 1 - y * 0.08);
          this.shadow.setMatrixAt(shadows++, M.compose(V.set(x, 0.04, z), Q.identity(), SV.set(s, 1, s)));
        }
      };

      for (const v of this.views.values()) v.seen = false;
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 14);
      let lead = null;
      for (const u of sim.units) {
        const v = this.viewOf(u);
        v.seen = true; v.x = u.x; v.z = u.z; v.key = this.meshKey(u);
        while (v.men.length > u.men) v.men.pop();
        if (v.n !== u.men) { v.slots = this.slots(u); v.n = u.men; }
        const s = Math.sin(u.heading), c = Math.cos(u.heading);
        const cav = u.type === 'cavalry' || u.type === 'commander';
        const k = 1 - Math.exp(-(cav ? 7 : 5) * dt);
        const fight = u.touching && !u.routed;
        for (let i = 0; i < v.men.length; i++) {
          const m = v.men[i], sl = v.slots[i];
          const loose = u.routed ? 2.2 : fight ? 0.7 : 0.35;       // 乱戦・敗走では隊列が乱れる
          const lx = sl[0] + m.j * loose * 1.5, lz = sl[1] + Math.sin(m.ph * 7) * loose;
          const tx = u.x + lx * c + lz * s, tz = u.z - lx * s + lz * c;
          const ox = m.x, oz = m.z;
          m.x += (tx - m.x) * k; m.z += (tz - m.z) * k;
          const sp = dt > 0 ? Math.hypot(m.x - ox, m.z - oz) / dt : 0;
          m.sp += (sp - m.sp) * Math.min(1, dt * 8);
          m.h += wrap(u.heading - m.h) * k;
          m.ph += dt * (cav ? 3 + m.sp * 0.85 : 2 + m.sp * 2.2);
          const run = Math.min(1, m.sp / (cav ? 13 : 4));
          let y = 0, rx = 0, rz = 0;
          if (cav) { y = Math.abs(Math.sin(m.ph)) * 0.38 * run; rx = Math.sin(m.ph + 0.8) * 0.1 * run; }
          else y = Math.abs(Math.sin(m.ph)) * 0.12 * run;
          if (fight) { const a = Math.sin(this.time * 9 + m.j * 20); rx += Math.max(0, a) * (cav ? -0.12 : 0.28); rz = m.j * 0.2; }
          put(v.key, m.x, y, m.z, rx, m.h, rz, m.ph, 0.12 + 0.75 * run);
          if (u.isPlayer && i === 0) lead = { x: m.x, y, z: m.z, h: m.h };
        }
        // 土煙
        if (cav && u.speed > 9 && Math.random() < dt * (u.isPlayer ? 26 : 9) && v.men.length) {
          const m = v.men[Math.floor(Math.random() * v.men.length)];
          this.puff(m.x, 0.4, m.z, { vy: 1.2, size: 1.3, grow: 2.2, r: 0.66, gr: 0.55, b: 0.38, a: 0.3, life: 0.8 });
        }
        if (v.badge) {
          v.badge.position.set(u.x, cav ? 6.1 : 4.7, u.z);
          const far = Math.hypot(u.x - this.camera.position.x, u.z - this.camera.position.z);
          const big = (u.type === 'commander' ? 3.4 : 2.3) * Math.min(2.4, Math.max(1, far / 38));   // 遠くでも読める大きさを保つ
          v.badge.scale.set(big, big, 1);
          v.badge.material.opacity = u.routed ? 0.35 : 0.95;
        }
        if (v.fan) {
          v.fan.visible = sim.hasAura(u);
          v.fan.position.set(u.x, 0.09, u.z); v.fan.rotation.y = u.heading;
          v.fill.material = u.warn ? this.fanMat.strong : this.fanMat.weak;
          v.edge.material = u.warn ? this.fanMat.strongEdge : this.fanMat.weakEdge;
          v.mark.visible = u.warn;
          if (u.warn) {
            const z = 4.4 + pulse * 0.9;
            v.mark.scale.set(z, z, 1);
            v.mark.position.set(u.x + s * 6, 5.2, u.z + c * 6);
          }
        }
      }
      this.fanMat.strong.opacity = 0.45 + 0.3 * pulse;
      for (const [id, v] of this.views) if (!v.seen) { this.dropView(v); this.views.delete(id); }

      // 倒れる兵
      for (let i = this.fallen.length - 1; i >= 0; i--) {
        const o = this.fallen[i];
        o.t += dt;
        if (!o.down) {
          o.vy -= 26 * dt; o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt; o.rx -= o.spin * dt;
          if (o.y <= 0 && o.vy < 0) { o.down = true; o.y = 0.25; o.rx = -Math.PI / 2; o.t = 0; }
        } else if (o.t > 1.6) { o.y -= dt * 0.8; if (o.t > 2.6) { this.fallen.splice(i, 1); continue; } }
        put(o.key, o.x, o.y, o.z, o.rx, o.h, 0, 0, 0);
      }
      for (const k in this.mesh) {
        const m = this.mesh[k];
        m.count = n[k]; m.visible = n[k] > 0;
        m.instanceMatrix.needsUpdate = true; m.iMove.needsUpdate = true;
      }
      this.shadow.count = shadows; this.shadow.instanceMatrix.needsUpdate = true;
      this.drawn = Object.values(n).reduce((a, b) => a + b, 0);

      this.updateFlag(sim, lead, dt);
      this.updateParticles(dt);
      this.updateCamera(sim, dt);
      this.r.render(this.scene, this.camera);
      this.watchFps(realDt);
    }

    /** 旗：溜まるほど激しくはためき、突撃状態で金色に光る */
    updateFlag(sim, lead, dt) {
      const p = sim.player, on = p.charged;
      this.flag.visible = this.pole.visible = !!lead;
      const g = Math.min(1, p.chargeT / this.cfg.charge.time);
      this.arcMat.opacity += ((on ? 0.5 + 0.2 * Math.sin(this.time * 22) : 0) - this.arcMat.opacity) * Math.min(1, dt * 14);
      this.arc.visible = this.arcMat.opacity > 0.01;
      this.arc.position.set(p.x, 1.3, p.z); this.arc.rotation.y = p.heading;
      if (!lead) return;
      this.flagWave += dt * (3 + p.speed * 0.5 + g * 8 + (on ? 14 : 0));
      const amp = 0.12 + p.speed * 0.012 + g * 0.16 + (on ? 0.22 : 0);
      const P = this.flagGeo.attributes.position;
      for (let i = 0; i < P.count; i++) {
        const x = P.getX(i), t = x / 3.4;
        P.setZ(i, Math.sin(x * 2.1 - this.flagWave) * amp * t);
      }
      P.needsUpdate = true;
      const y = lead.y + 5.7;
      this.pole.position.set(lead.x, lead.y + 3.6, lead.z);
      this.flag.position.set(lead.x, y, lead.z);
      this.flag.rotation.y = lead.h + Math.PI + 0.35;              // 後ろ斜めへ流し、背後のカメラから読めるように
      const s = on ? 1.3 : 1; this.flag.scale.set(s, s, s);
      this.flagMat.map = on ? this.flagTex.lit : this.flagTex.calm;
      if (on && Math.random() < dt * 40) this.puff(lead.x + (Math.random() - 0.5) * 8, 1 + Math.random() * 2, lead.z + (Math.random() - 0.5) * 8, { vy: 3, size: 0.6, r: 1, gr: 0.7, b: 0.15, a: 0.9, life: 0.5 });
    }

    updateParticles(dt) {
      const P = this.pPos, C = this.pCol, S = this.pSize;
      for (let i = 0; i < this.pN; i++) {
        const p = this.parts[i];
        if (p.life <= 0) { C[i * 4 + 3] = 0; S[i] = 0; continue; }
        p.life -= dt; p.vy -= p.g * dt;
        p.x += p.vx * dt; p.y = Math.max(0.1, p.y + p.vy * dt); p.z += p.vz * dt; p.size += p.grow * dt;
        P[i * 3] = p.x; P[i * 3 + 1] = p.y; P[i * 3 + 2] = p.z;
        C[i * 4] = p.r; C[i * 4 + 1] = p.gr; C[i * 4 + 2] = p.b; C[i * 4 + 3] = p.a * Math.max(0, p.life / p.max);
        S[i] = p.size;
      }
      for (const k of ['position', 'aCol', 'aSize']) this.pGeo.attributes[k].needsUpdate = true;
    }

    /** 自部隊の向きへ少し遅れて追従するビハインドビュー */
    updateCamera(sim, dt) {
      const c = this.cfg.camera, p = sim.player;
      this.camYaw = wrap(this.camYaw + wrap(p.heading - this.camYaw) * (1 - Math.exp(-c.follow * dt)));
      const k = 1 - Math.exp(-14 * dt);
      this.camX += (p.x - this.camX) * k; this.camZ += (p.z - this.camZ) * k;
      const s = Math.sin(this.camYaw), co = Math.cos(this.camYaw);
      const D = c.distance * (this.portrait ? 1.12 : 1), H = c.height * (this.portrait ? 1.15 : 1);
      this.shake = Math.max(0, this.shake - dt * 2.4);
      const q = this.shake * this.shake * 0.7;
      this.camera.position.set(this.camX - s * D + (Math.random() - 0.5) * q, H + (Math.random() - 0.5) * q, this.camZ - co * D + (Math.random() - 0.5) * q);
      this.camera.lookAt(this.camX + s * c.look, 1, this.camZ + co * c.look);
      const want = this.baseFov + (p.charged ? 6 : 0);
      this.fovNow = this.fovNow === null ? want : this.fovNow + (want - this.fovNow) * Math.min(1, dt * 5);
      if (Math.abs(this.camera.fov - this.fovNow) > 0.01 || this.camera.aspect !== this._asp) {
        this.camera.fov = this.fovNow; this._asp = this.camera.aspect; this.camera.updateProjectionMatrix();
      }
      this.camera.updateMatrixWorld();
    }

    /** 世界の位置を画面の位置（px）へ。後ろにある時は behind=true */
    project(x, y, z) {
      const v = (this._pv || (this._pv = new T.Vector3())).set(x, y, z).project(this.camera);
      const behind = v.z > 1;
      return { x: (v.x * 0.5 + 0.5) * root.innerWidth, y: (-v.y * 0.5 + 0.5) * root.innerHeight, behind };
    }

    /** 重い状態が続いたら描画解像度を自動で下げる */
    watchFps(dt) {
      if (!dt || dt > 0.5) return;
      this.fpsT += dt; this.fpsN++;
      if (this.fpsT < 1) return;
      this.fps = this.fpsN / this.fpsT;
      this.fpsT = this.fpsN = 0;
      const c = this.cfg.render;
      this.slow = this.fps < c.lowFps ? this.slow + 1 : 0;
      if (this.slow >= 2 && this.pixelRatio > c.minPixelRatio) {
        this.slow = 0;
        this.pixelRatio = Math.max(c.minPixelRatio, this.pixelRatio * 0.8);
        this.r.setPixelRatio(this.pixelRatio);
        this.resize();
      }
    }
  }
  root.GameRenderer = Renderer;
})(window);
