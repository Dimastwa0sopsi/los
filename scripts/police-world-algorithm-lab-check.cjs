'use strict';
// Drift detector, not a code-signing mechanism. A deliberate algorithm
// change needs a new identifier and an explicit compatibility/recovery plan.
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const manifest=require('../server/police-world-algorithm-v1-lab.json');
assert.equal(manifest.algorithm,'police-routing-v1');
for(const [path,expected] of Object.entries(manifest.files)){
 const actual=crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
 assert.equal(actual,expected,`${path}: algorithm source changed; review and version the archived-world handler`);
}
console.log('✓ версия алгоритма карты: контроль изменений исходников');
