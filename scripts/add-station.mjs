// Adds the cables in an approved "Station ####" issue to stations.json.
import fs from 'node:fs';

const FILE = new URL('../stations.json', import.meta.url);
const fail = (why) => { console.error(why); process.exit(1); };

// Only the exact text the script fills in, so nothing can be hidden from the person approving it.
const block = /^Scanned at the station\.\s*```json\n([^`<]*)```$/.exec((process.env.ISSUE_BODY || '').replace(/\r/g, '').trim());
if (!block) fail('The issue must contain only the text that "Share this station" fills in. Edit it, then remove the label and add it again.');
let added;
const lines = [];
try { added = JSON.parse(block[1]); } catch { fail('The JSON in the issue is not valid.'); }
if (!added || typeof added !== 'object' || !Object.keys(added).length) fail('No stations in the issue.');

const stations = JSON.parse(fs.readFileSync(FILE, 'utf8'));
for (const [station, cables] of Object.entries(added)) {
  if (!/^\d{4}$/.test(station)) fail('Station numbers have 4 digits.');
  if (!cables || typeof cables !== 'object' || !Object.keys(cables).length) fail(`No cables for ${station}.`);
  for (const [cable, code] of Object.entries(cables)) {
    const n = cable === 'A' ? 1 : cable === 'B' ? 2 : 0;
    if (!n || typeof code !== 'string' || !new RegExp(`^32-\\d{1,6}-${n}-[A-Za-z0-9+/]{8}$`).test(code)) fail(`Not a valid code for ${station} ${cable.slice(0, 1)}.`);
    const id = code.split('-')[1];
    for (const [other, known] of Object.entries(stations)) {
      const same = Object.values(known).some((c) => c.split('-')[1] === id);
      if (same !== (other === station) ) fail(`${station} ${cable} doesn't match what the list already has for ${other}. Edit stations.json by hand if the sticker changed.`);
    }
    const old = stations[station]?.[cable];
    if (old && old !== code) fail(`${station} ${cable} is already listed with a different code. Edit stations.json by hand if the sticker changed.`);
    lines.push(`- ${station} ${cable}: \`${code}\`${old ? ' (already listed)' : ''}`);
    stations[station] = { ...stations[station], [cable]: code };
  }
}

const rows = Object.keys(stations).sort().map((s) => {
  const cables = ['A', 'B'].filter((c) => stations[s][c]).map((c) => `"${c}": "${stations[s][c]}"`);
  return `  "${s}": { ${cables.join(', ')} }`;
});
fs.writeFileSync(FILE, `{\n${rows.join(',\n')}\n}\n`);
console.log(`In the list now:\n\n${lines.join('\n')}\n\nPhones pick it up the next time they open the site.`);
