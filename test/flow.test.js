// Runs the script on the site's real public files, with every server call simulated.
// Nothing here can reach the charging or payment servers: unknown requests are blocked.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { webkit, chromium, devices } from 'playwright-core';
import QRCode from 'qrcode';

const SITE = 'https://evcapp.20fl.co.il';
const here = import.meta.dirname;
const cacheDir = path.join(here, '.cache');
const script = await fs.readFile(path.join(here, '../shfayim-ev-charge.user.js'), 'utf8');
const stations = JSON.parse(await fs.readFile(path.join(here, '../stations.json'), 'utf8'));
const engine = process.env.BROWSER === 'chromium' ? chromium : webkit;
const SHOTS = process.env.SHOTS;
// Userscripts starts scripts after the page has begun loading, so that is the default here too.
const LATE = Number(process.env.LATE ?? 400);

const gm = `window.GM = {
  getValue: async (k, d) => { const v = localStorage.getItem('gm.' + k); return v === null ? d : JSON.parse(v); },
  setValue: async (k, v) => localStorage.setItem('gm.' + k, JSON.stringify(v)),
};`;

let browser;
before(async () => { await fs.mkdir(cacheDir, { recursive: true }); browser = await engine.launch(engine === chromium ? { args: ['--autoplay-policy=no-user-gesture-required'] } : {}); });
after(() => browser.close());

const inflight = new Map();
function siteFile(pathname) { // the site's own HTML, scripts and images, fetched once
  if (!inflight.has(pathname)) inflight.set(pathname, (async () => {
    const file = path.join(cacheDir, createHash('sha1').update(pathname).digest('hex'));
    try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { /* not cached yet */ }
    const res = await fetch(SITE + pathname);
    const out = { status: res.status, type: res.headers.get('content-type') || '', body: Buffer.from(await res.arrayBuffer()).toString('base64') };
    if (res.ok) await fs.writeFile(file, JSON.stringify(out));
    return out;
  })());
  return inflight.get(pathname);
}

