const test=require('node:test'),assert=require('node:assert');
const {calculate}=require('../scripts/calculate-prv-anchor-estimates.cjs');
// Hobby 100,000 packs, Breaker 10,000 packs, 100-card base.
const S=(id,serial,odds,anchor)=>({id,kind:'serial_limit',setType:'Parallel',name:id,subjects:100,serial_limit:serial,odds_by_format:odds,anchor});
const base=()=>({schema_version:5,code:'t',meta:{code:'t'},formats:['Hobby',"Breaker's Delight"],
 sources:{odds_source:'x',checklist_url:'x',reviewed_date:'2026-12-01'},
 method:{name:'multi_format_exclusive_anchor_v1',max_anchor_spread:0.05,max_shared_spread:0.1,round_to:5},
 records:[S('h1',50,[20,null],true),S('h2',25,[40,null],true),S('h3',10,[100,null],true),
  S('b1',50,[null,2],true),S('b2',25,[null,4],true),S('b3',10,[null,10],true),
  // shared: 100k/220 + 10k/20 = 454.5+500 = 954.5 copies vs 100 x 10 = 1000 (-4.5%)
  S('s1',10,[220,20],false),S('s2',5,[440,40],false),
  {id:'e1',kind:'estimate',setType:'Parallel',name:'e1',subjects:100,odds_by_format:[4,1],printRun:350}]});
test('multi-format: per-format packs from exclusive anchors, estimates summed',()=>{
 const out=calculate(base());
 assert.deepStrictEqual(out.calculation_provenance.implied_packs,[100000,10000]);
 assert.strictEqual(out.rows.find(r=>r.id==='t:anchor:e1').measurement.value,350); // 100k/4/100 + 10k/1/100 = 250+100
});
test('multi-format: wrong estimate fails recomputation',()=>{
 const i=base();i.records.at(-1).printRun=250;assert.throws(()=>calculate(i),/expected 350/);
});
test('multi-format: shared serial mismatch fails',()=>{
 const i=base();i.records[6].odds_by_format=[110,20];assert.throws(()=>calculate(i),/Shared serial check failed/);
});
test('multi-format: fewer than three exclusive anchors per format fails',()=>{
 const i=base();i.records[5].anchor=false;assert.throws(()=>calculate(i),/three exclusive anchors.*Breaker/);
});
test('multi-format: cross-format estimates need two shared checks',()=>{
 const i=base();i.records.splice(7,1);assert.throws(()=>calculate(i),/two shared serial checks/);
});
