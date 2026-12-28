/**
 * Blue Horizon Isles v8.0 — GPU Additive Particle & Shockwave FX Engine (Three.js)
 * Renders up to 2,400 simultaneous 60/120fps additive bloom particles + 3D expanding shockwave rings
 * seamlessly layered above the 2D gameplay canvas with zero pointer interference.
 */
(function (global) {
  'use strict';

  const MAX_PARTICLES = 2400;
  const MAX_RINGS = 16;

  function parseColor(hex) {
    try {
      const c = new THREE.Color(hex || '#38bdf8');
      return [c.r, c.g, c.b];
    } catch (e) {
      return [0.22, 0.74, 0.97];
    }
  }

  const V8FX = {
    ready: false,
    canvas: null,
    renderer: null,
    scene: null,
    camera: null,
    width: 800,
    height: 600,
    cursor: 0,
    // Particle SOA buffers
    pos: null,
    vel: null,
    col: null,
    life: null,
    maxLife: null,
    size: null,
    drag: null,
    grav: null,
    geo: null,
    rings: [],

    isActive() {
      const q = (global.V8WebGL && global.V8WebGL.quality) || 'ultra';
      return this.ready && q !== 'lite';
    },

    init(canvasEl) {
      if (!canvasEl || typeof THREE === 'undefined') return false;
      this.canvas = canvasEl;
      try {
        const renderer = new THREE.WebGLRenderer({
          canvas: canvasEl,
          antialias: false,
          alpha: true,
          premultipliedAlpha: false,
          powerPreference: 'high-performance'
        });
        renderer.setClearColor(0x000000, 0);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this.renderer = renderer;

        const scene = new THREE.Scene();
        this.scene = scene;

        const camera = new THREE.OrthographicCamera(0, 800, 0, 600, -100, 100);
        camera.position.z = 10;
        this.camera = camera;

        this.pos = new Float32Array(MAX_PARTICLES * 3);
        this.vel = new Float32Array(MAX_PARTICLES * 2);
        this.col = new Float32Array(MAX_PARTICLES * 3);
        this.life = new Float32Array(MAX_PARTICLES);
        this.maxLife = new Float32Array(MAX_PARTICLES);
        this.size = new Float32Array(MAX_PARTICLES);
        this.drag = new Float32Array(MAX_PARTICLES);
        this.grav = new Float32Array(MAX_PARTICLES);
        this.alphaAttr = new Float32Array(MAX_PARTICLES);

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
        geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
        geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
        geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphaAttr, 1));
        this.geo = geo;

        const mat = new THREE.ShaderMaterial({
          transparent: true,
          depthTest: false,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          uniforms: {
            uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) }
          },
          vertexShader: `
            attribute vec3 aColor;
            attribute float aSize;
            attribute float aAlpha;
            uniform float uPixelRatio;
            varying vec3 vColor;
            varying float vAlpha;
            void main() {
              vColor = aColor;
              vAlpha = aAlpha;
              gl_PointSize = aSize * uPixelRatio;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
          fragmentShader: `
            varying vec3 vColor;
            varying float vAlpha;
            void main() {
              if (vAlpha <= 0.004) discard;
              float d = length(gl_PointCoord - vec2(0.5));
              if (d > 0.5) discard;
              float core = exp(-d * d * 22.0);
              float halo = pow(1.0 - d * 2.0, 2.2) * 0.65;
              vec3 c = vColor * (0.85 + core * 1.45) + vec3(core * 0.45);
              gl_FragColor = vec4(c, (core + halo) * vAlpha);
            }
          `
        });

        const points = new THREE.Points(geo, mat);
        points.frustumCulled = false;
        scene.add(points);

        // Pre-allocate shockwave ring pool
        const ringGeo = new THREE.RingGeometry(0.78, 1.0, 48);
        for (let i = 0; i < MAX_RINGS; i++) {
          const rMat = new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthTest: false,
            side: THREE.DoubleSide
          });
          const mesh = new THREE.Mesh(ringGeo, rMat);
          mesh.visible = false;
          scene.add(mesh);
          this.rings.push({ mesh, life: 0, maxLife: 0.5, startR: 12, endR: 160 });
        }

        this.ready = true;
        this.resize();
        return true;
      } catch (err) {
        console.warn('[V8FX] WebGL FX init skipped:', err);
        this.ready = false;
        if (this.canvas) this.canvas.style.display = 'none';
        return false;
      }
    },

    resize() {
      if (!this.ready || !this.canvas || !this.renderer) return;
      const parent = this.canvas.parentElement;
      if (!parent) return;
      const w = Math.max(1, parent.clientWidth);
      const h = Math.max(1, parent.clientHeight);
      this.width = w;
      this.height = h;
      this.renderer.setSize(w, h, false);
      this.camera.left = 0;
      this.camera.right = w;
      this.camera.top = 0;
      this.camera.bottom = h;
      this.camera.updateProjectionMatrix();
    },

    _spawnOne(x, y, vx, vy, rgb, size, life, drag, grav) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;
      this.pos[idx * 3] = x;
      this.pos[idx * 3 + 1] = y;
      this.pos[idx * 3 + 2] = 0;
      this.vel[idx * 2] = vx;
      this.vel[idx * 2 + 1] = vy;
      this.col[idx * 3] = rgb[0];
      this.col[idx * 3 + 1] = rgb[1];
      this.col[idx * 3 + 2] = rgb[2];
      this.size[idx] = size;
      this.life[idx] = life;
      this.maxLife[idx] = life;
      this.drag[idx] = drag;
      this.grav[idx] = grav;
      this.alphaAttr[idx] = 1.0;
    },

    shockwave(x, y, color, endR, duration) {
      if (!this.isActive()) return;
      const slot = this.rings.find(r => r.life <= 0) || this.rings[0];
      slot.life = duration || 0.48;
      slot.maxLife = slot.life;
      slot.startR = 14;
      slot.endR = endR || 150;
      slot.mesh.position.set(x, y, 1);
      slot.mesh.material.color.set(color || '#38bdf8');
      slot.mesh.visible = true;
    },

    burst(x, y, color, count, speed, size) {
      if (!this.isActive()) return;
      const qMul = (global.V8WebGL && global.V8WebGL.quality === 'high') ? 0.65 : 1.0;
      const n = Math.max(4, Math.round((count || 24) * qMul));
      const rgb = parseColor(color);
      const spd = speed || 190;
      const sz = size || 16;
      for (let i = 0; i < n; i++) {
        const ang = Math.random() * Math.PI * 2;
        const mag = spd * (0.28 + Math.random() * 0.95);
        this._spawnOne(
          x + (Math.random() - 0.5) * 10,
          y + (Math.random() - 0.5) * 10,
          Math.cos(ang) * mag,
          Math.sin(ang) * mag,
          rgb,
          sz * (0.55 + Math.random() * 0.85),
          0.35 + Math.random() * 0.42,
          0.93,
          65
        );
      }
    },

    slashArc(x, y, color, angle) {
      if (!this.isActive()) return;
      const rgb = parseColor(color || '#fde047');
      const base = angle || 0;
      for (let i = 0; i < 28; i++) {
        const t = (i / 27) - 0.5;
        const a = base + t * 1.45;
        const r = 24 + Math.abs(t) * 28;
        this._spawnOne(
          x + Math.cos(a) * r,
          y + Math.sin(a) * r,
          Math.cos(a) * (140 + Math.random() * 140),
          Math.sin(a) * (140 + Math.random() * 140),
          rgb,
          12 + (1 - Math.abs(t) * 1.4) * 14,
          0.26 + Math.random() * 0.22,
          0.90,
          0
        );
      }
    },

    ultNova(x, y, color) {
      if (!this.isActive()) return;
      const rgb = parseColor(color || '#fde047');
      const gold = parseColor('#fef08a');
      this.shockwave(x, y, color || '#fde047', 230, 0.58);
      this.shockwave(x, y, '#ffffff', 145, 0.36);
      const count = (global.V8WebGL && global.V8WebGL.quality === 'high') ? 95 : 150;
      for (let i = 0; i < count; i++) {
        const arm = (i % 5) * (Math.PI * 2 / 5);
        const ang = arm + (i / count) * 2.4 + (Math.random() - 0.5) * 0.35;
        const mag = 90 + Math.random() * 340;
        const c = i % 3 === 0 ? gold : rgb;
        this._spawnOne(
          x, y,
          Math.cos(ang) * mag,
          Math.sin(ang) * mag,
          c,
          14 + Math.random() * 20,
          0.52 + Math.random() * 0.45,
          0.94,
          20
        );
      }
    },

    gachaMeteor(rarity) {
      if (!this.isActive()) return;
      const col = rarity === 'UR' ? '#fde047' : rarity === 'SSR' ? '#c084fc' : '#38bdf8';
      const cx = this.width * 0.5, cy = this.height * 0.48;
      this.ultNova(cx, cy, col);
      this.burst(cx, cy, '#ffffff', 60, 380, 18);
    },

    update(dt) {
      if (!this.isActive()) {
        if (this.canvas && this.canvas.style.display !== 'none') this.canvas.style.display = 'none';
        return;
      }
      if (this.canvas && this.canvas.style.display !== 'block') this.canvas.style.display = 'block';

      let anyActive = false;
      for (let i = 0; i < MAX_PARTICLES; i++) {
        const l = this.life[i];
        if (l <= 0) {
          if (this.alphaAttr[i] !== 0) this.alphaAttr[i] = 0;
          continue;
        }
        anyActive = true;
        const nl = l - dt;
        this.life[i] = nl;
        if (nl <= 0) {
          this.alphaAttr[i] = 0;
          continue;
        }
        const d = Math.pow(this.drag[i], dt * 60);
        this.vel[i * 2] *= d;
        this.vel[i * 2 + 1] = this.vel[i * 2 + 1] * d + this.grav[i] * dt;
        this.pos[i * 3] += this.vel[i * 2] * dt;
        this.pos[i * 3 + 1] += this.vel[i * 2 + 1] * dt;
        this.alphaAttr[i] = Math.min(1, nl / this.maxLife[i]);
      }

      for (let i = 0; i < this.rings.length; i++) {
        const r = this.rings[i];
        if (r.life <= 0) continue;
        anyActive = true;
        r.life -= dt;
        if (r.life <= 0) {
          r.mesh.visible = false;
          continue;
        }
        const p = 1 - r.life / r.maxLife;
        const ease = 1 - Math.pow(1 - p, 3);
        const rad = r.startR + (r.endR - r.startR) * ease;
        r.mesh.scale.set(rad, rad, 1);
        r.mesh.material.opacity = (1 - p) * 0.85;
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
