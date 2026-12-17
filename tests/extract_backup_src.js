/* Extract the original (pre-fix) theory/bass/audio scripts from the
 * backup HTML so regression tests can be run against them. */
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'archive', 'BACKUP_pre_adversarial_review_v1.0.3.html'), 'utf8');
const outDir = process.env.OUT_DIR || '/tmp/pre_fix_src';
fs.mkdirSync(outDir, { recursive: true });

const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const map = { theory: 'SA.Theory =', bass: 'SA.Bass =', audio: 'SA.Audio =' };
let found = 0;
for (const b of blocks) {
  for (const [name, marker] of Object.entries(map)) {
    if (b.includes(marker)) {
      fs.writeFileSync(path.join(outDir, name + '.js'), b);
      found++;
      console.log('extracted', name, b.length, 'chars');
    }
  }
}
if (found < 3) { console.error('only found ' + found + '/3 modules'); process.exit(1); }
console.log('wrote to', outDir);