async function open({ hash = '', store = {}, stationStatus = () => 1, pay = '000', listUp = true, cameraCode = null, startStatus = 1, listDelay = 0, late = LATE, camera: cameraIs = 'on' } = {}) {
  const ctx = await browser.newContext({ ...devices['iPhone 15'], defaultBrowserType: undefined });
  const calls = { info: [], start: [], cancel: [], blocked: [] };
  await ctx.route('**/*', async (route) => {
    const req = route.request(); const url = new URL(req.url());
    const json = (o) => route.fulfill({ json: o, headers: { 'access-control-allow-origin': '*' } });
    if (url.origin === SITE && url.pathname.startsWith('/EVCLMConnector/')) {
      const body = req.postDataJSON();
      switch (url.pathname.split('/').pop()) {
        case 'AppChargerInfo': calls.info.push(body.chargePoint);
          return json({ status: stationStatus(calls.info.length), parkingLotNameHe: 'שפיים', parkingLotNameEn: 'Shfayim', parkingLotNameAr: 'x' });
        case 'AppUrlObligo': return json({ status: 1, url: 'https://pay.invalid/form' });
        case 'AppSetTransaction': calls.start.push(body); return json({ status: startStatus });
        case 'AppCancelObligo': calls.cancel.push(body); return json({ status: '000' });
      }
    }
    if (url.origin === 'https://pay.invalid') {
      const q = `errorCode=${pay}&mid=1&cardExp=0130&cardToken=tok&authNumber=9&cgUid=u&cardMask=458000******1234`;
      return route.fulfill({ contentType: 'text/html', body: `<input id=card placeholder="Card number" style="font-size:18px;width:90%"><button id=pay onclick="location='${SITE}/payment/redirect?${q}'">Pay</button>` });
    }
    if (url.origin === 'https://raw.githubusercontent.com') { await pause(listDelay); return listUp ? json(stations) : route.abort(); }
    if (url.origin === SITE && req.method() === 'GET') {
      const page = req.resourceType() === 'document' ? '/' : url.pathname;
      const f = await siteFile(page);
      return route.fulfill({ status: f.status, contentType: f.type, body: Buffer.from(f.body, 'base64') });
    }
    calls.blocked.push(req.url());
    return route.abort();
  });

  const seed = Object.entries(store).map(([k, v]) => `localStorage.getItem('gm.${k}') ?? localStorage.setItem('gm.${k}', ${JSON.stringify(JSON.stringify(v))});`).join('');
  const qr = cameraCode ? await QRCode.toDataURL(cameraCode, { width: 440 }) : null;
  // Stands in for the phone's real camera, pointed at a QR code.
  const camera = `window.__camera = 0;
    MediaDevices.prototype.getUserMedia = async () => { window.__camera++;
      if ('${cameraIs}' === 'prompt') await new Promise(() => {});
      if ('${cameraIs}' === 'allowed later') await new Promise((r) => setTimeout(r, 2500));
      if ('${cameraIs}'.startsWith('declined')) { await new Promise((r) => setTimeout(r, ${cameraIs === 'declined later' ? 2500 : 0})); throw new DOMException('Permission denied', 'NotAllowedError'); }
      const c = document.createElement('canvas'); c.width = c.height = 480; const x = c.getContext('2d');
      const img = window.__qr ??= new Image(); if (!img.src) img.src = ${JSON.stringify(qr || '')};
      setInterval(() => { x.fillStyle = '#fff'; x.fillRect(0, 0, 480, 480); if (img.naturalWidth && performance.now() > ${late + 1000}) x.drawImage(img, 20, 20); }, 50);
      const s = c.captureStream(20); (window.__tracks ??= []).push(...s.getTracks()); return s; };
    MediaDevices.prototype.enumerateDevices = async () => [{ kind: 'videoinput', deviceId: 'c', label: 'back', groupId: '' }];`;
  await ctx.addInitScript(`if (location.origin === '${SITE}') { ${seed} ${camera} window.__native = MediaDevices.prototype.getUserMedia; }`);
  const page = await ctx.newPage();
  if (process.env.BROWSER === 'chromium') { // a separate script world, as in the Safari extension
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Page.enable');
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `setTimeout(() => { ${gm}\n${script} }, ${late});`, worldName: 'userscript' });
  } else {
    await ctx.addInitScript(`if (location.origin === '${SITE}') { ${late ? `setTimeout(() => { ${gm}\n${script} }, ${late});` : `${gm}\n${script}`} }`);
  }
  page.setDefaultTimeout(12000);
  const logs = []; page.on('console', (m) => logs.push(m.text())); page.on('pageerror', (e) => logs.push(`error: ${e.message}`));
  await page.goto(`${SITE}/${hash}`);
  return {
    page, ctx, calls,
    at: (p) => page.waitForURL(`${SITE}${p}`).catch(async (e) => {
      const bar = await page.locator('#evc-host .msg').innerText({ timeout: 500 }).catch(() => 'no bar');
      throw new Error(`expected ${p}, at ${page.url()} with bar "${bar}", codes sent: ${calls.info}\n${logs.slice(-6).join('\n')}`, { cause: e });
    }),
    says: (text) => page.locator('#evc-host .msg', { hasText: text }).waitFor(),
    button: (name) => page.locator('#evc-host button', { hasText: name }),
    pay: async () => { await page.frameLocator('app-credit-card-details iframe').locator('#pay').click(); },
    saved: (k) => page.evaluate((key) => JSON.parse(localStorage.getItem(`gm.${key}`)), k),
    shot: async (n) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${n}.png`) }); },
    done: async () => { assert.deepEqual(calls.blocked, []); await ctx.close(); },
  };
}
const START = 'app-start-charging .button:not(.cancel-btn-wrapper) button';
const me = { plate: '12345678', phone: '0501234567' };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

test('every cable in the list is read correctly by the site’s own scanner', async () => {
  const all = Object.entries(stations).flatMap(([s, c]) => Object.entries(c).map(([l, code]) => [s, l, code]));
  const run = async () => {
    for (let next = all.pop(); next; next = all.pop()) {
      const [s, l, code] = next;
      const t = await open({ hash: `#evc=${s}-${l}` });
      await t.at('/userDetails').catch((e) => { throw new Error(`${s} ${l} ${code}: ${e.message}`); });
      assert.deepEqual(t.calls.info, [code], `${s} ${l}`);
      await t.done();
    }
  };
  await Promise.all([run(), run(), run(), run()]);
});

test('a code the scanner can’t read in the first QR pattern still gets through', async () => {
  const code = '32-2155-2-3yKjpcWN';
  const t = await open({ hash: '#evc=1033-B', store: { learned: { 1033: { B: code } } } });
  await t.at('/userDetails'); assert.deepEqual(t.calls.info, [code]); await t.done();
});

