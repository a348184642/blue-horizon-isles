/**
 * Blue Horizon Isles v8.5 — Tactile Game Feel, Haptics & Graphics Quality Controller
 * Hooks cleanly into core gameplay events without polluting core simulation logic.
 */
(function (global) {
  'use strict';

  const V8Feel = {
    haptics: true,

    init() {
      try {
        const saved = localStorage.getItem('bhi_haptics');
        if (saved === '0') this.haptics = false;
      } catch (e) {}

      // Initialize WebGL 3D Ocean + GPU Particle FX canvases
      const bgCanvas = document.getElementById('webglBgCanvas');
      const fxCanvas = document.getElementById('webglFxCanvas');
      if (global.V8WebGL && bgCanvas) global.V8WebGL.init(bgCanvas);
      if (global.V8FX && fxCanvas) global.V8FX.init(fxCanvas);

      // Sync resize across all 3 canvas layers
      const onResize = () => {
        if (global.V8WebGL) global.V8WebGL.resize();
        if (global.V8FX) global.V8FX.resize();
      };
      window.addEventListener('resize', onResize);
      window.addEventListener('orientationchange', () => setTimeout(onResize, 280));
      setTimeout(onResize, 120);

      this._hookGameplayEvents();
      this._wireQualityButton();
    },

    vibrate(ms) {
      if (!this.haptics) return;
      try {
        if (navigator && typeof navigator.vibrate === 'function') {
          navigator.vibrate(ms);
        }
      } catch (e) {}
    },

    _hookGameplayEvents() {
      // 1. Hook damageUnit for GPU crit sparks & slash arcs
      if (typeof global.damageUnit === 'function') {
        const origDmg = global.damageUnit;
        global.damageUnit = function (target, amount, color, isSkill) {
          origDmg.apply(this, arguments);
          if (target && global.V8FX && global.V8FX.isActive()) {
            if (isSkill) {
              global.V8FX.burst(target.x, target.y - 12, color || '#fde047', 26, 230, 17);
              global.V8FX.slashArc(target.x, target.y - 10, color || '#fde047', (Math.random() - 0.5) * 1.2);
            } else if (target.team === 'enemy') {
              global.V8FX.burst(target.x, target.y - 10, color || '#7dd3fc', 10, 140, 12);
            }
          }
        };
      }

      // 2. Hook castHeroUltimate for GPU supernova burst + crisp haptic pulse
      if (typeof global.castHeroUltimate === 'function') {
        const origUlt = global.castHeroUltimate;
        global.castHeroUltimate = function (u) {
          origUlt.apply(this, arguments);
          if (u && global.V8FX && global.V8FX.isActive()) {
            global.V8FX.ultNova(u.x, u.y - 16, u.color || '#fde047');
          }
          V8Feel.vibrate(18);
        };
      }

      // 3. Hook triggerSubSonarBlast for massive GPU purple-cyan shockwave + haptics
      if (typeof global.triggerSubSonarBlast === 'function') {
        const origSonar = global.triggerSubSonarBlast;
        global.triggerSubSonarBlast = function () {
          const prevCd = (global.subGame && global.subGame.sonarCd) || 0;
          origSonar.apply(this, arguments);
          if (prevCd <= 0 && global.subGame && global.subGame.running && global.V8FX) {
            const b = global.subGame.sub;
            global.V8FX.shockwave(b.x, b.y, '#e879f9', 300, 0.55);
            global.V8FX.burst(b.x, b.y, '#38bdf8', 75, 320, 16);
            V8Feel.vibrate([16, 24, 24]);
          }
        };
      }

      // 4. Hook handleSubHazardKill for GPU underwater explosions
      if (typeof global.handleSubHazardKill === 'function') {
        const origKill = global.handleSubHazardKill;
        global.handleSubHazardKill = function (idx) {
          const s = global.subGame && global.subGame.hazards && global.subGame.hazards[idx];
          const sx = s ? s.x : 0, sy = s ? s.y : 0, sk = s ? s.kind : 'shark';
          origKill.apply(this, arguments);
          if (s && global.V8FX && global.V8FX.isActive()) {
            const col = sk === 'whale' ? '#fde047' : sk === 'elite' ? '#e879f9' : '#38bdf8';
            global.V8FX.ultNova(sx, sy, col);
            V8Feel.vibrate(sk === 'shark' ? 12 : 25);
          }
        };
      }

      // 5. Hook doRecruit for 3D starlight burst
      if (typeof global.doRecruit === 'function') {
        const origRec = global.doRecruit;
        global.doRecruit = function () {
          origRec.apply(this, arguments);
          if (global.V8FX && global.V8FX.isActive()) {
            global.V8FX.gachaMeteor('UR');
          }
          V8Feel.vibrate(14);
        };
      }
    },

    _wireQualityButton() {
      const btn = document.getElementById('btnGfxQuality');
      if (!btn) return;
      btn.addEventListener('click', () => {
        if (typeof global.SFX !== 'undefined') global.SFX.uiClick();
        const toolsGrp = document.getElementById('headerToolsGroup');
        if (toolsGrp) toolsGrp.classList.remove('v65-open');
        const curQ = (global.V8WebGL && global.V8WebGL.quality) || 'ultra';
        const btnCls = (q) => curQ === q
          ? 'w-full py-2.5 rounded-xl font-black text-xs bg-cyan-400 text-slate-950 shadow-lg'
          : 'w-full py-2.5 rounded-xl font-bold text-xs bg-slate-800/90 text-sky-100 border border-sky-400/35';
        if (typeof global.openModal === 'function') {
          global.openModal('✨ WebGL 3D 画质与触觉反馈', `
            <div class="space-y-2.5">
              <p class="text-[11px] text-sky-200/85 leading-relaxed">v8.5 引擎已升级为 <strong>单通道 WebGL 手绘贴图水波折射着色器 + AAA 战斗激光/闪电/冲击波 GPU 特效</strong>（智能 1.5x 渲染分辨率，网页与手机端均丝滑 60/120fps）：</p>
              <div class="grid grid-cols-1 gap-2">
                <button data-v8-q="ultra" class="${btnCls('ultra')}">🌟 极致 3D（原画水波折射 + 战斗冲击波扭曲 + 2400 GPU 粒子）</button>
                <button data-v8-q="high" class="${btnCls('high')}">⚡ 流畅 3D（原画水波折射 + 轻量粒子 · 平衡省电）</button>
                <button data-v8-q="lite" class="${btnCls('lite')}">🔋 省电 2D（纯原生 2D 渲染 · 老机型零发热）</button>
              </div>
              <button id="btnV8HapticsToggle" class="w-full py-2 rounded-xl font-black text-xs ${this.haptics ? 'bg-emerald-500 text-slate-950' : 'bg-slate-700 text-sky-200'}">
                📳 战斗/暴击微震动反馈：${this.haptics ? '已开启' : '已关闭'}
              </button>
            </div>`, [{ label: '关闭', primary: false }]);
          document.querySelectorAll('[data-v8-q]').forEach(b => b.addEventListener('click', () => {
            const q = b.dataset.v8Q;
            if (global.V8WebGL) global.V8WebGL.setQuality(q);
            if (global.V8FX) global.V8FX.resize();
            const names = { ultra: '🌟 极致 3D', high: '⚡ 流畅 3D', lite: '🔋 省电 2D' };
            if (typeof global.showToast === 'function') global.showToast(`已切换画质为：${names[q]}`);
            if (typeof global.closeModal === 'function') global.closeModal();
          }));
          const hb = document.getElementById('btnV8HapticsToggle');
          if (hb) hb.addEventListener('click', () => {
            this.haptics = !this.haptics;
            try { localStorage.setItem('bhi_haptics', this.haptics ? '1' : '0'); } catch (e) {}
            if (this.haptics) this.vibrate(15);
            if (typeof global.showToast === 'function') global.showToast(this.haptics ? '📳 已开启微震动触觉反馈' : '已关闭微震动反馈');
            if (typeof global.closeModal === 'function') global.closeModal();
          });
        }
      });
    }
  };

  global.V8Feel = V8Feel;
})(window);
