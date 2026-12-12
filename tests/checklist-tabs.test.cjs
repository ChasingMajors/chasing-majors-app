const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const s=fs.readFileSync('checklists/app.js','utf8');
const tabOf=new Function("const lower=v=>String(v??'').toLowerCase();\n"+s.slice(s.indexOf('function normalizeSectionName('),s.indexOf('function getAvailableTabs(rows) {'))+
  ';return r=>{const t=getTabConfig().filter(t=>t.match(r));return t.length===1?t[0].key:"(not shown)"};')();
const T=(section,subset)=>tabOf({section,subset});
test('every checklist row lands in exactly one tab, including Memorabilia / Parallel / blank sections',()=>{
  assert.equal(T('Memorabilia','Coat of Arms Relics'),'Relics');
  assert.equal(T('Memorabilia','Material Signatures'),'Autographs');
  assert.equal(T('','Base'),'Base');
  assert.equal(T('','Dual Patches'),'Relics');
  assert.equal(T('Parallel','2003 04 Fleer Focus Anniversary Silver'),'Inserts');
  assert.equal(T('','Canvas Creations'),'Inserts');
});
test('sets filed in the wrong tab by the source move to the right one',()=>{
  assert.equal(T('Insert','BASE CARDS'),'Base');
  assert.equal(T('Base','Base Short Prints'),'Variations');
  assert.equal(T('Insert','1953 Topps Employee SSP'),'Variations');
  assert.equal(T('Insert','Absolute Ink'),'Autographs');
  assert.equal(T('Insert','Retro 1984 Materials'),'Relics');
  assert.equal(T('Base','Full Count Swatches Bases Loaded'),'Relics');
});
test('names that only look like relics or autos stay where the source put them',()=>{
  assert.equal(T('Base','1982-83 New Jersey Nets Base'),'Base');
  assert.equal(T('Base','2002-03 SP Game Used Base'),'Base');
  assert.equal(T('Insert','Iconic Card Patches'),'Inserts');            // Topps manufactured patches are inserts
  assert.equal(T('Base','Base Facsimile Signatures'),'Base');
  assert.equal(T('Autograph','Base'),'Autographs');                      // National Treasures base is autographed
  assert.equal(T('Variation','Throwback Jerseys'),'Variations');
});
