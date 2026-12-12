const {test}=require('node:test');
const assert=require('node:assert/strict');
const source=require('../data/prv-calculations/2026-topps-pristine-baseball-print-run-lab.json');
const rows=source.records,find=(name,parallel='')=>rows.find(r=>r.name===name&&(r.parallel||'')===parallel);
test('Pristine comes from the reviewed Print Run Lab project with every base parallel',()=>{
 assert.equal(source.schema_version,4);assert.equal(source.code,'2026_topps_pristine_baseball');
 assert.ok(rows.length>=94,'every odds-sheet row is published');
 const base=rows.filter(r=>r.category==='Base').map(r=>r.parallel);
 for(const p of ['Refractor','Paint The Corners Refractor','Aqua Refractor','Green Refractor','Purple Refractor','Blue Refractor','Gold Refractor','Orange Refractor','Pink Refractor','Primaries Refractor','Red Refractor','Superfractor'])assert.ok(base.includes(p),p);
 assert.equal(find('Base','Aqua Refractor').serial_limit,199);assert.equal(find('Base','Gold Refractor').serial_limit,50);
 assert.ok(!rows.some(r=>/Refactor/.test(r.parallel||'')),'Topps "Refactor" typo corrected');
});
test('Pristine keeps reviewed official names and serials instead of CV scrape errors',()=>{
 assert.equal(find('Spotless Signatures','Blue Refractor').serial_limit,75);
 assert.equal(find('Pristine Pieces Auto Relics','Pristine Refractor').serial_limit,99);
 assert.equal((find('Italics Auto','Superfractor')||find('Italics Autographs','Superfractor')).serial_limit,1);
 assert.ok(!rows.some(r=>/Spotlight|Italics.*(Pink|Black)/.test(r.name+' '+(r.parallel||''))));
});