test('it works however late the script starts, and whatever the camera prompt is doing', async () => {
  const cases = [0, 50, 150, 1000, 3000].map((late) => ({ late }))
    .concat(['prompt', 'declined', 'declined later', 'allowed later'].map((camera) => ({ late: 1000, camera })));
  const run = async () => {
    for (let c = cases.pop(); c; c = cases.pop()) {
      const t = await open({ hash: '#evc=5121-A', store: { profile: me }, ...c });
      await t.at('/creditCardDetails').catch((e) => { throw new Error(`${JSON.stringify(c)}: ${e.message}`); });
      await t.says('Then pay by card'); await pause(2500);
      assert.deepEqual(t.calls.info, [stations['5121'].A], JSON.stringify(c));
      assert.equal(await t.page.locator('.swal2-container').count(), 0, `message left open: ${JSON.stringify(c)}`);
      if (c.camera === 'allowed later') await pause(1500);
      assert.equal(await t.page.evaluate(() => (window.__tracks || []).filter((x) => x.readyState === 'live').length), 0, `camera left on: ${JSON.stringify(c)}`);
      if (c.late === 0) assert.equal(await t.page.evaluate(() => window.__camera), 0);
      await t.done();
    }
  };
  await Promise.all([run(), run(), run()]);
});

test('first charge: you type details once and press Start yourself', async () => {
  const t = await open({ hash: '#evc=5121-A' });
  await t.at('/userDetails');
  await t.says('Type your details once'); await t.shot('1-details');
  await t.page.fill('#carNumber', me.plate); await t.page.fill('#phoneNumber', me.phone);
  await t.page.click('app-user-details .button button');
  await t.at('/creditCardDetails');
  await t.says('Then pay by card'); await pause(600); await t.shot('2-card');
  assert.deepEqual(await t.saved('profile'), me);
  await t.pay();
  await t.at('/startCharging'); await t.says('Press the Start button'); await pause(800); await t.shot('3-start');
  assert.equal(t.calls.start.length, 0);
  await t.page.click(START);
  await t.at('/success'); await t.says('All done'); await t.shot('4-success');
  assert.equal(t.calls.start.length, 1);
  await t.button('Press Start for me').click(); await pause(200);
  assert.equal(await t.saved('autoStart'), true);
  await t.done();
});

test('later charges: only the card is left to do, and Start is pressed exactly once', async () => {
  const t = await open({ hash: '#evc=4%2C312-b', store: { profile: me, autoStart: true } });
  await t.at('/creditCardDetails'); await t.says('Charging starts once'); await t.pay();
  await t.at('/success'); await t.says('All done'); await pause(1000);
  assert.deepEqual(t.calls.info, [stations['4312'].B]);
  assert.equal(t.calls.start.length, 1);
  const s = t.calls.start[0];
  assert.deepEqual([s.chargerID, s.connector, s.vehicleNumber, s.cellPhone, s.toSend], [2200, 2, 12345678, me.phone, true]);
  await t.done();
});

test('a rejected cable is sent once, then waits for you', async () => {
  const t = await open({ hash: '#evc=5021-A', store: { profile: me }, stationStatus: (n) => (n === 1 ? 7 : 1) });
  await t.says('Is it plugged into the car?'); await pause(2500); await t.shot('5-rejected');
  assert.equal(t.calls.info.length, 1);
  await t.button('Try again').click();
  await t.at('/creditCardDetails');
  assert.equal(t.calls.info.length, 2);
  await t.done();
});

test('a declined card stops everything', async () => {
  const t = await open({ hash: '#evc=5021-B', store: { profile: me, autoStart: true }, pay: '004' });
  await t.at('/creditCardDetails'); await t.pay();
  await t.at('/paymentFailed'); await t.says('wasn’t approved'); await pause(1000); await t.shot('6-declined');
  assert.equal(t.calls.start.length, 0);
  await t.done();
});

test('an unknown station opens the camera, is remembered, and can be shared', async () => {
  const code = '32-2999-2-AbCd/+12';
  const t = await open({ hash: '#evc=9911-B', store: { profile: me, autoStart: true }, cameraCode: code });
  await t.at('/creditCardDetails');
  assert.ok(await t.page.evaluate(() => window.__camera) > 0);
  await t.says('Saved as a new station'); await t.shot('7-learned');
  assert.deepEqual(await t.saved('learned'), { 9911: { B: code } });
  await t.pay(); await t.at('/success');
  const href = await t.page.locator('#evc-host a', { hasText: 'Share' }).getAttribute('href');
  assert.ok(decodeURIComponent(href).includes(code));
  await t.done();

  const again = await open({ hash: '#evc=9911-B', store: { profile: me, learned: { 9911: { B: code } } } });
  await again.at('/creditCardDetails');
  await again.done();
});

