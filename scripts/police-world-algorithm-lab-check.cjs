'use strict';
// Drift detector, not a code-signing mechanism. A deliberate algorithm
// change needs a new identifier and an explicit compatibility/recovery plan.
// v5 is first shipped in 0.6.51; its manifest pins the final layout, while
// already-published v1–v4 retain their archived handlers and fixtures.
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
for(const version of ['v1','v2','v3','v4','v5']){
 const manifest=require(`../server/police-world-algorithm-${version}-lab.json`);
 assert.equal(manifest.algorithm,`police-routing-${version}`);
 for(const [path,expected] of Object.entries(manifest.files)){
  const actual=crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex');
  assert.equal(actual,expected,`${path}: ${version} algorithm source changed; review and version the archived-world handler`);
 }
}
console.log('✓ версии алгоритмов карты v1/v2/v3/v4/v5: контроль исходников и сохранённых старых реализаций');
