/**
 * Blue Horizon Isles v8.2 — Single-Pass Textured WebGL Ocean / Deep-Sea / Battle Weather Shader
 * Preserves 100% of hand-painted AAA textures while enhancing them with:
 *  - Mode 0 (Base Ocean): 5 realistic dynamic weathers (0=晴朗微风, 1=落日熔金, 2=暴雨狂风, 3=雷暴飓风, 4=极光飘雪)
 *    with dual-frequency water refraction, sunlit caustics, sunset molten gold path, storm turbulence +
 *    sky lightning reflection, and animated emerald-violet aurora curtains!
 *  - Mode 1 (Deep-Sea): Textured abyssal refraction + volumetric god-rays + caustic mesh
 *  - Mode 2 (Battle): Textured biome + heat-haze / polar aurora / water sheen + uUltDim cinematic vignette +
 *    real radial screen-space shockwave distortion (triggerShockwave).
 */
(function (global) {
  'use strict';

  const VERT = /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `;

  const FRAG = /* glsl */ `
    precision highp float;
    varying vec2 vUv;

    uniform sampler2D uTex;
    uniform float uHasTex;
    uniform vec2 uRes;
    uniform vec2 uTexRes;
    uniform float uTime;
    uniform float uMode;       // 0 = base ocean, 1 = deepsea, 2 = battle
    uniform float uWeather;    // 0=sunny, 1=sunset, 2=rain, 3=thunder, 4=aurora
    uniform float uBiome;      // 0..5 battle biome
    uniform float uZoom;
    uniform vec2 uPan;
    uniform float uLightning;
    uniform float uUltDim;
    uniform vec2 uShockCenter;
    uniform float uShockTime;
    uniform float uShockStr;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }
    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }
    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.5;
      for (int i = 0; i < 3; i++) {
        v += a * noise(p);
        p *= 2.03;
        a *= 0.5;
      }
      return v;
    }

    vec2 coverUv(vec2 uv, float zoom, vec2 panPx) {
      float cr = uRes.x / max(1.0, uRes.y);
      float ir = uTexRes.x / max(1.0, uTexRes.y);
      vec2 scale = vec2(1.0);
      if (ir > cr) scale.x = cr / ir;
      else scale.y = ir / cr;
      vec2 p = (uv - 0.5) * scale / max(0.5, zoom) + 0.5;
      p -= (panPx / max(vec2(1.0), uRes)) * scale * 0.25;
      return clamp(p, 0.002, 0.998);
    }

    void main() {
      vec2 uv = vUv;
      float t = uTime;

      // Radial screen-space shockwave distortion (Battle Ults / Boss Skills / Sonar)
      float shockRing = 0.0;
      if (uShockStr > 0.001 && uShockTime > 0.0 && uShockTime < 1.0) {
        vec2 aspect = vec2(uRes.x / max(1.0, uRes.y), 1.0);
        vec2 d = (uv - uShockCenter) * aspect;
        float dist = length(d);
        float radius = uShockTime * 1.18;
        float band = exp(-pow((dist - radius) * 14.0, 2.0));
        float fade = (1.0 - uShockTime);
        vec2 dir = dist > 0.0001 ? normalize(d) : vec2(0.0);
        uv -= (dir / aspect) * band * uShockStr * fade;
        shockRing = band * fade;
      }

      vec2 baseUv = coverUv(uv, uZoom, uPan);
      vec3 col = vec3(0.04, 0.16, 0.30);

      if (uMode < 0.5) {
        // ==================== MODE 0: BASE OCEAN (5 REALISTIC WEATHERS) ====================
        float storminess = (uWeather > 1.5 && uWeather < 3.5) ? 1.0 : 0.0;
        float spd = mix(1.0, 2.15, storminess);
        float amp = mix(0.0042, 0.0085, storminess);

        vec2 w1 = vec2(
          sin(uv.y * 17.0 + t * 1.65 * spd + uv.x * 5.0),
          cos(uv.x * 15.0 - t * 1.35 * spd + uv.y * 6.0)
        ) * amp;
        vec2 w2 = vec2(
          sin(uv.y * 34.0 - t * 2.4 * spd),
          cos(uv.x * 31.0 + t * 2.1 * spd)
        ) * (amp * 0.42);
        vec2 sampleUv = clamp(baseUv + w1 + w2, 0.002, 0.998);

        if (uHasTex > 0.5) col = texture2D(uTex, sampleUv).rgb;

        // Animated water caustics
        float c1 = noise(sampleUv * 18.0 + vec2(t * 0.55 * spd, t * 0.35));
        float c2 = noise(sampleUv * 24.0 - vec2(t * 0.45, -t * 0.6 * spd));
        float caustic = pow(max(0.0, c1 * c2 * 2.1 - 0.52), 2.4);

        if (uWeather < 0.5) {
          // 0: 晴朗微风 — turquoise sunlit caustics + golden sparkles + cloud shadows
          col += vec3(0.18, 0.42, 0.48) * caustic * 0.48;
          float spark = pow(max(0.0, sin(uv.x * 65.0 + t * 2.8) * cos(uv.y * 55.0 - t * 2.2) * noise(uv * 28.0 + t)), 6.0);
          col += vec3(1.0, 0.95, 0.78) * spark * 0.42;
          float cloud = fbm(uv * 3.2 + vec2(t * 0.055, t * 0.02));
          col *= mix(0.88, 1.04, smoothstep(0.35, 0.72, cloud));
        } else if (uWeather < 1.5) {
          // 1: 落日熔金 — molten amber sun path + warm sunset shimmer
          float sunPath = exp(-pow((uv.x - 0.56) * 3.4, 2.0)) * smoothstep(0.05, 0.95, uv.y);
          float glint = pow(max(0.0, noise(sampleUv * 28.0 + vec2(0.0, -t * 1.4))), 3.5);
          col += vec3(1.0, 0.62, 0.24) * (caustic * 0.42 + sunPath * glint * 0.75);
          col = mix(col, col * vec3(1.08, 0.96, 0.88), 0.35);
        } else if (uWeather < 3.5) {
          // 2: 暴雨狂风 / 3: 雷暴飓风 — dark overcast clouds + churning foam glints + lightning illumination
          float stormCloud = fbm(uv * 4.2 + vec2(t * 0.16, t * 0.08));
          col *= mix(0.70, 0.94, smoothstep(0.28, 0.75, stormCloud));
          col += vec3(0.35, 0.58, 0.72) * caustic * 0.26;
          if (uLightning > 0.01) {
            col += vec3(0.72, 0.86, 1.0) * uLightning * (0.42 + 0.35 * stormCloud);
          }
        } else {
          // 4: 极光飘雪 — animated shimmering emerald-violet aurora ribbons reflecting on arctic sea
          float band1 = sin(uv.x * 5.2 + t * 0.65 + fbm(uv * 3.0 + t * 0.18) * 3.5);
          float ribbon1 = exp(-pow((uv.y - 0.62 - band1 * 0.14) * 5.5, 2.0));
          float band2 = cos(uv.x * 4.1 - t * 0.52 + fbm(uv * 2.6 - t * 0.14) * 3.0);
          float ribbon2 = exp(-pow((uv.y - 0.34 - band2 * 0.12) * 5.0, 2.0));
          col += vec3(0.12, 0.92, 0.65) * ribbon1 * 0.36;
          col += vec3(0.62, 0.32, 0.98) * ribbon2 * 0.32;
          col += vec3(0.45, 0.95, 1.0) * caustic * 0.35;
        }
      } else if (uMode < 1.5) {
        // ==================== MODE 1: DEEP-SEA SUBMARINE ====================
        vec2 sway = vec2(sin(uv.y * 12.0 + t * 1.1), cos(uv.x * 10.0 - t * 0.9)) * 0.005;
        vec2 sampleUv = clamp(baseUv + sway, 0.002, 0.998);
        if (uHasTex > 0.5) col = texture2D(uTex, sampleUv).rgb;
        float rays = pow(max(0.0, sin((uv.x * 7.5 + uv.y * 1.8) + t * 0.55) * 0.5 + 0.5), 4.0) * smoothstep(0.05, 0.95, uv.y);
        col += vec3(0.18, 0.68, 0.85) * rays * 0.28;
        float c = noise(sampleUv * 20.0 + vec2(t * 0.4, -t * 0.5));
        col += vec3(0.12, 0.55, 0.72) * pow(c, 3.0) * 0.25;
      } else {
        // ==================== MODE 2: BATTLE ARENA (6 BIOMES) ====================
        vec2 bUv = baseUv;
        if (abs(uBiome - 1.0) < 0.5) {
          // Volcanic heat haze
          bUv.x += sin(uv.y * 28.0 - t * 4.2) * 0.0032;
          bUv.y += cos(uv.x * 20.0 - t * 3.1) * 0.002;
        } else {
          // Subtle sea-breeze / water shimmer
          bUv += vec2(sin(uv.y * 16.0 + t * 1.4), cos(uv.x * 14.0 - t * 1.2)) * 0.0018;
        }
        bUv = clamp(bUv, 0.002, 0.998);
        if (uHasTex > 0.5) col = texture2D(uTex, bUv).rgb;

        if (abs(uBiome - 2.0) < 0.5) {
          // Polar aurora sheen
          float aur = exp(-pow((uv.y - 0.78 - sin(uv.x * 5.0 + t * 0.8) * 0.08) * 6.0, 2.0));
          col += vec3(0.15, 0.88, 0.68) * aur * 0.22;
        } else if (abs(uBiome - 1.0) < 0.5) {
          // Magma underglow pulse
          float pulse = 0.5 + 0.5 * sin(t * 2.6);
          col += vec3(0.45, 0.14, 0.03) * (1.0 - uv.y) * pulse * 0.22;
        }

        // Cinematic Ultimate Darkening + Radial Vignette
        if (uUltDim > 0.01) {
          float vig = smoothstep(0.15, 0.95, length((uv - 0.5) * vec2(1.2, 1.0)));
          col *= mix(1.0, 0.42 - vig * 0.22, uUltDim);
        }
      }

      // Highlight rim on shockwave crest
      if (shockRing > 0.01) {
        col += vec3(0.85, 0.94, 1.0) * shockRing * 0.35;
      }

      gl_FragColor = vec4(col, 1.0);
    }
  `;

  const V8WebGL = {
    active: false,
    quality: 'ultra',
    canvas: null,
    renderer: null,
    scene: null,
    camera: null,
    mat: null,
    texCache: new WeakMap(),
    time: 0,
    lightning: 0,
    shockTime: 2.0,
    shockStr: 0.0,

    init(canvasEl) {
      if (!canvasEl || typeof global.THREE === 'undefined') return false;
      this.canvas = canvasEl;
      const THREE = global.THREE;
      try {
        this.renderer = new THREE.WebGLRenderer({
          canvas: canvasEl,
          alpha: false,
          antialias: false,
          powerPreference: 'high-performance'
        });
        this.scene = new THREE.Scene();
        this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

        this.mat = new THREE.ShaderMaterial({
          vertexShader: VERT,
          fragmentShader: FRAG,
          depthTest: false,
          depthWrite: false,
          uniforms: {
            uTex: { value: null },
            uHasTex: { value: 0.0 },
            uRes: { value: new THREE.Vector2(1, 1) },
            uTexRes: { value: new THREE.Vector2(1024, 576) },
            uTime: { value: 0.0 },
            uMode: { value: 0.0 },
            uWeather: { value: 0.0 },
            uBiome: { value: 0.0 },
            uZoom: { value: 1.06 },
            uPan: { value: new THREE.Vector2(0, 0) },
            uLightning: { value: 0.0 },
            uUltDim: { value: 0.0 },
            uShockCenter: { value: new THREE.Vector2(0.5, 0.5) },
            uShockTime: { value: 2.0 },
            uShockStr: { value: 0.0 }
          }
        });

        const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
        this.scene.add(quad);
        this.active = true;
        this.resize();
        return true;
      } catch (e) {
        console.warn('[V8WebGL] Init failed:', e);
        this.active = false;
        return false;
      }
    },

    setQuality(level) {
      this.quality = level || 'ultra';
      if (!this.canvas) return;
      this.canvas.style.display = this.quality === 'lite' ? 'none' : 'block';
      this.resize();
    },

    isActive() {
      return this.active && this.quality !== 'lite';
    },

    resize() {
      if (!this.active || !this.canvas || !this.renderer) return;
      const rect = this.canvas.parentElement
        ? this.canvas.parentElement.getBoundingClientRect()
        : { width: global.innerWidth, height: global.innerHeight };
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      const rawDpr = global.devicePixelRatio || 1;
      const dpr = this.quality === 'high' ? 1.0 : Math.min(rawDpr, 1.5);
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w, h, false);
      this.mat.uniforms.uRes.value.set(w, h);
    },

    triggerShockwave(nx, ny, strength) {
      if (!this.isActive() || !this.mat) return;
      this.mat.uniforms.uShockCenter.value.set(
        Math.max(0.05, Math.min(0.95, nx)),
        Math.max(0.05, Math.min(0.95, ny))
      );
      this.shockTime = 0.001;
      this.shockStr = strength || 0.042;
    },

    triggerLightning(strength) {
      this.lightning = Math.max(this.lightning, strength || 1.0);
    },

    _getTexture(img) {
      let tex = this.texCache.get(img);
      if (!tex) {
        tex = new global.THREE.Texture(img);
        tex.minFilter = global.THREE.LinearFilter;
        tex.magFilter = global.THREE.LinearFilter;
        tex.generateMipmaps = false;
        tex.needsUpdate = true;
        this.texCache.set(img, tex);
      }
      return tex;
    },

    render(dt, mode, opts) {
      if (!this.isActive() || !this.renderer) return;
      const step = Math.min(0.05, dt || 0.016);
      this.time += step;
      const u = this.mat.uniforms;
      u.uTime.value = this.time;

      if (this.shockTime < 1.0) {
        this.shockTime += step * 1.75;
        u.uShockTime.value = this.shockTime;
        u.uShockStr.value = this.shockStr;
      } else {
        u.uShockStr.value = 0.0;
      }

      const o = opts || {};
      const img = o.bgImage || null;
      if (img && img.complete && img.naturalWidth) {
        u.uTex.value = this._getTexture(img);
        u.uHasTex.value = 1.0;
        u.uTexRes.value.set(img.naturalWidth, img.naturalHeight);
      } else {
        u.uHasTex.value = 0.0;
      }

      if (mode === 'deepsea') {
        u.uMode.value = 1.0;
        u.uZoom.value = 1.04;
        u.uPan.value.set(Math.sin(this.time * 0.25) * 14, Math.cos(this.time * 0.2) * 8);
      } else if (mode === 'battle') {
        u.uMode.value = 2.0;
        u.uBiome.value = o.biomeIdx || 0;
        u.uZoom.value = 1.03 * (o.camZoom || 1.0);
        u.uPan.value.set(0, 0);
        const targetDim = Math.min(1, o.ultDim || 0);
        u.uUltDim.value += (targetDim - u.uUltDim.value) * Math.min(1, step * 8);
      } else {
        u.uMode.value = 0.0;
        const wIdx = typeof o.weatherIdx === 'number' ? o.weatherIdx : (o.storm ? 3 : 0);
        u.uWeather.value = wIdx;
        if (wIdx === 3 && Math.random() < step * 0.35) this.lightning = 1.0;
        this.lightning = Math.max(0, this.lightning - step * 3.8);
        u.uLightning.value = this.lightning;
        const z = Math.max(0.55, Math.min(2.25, o.zoom || 0.92));
        u.uZoom.value = 1.06 + (z - 0.92) * 0.28;
        u.uPan.value.set(
          Math.sin(this.time * 0.35) * 10 + (o.panX || 0),
          Math.cos(this.time * 0.28) * 6 + (o.panY || 0)
        );
      }

      this.renderer.render(this.scene, this.camera);
    }
  };

  global.V8WebGL = V8WebGL;
})(window);