test('scanning a known station corrects a misheard number', async () => {
  const t = await open({ hash: '#evc=9911-A', store: { profile: me }, cameraCode: stations['4722'].B });
  await t.at('/creditCardDetails');
  await t.page.locator('#evc-host .id', { hasText: '4722 · B' }).waitFor();
  assert.equal(await t.saved('learned'), null);
  await t.done();
});

test('a new QR under an already known number is flagged and never started', async () => {
  const code = '32-2999-1-AbCd/+12';
  const store = { profile: me, autoStart: true };
  const t = await open({ hash: '#evc=4722-A', store, stationStatus: (n) => (n === 1 ? 7 : 1), cameraCode: code });
  await t.says('Is it plugged'); await t.button('Scan with camera').click();
  await t.at('/creditCardDetails'); await t.says('isn’t on station 4722');
  await t.pay(); await t.at('/startCharging'); await t.says('different station'); await pause(800);
  assert.equal(t.calls.start.length, 0);
  assert.equal(await t.saved('learned'), null);
  await t.done();
});

test('without the station list, it falls back to the camera, or to the saved copy', async () => {
  const t = await open({ hash: '#evc=5121-A', listUp: false, cameraCode: stations['5121'].A });
  await t.at('/userDetails'); assert.ok(await t.page.evaluate(() => window.__camera) > 0); await t.ctx.close();
  const c = await open({ hash: '#evc=5121-A', listUp: false, store: { stations } });
  await c.at('/userDetails'); await c.ctx.close();
});

test('a normal visit is left alone', async () => {
  const t = await open({ store: { profile: me }, cameraCode: stations['5121'].A });
  await t.at('/userDetails'); await pause(600);
  assert.ok(await t.page.evaluate(() => MediaDevices.prototype.getUserMedia === window.__native));
  assert.equal(await t.page.locator('#evc-host').count(), 0);
  assert.equal(await t.page.inputValue('#carNumber'), '');
  await t.done();
});

test('a request it can’t read asks for the station; settings can be edited', async () => {
  const t = await open({ hash: '#evc=512-A' });
  await t.shot('8-ask');
  await t.page.locator('#evc-host input').fill('5121'); await t.button('Cable B').click();
  await t.at('/userDetails'); assert.deepEqual(t.calls.info, [stations['5121'].B]); await t.done();
  const s = await open({ hash: '#evc=settings' });
  const inputs = s.page.locator('#evc-host input');
  await inputs.nth(0).fill(me.plate); await inputs.nth(1).fill(me.phone); await inputs.nth(2).check(); await s.shot('9-settings');
  await s.button('Save').click(); await pause(200);
  assert.deepEqual([await s.saved('profile'), await s.saved('autoStart')], [me, true]);
  await s.done();
});

const pointCameraAt = async (t, code) => { const src = await QRCode.toDataURL(code, { width: 440 }); await t.page.evaluate((x) => { window.__qr.src = x; }, src); };
const nothing = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

test('a second scan after a rejected one is the one that counts', async () => {
  const code = '32-2999-2-AbCd/+12';
  const t = await open({ hash: '#evc=9911-B', store: { profile: me, autoStart: true }, stationStatus: (n) => (n === 1 ? 7 : 1), cameraCode: code });
  await t.says('Is it plugged'); await t.page.locator('.swal2-close').click();
  await t.at('/creditCardDetails'); await t.says('Saved as a new station');
  assert.deepEqual(await t.saved('learned'), { 9911: { B: code } });
  await t.pay(); await t.at('/success'); await pause(500);
  assert.equal(t.calls.start.length, 1);
  await t.done();
});

test('going back and scanning another cable updates the bar', async () => {
  const t = await open({ hash: '#evc=9911-A', store: { profile: me, autoStart: true }, cameraCode: stations['5121'].A });
  await t.at('/creditCardDetails'); await t.page.locator('#evc-host .id', { hasText: '5121 · A' }).waitFor();
  await t.page.evaluate((x) => { window.__qr.src = x; }, nothing);
  for (let i = 0; i < 4 && new URL(t.page.url()).pathname !== '/'; i++) { await t.page.evaluate(() => history.back()); await pause(500); }
  await t.at('/'); await t.says('Back at the first step');
  await pointCameraAt(t, stations['4722'].B);
  await t.at('/creditCardDetails'); await t.says('Charging starts once');
  await t.page.locator('#evc-host .id', { hasText: '4722 · B' }).waitFor();
  await t.pay(); await t.at('/success');
  assert.deepEqual(t.calls.start.map((s) => [s.chargerID, s.connector]), [[2322, 2]]);
  await t.done();
});

