/**
 * Blue Horizon Isles v8.4 — Single-Pass HDR ACES Filmic GLSL Genshin-Style Starfall Wish Engine
 * 100% pure GPU Fragment Shader (ZERO 2D canvas circles, ZERO dark-gray gradient rings, ZERO clipart ellipses!):
 *  - Multi-layer 3D perspective FBM cumulus cloud sea with real-time comet volumetric scattering
 *  - Per-pixel curved Bezier comet ribbon with FBM plasma wisps & sparkling stardust wake
 *  - Physically-modeled optical diffraction starburst flare (razor-sharp silky anime lens spikes)
 *  - 10x / 100x parallel HDR shooting stars in perspective echelon formation
 *  - Iconic mid-flight Blue -> Amethyst Purple -> Molten 5-Star Gold ignition + horizon god-rays + ACES filmic bloom!
 */
(function (global) {
  'use strict';

  const WISH_VERT = /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `;

  const WISH_FRAG = /* glsl */ `
    precision highp float;
    varying vec2 vUv;

    uniform vec2 uRes;
    uniform float uTime;       // 0.0 .. 3.6 seconds
    uniform float uRarity;     // 0.0 = SR (Blue), 1.0 = SSR (Purple), 2.0 = UR (Gold)
    uniform float uMulti;      // 0.0 = single, 1.0 = 10x / 100x meteor shower

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }
    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }
    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.5;
      mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
      for (int i = 0; i < 5; i++) {
        v += a * noise(p);
        p = rot * p * 2.03;
        a *= 0.5;
      }
      return v;
    }

    // ACES Filmic Tone Mapping — turns HDR light into silky incandescent anime white with ZERO gray halos!
    vec3 aces(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    // Quadratic Bezier point for graceful sweeping comet arc
    vec2 bezier2(vec2 a, vec2 b, vec2 c, float t) {
      float it = 1.0 - t;
      return it * it * a + 2.0 * it * t * b + t * t * c;
    }

    // Physically-modeled optical starburst diffraction flare (razor-sharp silky spikes, zero flat ellipses!)
    vec3 opticalFlare(vec2 p, vec3 tint, float size, float intensity) {
      vec2 q = p / max(0.001, size);
      float r = length(q);
      // Soft exponential core + atmospheric scatter
      float core = exp(-r * 7.5) * 2.6 + exp(-r * 2.4) * 0.65;
      // Razor-sharp horizontal & vertical diffraction spikes
      float hSpike = exp(-abs(q.y) * 34.0) * exp(-abs(q.x) * 1.45) * 1.55;
      float vSpike = exp(-abs(q.x) * 34.0) * exp(-abs(q.y) * 2.15) * 1.10;
      // Subtle diagonal secondary spikes
      vec2 d1 = mat2(0.707, -0.707, 0.707, 0.707) * q;
      float diag = (exp(-abs(d1.y) * 42.0) * exp(-abs(d1.x) * 3.8) +
                    exp(-abs(d1.x) * 42.0) * exp(-abs(d1.y) * 3.8)) * 0.42;
      vec3 glow = tint * (core * 0.85 + hSpike * 0.65 + vSpike * 0.65 + diag * 0.75);
      vec3 whiteHot = vec3(1.0, 0.99, 0.97) * (exp(-r * 16.0) * 3.2 + (hSpike + vSpike) * 0.55);
      return (glow + whiteHot) * intensity;
    }

    // Smooth distance to curved comet tail segment (sampled analytically along Bezier)
    vec3 renderComet(vec2 p, vec2 a, vec2 b, vec2 c, float headT, float tailLen, vec3 tint, float scale, float t) {
      vec3 acc = vec3(0.0);
      vec2 headPos = bezier2(a, b, c, headT);

      // 14-sample smooth tapered volumetric plasma ribbon along the Bezier curve
      float minD = 99.0;
      float bestFrac = 0.0;
      vec2 prevPt = headPos;
      for (int i = 1; i <= 14; i++) {
        float frac = float(i) / 14.0;
        float st = max(0.0, headT - frac * tailLen);
        vec2 curPt = bezier2(a, b, c, st);
        vec2 pa = p - prevPt;
        vec2 ba = curPt - prevPt;
        float h = clamp(dot(pa, ba) / max(0.00001, dot(ba, ba)), 0.0, 1.0);
        float d = length(pa - ba * h);
        float w = mix(0.011, 0.044, frac) * scale;
        float ribbon = exp(-pow(d / max(0.002, w), 1.65)) * (1.0 - frac);
        // Subtle plasma turbulence along the ribbon
        float wisp = 0.72 + 0.38 * noise(p * 18.0 - vec2(t * 5.0, -t * 3.0));
        acc += mix(vec3(1.0, 0.98, 0.95), tint, clamp(frac * 1.45, 0.0, 1.0)) * ribbon * wisp * 0.24;
        if (d < minD) { minD = d; bestFrac = frac; }
        prevPt = curPt;
      }

      // Sparkling stardust wake drifting off the ribbon
      if (minD < 0.12 * scale) {
        vec2 dustUv = (p - vec2(t * 0.14, -t * 0.08)) * 55.0;
        vec2 did = floor(dustUv);
        vec2 df = fract(dustUv) - 0.5;
        float rnd = hash(did);
        if (rnd > 0.86) {
          float tw = 0.5 + 0.5 * sin(t * 14.0 + rnd * 40.0);
          float mote = exp(-dot(df, df) * 48.0) * tw * exp(-minD / (0.045 * scale)) * (1.0 - bestFrac * 0.7);
          acc += mix(tint, vec3(1.0), 0.55) * mote * 1.6;
        }
      }

      // Optical starburst head flare
      acc += opticalFlare(p - headPos, tint, 0.14 * scale, 1.15);
      return acc;
    }

    void main() {
      float aspect = uRes.x / max(1.0, uRes.y);
      vec2 uv = vUv;
      vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
      float t = uTime;

      // Timeline:
      // 0.00..0.45s: Sky & cloud gaze, tiny blue star ignites at upper-left
      // 0.45..2.65s: Sweeping comet dive + iconic mid-flight Blue -> Purple -> Gold ignition!
      // 2.65..3.50s: Cloud horizon impact + volumetric god-rays + ACES warm-white overexposure bloom!
      float fly = clamp((t - 0.40) / 2.25, 0.0, 1.0);
      float headT = pow(fly, 1.32);

      // Smooth cinematic color transitions (Genshin iconic suspense!)
      vec3 colBlue   = vec3(0.24, 0.72, 1.00);
      vec3 colPurple = vec3(0.76, 0.34, 1.00);
      vec3 colGold   = vec3(1.00, 0.68, 0.14);

      float toPurple = (uRarity >= 0.5) ? smoothstep(0.30, 0.42, fly) : 0.0;
      float toGold   = (uRarity >= 1.5) ? smoothstep(0.56, 0.68, fly) : 0.0;
      vec3 meteorTint = mix(colBlue, colPurple, toPurple);
      meteorTint = mix(meteorTint, colGold, toGold);
      float rarityBoost = 1.0 + toPurple * 0.35 + toGold * 0.75;

      // Camera subtle upward sweep then dive toward cloud horizon
      float camPitch = mix(0.05, -0.05, smoothstep(0.0, 0.9, fly));
      vec2 skyUv = uv + vec2(0.0, camPitch);

      // ==================== 1. LUMINOUS GENSHIN TWILIGHT SKY ====================
      vec3 zenithCol = vec3(0.025, 0.055, 0.18);
      vec3 midSkyCol = vec3(0.09, 0.25, 0.54);
      vec3 horzCol   = mix(vec3(0.46, 0.68, 0.90), vec3(1.05, 0.72, 0.34), toGold * 0.75 + toPurple * 0.22);

      vec3 col = mix(horzCol, midSkyCol, smoothstep(0.22, 0.58, skyUv.y));
      col = mix(col, zenithCol, smoothstep(0.52, 0.96, skyUv.y));

      // ==================== 2. CRISP UPPER-SKY TWINKLING STARFIELD ====================
      if (skyUv.y > 0.36) {
        vec2 sUv = vec2(uv.x * aspect, uv.y) * 38.0;
        vec2 sid = floor(sUv);
        vec2 sf = fract(sUv) - 0.5;
        float rnd = hash(sid);
        if (rnd > 0.935) {
          float tw = 0.35 + 0.65 * sin(t * (2.2 + rnd * 4.5) + rnd * 50.0);
          float st = exp(-dot(sf, sf) * 75.0) * tw * smoothstep(0.36, 0.72, skyUv.y);
          col += vec3(0.85, 0.94, 1.0) * st * 1.15;
        }
      }

      // Comet sweeping Bezier trajectory in aspect-corrected space
      vec2 arcA = vec2(-0.52 * aspect, 0.42);
      vec2 arcB = vec2( 0.04 * aspect, 0.28);
      vec2 arcC = vec2( 0.16 * aspect,-0.24);
      vec2 headPos = bezier2(arcA, arcB, arcC, headT);

      // Atmospheric sky scatter around live comet
      float dHead = length(p - headPos);
      col += meteorTint * exp(-dHead * 2.6) * (0.35 + 0.45 * rarityBoost) * smoothstep(0.0, 0.12, fly);

      // ==================== 3. ENDLESS 3D PERSPECTIVE VOLUMETRIC CLOUD SEA ====================
      float horizon = 0.44;
      if (skyUv.y < horizon + 0.14) {
        float depth = max(0.035, (horizon + 0.14 - skyUv.y));
        vec2 cUv = vec2((uv.x - 0.5) * aspect / (depth * 1.55), 1.0 / (depth * 1.75) - t * 0.52);
        float c1 = fbm(cUv * 0.82 + vec2(t * 0.06, 0.0));
        float c2 = fbm(cUv * 1.85 - vec2(t * 0.10, t * 0.22));
        float cloudDens = smoothstep(0.24, 0.78, c1 * 0.70 + c2 * 0.40);

        vec3 cShadow = mix(vec3(0.14, 0.24, 0.44), vec3(0.28, 0.16, 0.34), toPurple * 0.45);
        cShadow = mix(cShadow, vec3(0.34, 0.22, 0.14), toGold * 0.55);
        vec3 cTop = mix(vec3(0.92, 0.96, 1.0), meteorTint * 1.35 + vec3(0.25), 0.35 + 0.50 * (toPurple * 0.5 + toGold * 0.65));

        // Real-time directional rim-lighting on cloud crests from the plunging comet!
        float rimLight = smoothstep(0.32, 0.85, c2) * exp(-dHead * 1.55) * rarityBoost;
        vec3 cloudCol = mix(cShadow, cTop, smoothstep(0.32, 0.84, c1) * 0.72 + rimLight * 0.55);
        float distFog = smoothstep(0.0, 0.20, depth);
        float mask = cloudDens * smoothstep(horizon + 0.14, horizon - 0.04, skyUv.y);
        col = mix(col, mix(horzCol, cloudCol, distFog), clamp(mask * 0.96, 0.0, 1.0));
      }

      // ==================== 4. ACT 1 IGNITION + ACT 2 COMET & 10-PULL METEOR SHOWER ====================
      if (t < 0.55) {
        float ip = sin(clamp(t / 0.52, 0.0, 1.0) * 3.14159);
        col += opticalFlare(p - arcA, colBlue, 0.10 + ip * 0.08, ip * 1.35);
      }

      if (fly > 0.001 && t < 2.78) {
        float fadeOut = smoothstep(2.78, 2.55, t);
        // Lead comet
        col += renderComet(p, arcA, arcB, arcC, headT, 0.42, meteorTint, 0.95 + 0.35 * rarityBoost, t) * fadeOut;

        // Soft volumetric HDR shockwave halo on Purple / Gold rarity shift (zero hard 2D wireframe circles!)
        if (toPurple > 0.01 && fly < 0.62) {
          float sp = clamp((fly - 0.30) / 0.28, 0.0, 1.0);
          float ring = exp(-pow((dHead - sp * 0.55) * 18.0, 2.0)) * (1.0 - sp);
          col += colPurple * ring * 1.45;
        }
        if (toGold > 0.01 && fly < 0.92) {
          float sg = clamp((fly - 0.56) / 0.32, 0.0, 1.0);
          float ring = exp(-pow((dHead - sg * 0.85) * 14.0, 2.0)) * (1.0 - sg);
          col += colGold * ring * 2.4;
        }

        // 10x / 100x Parallel HDR Shooting Stars (rendered in same HDR shader — ZERO gray rings!)
        if (uMulti > 0.5) {
          for (int i = 0; i < 6; i++) {
            float fi = float(i);
            float delay = 0.06 + fi * 0.045;
            float wf = clamp((fly - delay) / 0.92, 0.0, 1.0);
            if (wf > 0.001) {
              float wt = pow(wf, 1.32);
              float spread = (fi - 2.5) * 0.14;
              vec2 wa = arcA + vec2(spread * 0.7, (mod(fi, 2.0) - 0.5) * 0.14);
              vec2 wb = arcB + vec2(spread * 0.55, (mod(fi + 1.0, 2.0) - 0.5) * 0.09);
              vec2 wc = arcC + vec2(spread * 0.28, 0.0);
              vec3 wTint = (fi == 2.0 && uRarity >= 0.5) ? colPurple : colBlue;
              if (fi == 3.0 && uRarity >= 1.5 && wf > 0.52) wTint = colGold;
              col += renderComet(p, wa, wb, wc, wt, 0.24, wTint, 0.42, t) * fadeOut * 0.85;
            }
          }
        }
      }

      // ==================== 5. ACT 3: CLOUD-SEA IMPACT GOD-RAYS + ACES WARM-WHITE BLOOM ====================
      if (t >= 2.55) {
        float ip = clamp((t - 2.55) / 0.95, 0.0, 1.0);
        vec2 imp = p - arcC;
        float ir = length(imp);
        float ang = atan(imp.y, imp.x);
        // Volumetric rotating god-rays bursting from parted cloud horizon
        float rays = pow(0.5 + 0.5 * sin(ang * 12.0 + ip * 2.4), 3.0) * 0.65 +
                     pow(0.5 + 0.5 * sin(ang * 7.0 - ip * 1.6), 4.0) * 0.55;
        float rayGlow = rays * exp(-ir * 1.2) * sin(ip * 3.14159) * 2.2;
        col += mix(meteorTint, vec3(1.0, 0.97, 0.88), 0.55) * rayGlow;
        // Expanding soft HDR halo
        float halo = exp(-pow((ir - ip * 1.15) * 10.0, 2.0)) * (1.0 - ip);
        col += meteorTint * halo * 2.5;
        // Silky warm-white Genshin overexposure transition
        float whiteout = pow(sin(ip * 3.14159), 0.55) * 3.2;
        col += vec3(1.0, 0.98, 0.94) * whiteout;
      }

      // Subtle cinema vignette + ACES Filmic Tone Mapping
      float vig = 1.0 - dot(uv - 0.5, uv - 0.5) * 0.35;
      col *= vig;
      col = aces(col);
      col = pow(col, vec3(0.95));

      gl_FragColor = vec4(col, 1.0);
    }
  `;

  const V83Wish = {
    active: false,
    rafId: null,
    renderer: null,
    scene: null,
    camera: null,
    mat: null,

    videoEl: null,
    _stallTimer: null,
    _maxTimer: null,
    _videoCache: {},
    _preloaded: false,

    _canTryVideo() {
      return (typeof location !== 'undefined' && location.protocol !== 'about:' && location.protocol !== 'data:');
    },

    _createVideoEl(url) {
      const vid = document.createElement('video');
      vid.src = url;
      vid.preload = 'auto';
      vid.playsInline = true;
      vid.setAttribute('playsinline', '');
      vid.setAttribute('webkit-playsinline', '');
      vid.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:12;background:#000;';
      vid._failed = false;
      vid._cached = true;
      vid.addEventListener('error', () => { vid._failed = true; });
      return vid;
    },

    preload() {
      if (this._preloaded || !this._canTryVideo()) return;
      this._preloaded = true;
      const urls = ['./videos/wish_gold.mp4', './videos/wish_purple.mp4', './videos/wish_blue.mp4'];
      urls.forEach(url => {
        if (this._videoCache[url]) return;
        try {
          const vid = this._createVideoEl(url);
          this._videoCache[url] = vid;
          vid.load();
        } catch (e) {}
      });
    },

    stop() {
      this.active = false;
      if (this._stallTimer) { clearInterval(this._stallTimer); this._stallTimer = null; }
      if (this._maxTimer) { clearTimeout(this._maxTimer); this._maxTimer = null; }
      if (this.videoEl) {
        const v = this.videoEl;
        this.videoEl = null;
        try {
          v.onended = null;
          v.oncanplay = null;
          v.onerror = null;
          v.pause();
          v.currentTime = 0;
          if (!v._cached || v._failed) v.src = '';
          v.remove();
        } catch (e) {}
      }
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      if (this.renderer) {
        try { this.renderer.dispose(); } catch (e) {}
        this.renderer = null;
      }
      const mount = document.getElementById('wishWebglMount');
      if (mount) mount.innerHTML = '';
    },

    play(results, onComplete) {
      this.stop();
      this.active = true;

      const maxRarity = results.some(r => r.hero.rarity === 'UR')
        ? 2.0
        : results.some(r => r.hero.rarity === 'SSR') ? 1.0 : 0.0;
      const isMulti = results.length >= 10 ? 1.0 : 0.0;

      const ov = document.getElementById('wishOverlay');
      const skyEl = document.getElementById('wishSkyBg');
      const mount = document.getElementById('wishWebglMount');
      const canvas = document.getElementById('wishCanvas');

      if (skyEl) skyEl.style.opacity = '0';
      if (ov) ov.classList.remove('hidden');
      const splash = document.getElementById('wishSplashStage');
      const panel = document.getElementById('wishResultPanel');
      const skipBtn = document.getElementById('btnSkipWish');
      if (splash) splash.classList.add('hidden');
      if (panel) panel.classList.add('hidden');
      if (skipBtn) skipBtn.classList.remove('hidden');

      // Clear and hide legacy 2D wishCanvas so ZERO 2D gray-ring artifacts ever appear!
      if (canvas) {
        const c2d = canvas.getContext('2d');
        if (c2d) c2d.clearRect(0, 0, canvas.width, canvas.height);
        canvas.style.opacity = '0';
      }

      const w = window.innerWidth, h = window.innerHeight;
      if (mount) mount.style.zIndex = '10';

      // v8.5 Native Fullscreen MP4 Wish Video Drop-In Support (with preload & relaxed 3.5s timeout)!
      // Put your own wish_gold.mp4 / wish_purple.mp4 / wish_blue.mp4 into www/videos/ and it auto-plays in HD!
      const vidFile = maxRarity >= 2.0 ? './videos/wish_gold.mp4' : maxRarity >= 1.0 ? './videos/wish_purple.mp4' : './videos/wish_blue.mp4';
      if (this._canTryVideo() && mount) {
        this.preload();
        let settled = false;
        let vid = this._videoCache[vidFile];
        if (!vid || vid._failed) {
          vid = this._createVideoEl(vidFile);
          vid._cached = false;
        }
        vid.muted = false;
        vid.autoplay = true;
        try { vid.currentTime = 0; } catch (e) {}
        const fallbackToGL = () => {
          if (settled || !this.active) return;
          settled = true;
          if (this._stallTimer) { clearInterval(this._stallTimer); this._stallTimer = null; }
          if (this._maxTimer) { clearTimeout(this._maxTimer); this._maxTimer = null; }
          try {
            vid.onended = null;
            vid.oncanplay = null;
            vid.onerror = null;
            vid.pause();
            if (!vid._cached || vid._failed) vid.src = '';
            vid.remove();
          } catch (e) {}
          this.videoEl = null;
          this._playGLSL(results, maxRarity, isMulti, mount, w, h, onComplete);
        };
        const timer = setTimeout(fallbackToGL, 3500);
        const startPlay = () => {
          if (settled || !this.active) return;
          settled = true;
          clearTimeout(timer);
          vid.oncanplay = null;
          mount.innerHTML = '';
          mount.appendChild(vid);
          this.videoEl = vid;
          // D6: Stall & hard max-duration watchdogs so playback never freezes on a black screen
          let lastT = -1, stalledTicks = 0;
          const recoverToGL = () => {
            if (!this.active) return;
            settled = false;
            fallbackToGL();
          };
          if (this._stallTimer) clearInterval(this._stallTimer);
          this._stallTimer = setInterval(() => {
            if (!this.active || !this.videoEl || vid.ended) {
              clearInterval(this._stallTimer); this._stallTimer = null; return;
            }
            const curT = Number(vid.currentTime) || 0;
            if (Math.abs(curT - lastT) < 0.01) {
              stalledTicks++;
              if (stalledTicks >= 3) recoverToGL();
            } else {
              lastT = curT;
              stalledTicks = 0;
            }
          }, 1000);
          if (this._maxTimer) clearTimeout(this._maxTimer);
          this._maxTimer = setTimeout(recoverToGL, 12000);
          vid.play().catch(() => {
            vid.muted = true;
            vid.play().catch(() => recoverToGL());
          });
        };
        vid.onerror = () => {
          vid._failed = true;
          clearTimeout(timer);
          fallbackToGL();
        };
        vid.onended = () => {
          if (!this.active) return;
          this.stop();
          if (typeof onComplete === 'function') onComplete();
        };
        if (vid.readyState >= 3) {
          startPlay();
        } else {
          vid.oncanplay = startPlay;
          if (vid.networkState === 0) {
            try { vid.load(); } catch (e) {}
          }
        }
        return;
      }
      this._playGLSL(results, maxRarity, isMulti, mount, w, h, onComplete);
    },

    _playGLSL(results, maxRarity, isMulti, mount, w, h, onComplete) {

      let useGL = false;
      if (typeof global.THREE !== 'undefined' && mount) {
        try {
          const THREE = global.THREE;
          this.renderer = new THREE.WebGLRenderer({ alpha: false, antialias: false, powerPreference: 'high-performance' });
          this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
          this.renderer.setSize(w, h);
          mount.innerHTML = '';
          mount.appendChild(this.renderer.domElement);

          this.scene = new THREE.Scene();
          this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
          this.mat = new THREE.ShaderMaterial({
            vertexShader: WISH_VERT,
            fragmentShader: WISH_FRAG,
            uniforms: {
              uRes: { value: new THREE.Vector2(w, h) },
              uTime: { value: 0 },
              uRarity: { value: maxRarity },
              uMulti: { value: isMulti }
            }
          });
          this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat));
          useGL = true;
        } catch (e) {
          useGL = false;
        }
      }

      if (typeof global.SFX !== 'undefined' && global.SFX.gachaStart) global.SFX.gachaStart();

      let t = 0, last = performance.now();
      let sfxPurple = false, sfxGold = false, sfxImpact = false;

      const step = (now) => {
        if (!this.active) return;
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        t += dt;

        const fly = Math.max(0, Math.min(1, (t - 0.40) / 2.25));
        if (maxRarity >= 1.0 && fly >= 0.32 && !sfxPurple) {
          sfxPurple = true;
          if (typeof global.SFX !== 'undefined' && global.SFX.wishPurple) global.SFX.wishPurple();
        }
        if (maxRarity >= 2.0 && fly >= 0.58 && !sfxGold) {
          sfxGold = true;
          if (typeof global.SFX !== 'undefined' && global.SFX.wishGold) global.SFX.wishGold();
        }
        if (t >= 2.55 && !sfxImpact) {
          sfxImpact = true;
          if (typeof global.SFX !== 'undefined' && global.SFX.explosion) global.SFX.explosion();
        }

        if (useGL && this.mat) {
          this.mat.uniforms.uTime.value = t;
          this.renderer.render(this.scene, this.camera);
        }

        if (t >= 3.45 || !useGL) {
          this.stop();
          if (typeof onComplete === 'function') onComplete();
          return;
        }

        if (this.active) this.rafId = requestAnimationFrame(step);
      };

      this.rafId = requestAnimationFrame(step);
    }
  };

  global.V83Wish = V83Wish;
})(window);
