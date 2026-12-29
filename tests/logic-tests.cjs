'use strict';
// Offline test harness for Blue Horizon Isles.
// Executes the unmodified www/js/core-game.js in Node VM with mocked DOM/Canvas/Audio.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert').strict;

const repoRoot = path.resolve(__dirname, '..');
const jsPath = path.join(repoRoot, 'www/js/core-game.js');
const coreSrc = fs.readFileSync(jsPath, 'utf8');
const htmlSrc = fs.readFileSync(path.join(repoRoot, 'www/index.html'), 'utf8');
const SAVE_KEY = 'blue_horizon_isles_save_v3';
const NAV_ORDER = ['base', 'deepsea', 'battle', 'heroes', 'gear', 'coop', 'welfare'];
const PRESET_IDS = new Set([...htmlSrc.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
for (const m of coreSrc.matchAll(/\bid="([^"]+)"/g)) PRESET_IDS.add(m[1]);

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCtx(canvas) {
  const target = {
    canvas,
    measureText: (s) => ({ width: String(s == null ? '' : s).length * 8 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createConicGradient: () => ({ addColorStop() {} }),
    createPattern: () => ({}),
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    getTransform: () => ({}),
    isPointInPath: () => false,
  };
  return new Proxy(target, {
    get(t, p) {
      if (typeof p === 'symbol') return t[p];
      if (p in t) return t[p];
      return function () {};
    },
    set(t, p, v) { t[p] = v; return true; },
  });
}

class MockAudioParam {
  constructor(v = 1) { this.value = v; }
  setValueAtTime(v) { this.value = v; }
  linearRampToValueAtTime(v) { this.value = v; }
  exponentialRampToValueAtTime(v) { this.value = v; }
  setTargetAtTime(v) { this.value = v; }
  cancelScheduledValues() {}
}
class MockAudioNode {
  constructor() {
    this.frequency = new MockAudioParam(440); this.detune = new MockAudioParam(0);
    this.gain = new MockAudioParam(1); this.Q = new MockAudioParam(1);
    this.pan = new MockAudioParam(0); this.playbackRate = new MockAudioParam(1); this.threshold = new MockAudioParam(-24);
    this.knee = new MockAudioParam(30); this.ratio = new MockAudioParam(12);
    this.attack = new MockAudioParam(0.003); this.release = new MockAudioParam(0.25);
    this.type = 'sine'; this.buffer = null; this.loop = false;
  }
  connect() { return this; } disconnect() {} start() {} stop() {}
}
class MockAudioContext {
  constructor(nowRef) { this._now = nowRef; this.state = 'running'; this.destination = new MockAudioNode(); this.sampleRate = 44100; }
  get currentTime() { return this._now.value / 1000; }
  resume() { this.state = 'running'; return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
  close() { this.state = 'closed'; return Promise.resolve(); }
  createGain() { return new MockAudioNode(); }
  createOscillator() { return new MockAudioNode(); }
  createBiquadFilter() { return new MockAudioNode(); }
  createBufferSource() { return new MockAudioNode(); }
  createStereoPanner() { return new MockAudioNode(); }
  createDynamicsCompressor() { return new MockAudioNode(); }
  createConvolver() { return new MockAudioNode(); }
  createDelay() { return new MockAudioNode(); }
  createBuffer(ch, len) { const a = new Float32Array(len); return { getChannelData: () => a, length: len }; }
}

function createGame(options = {}) {
  const seed = options.seed ?? 20261229;
  let randomFn = mulberry32(seed);
  const nowRef = { value: options.now ?? new Date('2026-12-29T10:00:00+08:00').getTime() };
  const storageMap = options.storageMap || new Map();
  const sessionMap = new Map();
  const timers = new Map();
  const rafCbs = new Map();
  const windowListeners = {};
  const docListeners = {};
  const toasts = [];
  const consoleErrors = [];
  const runtimeErrors = [];
  let nextTimerId = 1, nextRafId = 1;
  const elements = new Map();
  const doc = {};

  class El {
    constructor(tag = 'div') {
      this.tagName = String(tag).toUpperCase(); this.ownerDocument = doc;
      this.id = ''; this.dataset = {}; this.style = {}; this._classSet = new Set();
      this._innerHTML = ''; this.textContent = ''; this.value = ''; this.disabled = false;
      this.title = ''; this.children = []; this.listeners = {}; this.isContentEditable = false;
      this.complete = true; this.naturalWidth = 512; this.naturalHeight = 512;
      this.width = 800; this.height = 600; this.clientWidth = 800; this.clientHeight = 600;
      this.currentTime = 0; this.duration = 4; this.paused = true; this.volume = 1; this.muted = false;
      this._ctx = null; this._src = '';
    }
    get parentElement() { return this._parent || doc.body || null; }
    set parentElement(v) { this._parent = v; }
    get parentNode() { return this.parentElement; }
    get offsetWidth() { return this.clientWidth || 800; }
    get offsetHeight() { return this.clientHeight || 600; }
    get className() { return [...this._classSet].join(' '); }
    set className(v) { this._classSet = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
    get classList() {
      const self = this;
      return {
        add: (...cs) => cs.forEach(c => self._classSet.add(c)),
        remove: (...cs) => cs.forEach(c => self._classSet.delete(c)),
        contains: (c) => self._classSet.has(c),
        toggle: (c, force) => { const on = force === undefined ? !self._classSet.has(c) : !!force; if (on) self._classSet.add(c); else self._classSet.delete(c); return on; },
      };
    }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) { this._innerHTML = String(v == null ? '' : v); }
    get src() { return this._src; }
    set src(v) {
      this._src = String(v || '');
      if (this.onload) { try { this.onload(); } catch (e) { runtimeErrors.push('img.onload: ' + e.message); } }
    }
    addEventListener(t, fn) { (this.listeners[t] || (this.listeners[t] = [])).push(fn); }
    removeEventListener(t, fn) { if (this.listeners[t]) this.listeners[t] = this.listeners[t].filter(f => f !== fn); }
    appendChild(c) { this.children.push(c); c.parentElement = this; return c; }
    removeChild(c) { this.children = this.children.filter(x => x !== c); return c; }
    remove() { if (this.id && elements.get(this.id) === this) elements.delete(this.id); }
    setAttribute(k, v) { this[k] = String(v); if (k === 'id') this.id = String(v); }
    getAttribute(k) { return this[k] == null ? null : String(this[k]); }
    removeAttribute(k) { delete this[k]; }
    hasAttribute(k) { return this[k] !== undefined; }
    querySelector(sel) {
      if (sel.startsWith('#')) return getEl(sel.slice(1));
      this._qCache || (this._qCache = new Map());
      if (!this._qCache.has(sel)) { const child = new El('div'); if (sel.startsWith('.')) child.className = sel.slice(1).replace(/\./g, ' '); this._qCache.set(sel, child); child.parentElement = this; }
      return this._qCache.get(sel);
    }
    querySelectorAll(sel) {
      if (sel === '.nav-btn') return navEls;
      if (sel.startsWith('.') && !sel.includes(' ') && !sel.includes('[')) return [this.querySelector(sel)];
      return [];
    }
    cloneNode(deep = false) {
      const c = new El(this.tagName); c.id = this.id; c.className = this.className; c.textContent = this.textContent;
      c._innerHTML = this._innerHTML; c.value = this.value; c.disabled = this.disabled; c.dataset = Object.assign({}, this.dataset);
      if (deep) for (const ch of this.children) c.appendChild(ch.cloneNode(true));
      return c;
    }
    replaceChild(n, o) {
      const idx = this.children.indexOf(o);
      if (idx >= 0) this.children[idx] = n; else this.children.push(n);
      n.parentElement = this;
      if (n.id) elements.set(n.id, n);
      return o;
    }
    closest() { return null; }
    focus() { doc.activeElement = this; } blur() { if (doc.activeElement === this) doc.activeElement = doc.body; }
    click() { fireEl(this, 'click'); }
    getBoundingClientRect() { return { left: 0, top: 0, width: this.clientWidth || 800, height: this.clientHeight || 600, right: 800, bottom: 600 }; }
    setPointerCapture() {} releasePointerCapture() {} scrollIntoView() {}
    getContext(type) { if (type !== '2d') return null; return this._ctx || (this._ctx = makeCtx(this)); }
    play() { this.paused = false; return Promise.resolve(); }
    pause() { this.paused = true; } load() {} canPlayType() { return ''; }
    decode() { return Promise.resolve(); }
  }
  function getEl(id) {
    if (!elements.has(id)) { const el = new El('div'); el.id = id; elements.set(id, el); }
    return elements.get(id);
  }
  for (const id of PRESET_IDS) getEl(id);
  for (const id of ['gameCanvas', 'canvas', 'battleCanvas']) getEl(id);

  const navEls = NAV_ORDER.map(t => { const el = getEl('__nav_' + t); el.dataset.tab = t; el.className = 'nav-btn'; return el; });
  Object.assign(doc, {
    documentElement: new El('html'), body: new El('body'), head: new El('head'),
    activeElement: null, hidden: false, visibilityState: 'visible', fullscreenElement: null,
    createElement: (tag) => new El(tag),
    createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }),
    getElementById: (id) => getEl(id),
    querySelector: (sel) => {
      if (sel.startsWith('#')) return getEl(sel.slice(1));
      if (['main', 'header', 'aside', 'nav', 'section', 'canvas', 'div'].includes(sel)) return getEl('__tag_' + sel);
      return null;
    },
    querySelectorAll: (sel) => (sel === '.nav-btn' || sel === '[data-tab]' ? navEls : []),
    addEventListener: (t, fn) => { (docListeners[t] || (docListeners[t] = [])).push(fn); },
    removeEventListener: (t, fn) => { if (docListeners[t]) docListeners[t] = docListeners[t].filter(f => f !== fn); },
    exitFullscreen: () => Promise.resolve(),
  });
  doc.activeElement = doc.body;

  function makeStorage(map) {
    return {
      getItem: (k) => (map.has(String(k)) ? map.get(String(k)) : null),
      setItem: (k, v) => map.set(String(k), String(v)),
      removeItem: (k) => map.delete(String(k)), clear: () => map.clear(),
    };
  }
  const localStorage = makeStorage(storageMap);
  const sessionStorage = makeStorage(sessionMap);

  function runDueTimers() {
    let guard = 0;
    while (true) {
      let next = null;
      for (const t of timers.values()) {
        if (t.due <= nowRef.value) { if (!next || t.due < next.due) next = t; }
      }
      if (!next) break;
      if (++guard > 20000) throw new Error('Timer runaway in harness');
      if (next.kind === 'timeout') timers.delete(next.id); else next.due += Math.max(1, next.interval);
      next.fn();
    }
  }
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [nowRef.value])); }
    static now() { return nowRef.value; }
  }
  const mathObj = Object.create(Math);
  mathObj.random = () => randomFn();

  const sandbox = {
    console: { log() {}, info() {}, warn() {}, error: (...a) => consoleErrors.push(a.map(x => x && x.stack ? x.stack.split('\n')[0] : String(x)).join(' ')) },
    Math: mathObj, Date: FakeDate, JSON, Object, Array, String, Number, Boolean, RegExp, Error, TypeError, Map, Set, WeakMap, Promise, Symbol, Uint8ClampedArray, Float32Array, Uint32Array, Int32Array, parseInt, parseFloat, isNaN, isFinite, Infinity, NaN,
    encodeURIComponent, decodeURIComponent, escape, unescape,
    atob: (s) => Buffer.from(String(s), 'base64').toString('latin1'),
    btoa: (s) => Buffer.from(String(s), 'latin1').toString('base64'),
    performance: { now: () => nowRef.value }, navigator: { maxTouchPoints: 0, userAgent: 'NodeVM-QA/1.0', language: 'zh-CN', vibrate: () => false },
    screen: { width: 1280, height: 720, orientation: { type: 'landscape-primary', lock: () => Promise.resolve(), unlock() {} } },
    location: { href: 'http://local.qa/', origin: 'http://local.qa', search: '', hash: '', reload() {} },
    localStorage, sessionStorage, document: doc, innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
    AudioContext: function () { return new MockAudioContext(nowRef); }, webkitAudioContext: function () { return new MockAudioContext(nowRef); },
    speechSynthesis: { getVoices: () => [], speak() {}, cancel() {}, pending: false, speaking: false },
    SpeechSynthesisUtterance: function (text) { this.text = text; },
    requestAnimationFrame: (fn) => { const id = nextRafId++; rafCbs.set(id, fn); return id; },
    cancelAnimationFrame: (id) => rafCbs.delete(id),
    setTimeout: (fn, ms, ...args) => { const id = nextTimerId++; timers.set(id, { id, kind: 'timeout', due: nowRef.value + Math.max(0, Number(ms) || 0), fn: () => fn(...args) }); return id; },
    clearTimeout: (id) => timers.delete(id),
    setInterval: (fn, ms, ...args) => { const id = nextTimerId++; timers.set(id, { id, kind: 'interval', due: nowRef.value + Math.max(1, Number(ms) || 1), interval: Math.max(1, Number(ms) || 1), fn: () => fn(...args) }); return id; },
    clearInterval: (id) => timers.delete(id),
    queueMicrotask: (fn) => fn(), setImmediate: (fn, ...args) => fn(...args),
    fetch: () => Promise.resolve({ ok: false, json: async () => ({}) }),
    alert() {}, confirm: () => true, prompt: () => '',
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
    URL: class extends URL { static createObjectURL() { return 'blob:mock'; } static revokeObjectURL() {} },
    Blob: global.Blob,
    Image: class extends El { constructor() { super('img'); } },
    HTMLCanvasElement: El, HTMLElement: El,
  };
  sandbox.window = sandbox; sandbox.self = sandbox; sandbox.top = sandbox; sandbox.parent = sandbox;
  vm.createContext(sandbox);

  const api = {
    sandbox, document: doc, localStorage, storageMap, toasts, consoleErrors, runtimeErrors, nowRef,
    boot() {
      vm.runInContext(coreSrc, sandbox, { filename: 'core-game.js', timeout: 30000 });
      if (typeof sandbox.window.onload !== 'function') throw new Error('window.onload not registered');
      sandbox.window.onload();
      return api;
    },
    get v6() { return sandbox.window.__v6; },
    get state() { return sandbox.window.__v6.state; },
    el: getEl,
    setRandom(fn) { randomFn = fn; },
    setSeed(s) { randomFn = mulberry32(s); },
    advance(ms, runRaf = false) {
      const target = nowRef.value + ms;
      while (nowRef.value < target) {
        nowRef.value = Math.min(target, nowRef.value + (runRaf ? 1000 / 60 : Math.min(target - nowRef.value, 1000)));
        runDueTimers();
        if (runRaf) {
          const list = [...rafCbs.entries()]; rafCbs.clear();
          for (const [, fn] of list) fn(nowRef.value);
        }
      }
    },
    stepFrames(count, dtMs = 1000 / 60, stopWhen = null) {
      let executed = 0;
      for (let i = 0; i < count; i++) {
        nowRef.value += dtMs;
        runDueTimers();
        const list = [...rafCbs.entries()]; rafCbs.clear();
        for (const [, fn] of list) fn(nowRef.value);
        executed++;
        if (stopWhen && i >= 20 && stopWhen(executed)) break;
      }
      return executed;
    },
    clickLast(id) {
      const el = getEl(id);
      const list = el.listeners.click || [];
      if (!list.length) throw new Error('No click listener on #' + id);
      const ev = { target: el, currentTarget: el, preventDefault() {}, stopPropagation() {} };
      list[list.length - 1](ev);
      return el;
    },
    clickAll(id) {
      const el = getEl(id);
      const ev = { target: el, currentTarget: el, preventDefault() {}, stopPropagation() {} };
      (el.listeners.click || []).slice().forEach(fn => fn(ev));
      return el;
    },
    key(keyName) {
      const ev = { key: keyName, target: doc.body, preventDefault() {}, stopPropagation() {} };
      (windowListeners.keydown || []).forEach(fn => fn(ev));
    },
    isModalOpen() { return !getEl('modalRoot').classList.contains('hidden'); },
    modalTitle() { return getEl('modalTitle').textContent; },
    toastTexts() { return getEl('toastRoot').children.map(c => c.textContent || c._innerHTML); },
  };
  sandbox.addEventListener = (t, fn) => { (windowListeners[t] || (windowListeners[t] = [])).push(fn); };
  sandbox.removeEventListener = (t, fn) => { if (windowListeners[t]) windowListeners[t] = windowListeners[t].filter(f => f !== fn); };
  return api;
}