test('if the site is on another station, it says so before you pay and never starts', async () => {
  const t = await open({ hash: '#evc=5121-A', store: { profile: me, autoStart: true } });
  await t.at('/creditCardDetails'); await t.says('Charging starts once');
  await t.page.evaluate(() => { const m = JSON.parse(sessionStorage.startChargingModel); m.chargerID = 2322; sessionStorage.startChargingModel = JSON.stringify(m); });
  await t.says('Don’t pay yet'); await t.shot('10-other-station');
  await t.pay(); await t.at('/startCharging'); await t.says('different station'); await pause(800);
  assert.equal(t.calls.start.length, 0);
  await t.done();
});

test('a failed Start is not repeated, even after a reload', async () => {
  const t = await open({ hash: '#evc=5121-A', store: { profile: me, autoStart: true }, startStatus: 9 });
  await t.at('/creditCardDetails'); await t.pay(); await t.at('/startCharging'); await t.says('already pressed once'); await pause(1000);
  await t.page.reload(); await pause(2500);
  assert.equal(t.calls.start.length, 1);
  await t.done();
});

test('automatic Start can be turned off without filling in the numbers', async () => {
  const run = async (plate, note) => {
    const s = await open({ hash: '#evc=settings', store: { autoStart: true } });
    const inputs = s.page.locator('#evc-host input');
    await inputs.nth(0).fill(plate); await inputs.nth(2).uncheck(); await s.button('Save').click();
    await s.page.locator('#evc-host p', { hasText: note }).waitFor();
    assert.equal(await s.saved('autoStart'), false);
    await s.done();
  };
  await Promise.all([run('', 'Saved.'), run('123', 'Start choice is saved')]);
});

test('a tampered station list can’t add anything but valid cables', async () => {
  const bad = { 5121: { A: '<img src=x onerror=alert(1)>', B: ['x'] }, 'x"><b>': stations['4722'], 4811: { A: stations['4722'].B }, 4812: null };
  const t = await open({ hash: '#evc=5121-A', store: { stations: bad }, listUp: false, cameraCode: stations['4722'].A });
  await t.at('/userDetails'); assert.deepEqual(t.calls.info, [stations['4722'].A]);
  await t.ctx.close();
});

test('a known cable scanned before the list arrives is not saved under the wrong number', async () => {
  const t = await open({ hash: '#evc=5121-B', store: { profile: me }, cameraCode: stations['4722'].B, listDelay: 3000 });
  await t.at('/creditCardDetails'); await t.says('Then pay by card');
  await t.page.locator('#evc-host .id', { hasText: '4722 · B' }).waitFor();
  assert.equal(await t.saved('learned'), null);
  assert.deepEqual(t.calls.info, [stations['4722'].B]);
  await t.done();
});

test('a cable learned under the wrong number is dropped once the list has it', async () => {
  const learned = { 5122: { B: stations['4722'].B }, 9911: { B: '32-2999-2-AbCd/+12' } };
  const t = await open({ hash: '#evc=settings', store: { learned } });
  await t.page.locator('#evc-host p', { hasText: '9911' }).waitFor();
  assert.deepEqual(await t.saved('learned'), { 9911: learned[9911] });
  await t.done();
});

test('a second charge in the same tab leaves Start to you, and says so', async () => {
  const t = await open({ hash: '#evc=9911-A', store: { profile: me, autoStart: true }, cameraCode: stations['5121'].A });
  await t.at('/creditCardDetails'); await t.pay(); await t.at('/success'); await pause(500);
  await t.page.evaluate(() => { history.replaceState(null, '', '/'); dispatchEvent(new PopStateEvent('popstate', { state: null })); });
  await t.says('Back at the first step'); await t.page.waitForFunction(() => window.__qr);
  await pointCameraAt(t, stations['4722'].B);
  await t.at('/creditCardDetails'); await t.says('Then pay by card'); await t.pay();
  await t.at('/startCharging'); await t.says('press it yourself'); await pause(800);
  assert.equal(t.calls.start.length, 1);
  await t.done();
});
