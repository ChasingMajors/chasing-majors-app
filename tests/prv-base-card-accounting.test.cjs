'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {calculate}=require('../scripts/calculate-prv-reviewed-estimates.cjs');
// Frozen copy of Flagship Basketball's pre-validation PRV input (base o0 from pack odds). The live file changes when the
// owner validates the Lab project, so tests must not read it.
const source=require('./fixtures/prv-base-card-accounting-source.json');
const baseOf=p=>p.rows.find(r=>r.id.endsWith(':print-run-lab:o0'));
function withBase(change){const d=structuredClone(source),r=d.records.find(x=>x.id==='o0');change(r);return calculate(d);}
test('card-accounted base: published as an estimate with its basis and the odds value for comparison',()=>{
 const b=baseOf(withBase(r=>Object.assign(r,{estimate:412345.6,basis:'card_accounting',estimate_from_odds:95477.98})));
 assert.equal(b.measurement.kind,'estimate');assert.equal(b.measurement.value,412345.6);assert.equal(b.measurement.basis,'print_run_lab_card_accounting');
 assert.equal(b.measurement.estimate_from_odds,95477.98);assert.match(b.notes,/every card printed/);assert.match(b.notes,/95,478/);
});
test('odds-only base: published as a minimum ("At least")',()=>{
 const b=baseOf(withBase(r=>Object.assign(r,{bound:'at_least'})));
 assert.equal(b.measurement.kind,'lower_bound');assert.equal(b.measurement.lower_bound,b.measurement.value);assert.equal(b.measurement.basis,'print_run_lab_odds_minimum');
 assert.match(b.notes,/At least/);
});
test('other rows are unchanged',()=>{
 const plain=calculate(structuredClone(source)),acc=withBase(r=>Object.assign(r,{estimate:412345.6,basis:'card_accounting'}));
 assert.deepEqual(acc.rows.filter(r=>!r.id.endsWith(':o0')).map(r=>r.measurement),plain.rows.filter(r=>!r.id.endsWith(':o0')).map(r=>r.measurement));
 assert.equal(baseOf(plain).measurement.basis,'print_run_lab_estimate');
});
test('unknown bases, bounds and stray odds comparisons are rejected',()=>{
 assert.throws(()=>withBase(r=>{r.basis='guess';}),/basis/);assert.throws(()=>withBase(r=>{r.bound='up_to';}),/bound/);
 assert.throws(()=>withBase(r=>{r.estimate_from_odds=5;}),/Odds comparison/);
});
