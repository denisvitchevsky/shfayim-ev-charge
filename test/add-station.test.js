import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = path.join(import.meta.dirname, '..');
const filledIn = (json) => `Scanned at the station.\n\n\`\`\`json\n${json}\n\`\`\`\n`;
function add(json, body = filledIn(json)) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evc-'));
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.copyFileSync(path.join(root, 'stations.json'), path.join(dir, 'stations.json'));
  fs.copyFileSync(path.join(root, 'scripts/add-station.mjs'), path.join(dir, 'scripts/add-station.mjs'));
  const before = fs.readFileSync(path.join(dir, 'stations.json'), 'utf8');
  const run = spawnSync('node', [path.join(dir, 'scripts/add-station.mjs')], { env: { ...process.env, ISSUE_BODY: body } });
  const after = fs.readFileSync(path.join(dir, 'stations.json'), 'utf8');
  fs.rmSync(dir, { recursive: true });
  return { ok: run.status === 0, before, after, out: String(run.stdout), err: String(run.stderr) };
}

test('adds a new station and keeps the rest', () => {
  const r = add('{"4811":{"B":"32-2999-2-AbCd/+12"}}');
  assert.ok(r.ok);
  assert.deepEqual(JSON.parse(r.after), { ...JSON.parse(r.before), 4811: { B: '32-2999-2-AbCd/+12' } });
});
test('repeating a known station changes nothing', () => {
  const r = add('{"5121":{"A":"32-2333-1-wGQShdWG"}}');
  assert.ok(r.ok); assert.equal(r.after, r.before);
});
for (const [why, json] of Object.entries({
  'a known charger under another number': '{"4811":{"A":"32-2333-1-wGQShdWG"}}',
  'another charger under a known number': '{"5121":{"A":"32-2999-1-AbCd/+12"}}',
  'the wrong cable letter': '{"4811":{"A":"32-2999-2-AbCd/+12"}}',
  'another parking lot': '{"4811":{"A":"14-2999-1-AbCd/+12"}}',
  'a link instead of a code': '{"4811":{"A":"https://example.com"}}',
  'a changed code for a listed cable': '{"5121":{"A":"32-2333-1-XXXXXXXX"}}',
  'an odd cable name': '{"4811":{"constructor":"32-1-function Object { n }-AAAAAAAA"}}',
  'a hidden cable name': '{"4811":{"__proto__":"32-1-o-AAAAAAAA"}}',
  'a list instead of a code': '{"4811":{"A":["32-2999-1-AbCd/+12"]}}',
  'broken JSON': '{"4811":',
})) test(`refuses ${why}`, () => { const r = add(json); assert.ok(!r.ok); assert.equal(r.after, r.before); assert.doesNotMatch(r.err, /node:internal/); });

const good = filledIn('{"4811":{"B":"32-2999-2-AbCd/+12"}}');
for (const [why, body] of Object.entries({
  'a second, hidden block': `<!--\n${good}\n-->\n${filledIn('{"5121":{"A":"32-2333-1-wGQShdWG"}}')}`,
  'a hidden block after the visible one': `${good}\n<!--\n${good}\n-->`,
  'two visible blocks': `${good}\n${good}`,
  'any other text': `${good}\nThanks!`,
  'an empty issue': '',
})) test(`refuses ${why}`, () => { const r = add('', body); assert.ok(!r.ok); assert.equal(r.after, r.before); });

test('says exactly what it added, and accepts Windows line endings', () => {
  const r = add('', good.replace(/\n/g, '\r\n'));
  assert.ok(r.ok); assert.match(r.out, /4811 B: `32-2999-2-AbCd\/\+12`/);
});
