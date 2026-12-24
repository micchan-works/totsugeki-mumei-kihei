/*
 * 仮想スティック（1 本だけ・ボタンなし）。
 * 画面の左半分に触れた場所が原点になるフローティング式。PC のマウスドラッグも同じ扱い。
 */
(function (root) {
  'use strict';
  class Stick {
    constructor(area, el, cfg) {
      this.el = el; this.knob = el.querySelector('.knob');
      this.id = null; this.x = 0; this.y = 0; this.enabled = false;
      this.keys = new Set(); this.used = false;
      area.addEventListener('pointerdown', (e) => {
        if (!this.enabled || this.id !== null) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.clientX > root.innerWidth / 2) return;               // 左半分だけ
        e.preventDefault();
        this.id = e.pointerId; this.ox = e.clientX; this.oy = e.clientY; this.used = true;
        try { area.setPointerCapture(e.pointerId); } catch (_) { /* 古い端末では無くても動く */ }
        this.radius = this.el.offsetWidth / 2 * 0.72;
        this.place(this.ox, this.oy); this.move(e.clientX, e.clientY);
      });
      area.addEventListener('pointermove', (e) => { if (e.pointerId === this.id) this.move(e.clientX, e.clientY); });
      const up = (e) => { if (e.pointerId === this.id) this.release(); };
      area.addEventListener('pointerup', up);
      area.addEventListener('pointercancel', up);
      area.addEventListener('lostpointercapture', up);
      area.addEventListener('contextmenu', (e) => e.preventDefault());
      root.addEventListener('blur', () => { this.release(); this.keys.clear(); });
      document.addEventListener('visibilitychange', () => { this.release(); this.keys.clear(); });
      // 補助のキーボード操作（画面の説明には出さない）
      const map = { ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd', ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ShiftLeft: 's', ShiftRight: 's' };
      root.addEventListener('keydown', (e) => { if (map[e.code]) { this.keys.add(map[e.code]); if (this.enabled) { this.used = true; if (e.code.startsWith('Arrow')) e.preventDefault(); } } });
      root.addEventListener('keyup', (e) => { if (map[e.code]) this.keys.delete(map[e.code]); });
      this.deep = cfg.move.deep;
    }
    place(x, y) { this.el.style.left = x + 'px'; this.el.style.top = y + 'px'; this.el.style.bottom = 'auto'; this.el.classList.add('on'); }
    move(px, py) {
      let dx = px - this.ox, dy = py - this.oy;
      const d = Math.hypot(dx, dy), R = this.radius;
      if (d > R) { dx *= R / d; dy *= R / d; }
      this.x = dx / R; this.y = dy / R;
      this.knob.style.transform = `translate(${dx}px,${dy}px)`;
    }
    release() {
      this.id = null; this.x = this.y = 0;
      this.knob.style.transform = '';
      this.el.classList.remove('on');
      this.el.style.left = this.el.style.top = this.el.style.bottom = '';
    }
    /** カメラの向きを基準に、進む向き（世界）と倒し量へ変換する */
    read(camYaw) {
      let x = this.x, y = this.y;
      if (this.id === null && this.keys.size) {
        const k = this.keys, m = k.has('s') ? 0.5 : 1;
        x = (k.has('r') ? 1 : 0) - (k.has('l') ? 1 : 0);
        y = (k.has('d') ? 1 : 0) - (k.has('u') ? 1 : 0);
        const d = Math.hypot(x, y) || 1; x = x / d * m; y = y / d * m;
      }
      const mag = Math.min(1, Math.hypot(x, y));
      return mag < 0.01 ? { dir: null, mag: 0 } : { dir: camYaw - Math.atan2(x, -y), mag };
    }
  }
  root.Stick = Stick;
})(window);
