// Adds the cables in an approved "Station ####" issue to stations.json.
import fs from 'node:fs';

const FILE = new URL('../stations.json', import.meta.url);
const fail = (why) => { console.error(why); process.exit(1); };

const block = /```json\s*([\s\S]*?)```/.exec(process.env.ISSUE_BODY || '');
if (!block) fail('No ```json block in the issue.');
let added;
try { added = JSON.parse(block[1]); } catch { fail('The JSON in the issue is not valid.'); }
if (!added || typeof added !== 'object' || !Object.keys(added).length) fail('No stations in the issue.');

const stations = JSON.parse(fs.readFileSync(FILE, 'utf8'));
for (const [station, cables] of Object.entries(added)) {
  if (!/^\d{4}$/.test(station)) fail('Station numbers have 4 digits.');
  if (!cables || typeof cables !== 'object' || !Object.keys(cables).length) fail(`No cables for ${station}.`);
  for (const [cable, code] of Object.entries(cables)) {
    const n = { A: 1, B: 2 }[cable];
    if (!n || !new RegExp(`^32-\\d{1,6}-${n}-[A-Za-z0-9+/]{8}$`).test(code)) fail(`Not a valid code for ${station} ${cable.slice(0, 1)}.`);
    const id = code.split('-')[1];
    for (const [other, known] of Object.entries(stations)) {
      const same = Object.values(known).some((c) => c.split('-')[1] === id);
      if (same !== (other === station) ) fail(`${station} ${cable} doesn't match what the list already has for ${other}. Edit stations.json by hand if the sticker changed.`);
    }
    stations[station] = { ...stations[station], [cable]: code };
  }
}

const rows = Object.keys(stations).sort().map((s) => {
  const cables = ['A', 'B'].filter((c) => stations[s][c]).map((c) => `"${c}": "${stations[s][c]}"`);
  return `  "${s}": { ${cables.join(', ')} }`;
});
fs.writeFileSync(FILE, `{\n${rows.join(',\n')}\n}\n`);
console.log(`Added ${Object.keys(added).join(', ')}.`);