const results = [];
async function test(id, title, fn) {
  const t0 = process.hrtime.bigint();
  try {
    const detail = await fn();
    results.push({ id, title, status: 'pass', ms: Number(process.hrtime.bigint() - t0) / 1e6, detail });
    console.log(`PASS ${id} ${title}`);
  } catch (e) {
    if (process.env.DEBUG_STACK) console.log(e.stack);
    results.push({ id, title, status: 'fail', ms: Number(process.hrtime.bigint() - t0) / 1e6, error: e.message, stack: e.stack ? e.stack.split('\n').slice(0, 5).join(' | ') : null, detail: e.detail || null });
    console.log(`FAIL ${id} ${title}: ${e.message}`);
  }
}

async function main() {
  await test('U01', '默认新档初始化', () => {
    const g = createGame().boot(); const s = g.state;
    assert.equal(s.res.gold, 350); assert.equal(s.res.diamond, 2400); assert.equal(s.res.tickets, 15);
    assert.equal(Object.keys(s.heroes).length, 18);
    assert.deepEqual([...s.lineup], ['buck', 'hawk', 'lina']);
    assert.equal(Object.values(s.buildings).every(v => v === 0), true);
    assert.equal(s.disclaimerAccepted, false);
    return { heroes: Object.keys(s.heroes).length, lineup: s.lineup, power: g.v6.getHeroStats('buck').power };
  });

  await test('U02', '旧版12英雄存档升级迁移完整性', () => {
    const g1 = createGame().boot(); const base = JSON.parse(JSON.stringify(g1.state));
    const allIds = Object.keys(base.heroes);
    const legacyHeroes = {};
    allIds.slice(0, 12).forEach(id => { legacyHeroes[id] = { owned: true, lv: 5, star: 2, frags: 3 }; });
    const legacy = Object.assign({}, base, { heroes: legacyHeroes, disclaimerAccepted: true, prologueSeen: true });
    delete legacy.tutorial; delete legacy.pets; delete legacy.inventory;
    const storageMap = new Map([[SAVE_KEY, JSON.stringify(legacy)]]);
    const g2 = createGame({ storageMap }).boot();
    let renderErr = null;
    try { g2.v6.switchTab('heroes'); } catch (e) { renderErr = e.message; }
    const keysAfter = Object.keys(g2.state.heroes);
    assert.equal(keysAfter.length, 18, `期望迁移后18名英雄齐全，实际${keysAfter.length}名，缺失=${allIds.filter(id => !keysAfter.includes(id)).join(',')}; heroes页渲染异常=${renderErr}`);
    return { keysAfter: keysAfter.length, renderErr };
  });

  await test('U03', '嵌套部分字段缺失存档默认值补全', () => {
    const partial = { disclaimerAccepted: true, prologueSeen: true, level: 4, stage: 3, res: { gold: 500 }, buildings: { collector: 2 }, heroes: { buck: { owned: true } }, lineup: ['buck'], lastSaveTime: Date.now() };
    const storageMap = new Map([[SAVE_KEY, JSON.stringify(partial)]]);
    const g = createGame({ storageMap }).boot(); const s = g.state;
    let tabErr = null;
    try { g.v6.switchTab('gear'); g.v6.renderPanel(); } catch (e) { tabErr = e.message; }
    const diamondAfterLoad = s.res.diamond;
    const st = g.v6.getHeroStats('buck');
    const heroLvFinite = Number.isFinite(st.hp) && Number.isFinite(st.atk) && Number.isFinite(st.power);
    // 进一步验证业务影响：无券单抽时 undefined < 80 为 false，扣款后 diamond 变 NaN，JSON 持久化变 null
    s.res.tickets = 0; g.v6.switchTab('heroes'); g.v6.renderPanel();
    g.clickLast('btnRecruit1');
    const diamondAfterSpend = s.res.diamond;
    const serialized = JSON.parse(JSON.stringify(s)).res.diamond;
    assert.equal(Number.isFinite(diamondAfterLoad) && heroLvFinite, true, `res.diamond=${diamondAfterLoad}，无券单抽后变为 ${diamondAfterSpend}，JSON持久化后为 ${serialized}；buck缺lv时 hp/atk/power=${st.hp}/${st.atk}/${st.power}（NaN），lv=${s.heroes.buck.lv}`);
    return { diamondAfterLoad, diamondAfterSpend, serialized, heroStats: st, star: s.heroes.buck.star, tabErr };
  });

  await test('U04', '损坏/畸形 localStorage 容错', () => {
    const badInputs = ['{broken json', 'null', '{"res":null}', '{"heroes":{"buck":null}}', '{"lineup":["not_exist"]}', '{"pets":{"owned":null,"active":null}}', '[1,2,3]'];
    const failures = [];
    for (const raw of badInputs) {
      const storageMap = new Map([[SAVE_KEY, raw]]);
      try {
        const g = createGame({ storageMap }).boot();
        for (const tab of NAV_ORDER) g.v6.switchTab(tab);
        g.v6.renderPanel(); g.v6.updateHUD();
      } catch (e) { failures.push({ raw, error: e.message }); }
    }
    assert.equal(failures.length, 0, '畸形存档触发未捕获异常: ' + JSON.stringify(failures));
    return { cases: badInputs.length };
  });

  await test('U05', '指挥建筑 Lv.0 与 Lv.1 属性增益连续性', () => {
    const g = createGame().boot();
    const b = g.state.buildings;
    b.command = 0; const s0 = g.v6.getHeroStats('buck');
    b.command = 1; const s1 = g.v6.getHeroStats('buck');
    b.command = 2; const s2 = g.v6.getHeroStats('buck');
    assert.ok(s1.hp > s0.hp || s1.atk > s0.atk, `command从0升1后属性完全未变: Lv0 hp=${s0.hp}/atk=${s0.atk}, Lv1 hp=${s1.hp}/atk=${s1.atk}; Lv2 hp=${s2.hp}/atk=${s2.atk}`);
    return { s0: { hp: s0.hp, atk: s0.atk }, s1: { hp: s1.hp, atk: s1.atk }, s2: { hp: s2.hp, atk: s2.atk } };
  });

  await test('U06', '深潜启动按钮走真实 click 监听器的每日3次限次', () => {
    const g = createGame().boot(); g.v6.switchTab('deepsea');
    const cycles = [];
    for (let i = 1; i <= 4; i++) {
      g.document.getElementById('modalRoot').classList.add('hidden');
      g.clickAll('btnStartSub');
      const usedAtStart = g.state.subDives && g.state.subDives.used;
      g.v6.finishSubRun(true);
      const settled = g.isModalOpen() && g.modalTitle().includes('结算');
      cycles.push({ round: i, usedAtStart, settled, modal: g.modalTitle() });
      g.v6.finishSubRun; // no-op reference
      g.sandbox.closeModal();
    }
    assert.equal(g.state.subDives.used, 3, `按钮连下4次后 used=${g.state.subDives.used}，未被封顶在3: ${JSON.stringify(cycles)}`);
    return { used: g.state.subDives.used, cycles };
  });

  await test('U07', '深潜包装入口直接调用时每日3次限次有效', () => {
    const g = createGame().boot(); g.v6.switchTab('deepsea');
    for (let i = 0; i < 3; i++) { g.v6.startSubRun(); g.v6.finishSubRun(true); g.sandbox.closeModal(); }
    const leftBtnDisabled = g.el('btnStartSub').disabled;
    g.v6.startSubRun();
    assert.equal(g.state.subDives.used, 3, '包装入口第4次仍增加了次数');
    assert.equal(leftBtnDisabled, true, '用完3次后按钮未置灰');
    return { used: g.state.subDives.used, leftBtnDisabled, btnText: g.el('btnStartSub').textContent };
  });

  await test('U08', '百连祈愿保底、券/钻优先级与结果卡数', () => {
    const g = createGame().boot(); const s = g.state;
    s.res.tickets = 100; s.res.diamond = 10000;
    g.setRandom(() => 0.99);
    g.v6.switchTab('heroes'); g.v6.renderPanel();
    g.clickLast('btnRecruit100');
    assert.equal(s.res.tickets, 0, '百连优先扣100券失败'); assert.equal(s.res.diamond, 10000, '有券时不应扣钻');
    const title = g.el('wishResultTitle').innerHTML;
    const cards = (g.el('wishCardsGrid').innerHTML.match(/wish-card-pop/g) || []).length;
    const ur = Number((title.match(/· UR <span[^>]*>(\d+)/) || [])[1]);
    const ssr = Number((title.match(/· SSR <span[^>]*>(\d+)/) || [])[1]);
    const sr = Number((title.match(/· SR <span[^>]*>(\d+)/) || [])[1]);
    assert.equal(cards, 100, `百连结果卡片数=${cards}`);
    assert.equal(ur + ssr, 10, `全低随机下百连应恰好10个SSR/UR保底位，实际 UR=${ur} SSR=${ssr} SR=${sr}`);

    s.res.tickets = 99; s.res.diamond = 6799; g.clickLast('btnRecruit100');
    assert.equal(s.res.tickets, 99); assert.equal(s.res.diamond, 6799, '券钻均不足时不应扣钻');

    s.res.diamond = 6800; g.clickLast('btnRecruit100');
    assert.equal(s.res.tickets, 99, '券不足100时不应扣券'); assert.equal(s.res.diamond, 0, '6800钻百连扣款错误');
    return { tally: { ur, ssr, sr }, cards, costChecks: 'ok' };
  });

  await test('U09', '十连祈愿第10抽保底SSR/UR', () => {
    const g = createGame().boot(); const s = g.state;
    s.res.tickets = 20; g.setRandom(() => 0.99);
    g.v6.switchTab('heroes'); g.v6.renderPanel();
    g.clickLast('btnRecruit10');
    g.clickLast('btnSkipWish');
    const html = g.el('wishCardsGrid').innerHTML;
    const rars = [...html.matchAll(/\brarity-(UR|SSR|SR)\b/g)].map(m => m[1]);
    assert.equal(rars.length, 10, `十连卡片数=${rars.length}`);
    assert.ok(rars.some(r => r === 'SSR' || r === 'UR'), `全0.99随机下十连未触发保底: ${rars.join(',')}`);
    assert.equal(s.res.tickets, 10);
    return { rars, ticketsLeft: s.res.tickets };
  });

  await test('U10', '装备品质强化上限与一键最优优先级', () => {
    const g = createGame().boot(); const s = g.state; const v = g.v6;
    s.res.gold = 1e9; s.res.metal = 1e7;
    const expected = { R: 5, SR: 10, SSR: 15, UR: 20 };
    const caps = {};
    for (const r of Object.keys(expected)) {
      const item = v.v6MakeEquip(10, r, 0, 'blaze', 'weapon');
      item.rarity = r; item.enh = 0; item.uid = 'test_' + r;
      s.inventory.push(item); s.equipped.buck = { weapon: item.uid };
      for (let i = 0; i < 25; i++) v.v6EnhanceItem('buck', 'weapon');
      caps[r] = item.enh;
      assert.equal(item.enh, expected[r], `${r}强化上限应为${expected[r]}，实际${item.enh}`);
    }
    const rHigh = v.v6MakeEquip(10, 'R', 0, 'blaze', 'weapon'); rHigh.rarity = 'R'; rHigh.enh = 10; rHigh.uid = 'r10';
    const srZero = v.v6MakeEquip(10, 'SR', 0, 'blaze', 'weapon'); srZero.rarity = 'SR'; srZero.enh = 0; srZero.uid = 'sr0';
    s.inventory = [rHigh, srZero]; s.equipped.buck = {};
    const changed = v.v6AutoEquipBest('buck');
    assert.equal(changed, 1); assert.equal(s.equipped.buck.weapon, 'sr0', '一键最优未优先SR而选了高强化R');
    return { caps, autoBest: 'SR(+0) > R(+10)' };
  });

  await test('U11', '主线第1关固定种子逻辑帧回放确定性（两遍对比）', () => {
    function runOnce(seed) {
      const g = createGame({ seed }).boot();
      g.v6.switchTab('battle');
      g.v6.startBattle('stage', null, { skipStory: true });
      const alliesAtStart = g.v6.battle.allies.length;
      assert.ok(g.v6.battle.running && alliesAtStart > 0, '主线战斗未能启动');
      const t0 = process.hrtime.bigint();
      const frames = g.stepFrames(12000, 1000 / 60, () => !g.v6.battle.running);
      const logicMs = Number(process.hrtime.bigint() - t0) / 1e6;
      const s = g.state;
      return {
        frames, simSec: +(frames / 60).toFixed(2), alliesAtStart,
        running: g.v6.battle.running, stageAfter: s.stage, level: s.level, exp: s.exp,
        gold: s.res.gold, diamond: s.res.diamond, tickets: s.res.tickets,
        inventoryCount: s.inventory.length, modal: g.modalTitle(),
        logicMsPerFrame: +(logicMs / frames).toFixed(4), consoleErrors: g.consoleErrors.slice(0, 5),
      };
    }
    const a = runOnce(424242), b = runOnce(424242);
    const strip = (o) => { const c = Object.assign({}, o); delete c.logicMsPerFrame; return c; };
    assert.deepEqual(strip(a), strip(b), `同种子两遍逻辑帧结果不一致:\nA=${JSON.stringify(a)}\nB=${JSON.stringify(b)}`);
    assert.equal(a.running, false, `150秒逻辑时间内战斗未结束: ${JSON.stringify(a)}`);
    return { runA: a, runB: b, note: 'logicMsPerFrame 为 Node VM + mock Canvas 测试环境指标，非浏览器 FPS' };
  });

  await test('U12', '空阵容拦截与未拥有英雄上阵过滤', () => {
    const g = createGame().boot();
    g.state.lineup = []; g.v6.startBattle('stage', null, { skipStory: true });
    assert.equal(g.v6.battle.running, false, '空阵容仍能开战');
    // 存档被污染为未拥有英雄时，不应把未拥有英雄投入战斗
    g.state.lineup = ['poseidon']; g.state.heroes.poseidon.owned = false;
    g.v6.startBattle('stage', null, { skipStory: true });
    assert.equal(g.v6.battle.running, false, `未拥有英雄仍被投入战斗（allies=${g.v6.battle.allies.length}），startBattle仅检查了lineup.length`);
    return { unownedLineupStarted: g.v6.battle.running, alliesCreated: g.v6.battle.allies.length };
  });

  await test('U13', '世界BOSS解锁拦截、自然完赛与二阶段技能/秒杀机制', () => {
    const g = createGame().boot(); const v = g.v6;
    g.state.disclaimerAccepted = true; g.sandbox.closeModal();
    g.v6.switchTab('battle');
    g.state.stage = 1;
    v.startBattle('boss', null, { bossId: 'abysslord', skipStory: true });
    assert.equal(v.battle.running, false, '未解锁渊狱仍可进入战斗');

    // 自然战斗至结算或限时
    g.state.stage = 30;
    for (const id of g.state.lineup) { g.state.heroes[id].lv = 50; g.state.heroes[id].star = 2; }
    v.startBattle('boss', null, { bossId: 'leviathan', skipStory: true });
    const naturalFrames = g.stepFrames(6000, 1000 / 60, () => !v.battle.running);
    const natural = { finished: !v.battle.running, frames: naturalFrames, simSec: +(naturalFrames / 60).toFixed(2), modal: g.modalTitle(), best: g.state.boss.best };
    assert.equal(natural.finished, true, `BOSS自然战斗100秒逻辑时间仍未结束: ${JSON.stringify(natural)}`);

    // 白盒血量夹具：低等级队伍下将BOSS置于54%存活血量，排除一发越线直接击杀的干扰
    g.sandbox.closeModal(); g.v6.switchTab('battle');
    for (const id of g.state.lineup) { g.state.heroes[id].lv = 1; g.state.heroes[id].star = 1; }
    v.startBattle('boss', null, { bossId: 'leviathan', skipStory: true });
    g.stepFrames(150, 1000 / 60, () => v.battle.bossIntro <= 0);
    const boss = v.battle.enemies[0];
    assert.ok(boss && v.battle.bossIntro <= 0, 'BOSS出场演出未在2.5秒逻辑时间内结束');
    boss.hp = Math.floor(boss.maxHp * 0.54);
    let maxPhase = v.battle.bossPhase, sawCast = false, sawAnnihilate = false;
    const castNames = new Set();
    const frames = g.stepFrames(6000, 1000 / 60, () => {
      maxPhase = Math.max(maxPhase, v.battle.bossPhase || 1);
      if (v.battle.bossCast) { sawCast = true; castNames.add(v.battle.bossCast.name); if (v.battle.bossCast.skill.kind === 'annihilate') sawAnnihilate = true; }
      return !v.battle.running;
    });
    assert.equal(maxPhase, 2, 'BOSS血量低于55%未进入第二阶段');
    assert.equal(sawCast, true, '二阶段未触发任何BOSS技能读条');
    assert.equal(v.battle.running, false, `BOSS战100秒逻辑时间后仍未结算，phase=${maxPhase}`);
    return { lockedBossBlocked: true, natural, phase2: { maxPhase, sawCast, sawAnnihilate, castNames: [...castNames], frames, modal: g.modalTitle() }, consoleErrors: g.consoleErrors.slice(0, 5) };
  });

  await test('U14', '深潜在氧气或船体耗尽后自动紧急结算', () => {
    const g = createGame().boot(); g.v6.switchTab('deepsea');
    g.v6.startSubRun();
    assert.equal(g.state.subDives.used, 1);
    const frames = g.stepFrames(4200, 1000 / 60, () => g.isModalOpen() && g.modalTitle().includes('弹射'));
    const timerTextAtEnd = g.el('subTimer').textContent;
    assert.ok(g.isModalOpen() && g.modalTitle().includes('弹射'), `自动下潜4200逻辑帧内未结束或弹窗异常，modal=${g.modalTitle()}`);
    return { used: g.state.subDives.used, frames, simSec: +(frames / 60).toFixed(2), timerTextAtEnd, cause: timerTextAtEnd === '0s' ? '氧气耗尽' : '船体受损先耗尽', modal: g.modalTitle() };
  });

  await test('U15', '合法离线舰队码切磋完整闭环', () => {
    const g = createGame().boot(); g.state.disclaimerAccepted = true; g.sandbox.closeModal();
    const fleet = { name: '好友测试队', level: 1, stage: 1, power: 3000, formation: 'speed', beasts: { dolphin: 1, octopus: 0, crab: 0 }, lineup: [{ id: 'buck', lv: 2, star: 1, hp: 1800, atk: 120 }, { id: 'hawk', lv: 2, star: 1, hp: 1500, atk: 130 }] };
    const code = 'BH1:' + Buffer.from(JSON.stringify(fleet), 'utf8').toString('base64');
    g.v6.switchTab('coop'); g.el('inputImportFleet').value = code;
    const gold0 = g.state.res.gold;
    g.clickLast('btnImportPvp');
    assert.equal(g.v6.battle.mode, 'pvp'); assert.equal(g.v6.battle.running, true);
    assert.equal(g.v6.battle.enemies.length, 2);
    const frames = g.stepFrames(12000, 1000 / 60, () => !g.v6.battle.running);
    assert.equal(g.v6.battle.running, false, '合法舰队码PVP 200秒逻辑帧内未结束');
    assert.ok(g.modalTitle().includes('切磋'), `PVP结算弹窗异常: ${g.modalTitle()}`);
    return { finished: true, frames, simSec: +(frames / 60).toFixed(2), modal: g.modalTitle(), goldDelta: g.state.res.gold - gold0 };
  });

  await test('U16', '非法/残缺舰队码输入拒绝与防刷边界', () => {
    const enc = (obj) => 'BH1:' + Buffer.from(JSON.stringify(obj), 'utf8').toString('base64');
    const outcomes = [];
    for (const [label, payload] of [['null成员', { name: 'X', lineup: [null] }], ['缺hp与atk', { name: 'X', lineup: [{ id: 'buck' }] }]]) {
      const g = createGame().boot(); g.state.disclaimerAccepted = true; g.sandbox.closeModal();
      g.v6.switchTab('coop'); g.el('inputImportFleet').value = enc(payload);
      const gold0 = g.state.res.gold;
      let clickErr = null;
      try { g.clickLast('btnImportPvp'); } catch (e) { clickErr = e.message; }
      const frames = g.stepFrames(600, 1000 / 60, () => !g.v6.battle.running);
      outcomes.push({ label, clickErr, runningAfter: g.v6.battle.running, frames, modal: g.modalTitle(), goldDelta: g.state.res.gold - gold0 });
    }
    const bad = outcomes.filter(o => o.clickErr || o.runningAfter || o.goldDelta !== 0 || o.frames < 20);
    assert.equal(bad.length, 0, '非法舰队码未被拦截（出现未捕获异常/异常开局/白嫖切磋金币）: ' + JSON.stringify(outcomes));
    return { outcomes };
  });

  const out = { generatedAt: new Date().toISOString(), total: results.length, pass: results.filter(r => r.status === 'pass').length, fail: results.filter(r => r.status === 'fail').length, results };
  // CI-clean: do not write result JSON into repo working tree
  console.log(`\nSUMMARY total=${out.total} pass=${out.pass} fail=${out.fail}`);
  if (out.fail > 0) process.exitCode = 1;
}
if (require.main === module) main();
module.exports = { createGame };
