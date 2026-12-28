/**
 * Blue Horizon Isles v8.0 — WebGL 3D Real-Time Ocean & Underwater Volumetric Engine
 * Powered by Three.js + Custom GLSL Gerstner Wave & Underwater Caustics Shaders.
 * Automatically degrades gracefully to 2D Canvas if WebGL is unavailable or Lite mode is selected.
 */
(function (global) {
  'use strict';

  const V8WebGL = {
    ready: false,
    enabled: true,
    quality: 'ultra', // 'ultra' | 'high' | 'lite'
    renderer: null,
    scene: null,
    camera: null,
    oceanMesh: null,
    oceanUniforms: null,
    deepMesh: null,
    deepUniforms: null,
    ambientPoints: null,
    ambientUniforms: null,
    canvas: null,
    time: 0,
    lastMode: 'base',
    lightning: 0,

    isActive() {
      return this.ready && this.enabled && this.quality !== 'lite';
    },

    setQuality(q) {
      this.quality = q || 'ultra';
      try { localStorage.setItem('bhi_gfx_quality', this.quality); } catch (e) {}
      if (this.canvas) {
        this.canvas.style.display = this.isActive() ? 'block' : 'none';
      }
      if (this.renderer && this.canvas) {
        const dpr = this.quality === 'ultra' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
        this.renderer.setPixelRatio(dpr);
        this.resize();
      }
    },

    init(canvasEl) {
      if (!canvasEl || typeof THREE === 'undefined') return false;
      this.canvas = canvasEl;
      try {
        const savedQ = localStorage.getItem('bhi_gfx_quality');
        if (savedQ === 'ultra' || savedQ === 'high' || savedQ === 'lite') this.quality = savedQ;
      } catch (e) {}

      try {
        const renderer = new THREE.WebGLRenderer({
          canvas: canvasEl,
          antialias: false,
          alpha: false,
          powerPreference: 'high-performance'
        });
        const dpr = this.quality === 'ultra' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
        renderer.setPixelRatio(dpr);
        renderer.setClearColor(0x041226, 1);
        this.renderer = renderer;

        const scene = new THREE.Scene();
        this.scene = scene;

        const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 200);
        camera.position.set(0, 14.5, 16.5);
        camera.lookAt(0, 0, -1.5);
        this.camera = camera;

        this._buildOcean(scene);
        this._buildDeepSea(scene);
        this._buildAmbientParticles(scene);

        this.ready = true;
        this.canvas.style.display = this.isActive() ? 'block' : 'none';
        this.resize();
        return true;
      } catch (err) {
        console.warn('[V8WebGL] WebGL init fallback to 2D:', err);
        this.ready = false;
        if (this.canvas) this.canvas.style.display = 'none';
        return false;
      }
    },

    _buildOcean(scene) {
      const geo = new THREE.PlaneGeometry(76, 76, 84, 84);
      geo.rotateX(-Math.PI / 2);

      const uniforms = {
        uTime: { value: 0 },
        uStorm: { value: 0 },
        uLightning: { value: 0 },
        uPan: { value: new THREE.Vector2(0, 0) }
      };
      this.oceanUniforms = uniforms;

      const vertexShader = `
        uniform float uTime;
        uniform float uStorm;
        uniform vec2 uPan;
        varying vec3 vWorldPos;
        varying float vHeight;
        varying vec3 vNormal;

        float wave(vec2 p, vec2 dir, float freq, float speed, float amp) {
          return sin(dot(p, dir) * freq + uTime * speed) * amp;
        }

        void main() {
          vec3 pos = position;
          vec2 wp = pos.xz + uPan * 0.04;
          float stormMul = 1.0 + uStorm * 1.45;

          float h1 = wave(wp, normalize(vec2(1.0, 0.45)), 0.34, 1.35, 0.34 * stormMul);
          float h2 = wave(wp, normalize(vec2(-0.6, 0.85)), 0.52, 1.75, 0.22 * stormMul);
          float h3 = wave(wp, normalize(vec2(0.25, -0.95)), 0.95, 2.40, 0.11 * stormMul);
          float h4 = wave(wp, normalize(vec2(-0.9, -0.35)), 1.65, 3.10, 0.055 * stormMul);
          float h = h1 + h2 + h3 + h4;
          pos.y += h;

          // Approximate analytic normal for glistening sun specular
          float eps = 0.22;
          float hx = wave(wp + vec2(eps, 0.0), normalize(vec2(1.0, 0.45)), 0.34, 1.35, 0.34 * stormMul)
                   + wave(wp + vec2(eps, 0.0), normalize(vec2(-0.6, 0.85)), 0.52, 1.75, 0.22 * stormMul)
                   + wave(wp + vec2(eps, 0.0), normalize(vec2(0.25, -0.95)), 0.95, 2.40, 0.11 * stormMul);
          float hz = wave(wp + vec2(0.0, eps), normalize(vec2(1.0, 0.45)), 0.34, 1.35, 0.34 * stormMul)
                   + wave(wp + vec2(0.0, eps), normalize(vec2(-0.6, 0.85)), 0.52, 1.75, 0.22 * stormMul)
                   + wave(wp + vec2(0.0, eps), normalize(vec2(0.25, -0.95)), 0.95, 2.40, 0.11 * stormMul);

          vNormal = normalize(vec3(h - hx, eps * 1.15, h - hz));
          vHeight = h;
          vec4 worldPosition = modelMatrix * vec4(pos, 1.0);
          vWorldPos = worldPosition.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPosition;
        }
      `;

      const fragmentShader = `
        uniform float uTime;
        uniform float uStorm;
        uniform float uLightning;
        varying vec3 vWorldPos;
        varying float vHeight;
        varying vec3 vNormal;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        void main() {
          vec3 N = normalize(vNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 L = normalize(vec3(0.45, 0.72, -0.52));
          vec3 H = normalize(L + V);

          // Tropical sunlit turquoise -> deep sapphire gradient
          vec3 deepCalm = vec3(0.015, 0.16, 0.34);
          vec3 midCalm  = vec3(0.03,  0.42, 0.62);
          vec3 sssCalm  = vec3(0.10,  0.76, 0.78);

          // Storm palette
          vec3 deepStorm = vec3(0.01, 0.06, 0.14);
          vec3 midStorm  = vec3(0.03, 0.15, 0.28);
          vec3 sssStorm  = vec3(0.10, 0.32, 0.45);

          vec3 deepCol = mix(deepCalm, deepStorm, uStorm);
          vec3 midCol  = mix(midCalm,  midStorm,  uStorm);
          vec3 sssCol  = mix(sssCalm,  sssStorm,  uStorm);

          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
          float crest = smoothstep(-0.35, 0.52, vHeight);

          // Animated caustic shimmer under surface
          float c1 = noise(vWorldPos.xz * 0.55 + vec2(uTime * 0.32, -uTime * 0.24));
          float c2 = noise(vWorldPos.xz * 1.10 - vec2(uTime * 0.22, uTime * 0.36));
          float caustic = smoothstep(0.55, 0.92, c1 * 0.6 + c2 * 0.4) * (1.0 - uStorm * 0.7);

          vec3 col = mix(deepCol, midCol, crest * 0.85 + 0.15);
          col += sssCol * pow(max(crest, 0.0), 1.8) * 0.42;
          col += vec3(0.32, 0.88, 0.96) * caustic * 0.22;

          // Sky reflection via Fresnel
          vec3 skyCol = mix(vec3(0.42, 0.82, 0.98), vec3(0.18, 0.28, 0.42), uStorm);
          col = mix(col, skyCol, fresnel * 0.42);

          // Golden sun specular sparkle
          float spec = pow(max(dot(N, H), 0.0), 96.0);
          float specBroad = pow(max(dot(N, H), 0.0), 18.0);
          vec3 sunTint = mix(vec3(1.0, 0.95, 0.76), vec3(0.65, 0.82, 1.0), uStorm);
          col += sunTint * (spec * 1.35 + specBroad * 0.22) * (1.0 - uStorm * 0.55);

          // Crisp sea foam on high wave crests
          float foamNoise = noise(vWorldPos.xz * 1.9 + uTime * 0.45);
          float foam = smoothstep(0.34, 0.62, vHeight + foamNoise * 0.26);
          col = mix(col, vec3(0.90, 0.97, 1.0), foam * (0.48 + uStorm * 0.25));

          // Lightning flash during storm
          col += vec3(0.65, 0.85, 1.0) * uLightning * 0.55;

          // Distance horizon haze
          float dist = length(vWorldPos.xz);
          float fog = smoothstep(18.0, 42.0, dist);
          vec3 fogCol = mix(vec3(0.05, 0.34, 0.56), vec3(0.02, 0.09, 0.18), uStorm);
          col = mix(col, fogCol, fog * 0.72);

          gl_FragColor = vec4(col, 1.0);
        }
      `;

      const mat = new THREE.ShaderMaterial({
        uniforms,
        vertexShader,
        fragmentShader,
        depthWrite: true
      });
      this.oceanMesh = new THREE.Mesh(geo, mat);
      scene.add(this.oceanMesh);
    },

    _buildDeepSea(scene) {
      // Fullscreen procedural underwater caustics + volumetric god-rays quad in clip space
      const geo = new THREE.PlaneGeometry(2, 2);
      const uniforms = {
        uTime: { value: 0 },
        uDepth: { value: 0.35 }
      };
      this.deepUniforms = uniforms;

      const vertexShader = `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.99, 1.0);
        }
      `;
      const fragmentShader = `
        uniform float uTime;
        uniform float uDepth;
        varying vec2 vUv;

        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
        }

        void main() {
          // Vertical abyssal gradient: turquoise coral -> shipwreck indigo -> bioluminescent violet trench
          vec3 topCol = vec3(0.02, 0.30, 0.48);
          vec3 midCol = vec3(0.02, 0.13, 0.29);
          vec3 botCol = vec3(0.04, 0.03, 0.16);
          vec3 col = vUv.y > 0.5
            ? mix(midCol, topCol, (vUv.y - 0.5) * 2.0)
            : mix(botCol, midCol, vUv.y * 2.0);

          // Volumetric slanted sunlight shafts from surface
          float rayCoord = vUv.x * 7.5 + (1.0 - vUv.y) * 2.2 + sin(uTime * 0.45) * 0.4;
          float rays = pow(max(0.0, sin(rayCoord) * 0.5 + 0.5), 4.0) * smoothstep(0.15, 1.0, vUv.y);
          float rays2 = pow(max(0.0, sin(rayCoord * 1.7 - uTime * 0.35) * 0.5 + 0.5), 5.0) * smoothstep(0.25, 1.0, vUv.y);
          col += vec3(0.18, 0.78, 0.95) * (rays * 0.24 + rays2 * 0.16);

          // Shimmering animated caustic net
          vec2 cuv = vUv * vec2(8.0, 5.5);
          float n1 = noise(cuv + vec2(uTime * 0.35, -uTime * 0.22));
          float n2 = noise(cuv * 1.5 - vec2(uTime * 0.28, uTime * 0.19));
          float caust = pow(clamp(1.0 - abs(n1 - n2) * 3.8, 0.0, 1.0), 3.0);
          col += vec3(0.25, 0.85, 0.98) * caust * (0.28 * vUv.y + 0.06);

          // Abyssal bioluminescent violet glow near trench floor
          float trenchGlow = smoothstep(0.38, 0.0, vUv.y) * (0.55 + 0.45 * sin(uTime * 1.4 + vUv.x * 5.0));
          col += vec3(0.45, 0.16, 0.72) * trenchGlow * 0.24;

          gl_FragColor = vec4(col, 1.0);
        }
      `;
      const mat = new THREE.ShaderMaterial({
        uniforms,
        vertexShader,
        fragmentShader,
        depthTest: false,
        depthWrite: false
      });
      this.deepMesh = new THREE.Mesh(geo, mat);
      this.deepMesh.visible = false;
      this.deepMesh.frustumCulled = false;
      scene.add(this.deepMesh);
    },

    _buildAmbientParticles(scene) {
      const count = 260;
      const positions = new Float32Array(count * 3);
      const phases = new Float32Array(count);
      const sizes = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        positions[i * 3]     = (Math.random() - 0.5) * 38;
        positions[i * 3 + 1] = Math.random() * 10 + 0.5;
        positions[i * 3 + 2] = (Math.random() - 0.5) * 34;
        phases[i] = Math.random() * 6.283;
        sizes[i] = 2.5 + Math.random() * 4.5;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
      geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

      const uniforms = {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0xbae6fd) },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) }
      };
      this.ambientUniforms = uniforms;

      const mat = new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `
          attribute float aPhase;
          attribute float aSize;
          uniform float uTime;
          uniform float uPixelRatio;
          varying float vAlpha;
          void main() {
            vec3 p = position;
            p.x += sin(uTime * 0.45 + aPhase) * 1.4;
            p.y = mod(p.y + uTime * 0.65 + aPhase, 11.0);
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_PointSize = aSize * uPixelRatio * (18.0 / max(2.0, -mv.z));
            vAlpha = 0.25 + 0.55 * abs(sin(uTime * 1.6 + aPhase));
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          varying float vAlpha;
          void main() {
            float d = length(gl_PointCoord - vec2(0.5));
            if (d > 0.5) discard;
            float glow = pow(1.0 - d * 2.0, 2.0);
            gl_FragColor = vec4(uColor, glow * vAlpha * 0.72);
          }
        `
      });
      this.ambientPoints = new THREE.Points(geo, mat);
      scene.add(this.ambientPoints);
    },

    resize() {
      if (!this.ready || !this.canvas || !this.renderer) return;
      const parent = this.canvas.parentElement;
      if (!parent) return;
      const w = Math.max(1, parent.clientWidth);
      const h = Math.max(1, parent.clientHeight);
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    },

    render(dt, mode, opts) {
      if (!this.isActive()) return;
      this.time += dt;
      opts = opts || {};

      // Only render 3D background on base & deepsea (battle uses painted biome + WebGL FX overlay)
      if (mode === 'battle') {
        if (this.canvas.style.opacity !== '0') this.canvas.style.opacity = '0';
        return;
      }
      if (this.canvas.style.opacity !== '1') this.canvas.style.opacity = '1';

      if (mode === 'deepsea') {
        this.oceanMesh.visible = false;
        this.deepMesh.visible = true;
        this.deepUniforms.uTime.value = this.time;
        this.deepUniforms.uDepth.value = opts.depthRatio || 0.35;
        this.ambientUniforms.uColor.value.setHex(0x67e8f9);
      } else {
        this.oceanMesh.visible = true;
        this.deepMesh.visible = false;
        const targetStorm = opts.storm ? 1.0 : 0.0;
        this.oceanUniforms.uStorm.value += (targetStorm - this.oceanUniforms.uStorm.value) * Math.min(1, dt * 2.5);
        if (opts.storm && Math.random() < dt * 0.35) this.lightning = 1.0;
        this.lightning = Math.max(0, this.lightning - dt * 3.8);
        this.oceanUniforms.uLightning.value = this.lightning;
        this.oceanUniforms.uTime.value = this.time;
        this.oceanUniforms.uPan.value.set(-(opts.panX || 0), -(opts.panY || 0));

        // Sync 3D camera distance with baseCam zoom!
        const z = Math.max(0.55, Math.min(2.25, opts.zoom || 0.92));
        const dist = 16.5 / Math.pow(z, 0.55);
        this.camera.position.set(
          Math.sin(this.time * 0.18) * 0.6 - (opts.panX || 0) * 0.012,
          dist * 0.88,
          dist
        );
        this.camera.lookAt(-(opts.panX || 0) * 0.012, 0, -1.2 - (opts.panY || 0) * 0.012);
        this.ambientUniforms.uColor.value.setHex(opts.storm ? 0x7dd3fc : 0xfef08a);
      }

      this.ambientUniforms.uTime.value = this.time;
      this.renderer.render(this.scene, this.camera);
    }
  };

  global.V8WebGL = V8WebGL;
})(window);
