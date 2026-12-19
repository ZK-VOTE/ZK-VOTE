import fs from 'fs';
import path from 'path';

const contractsDir = path.resolve('contracts');
const matrixPath = path.resolve('docs/contract-entrypoint-security-matrix.md');
const matrix = fs.readFileSync(matrixPath,'utf8');

const entries = [];
for (const name of fs.readdirSync(contractsDir)) {
  const lib = path.join(contractsDir,name,'src','lib.rs');
  if (!fs.existsSync(lib)) continue;
  const src = fs.readFileSync(lib,'utf8');
  for (const m of src.matchAll(/pub fn\s+([a-zA-Z0-9_]+)\s*\(/g)) {
    if (['new','init','default'].includes(m[1])) continue;
    entries.push(`${name}:${m[1]}`);
  }
}
const missing = entries.filter(e => !matrix.includes(`| ${e.split(':')[0]} | ${e.split(':')[1]} `) && !matrix.includes(e.split(':')[1]));
if (missing.length) {
  console.error('Unclassified contract entrypoints (update docs/contract-entrypoint-security-matrix.md):');
  for (const m of missing) console.error(' - ' + m);
  process.exit(1);
}
console.log(`Entrypoint matrix covers ${entries.length} discovered public functions.`);
