/**
 * Blue Horizon Isles v8.2 — Zero-Artifact GPU Combat & Weather FX Engine
 * Fixes v8.1 premultiplied-alpha black-square bug completely via:
 *  - Custom GLSL ShaderMaterials with soft radial alpha falloff (zero opaque plane edges)
 *  - CSS mix-blend-mode: screen on #v8FxCanvas + premultipliedAlpha: true
 *  - Curved GPU crescent slash arcs, white-hot Gaussian plasma beams, 14-segment jagged lightning,
 *    arcane magic shockwave rings, 2400 additive bloom particles, and continuous ambient biome FX.
 */
(function (global) {
  'use strict';

  const MAX_PARTICLES = 2400;

  const PARTICLE_VERT = /* glsl */ `
    attribute vec3 aColor;
    attribute float aSize;
    attribute float aAlpha;
    varying vec3 vColor;
    varying float vAlpha;
    void main() {
      vColor = aColor;
      vAlpha = aAlpha;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = aSize;
    }
  `;

  const PARTICLE_FRAG = /* glsl */ `
    varying vec3 vColor;
    varying float vAlpha;
    void main() {
      if (vAlpha <= 0.004) discard;
      vec2 d = gl_PointCoord - vec2(0.5);
      float r = length(d) * 2.0;
      if (r > 1.0) discard;
      float core = exp(-r * r * 5.0);
      float halo = pow(max(0.0, 1.0 - r), 2.2) * 0.65;
      float glow = clamp(core + halo, 0.0, 1.0) * vAlpha;
      vec3 col = mix(vColor, vec3(1.0, 0.98, 0.94), core * 0.62);
      gl_FragColor = vec4(col * glow, glow);
    }
  `;

  // Soft radial glowing shockwave ring (zero black square!)
  const RING_VERT = /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;

  const RING_FRAG = /* glsl */ `
    uniform vec3 uColor;
    uniform float uOpacity;
    uniform float uProgress;
    varying vec2 vUv;
    void main() {
      vec2 p = vUv * 2.0 - 1.0;
      float r = length(p);
      if (r > 1.0) discard;
      float ringRadius = 0.78;
      float thickness = mix(0.20, 0.07, uProgress);
      float band = exp(-pow((r - ringRadius) / thickness, 2.0));
      float innerRing = exp(-pow((r - ringRadius * 0.76) / (thickness * 0.55), 2.0)) * 0.45;
      float ang = atan(p.y, p.x);
      float runes = 0.75 + 0.25 * sin(ang * 16.0 + uProgress * 6.0);
      float glow = (band * runes + innerRing) * smoothstep(1.0, 0.85, r) * uOpacity;
      if (glow < 0.005) discard;
      vec3 col = mix(uColor, vec3(1.0, 0.98, 0.92), band * 0.55);
      gl_FragColor = vec4(col * glow, glow);
    }
  `;

  // Tapered Gaussian white-hot plasma beam (zero black square!)
  const BEAM_FRAG = /* glsl */ `
    uniform vec3 uColor;
    uniform float uOpacity;
    varying vec2 vUv;
    void main() {
      float dx = abs(vUv.y - 0.5) * 2.0;
      float endFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
      float core = exp(-dx * dx * 16.0);
      float aura = exp(-dx * dx * 3.8) * 0.65;
      float glow = (core + aura) * endFade * uOpacity;
      if (glow < 0.005) discard;
      vec3 col = mix(uColor, vec3(1.0, 0.99, 0.95), core * 0.8);
      gl_FragColor = vec4(col * glow, glow);
    }
  `;

  // Curved crescent sword / spear slash arc (zero black square!)
  const SLASH_FRAG = /* glsl */ `
    uniform vec3 uColor;
    uniform float uOpacity;
    uniform float uProgress;
    varying vec2 vUv;
    void main() {
      vec2 p = vUv * 2.0 - 1.0;
      float r = length(p);
      if (r > 1.0) discard;
      float ang = atan(p.y, p.x);
      // Crescent arc spanning -1.35 .. +1.35 rad, sweeping with uProgress
      float arcMask = smoothstep(-1.45, -0.45, ang) * smoothstep(1.45, 0.45, ang);
      float sweep = smoothstep(-1.4 + uProgress * 2.2, -0.8 + uProgress * 2.2, ang);
      float edgeDist = abs(r - 0.72);
      float blade = exp(-pow(edgeDist / 0.11, 2.0)) * arcMask;
      float trail = smoothstep(0.45, 0.74, r) * smoothstep(0.92, 0.72, r) * arcMask * 0.45;
      float glow = (blade + trail) * (0.45 + 0.55 * sweep) * uOpacity;
      if (glow < 0.005) discard;
      vec3 col = mix(uColor, vec3(1.0, 0.98, 0.92), blade * 0.75);
      gl_FragColor = vec4(col * glow, glow);
    }
  `;

  const V8FX = {
    active: false,
    quality: 'ultra',
    canvas: null,
    renderer: null,
    scene: null,
    camera: null,
    width: 1,
    height: 1,
    dpr: 1,
    cursor: 0,
    positions: null,
    colors: null,
    sizes: null,
    alphaAttr: null,
    vel: null,
    life: null,
    maxLife: null,
    gravity: null,
    geo: null,
    rings: [],
    beams: [],
    slashes: [],
    bolts: [],
    ambientAcc: 0,

    init(canvasEl) {
      if (!canvasEl || typeof global.THREE === 'undefined') return false;
      this.canvas = canvasEl;
      const THREE = global.THREE;
      try {
        this.renderer = new THREE.WebGLRenderer({
          canvas: canvasEl,
          alpha: true,
          premultipliedAlpha: true,
          antialias: false,
          powerPreference: 'high-performance'
        });
        this.renderer.setClearColor(0x000000, 0);

        this.scene = new THREE.Scene();
        this.camera = new THREE.OrthographicCamera(0, 1, 1, 0, -100, 100);
        this.camera.position.z = 10;

        // 1. GPU Bloom Particle Pool
        this.positions = new Float32Array(MAX_PARTICLES * 3);
        this.colors = new Float32Array(MAX_PARTICLES * 3);
        this.sizes = new Float32Array(MAX_PARTICLES);
        this.alphaAttr = new Float32Array(MAX_PARTICLES);
        this.vel = new Float32Array(MAX_PARTICLES * 2);
        this.life = new Float32Array(MAX_PARTICLES);
        this.maxLife = new Float32Array(MAX_PARTICLES);
        this.gravity = new Float32Array(MAX_PARTICLES);

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
        geo.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
        geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
        geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphaAttr, 1));
        this.geo = geo;

        const mat = new THREE.ShaderMaterial({
          vertexShader: PARTICLE_VERT,
          fragmentShader: PARTICLE_FRAG,
          transparent: true,
          depthTest: false,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        });
        const points = new THREE.Points(geo, mat);
        points.frustumCulled = false;
        this.scene.add(points);

        const quadGeo = new THREE.PlaneGeometry(1, 1);

        // 2. Shader Shockwave / Arcane Ring Pool (14 slots)
        for (let i = 0; i < 14; i++) {
          const rMat = new THREE.ShaderMaterial({
            uniforms: {
              uColor: { value: new THREE.Color(0x38bdf8) },
              uOpacity: { value: 0 },
              uProgress: { value: 0 }
            },
            vertexShader: RING_VERT,
            fragmentShader: RING_FRAG,
            transparent: true,
            depthTest: false,
            depthWrite: false,
            blending: THREE.AdditiveBlending
          });
          const mesh = new THREE.Mesh(quadGeo, rMat);
          mesh.visible = false;
          this.scene.add(mesh);
          this.rings.push({ mesh, mat: rMat, life: 0, maxLife: 0.45, startR: 16, endR: 150, squashY: 1.0 });
        }

        // 3. Shader Gaussian Plasma Beam Pool (14 slots)
        for (let i = 0; i < 14; i++) {
          const bMat = new THREE.ShaderMaterial({
            uniforms: {
              uColor: { value: new THREE.Color(0x38bdf8) },
              uOpacity: { value: 0 }
            },
            vertexShader: RING_VERT,
            fragmentShader: BEAM_FRAG,
            transparent: true,
            depthTest: false,
            depthWrite: false,
            blending: THREE.AdditiveBlending
          });
          const mesh = new THREE.Mesh(quadGeo, bMat);
          mesh.visible = false;
          this.scene.add(mesh);
          this.beams.push({ mesh, mat: bMat, life: 0, maxLife: 0.22, width: 14, len: 100 });
        }

        // 4. Shader Crescent Slash Arc Pool (12 slots)
        for (let i = 0; i < 12; i++) {
          const sMat = new THREE.ShaderMaterial({
            uniforms: {
              uColor: { value: new THREE.Color(0xfde047) },
              uOpacity: { value: 0 },
              uProgress: { value: 0 }
            },
            vertexShader: RING_VERT,
            fragmentShader: SLASH_FRAG,
            transparent: true,
            depthTest: false,
            depthWrite: false,
            blending: THREE.AdditiveBlending
          });
          const mesh = new THREE.Mesh(quadGeo, sMat);
          mesh.visible = false;
          this.scene.add(mesh);
          this.slashes.push({ mesh, mat: sMat, life: 0, maxLife: 0.24, size: 96 });
        }

        // 5. Procedural Jagged Chain Lightning Pool (12 slots, 14 segments each)
        for (let i = 0; i < 12; i++) {
          const lPos = new Float32Array(14 * 3);
          const lGeo = new THREE.BufferGeometry();
          lGeo.setAttribute('position', new THREE.BufferAttribute(lPos, 3));
          const lMat = new THREE.LineBasicMaterial({
            color: 0xa5f3fc,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthTest: false
          });
          const line = new THREE.Line(lGeo, lMat);
          line.visible = false;
          line.frustumCulled = false;
          this.scene.add(line);
          this.bolts.push({ line, pos: lPos, life: 0, maxLife: 0.24 });
        }

        this.active = true;
        this.resize();
        return true;
      } catch (e) {
        console.warn('[V8FX] WebGL FX init failed:', e);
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
      this.width = Math.max(1, Math.floor(rect.width));
      this.height = Math.max(1, Math.floor(rect.height));
      const rawDpr = global.devicePixelRatio || 1;
      this.dpr = this.quality === 'high' ? 1.0 : Math.min(rawDpr, 1.5);
      this.renderer.setPixelRatio(this.dpr);
      this.renderer.setSize(this.width, this.height, false);
      this.camera.left = 0;
      this.camera.right = this.width;
      this.camera.top = this.height;
      this.camera.bottom = 0;
      this.camera.updateProjectionMatrix();
    },

    _hexToRgb(hex) {
      if (!hex || typeof hex !== 'string') return [0.3, 0.85, 1.0];
      const h = hex.replace('#', '');
      if (h.length === 3) {
        return [parseInt(h[0] + h[0], 16) / 255, parseInt(h[1] + h[1], 16) / 255, parseInt(h[2] + h[2], 16) / 255];
      }
      const n = parseInt(h.slice(0, 6), 16);
      if (Number.isNaN(n)) return [0.3, 0.85, 1.0];
      return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    },

    _spawnOne(x, y, vx, vy, r, g, b, size, lifeSec, grav) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;
      const i3 = idx * 3, i2 = idx * 2;
      this.positions[i3] = x;
      this.positions[i3 + 1] = this.height - y;
      this.positions[i3 + 2] = 0;
      this.colors[i3] = r;
      this.colors[i3 + 1] = g;
      this.colors[i3 + 2] = b;
      this.vel[i2] = vx;
      this.vel[i2 + 1] = -vy;
      this.sizes[idx] = size * this.dpr;
      this.life[idx] = lifeSec;
      this.maxLife[idx] = lifeSec;
      this.gravity[idx] = grav;
      this.alphaAttr[idx] = 1.0;
    },

    shockwave(x, y, color, endR, duration, squashY) {
      if (!this.isActive()) return;
      const slot = this.rings.find(r => r.life <= 0) || this.rings[0];
      slot.life = duration || 0.42;
      slot.maxLife = slot.life;
      slot.startR = 16;
      slot.endR = endR || 140;
      slot.squashY = squashY || 1.0;
      slot.mat.uniforms.uColor.value.set(color || '#38bdf8');
      slot.mat.uniforms.uOpacity.value = 0.92;
      slot.mat.uniforms.uProgress.value = 0;
      slot.mesh.position.set(x, this.height - y, 1);
      slot.mesh.scale.set(slot.startR * 2, slot.startR * 2 * slot.squashY, 1);
      slot.mesh.visible = true;
    },

    beam(x1, y1, x2, y2, color, width, duration) {
      if (!this.isActive()) return;
      const slot = this.beams.find(b => b.life <= 0) || this.beams[0];
      const dx = x2 - x1, dy = y2 - y1;
      const len = Math.max(24, Math.hypot(dx, dy));
      const ang = Math.atan2(-dy, dx);
      slot.life = duration || 0.18;
      slot.maxLife = slot.life;
      slot.len = len;
      slot.width = (width || 12) * 1.9;
      slot.mat.uniforms.uColor.value.set(color || '#38bdf8');
      slot.mat.uniforms.uOpacity.value = 0.95;
      slot.mesh.position.set((x1 + x2) * 0.5, this.height - (y1 + y2) * 0.5, 2);
      slot.mesh.rotation.z = ang;
      slot.mesh.scale.set(len, slot.width, 1);
      slot.mesh.visible = true;
    },

    lightning(x1, y1, x2, y2, color, duration) {
      if (!this.isActive()) return;
      const slot = this.bolts.find(b => b.life <= 0) || this.bolts[0];
      slot.life = duration || 0.22;
      slot.maxLife = slot.life;
      slot.line.material.color.set(color || '#bae6fd');
      slot.line.material.opacity = 1.0;
      const segs = 13;
      const dx = x2 - x1, dy = y2 - y1;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = -dy / dist, ny = dx / dist;
      const jitter = Math.min(34, dist * 0.14);
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const off = (i === 0 || i === segs) ? 0 : (Math.random() - 0.5) * 2 * jitter * Math.sin(t * Math.PI);
        const px = x1 + dx * t + nx * off;
        const py = y1 + dy * t + ny * off;
        slot.pos[i * 3] = px;
        slot.pos[i * 3 + 1] = this.height - py;
        slot.pos[i * 3 + 2] = 3;
      }
      slot.line.geometry.attributes.position.needsUpdate = true;
      slot.line.visible = true;
    },

    burst(x, y, color, count, speed, size) {
      if (!this.isActive()) return;
      const mult = this.quality === 'high' ? 0.55 : 1.0;
      const n = Math.max(4, Math.round((count || 24) * mult));
      const [r, g, b] = this._hexToRgb(color);
      const spd = speed || 190;
      const sz = size || 13;
      for (let i = 0; i < n; i++) {
        const ang = Math.random() * Math.PI * 2;
        const v = spd * (0.28 + Math.random() * 0.92);
        this._spawnOne(
          x + (Math.random() - 0.5) * 8,
          y + (Math.random() - 0.5) * 8,
          Math.cos(ang) * v,
          Math.sin(ang) * v,
          Math.min(1, r * (0.9 + Math.random() * 0.25)),
          Math.min(1, g * (0.9 + Math.random() * 0.25)),
          Math.min(1, b * (0.9 + Math.random() * 0.25)),
          sz * (0.65 + Math.random() * 0.75),
          0.26 + Math.random() * 0.34,
          170
        );
      }
    },

    slashArc(x, y, color, angle) {
      if (!this.isActive()) return;
      const slot = this.slashes.find(s => s.life <= 0) || this.slashes[0];
      slot.life = 0.22;
      slot.maxLife = 0.22;
      slot.size = 104 + Math.random() * 26;
      slot.mat.uniforms.uColor.value.set(color || '#fde047');
      slot.mat.uniforms.uOpacity.value = 0.98;
      slot.mat.uniforms.uProgress.value = 0;
      slot.mesh.position.set(x, this.height - y, 2.5);
      slot.mesh.rotation.z = -(angle || 0);
      slot.mesh.scale.set(slot.size, slot.size * 0.78, 1);
      slot.mesh.visible = true;

      // Crisp directional spark spray along the cut
      const [r, g, b] = this._hexToRgb(color || '#fde047');
      const base = angle || 0;
      const n = this.quality === 'high' ? 10 : 18;
      for (let i = 0; i < n; i++) {
        const a = base + (Math.random() - 0.5) * 1.1;
        const spd = 110 + Math.random() * 220;
        this._spawnOne(x, y, Math.cos(a) * spd, Math.sin(a) * spd, r, g, b, 10 + Math.random() * 6, 0.22 + Math.random() * 0.16, 80);
      }
    },

    ultNova(x, y, color) {
      if (!this.isActive()) return;
      this.shockwave(x, y + 18, color || '#fde047', 150, 0.58, 0.45);
      this.shockwave(x, y, color || '#fde047', 220, 0.48, 1.0);
      this.beam(x, y + 20, x, Math.max(0, y - 340), color || '#fde047', 24, 0.38);
      this.beam(x, y + 20, x, Math.max(0, y - 340), '#ffffff', 9, 0.28);

      if (global.V8WebGL && global.V8WebGL.triggerShockwave && this.width > 0 && this.height > 0) {
        global.V8WebGL.triggerShockwave(x / this.width, 1.0 - y / this.height, 0.048);
      }

      const [r, g, b] = this._hexToRgb(color || '#fde047');
      const n = this.quality === 'high' ? 60 : 135;
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * Math.PI * 2 + (Math.random() - 0.5) * 0.18;
        const spd = 130 + Math.random() * 320;
        this._spawnOne(x, y, Math.cos(ang) * spd, Math.sin(ang) * spd, r, g, b, 12 + Math.random() * 14, 0.45 + Math.random() * 0.45, 75);
      }
      this.burst(x, y, '#ffffff', 22, 240, 12);
    },

    spawnAmbient(dt, mode, biomeIdx) {
      if (!this.isActive()) return;
      this.ambientAcc += dt * (this.quality === 'high' ? 5 : 10);
      while (this.ambientAcc >= 1) {
        this.ambientAcc -= 1;
        const x = Math.random() * this.width;
        const y = Math.random() * this.height;
        if (mode === 'deepsea') {
          this._spawnOne(x, y, (Math.random() - 0.5) * 14, -22 - Math.random() * 24, 0.42, 0.94, 1.0, 6 + Math.random() * 7, 2.2, 0);
        } else if (mode === 'battle') {
          if (biomeIdx === 1) {
            this._spawnOne(x, this.height + 10, (Math.random() - 0.5) * 30, -55 - Math.random() * 75, 1.0, 0.46, 0.12, 7 + Math.random() * 7, 1.8, -12);
          } else if (biomeIdx === 2) {
            this._spawnOne(x, -10, -24 + Math.random() * 48, 42 + Math.random() * 48, 0.82, 0.95, 1.0, 6 + Math.random() * 6, 2.4, 0);
          } else {
            this._spawnOne(x, y, 22 + Math.random() * 28, -14 - Math.random() * 16, 0.65, 0.92, 1.0, 5 + Math.random() * 5, 1.6, 0);
          }
        } else {
          this._spawnOne(x, y, 16 + Math.random() * 22, -6 + (Math.random() - 0.5) * 12, 0.96, 0.98, 0.82, 5 + Math.random() * 5, 1.8, 0);
        }
      }
    },

    update(dt, mode, biomeIdx) {
      if (!this.isActive() || !this.renderer) return;
      const step = Math.min(0.05, dt || 0.016);
      if (mode) this.spawnAmbient(step, mode, biomeIdx || 0);

      let anyActive = false;
      for (let i = 0; i < MAX_PARTICLES; i++) {
        const l = this.life[i];
        if (l <= 0) {
          if (this.alphaAttr[i] !== 0) this.alphaAttr[i] = 0;
          continue;
        }
        anyActive = true;
        const nl = l - step;
        this.life[i] = nl;
        if (nl <= 0) {
          this.alphaAttr[i] = 0;
          continue;
        }
        const i3 = i * 3, i2 = i * 2;
        this.vel[i2 + 1] -= this.gravity[i] * step;
        this.positions[i3] += this.vel[i2] * step;
        this.positions[i3 + 1] += this.vel[i2 + 1] * step;
        this.vel[i2] *= (1 - step * 1.45);
        this.vel[i2 + 1] *= (1 - step * 1.15);
        this.alphaAttr[i] = Math.min(1, nl / this.maxLife[i]);
      }

      for (let i = 0; i < this.rings.length; i++) {
        const r = this.rings[i];
        if (r.life <= 0) continue;
        anyActive = true;
        r.life -= step;
        if (r.life <= 0) { r.mesh.visible = false; continue; }
        const p = 1 - r.life / r.maxLife;
        const ease = 1 - Math.pow(1 - p, 3);
        const rad = r.startR + (r.endR - r.startR) * ease;
        r.mesh.scale.set(rad * 2, rad * 2 * r.squashY, 1);
        r.mat.uniforms.uProgress.value = p;
        r.mat.uniforms.uOpacity.value = (1 - p) * 0.92;
      }

      for (let i = 0; i < this.beams.length; i++) {
        const b = this.beams[i];
        if (b.life <= 0) continue;
        anyActive = true;
        b.life -= step;
        if (b.life <= 0) { b.mesh.visible = false; continue; }
        const p = b.life / b.maxLife;
        b.mesh.scale.set(b.len, b.width * (0.4 + p * 0.75), 1);
        b.mat.uniforms.uOpacity.value = Math.min(1, p * 1.35);
      }

      for (let i = 0; i < this.slashes.length; i++) {
        const s = this.slashes[i];
        if (s.life <= 0) continue;
        anyActive = true;
        s.life -= step;
        if (s.life <= 0) { s.mesh.visible = false; continue; }
        const p = 1 - s.life / s.maxLife;
        s.mat.uniforms.uProgress.value = p;
        s.mat.uniforms.uOpacity.value = Math.sin((1 - p) * Math.PI * 0.5) * 0.95;
        const sc = s.size * (0.85 + p * 0.35);
        s.mesh.scale.set(sc, sc * 0.78, 1);
      }

      for (let i = 0; i < this.bolts.length; i++) {
        const l = this.bolts[i];
        if (l.life <= 0) continue;
        anyActive = true;
        l.life -= step;
        if (l.life <= 0) { l.line.visible = false; continue; }
        l.line.material.opacity = Math.min(1, (l.life / l.maxLife) * 1.35);
      }

      if (anyActive) {
        this.geo.attributes.position.needsUpdate = true;
        this.geo.attributes.aColor.needsUpdate = true;
        this.geo.attributes.aSize.needsUpdate = true;
        this.geo.attributes.aAlpha.needsUpdate = true;
        this.renderer.render(this.scene, this.camera);
      } else {
        this.renderer.clear();
      }
    }
  };

  global.V8FX = V8FX;
})(window);
