// ==UserScript==
// @name         Shfayim EV charge
// @description  Opens the right station and cable on evcapp.20fl.co.il and fills in your details. Unofficial.
// @version      1.0.2
// @match        https://evcapp.20fl.co.il/*
// @run-at       document-start
// @inject-into  content
// @noframes
// @grant        GM.getValue
// @grant        GM.setValue
// ==/UserScript==

(() => {
  'use strict';

  // ---- Customize here ------------------------------------------------------
  const REPO = 'denisvitchevsky/shfayim-ev-charge'; // where the station list and issues live
  const STATIONS_URL = `https://raw.githubusercontent.com/${REPO}/main/stations.json`;
  const LOT = '32'; // parking lot number, the first part of every cable code
  // --------------------------------------------------------------------------

  if (window.top !== window) return; // never run inside a frame, including the payment one

  const JOB_KEY = 'evc.job';
  const JOB_MINUTES = 30;
  const CABLES = { 1: 'A', 2: 'B' };
  const CODE = new RegExp(`^${LOT}-\\d{1,6}-[12]-[A-Za-z0-9+/]{8}$`);

  // ---- Storage -------------------------------------------------------------
  // GM storage, because Safari clears a site's own storage after 7 idle days.
  const load = async (key, fallback) => {
    try { return (await GM.getValue(key, fallback)) ?? fallback; } catch { return fallback; }
  };
  const save = async (key, value) => {
    try { await GM.setValue(key, value); } catch (e) { console.warn('[evc] could not save', key, e); }
  };

  // The job is the station and cable you asked for. It lives in this tab only.
  const readJob = () => {
    try {
      const j = JSON.parse(sessionStorage.getItem(JOB_KEY));
      return j && Date.now() - j.at < JOB_MINUTES * 60e3 ? j : null;
    } catch { return null; }
  };
  let job = readJob();
  const setJob = (next) => {
    job = next;
    if (next) sessionStorage.setItem(JOB_KEY, JSON.stringify(next));
    else sessionStorage.removeItem(JOB_KEY);
  };
  const newJob = (station, cable, mode = 'auto') => ({ station, cable, asked: { station, cable }, mode, step: 'scan', at: Date.now() });

  // ---- Reading the request from the address (#evc=5121-A) -------------------
  function parseRequest(text) {
    const m = /^(.*?)[\s-]*([AB])\s*$/i.exec(text);
    if (!m) return null;
    const station = m[1].replace(/\.0+$/, '').replace(/\D/g, '');
    return station.length === 4 ? { station, cable: m[2].toUpperCase() } : null;
  }

  let screen = null; // 'settings' or 'ask' when one of the script's own panels is open
  const hash = /^#evc(?:=(.*))?$/.exec(location.hash);
  if (hash) {
    let text = hash[1] || '';
    try { text = decodeURIComponent(text); } catch { /* keep as is */ }
    const request = parseRequest(text);
    setJob(request ? newJob(request.station, request.cable) : null);
    if (!request) screen = text === 'settings' ? 'settings' : 'ask';
    history.replaceState(null, '', '/');
  }
  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#evc')) location.reload();
  });

  // ---- Stations --------------------------------------------------------------
  function cleanStations(raw) {
    const out = {};
    for (const [station, cables] of Object.entries(raw || {})) {
      if (!/^\d{4}$/.test(station)) continue;
      for (const [n, cable] of Object.entries(CABLES)) {
        const code = cables?.[cable];
        if (typeof code === 'string' && CODE.test(code) && code.split('-')[2] === n) {
          (out[station] ??= {})[cable] = code;
        }
      }
    }
    return out;
  }

  let shared = {};
  let learned = {};

  async function refreshStations() {
    const res = await fetch(STATIONS_URL, { cache: 'no-cache', credentials: 'omit' });
    if (!res.ok) throw new Error(`station list: ${res.status}`);
    const fresh = cleanStations(await res.json());
    if (!Object.keys(fresh).length) throw new Error('station list is empty');
    shared = fresh;
    await save('stations', fresh);
    // Drop learned cables that are in the shared list, under this number or another.
    let changed = false;
    for (const [station, cables] of Object.entries(learned)) {
      for (const cable of Object.keys(cables)) {
        const owner = ownerOf(cables[cable], shared);
        if (shared[station]?.[cable] === cables[cable] || (owner && owner !== station)) { delete cables[cable]; changed = true; }
      }
      if (!Object.keys(cables).length) delete learned[station];
    }
    if (changed) await save('learned', learned);
  }

  const lookup = (station, cable) => learned[station]?.[cable] || shared[station]?.[cable] || null;
  const chargerId = (code) => code.split('-')[1];
  const ownerOf = (code, ...lists) => { // the station number a code's charger is listed under
    for (const list of lists) {
      const found = Object.keys(list).find((s) => Object.values(list[s]).some((c) => chargerId(c) === chargerId(code)));
      if (found) return found;
    }
    return null;
  };

  // ---- Page side ---------------------------------------------------------------
  // Runs in the page itself. The site only accepts a cable through its QR scanner,
  // so this hands the scanner one picture of the cable's QR instead of a camera
  // frame. The site then does its usual check with the station.
  function pageHook() {
    let fake = false;   // true once we have taken the camera's place
    let frame = null;   // draws the QR picture; null after it has been read
    let attempt = 0;
    let decide;
    const decided = new Promise((r) => { decide = r; });
    // Userscripts starts scripts a little after the page, so the site has often asked
    // for the real camera already. Then its scanner has to be started again.
    const late = !!document.querySelector('app-home');
    document.addEventListener('evc-code', async (e) => {
      const use = e.detail && location.pathname === '/'; // not if the site has already moved on
      if (use) { fake = true; frame = (n) => drawQr(e.detail, n % 8); }
      decide();
      if (use && late) await restartScanner();
      document.dispatchEvent(new CustomEvent('evc-ready'));
    }, { once: true });

    // Goes to a static page of the site and back, without reloading. This works whether the
    // camera is on, was declined, or its permission prompt is still open.
    async function restartScanner() {
      const go = (path) => {
        history.replaceState(null, '', path);
        window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
      };
      const until = async (test) => {
        for (let i = 0; i < 60 && !test(); i++) await new Promise((r) => setTimeout(r, 50));
      };
      go('/chargingCancelled');
      await until(() => !document.querySelector('app-home'));
      document.querySelector('.swal2-container .swal2-confirm')?.click(); // the "camera declined" message
      go('/');
      await until(() => document.querySelector('zxing-scanner'));
    }

    // Patch the prototype: WebKit may discard the navigator.mediaDevices object,
    // and anything set on it, between two uses.
    const md = window.MediaDevices?.prototype;
    if (md) {
      const realGet = md.getUserMedia;
      const realList = md.enumerateDevices;
      const track = {
        kind: 'video', label: 'back', stop() {}, getSettings: () => ({}), getConstraints: () => ({}),
        getCapabilities: () => ({}), applyConstraints: async () => {},
      };
      const stream = { getTracks: () => [track], getVideoTracks: () => [track], getAudioTracks: () => [] };
      md.getUserMedia = async function (c) {
        await decided;
        if (frame) return stream;
        // A camera prompt answered after the scan is done must not leave the camera on.
        if (location.pathname !== '/') throw new DOMException('Not needed any more', 'NotAllowedError');
        return realGet.call(this, c);
      };
      md.enumerateDevices = async function () {
        await decided;
        return frame ? [{ kind: 'videoinput', deviceId: 'evc', groupId: 'evc', label: 'back' }] : realList.call(this);
      };
    }

    const ours = (el) => fake && el instanceof HTMLVideoElement && !el.srcObject;
    const realPlay = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      return ours(this) ? Promise.resolve() : realPlay.apply(this, arguments);
    };
    for (const side of ['videoWidth', 'videoHeight']) {
      const real = Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype, side);
      Object.defineProperty(HTMLVideoElement.prototype, side, {
        ...real, get() { return ours(this) ? 480 : real.get.call(this); },
      });
    }
    const realDraw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (src, ...rest) {
      if (!ours(src)) return realDraw.call(this, src, ...rest);
      const { width, height } = this.canvas;
      this.fillStyle = '#fff';
      this.fillRect(0, 0, width, height); // blank once read, so the code is never sent twice
      if (!frame) return;
      // Whole pixels and no scaling, because blur makes some codes unreadable.
      // Each try uses the next of the 8 standard QR patterns, since the scanner can't read every one.
      const qr = frame(attempt++);
      realDraw.call(this, qr, Math.round((width - qr.width) / 2), Math.round((height - qr.height) / 2));
    };

    // Watch the site's own station check, to learn new cables and report rejections.
    const realOpen = XMLHttpRequest.prototype.open;
    const realSend = XMLHttpRequest.prototype.send;
    const urls = new WeakMap();
    XMLHttpRequest.prototype.open = function (method, url) {
      urls.set(this, String(url));
      return realOpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function (body) {
      if (/\/AppChargerInfo$/.test(urls.get(this) || '')) {
        frame = null;
        let code = '';
        try { code = JSON.parse(body).chargePoint; } catch { /* not ours to judge */ }
        this.addEventListener('loadend', () => {
          let status = null;
          try {
            const r = this.responseType === 'json' ? this.response : JSON.parse(this.responseText);
            status = r.status;
          } catch { /* reported as null */ }
          document.dispatchEvent(new CustomEvent('evc-result', { detail: JSON.stringify({ code, status }) }));
        });
      }
      return realSend.apply(this, arguments);
    };

    // A minimal QR encoder: version 2, error correction L, up to 32 characters.
    function drawQr(text, mask) {
      const bytes = [...text].map((c) => c.charCodeAt(0));
      if (bytes.length > 32) throw new Error('code too long');
      const bits = [];
      const push = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1); };
      push(4, 4); push(bytes.length, 8); bytes.forEach((b) => push(b, 8)); push(0, 4);
      while (bits.length % 8) bits.push(0);
      const data = [];
      for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
      for (let pad = 0xec; data.length < 34; pad ^= 0xec ^ 0x11) data.push(pad);

      const exp = []; const log = [];
      for (let i = 0, x = 1; i < 255; i++) { exp[i] = x; log[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
      const mul = (a, b) => (a && b ? exp[(log[a] + log[b]) % 255] : 0);
      let gen = [1];
      for (let i = 0; i < 10; i++) {
        const next = [...gen, 0];
        gen.forEach((g, j) => { next[j + 1] ^= mul(g, exp[i]); });
        gen = next;
      }
      const rem = [...data, ...Array(10).fill(0)];
      for (let i = 0; i < 34; i++) {
        const f = rem[i];
        if (f) gen.forEach((g, j) => { rem[i + j] ^= mul(g, f); });
      }
      const stream = [];
      [...data, ...rem.slice(34)].forEach((b) => { for (let i = 7; i >= 0; i--) stream.push((b >> i) & 1); });

      const N = 25;
      const m = Array.from({ length: N }, () => Array(N).fill(null));
      const finder = (r, c) => {
        for (let y = -1; y < 8; y++) for (let x = -1; x < 8; x++) {
          if (r + y < 0 || c + x < 0 || r + y >= N || c + x >= N) continue;
          const d = Math.max(Math.abs(y - 3), Math.abs(x - 3));
          m[r + y][c + x] = d === 3 || d < 2 ? 1 : 0;
        }
      };
      finder(0, 0); finder(0, N - 7); finder(N - 7, 0);
      for (let y = -2; y < 3; y++) for (let x = -2; x < 3; x++) {
        m[18 + y][18 + x] = Math.max(Math.abs(y), Math.abs(x)) === 1 ? 0 : 1;
      }
      for (let i = 8; i < N - 8; i++) m[6][i] = m[i][6] = 1 - (i % 2);
      m[N - 8][8] = 1;
      const format = ['111011111000100', '111001011110011', '111110110101010', '111100010011101',
        '110011000101111', '110001100011000', '110110001000001', '110100101110110'][mask];
      const flip = [
        (r, c) => (r + c) % 2, (r) => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3,
        (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2, (r, c) => ((r * c) % 2) + ((r * c) % 3),
        (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2,
      ][mask];
      for (let i = 0; i < 15; i++) {
        const b = +format[i];
        const [r1, c1] = i < 6 ? [8, i] : i < 8 ? [8, i + 1] : i < 9 ? [7, 8] : [14 - i, 8];
        const [r2, c2] = i < 7 ? [N - 1 - i, 8] : [8, N - 15 + i];
        m[r1][c1] = b; m[r2][c2] = b;
      }
      let k = 0;
      for (let col = N - 1, up = true; col > 0; col -= 2, up = !up) {
        if (col === 6) col--;
        for (let i = 0; i < N; i++) {
          const r = up ? N - 1 - i : i;
          for (const c of [col, col - 1]) {
            if (m[r][c] === null) m[r][c] = (stream[k++] || 0) ^ (flip(r, c) === 0 ? 1 : 0);
          }
        }
      }

      const S = 14; const canvas = document.createElement('canvas');
      canvas.width = canvas.height = (N + 8) * S;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#000';
      m.forEach((row, r) => row.forEach((v, c) => { if (v) ctx.fillRect((c + 4) * S, (r + 4) * S, S, S); }));
      return canvas;
    }
  }

  let hookAdded = false;
  function injectPageHook() {
    hookAdded = true;
    const add = () => {
      const s = document.createElement('script');
      s.textContent = `(${pageHook})()`;
      document.documentElement.append(s);
      s.remove();
    };
    if (document.documentElement) { add(); return Promise.resolve(); }
    return new Promise((done) => {
      new MutationObserver((_, o) => {
        if (document.documentElement) { o.disconnect(); add(); done(); }
      }).observe(document, { childList: true });
    });
  }

  // ---- Bar and panels ------------------------------------------------------------
  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: -apple-system, system-ui, sans-serif; }
    .bar { position: fixed; inset: 0 0 auto 0; z-index: 2147483647; direction: ltr;
      padding: calc(8px + env(safe-area-inset-top)) 14px 8px; background: #0b1f4b; color: #fff; }
    .bar.bad { background: #8a1c1c; } .bar.good { background: #14532d; }
    .top { display: flex; align-items: center; gap: 12px; }
    .id { font-size: 26px; font-weight: 700; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .msg { font-size: 15px; line-height: 1.3; }
    .acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
    .acts:empty { display: none; }
    button, a.btn { font-size: 15px; font-weight: 600; padding: 10px 14px; min-height: 44px; border: 0;
      border-radius: 10px; background: #fff; color: #0b1f4b; text-decoration: none; cursor: pointer; }
    .panel { position: fixed; inset: 0; z-index: 2147483647; direction: ltr; overflow: auto; background: #fff;
      color: #111; padding: calc(24px + env(safe-area-inset-top)) 20px 40px; }
    .panel h1 { font-size: 22px; margin: 0 0 16px; } .panel h2 { font-size: 16px; margin: 28px 0 8px; }
    .panel p { font-size: 15px; line-height: 1.4; margin: 0 0 12px; }
    .panel label { display: block; font-size: 15px; margin: 0 0 14px; }
    .panel input:not([type=checkbox]) { display: block; width: 100%; font-size: 18px; padding: 10px;
      margin-top: 4px; border: 1px solid #888; border-radius: 8px; background: #fff; color: #111; }
    .panel input[type=checkbox] { width: 20px; height: 20px; vertical-align: middle; margin: 0 8px 0 0; }
    .panel button, .panel a.btn { display: inline-block; background: #0b1f4b; color: #fff; margin: 0 8px 8px 0; }
    .err { color: #8a1c1c; }
  `;
  let root = null;
  let shownKey = null;

  function mount() {
    if (root?.host.isConnected) return root;
    const host = document.createElement('div');
    host.id = 'evc-host';
    root = host.attachShadow({ mode: 'open' });
    document.documentElement.append(host);
    shownKey = null;
    return root;
  }
  const el = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids);
    return n;
  };
  const button = (label, onclick) => el('button', { type: 'button', textContent: label, onclick });
  const link = (label, href) => el('a', { className: 'btn', textContent: label, href, target: '_blank', rel: 'noopener' });
  const render = (...nodes) => { mount().replaceChildren(el('style', { textContent: CSS }), ...nodes); };

  function bar(message, tone = '', actions = []) {
    const key = JSON.stringify([message, tone, actions.map((a) => a.textContent), job?.station, job?.cable]);
    if (key === shownKey && root?.host.isConnected) return;
    const id = job ? [el('div', { className: 'id', textContent: `${job.station} · ${job.cable}` })] : [];
    const node = el('div', { className: `bar ${tone}`, role: 'status' },
      el('div', { className: 'top' }, ...id, el('div', { className: 'msg', textContent: message })),
      el('div', { className: 'acts' }, ...actions));
    render(node);
    shownKey = key;
    if (document.body) { // make room, so the bar never covers the site
      document.body.style.boxSizing = 'border-box';
      document.body.style.paddingTop = `${node.offsetHeight}px`;
    }
  }

  const restart = (mode) => { setJob(newJob(job.station, job.cable, mode)); location.replace('/'); };
  const otherStation = 'The site is on a different station. Don’t pay yet.';
  const retryButtons = () => [
    button('Try again', () => restart('auto')),
    button('Scan with camera', () => restart('camera')),
  ];

  function issueUrl(station) {
    const cables = learned[station];
    const body = `Scanned at the station.\n\n\`\`\`json\n${JSON.stringify({ [station]: cables }, null, 2)}\n\`\`\`\n`;
    return `https://github.com/${REPO}/issues/new?title=${encodeURIComponent(`Station ${station}`)}&body=${encodeURIComponent(body)}`;
  }

  function askPanel(error) {
    const station = el('input', { inputMode: 'numeric', maxLength: 4, autocomplete: 'off' });
    const go = (cable) => {
      const r = parseRequest(`${station.value}-${cable}`);
      if (!r) return askPanel('The station number has 4 digits.');
      setJob(newJob(r.station, r.cable));
      location.replace('/');
    };
    render(el('div', { className: 'panel' },
      el('h1', { textContent: 'Which station?' }),
      el('p', { className: error ? 'err' : '', textContent: error || 'I didn’t catch the station and cable. Type the number, then pick the cable.' }),
      el('label', {}, 'Station number', station),
      button('Cable A', () => go('A')), button('Cable B', () => go('B')),
      button('Close', closePanel)));
  }

  async function settingsPanel() {
    const profile = await load('profile', {});
    const plate = el('input', { inputMode: 'numeric', maxLength: 8, value: profile.plate || '' });
    const phone = el('input', { inputMode: 'numeric', maxLength: 10, value: profile.phone || '' });
    const auto = el('input', { type: 'checkbox', checked: await load('autoStart', false) });
    const note = el('p');
    const rows = Object.keys(learned).map((s) => el('p', {}, `${s} (${Object.keys(learned[s]).join(', ')}) `,
      link('Share', issueUrl(s)),
      button('Forget', async () => { delete learned[s]; await save('learned', learned); settingsPanel(); })));
    render(el('div', { className: 'panel' },
      el('h1', { textContent: 'EV charge settings' }),
      el('p', { textContent: 'Saved on this phone only.' }),
      el('label', {}, 'Car number', plate),
      el('label', {}, 'Phone number', phone),
      el('label', {}, auto, 'Press Start for me once the card is approved'),
      button('Save', async () => {
        autoStart = auto.checked; // saved whatever the numbers are, so it can always be turned off
        await save('autoStart', autoStart);
        const next = { plate: tidy(plate.value), phone: tidy(phone.value) };
        const ok = validProfile(next) || (!next.plate && !next.phone);
        if (ok) await save('profile', next);
        note.className = ok ? '' : 'err';
        note.textContent = ok ? 'Saved.' : 'The Start choice is saved, but the numbers aren’t. Use 7 or 8 digits for the car and 10 for the phone.';
      }),
      button('Close', closePanel), note,
      el('h2', { textContent: 'Stations this phone learned' }),
      ...(rows.length ? rows : [el('p', { textContent: 'None yet, or all of them are in the shared list.' })])));
  }

  function closePanel() { screen = null; root?.host.remove(); }

  // ---- Following the site through its steps ------------------------------------------
  const tidy = (text) => text.replace(/[\s-]/g, '');
  const validProfile = (p) => /^\d{7,8}$/.test(p?.plate || '') && /[1-9]/.test(p.plate) && /^05[0-58]\d{7}$/.test(p.phone || '');
  const fields = () => ({
    plate: document.querySelector('app-user-details #carNumber'),
    phone: document.querySelector('app-user-details #phoneNumber'),
    next: document.querySelector('app-user-details .button button'),
  });
  const type = (input, value) => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };

  // Remember the details you submit yourself.
  document.addEventListener('click', (e) => {
    if (location.pathname !== '/userDetails') return;
    const f = fields();
    if (!f.next || !f.next.contains(e.target)) return;
    const p = { plate: tidy(f.plate.value), phone: tidy(f.phone.value) };
    if (validProfile(p)) save('profile', p);
  }, true);

  // The station's answer to a cable code, whether from the script or your camera.
  // Every answer counts, because you can scan again. Each one starts from what you asked for
  // and forgets the answer before it, except that Start was pressed.
  document.addEventListener('evc-result', async (e) => {
    if (!job) return;
    const { code, status } = JSON.parse(e.detail);
    await savedLists;
    if (status === 1 && CODE.test(code) && !ownerOf(code, shared, learned)) await latestList; // before calling it new
    if (!job) return;
    const fresh = { ...newJob(job.asked.station, job.asked.cable, job.mode), started: job.started };
    if (status !== 1 || !CODE.test(code)) { setJob({ ...fresh, step: 'rejected' }); return; }

    const next = { ...fresh, step: 'accepted', code, cable: CABLES[code.split('-')[2]] };
    const known = { ...shared, ...learned };
    const owner = ownerOf(code, shared, learned);
    if (owner) next.station = owner; // the QR is the truth if it disagrees with what was said
    const mismatch = !owner && known[next.station]; // a new QR, but that number is another charger
    if (mismatch) next.mismatch = true;
    if (!mismatch && lookup(next.station, next.cable) !== code) {
      (learned[next.station] ??= {})[next.cable] = code;
      next.learned = true;
    }
    setJob(next);
    if (next.learned) await save('learned', learned);
  });

  // Is the site on the cable that was checked? It keeps its own record of the last scan.
  function siteMatches() {
    let model = {};
    try { model = JSON.parse(sessionStorage.getItem('startChargingModel')) || {}; } catch { /* no match */ }
    const [, charger, connector] = (job.code || '').split('-');
    return !!job.code && model.chargerID === +charger && model.connector === +connector;
  }

  let autoStart = false;
  let busy = false;
  const startedAt = Date.now();

  async function tick() {
    if (screen || !job || !document.body) return;
    const path = location.pathname;

    if (path === '/') {
      if (!hookAdded) { // back here after a reload elsewhere: watch the next camera scan
        await injectPageHook();
        document.dispatchEvent(new CustomEvent('evc-code', { detail: '' }));
      }
      if (job.step === 'rejected') {
        return bar('The site didn’t accept this cable. Is it plugged into the car?', 'bad', retryButtons());
      }
      if (job.step !== 'scan') return bar('Back at the first step. Scan a cable, or try the same one again.', '', retryButtons());
      if (job.mode === 'camera') return bar('Scan the QR under your cable letter.');
      if (Date.now() - startedAt > 15e3) return bar('This is taking longer than it should.', 'bad', retryButtons());
      return bar('Checking the station…');
    }

    if (path === '/userDetails') {
      const f = fields();
      if (!f.plate || !f.phone || !f.next) return;
      if (!siteMatches()) return bar(otherStation, 'bad', retryButtons());
      const profile = await load('profile', null);
      if (!validProfile(profile)) return bar('Type your details once. They’ll be filled in next time.');
      if (job.submitted) return bar('Check your details, then continue.');
      if (f.plate.value !== profile.plate) type(f.plate, profile.plate);
      if (f.phone.value !== profile.phone) type(f.phone, profile.phone);
      if (f.next.disabled) return;
      setJob({ ...job, submitted: true });
      f.next.click();
      return;
    }

    if (path === '/creditCardDetails') {
      if (job.mismatch) return bar(`This QR isn’t on station ${job.station}. Check before you pay.`, 'bad', retryButtons());
      if (!siteMatches()) return bar(otherStation, 'bad', retryButtons());
      if (job.learned) {
        return bar(`Saved as a new station. Is ${job.station} the number on it?`, '', [button('Wrong number', async () => {
          delete learned[job.station]?.[job.cable];
          await save('learned', learned);
          setJob(null); screen = 'ask'; askPanel();
        })]);
      }
      return bar(autoStart && !job.started ? 'Right station? Charging starts once the card is approved.' : 'Right station? Then pay by card.');
    }

    if (path === '/startCharging') {
      const start = document.querySelector('app-start-charging .button:not(.cancel-btn-wrapper) button.action-btn');
      if (!start) return;
      if (job.mismatch || !siteMatches()) return bar('The site shows a different station. Check it before you press Start.', 'bad');
      if (job.started) return bar('Start was already pressed once in this tab. If this is a new charge, or nothing happened, press it yourself.');
      if (!autoStart) return bar('Card approved. Press the Start button below.');
      setJob({ ...job, started: true }); // saved first, so Start is never pressed twice
      start.click();
      return bar('Starting…');
    }

    if (path === '/paymentFailed') return bar('The card wasn’t approved. Nothing was retried.', 'bad');
    if (path === '/chargingCancelled') { setJob(null); root?.host.remove(); document.body.style.paddingTop = ''; return; }

    if (path === '/success') {
      const actions = [];
      if (job.learned && learned[job.station]) actions.push(link('Share this station', issueUrl(job.station)));
      if (!autoStart) {
        actions.push(button('Press Start for me next time', async () => { autoStart = true; await save('autoStart', true); }));
      }
      return bar('All done. Charging should start in a moment.', 'good', actions);
    }
  }

  if (job && !job.asked) setJob(null); // left over from an older version
  const scanning = job?.step === 'scan' && location.pathname === '/';
  const hooked = scanning && injectPageHook(); // must be in place before the site asks for the camera
  const savedLists = (async () => {
    learned = cleanStations(await load('learned', {}));
    shared = cleanStations(await load('stations', {}));
  })();
  const fresh = savedLists.then(refreshStations).catch((e) => console.warn('[evc]', e));
  const latestList = Promise.race([fresh, new Promise((r) => setTimeout(r, 5000))]);

  (async () => {
    await savedLists;
    autoStart = await load('autoStart', false);

    if (scanning) {
      let code = null;
      if (job.mode === 'auto') {
        const { station, cable } = job.asked;
        code = lookup(station, cable);
        if (!code) { await latestList; code = lookup(station, cable); }
        if (!code) setJob({ ...job, mode: 'camera' });
      }
      await hooked;
      if (code && document.body) bar('Checking the station…');
      const ready = new Promise((r) => document.addEventListener('evc-ready', r, { once: true }));
      document.dispatchEvent(new CustomEvent('evc-code', { detail: code || '' }));
      await Promise.race([ready, new Promise((r) => setTimeout(r, 8000))]);
    }

    while (screen && !document.body) await new Promise((r) => setTimeout(r, 50));
    if (screen === 'settings') { await fresh; settingsPanel(); }
    if (screen === 'ask') askPanel();
    setInterval(async () => {
      if (busy) return;
      busy = true;
      try { await tick(); } catch (e) { console.warn('[evc]', e); } finally { busy = false; }
    }, 200);
  })();
})();
