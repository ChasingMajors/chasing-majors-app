const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const script=fs.readFileSync('vault/app.js','utf8');

// Slice a top-level function declaration out of the browser module so it can run
// in a node:vm with stubbed DOM + collaborators (same pattern as
// tests/prv-empty-products.test.cjs).
function sliceFn(name){
  const start=script.indexOf('function '+name+'(');
  if(start<0) throw new Error('function not found: '+name);
  let depth=0,started=false;
  for(let i=start;i<script.length;i++){
    const ch=script[i];
    if(ch==='{'){depth++;started=true;}
    else if(ch==='}'){depth--;if(started&&depth===0){return script.slice(start,i+1);}}
  }
  throw new Error('could not slice function: '+name);
}

const ESC=sliceFn('esc');
const RENDER_ENTRIES=sliceFn('renderEntries');
// Category grouping helpers used by renderEntries/renderResults (top-level consts and functions).
const GROUP_HELPERS=script.slice(script.indexOf('// Owner display order'),script.indexOf('function renderResults('));

// Render renderEntries against a single-row fixture and return the produced
// entryList innerHTML.
function renderRow(row){
  const nodes={
    entryQuery:{value:''},
    entryCategory:{value:''},
    entrySort:{value:'source'},
    entryCount:{textContent:''},
    entryList:{innerHTML:''},
    showMore:{hidden:false},
    entrySerials:{checked:true},
  };
  const c={
    console,String,Number,Array,Boolean,JSON,Math,Date,Object,encodeURIComponent,
    activeProduct:{rows:[row]},
    visibleLimit:60,
    document:{getElementById:id=>nodes[id]},
    fmtNum:x=>String(x),
  };
  vm.createContext(c);
  vm.runInContext(ESC+'\n'+GROUP_HELPERS+'\n'+RENDER_ENTRIES,c);
  c.renderEntries();
  return nodes.entryList.innerHTML;
}

const base={category:'Base',set_name:'Gold Refractor',section:'Base'};

test('reported row shows a clean name and count without redundant section or Reported badge',()=>{
  const html=renderRow({...base,measurement:{value:100,kind:'reported',scope:'set'},serial_limit:null,checklist_size:200});
  assert.doesNotMatch(html,/class="entryQualifier"/);
  assert.doesNotMatch(html,/<small>/);
  assert.match(html,/<strong[^>]*>100<\/strong>/);
  // The qualifier is no longer carried only inside a muted <small>.
  assert.doesNotMatch(html,/<small>Reported<\/small>/);
  // Screen-reader text keeps the qualifier + number together.
  assert.match(html,/Reported print run 100/);
});

test('upper_bound row shows an inline ceiling without a bubble',()=>{
  const html=renderRow({...base,measurement:{value:500,kind:'upper_bound',scope:'set'},serial_limit:null,checklist_size:50});
  assert.doesNotMatch(html,/class="entryQualifier"/);
  assert.match(html,/>Up to 500<\/strong>/);
  assert.match(html,/Up to print run 500/);
});

test('lower_bound row shows an inline floor without a bubble',()=>{
  const html=renderRow({...base,measurement:{value:250,kind:'lower_bound',scope:'set'},serial_limit:null,checklist_size:50});
  assert.doesNotMatch(html,/class="entryQualifier"/);
  assert.match(html,/>At least 250<\/strong>/);
  assert.doesNotMatch(html,/[≥≤]/);
});

test('estimate uses an inline approximation and retains accessible per-card scope',()=>{
  const html=renderRow({...base,measurement:{value:12,kind:'estimate',scope:'per_card'},serial_limit:null,checklist_size:50});
  assert.doesNotMatch(html,/class="entryQualifier"/);
  assert.match(html,/>12<\/strong>/);
  assert.doesNotMatch(html,/≈/);
  assert.match(html,/Estimated · per card print run 12/);
});

test('numbered-only row (value null, serial present) is unmistakable: no print-run estimate, /25, no bare 0',()=>{
  const html=renderRow({...base,measurement:{value:null,kind:'unknown',scope:'set'},serial_limit:25,checklist_size:30});
  assert.doesNotMatch(html,/No print-run estimate/);
  assert.doesNotMatch(html,/class="entryQualifier"/);
  assert.match(html,/Up to 25 of each card \(numbered \/25\)/);
  assert.match(html,/\/25/);
  // Numbered rows show only the serial: the print-run cell is empty (no dash, never a count of 0).
  assert.match(html,/<strong aria-hidden="true"><\/strong>/);
  assert.doesNotMatch(html,/<strong[^>]*>—<\/strong>/);
  assert.doesNotMatch(html,/<strong[^>]*>0<\/strong>/);
});

test('fully-unknown row uses a dash without a bubble and retains accessible meaning',()=>{
  const html=renderRow({...base,measurement:{value:null,kind:'unknown',scope:'set'},serial_limit:null,checklist_size:null});
  assert.doesNotMatch(html,/class="entryQualifier"/);
  assert.match(html,/<span class="srOnly">Print run unknown<\/span>/);
  assert.doesNotMatch(html,/No print-run estimate/);
});

test('serial and checklist cells keep srOnly / mobileLabel accessibility hooks',()=>{
  const html=renderRow({...base,measurement:{value:100,kind:'reported',scope:'set'},serial_limit:25,checklist_size:200});
  assert.match(html,/class="entrySerial"><span class="mobileLabel">Numbered <\/span>\/25/);
  assert.match(html,/<span class="srOnly">Checklist size: <\/span>/);
  assert.match(html,/<span class="mobileLabel" aria-hidden="true">Checklist size <\/span>/);
});

test('estimates are whole numbers; serial-numbered rows show only the serial and hide by default',()=>{
  assert.match(renderRow({...base,measurement:{value:26409.704,kind:'estimate',scope:'per_card'},serial_limit:null,checklist_size:300}),/>26410<\/strong>/);
  const sn=renderRow({...base,measurement:{value:275,kind:'upper_bound',scope:'per_card'},serial_limit:275,checklist_size:300});
  assert.doesNotMatch(sn,/<strong[^>]*>—<\/strong>/);assert.match(sn,/\/275/);assert.doesNotMatch(sn,/≤275/);
});
test('a subset named BASE groups under Base even when the source filed it as Insert',()=>{
  const html=renderRow({...base,set_name:'BASE CARDS — Gold',section:'Insert',category:'Insert',measurement:{value:50,kind:'upper_bound',scope:'per_card'},serial_limit:50,checklist_size:100});
  assert.match(html,/<h3 class="entryGroup">Base</);
});
test('color-only parallels group by their source section note (Base, Variations)',()=>{
  const row=(name,note)=>renderRow({...base,set_name:name,category:'Parallels',section:'Parallel',notes:'Source: HobbyMonitor. Source section: '+note+'.',measurement:{value:100,kind:'estimate',scope:'per_card'},serial_limit:null,checklist_size:300});
  assert.match(row('Refractor','Base and base parallels'),/<h3 class="entryGroup">Base</);
  assert.match(row('Super Short Prints','Variations and short prints'),/<h3 class="entryGroup">Variations</);
  assert.match(row('MVP Buybacks Refractor','Inserts'),/<h3 class="entryGroup">Inserts</);
});
test('Finest tier parallels ("Common Refractors", "Rare Xfractors") group under Base with their tiers',()=>{
  const nodes={entryQuery:{value:''},entryCategory:{value:''},entrySort:{value:'source'},entryCount:{textContent:''},entryList:{innerHTML:''},showMore:{hidden:false},entrySerials:{checked:true}};
  const mk=(name,category,section)=>({...base,set_name:name,category,section,measurement:{value:100,kind:'estimate',scope:'per_card'},serial_limit:null,checklist_size:null});
  const rows=[mk('Base Common','Base','Base'),mk('Base Rare','Base','Base'),mk('Common Refractors','Parallels','Parallel'),mk('Rare Xfractors','Parallels','Parallel'),mk('Arrivals Refractor','Inserts','Insert')];
  const c={console,String,Number,Array,Boolean,JSON,Math,Date,Object,WeakMap,encodeURIComponent,activeProduct:{rows},visibleLimit:60,document:{getElementById:id=>nodes[id]},fmtNum:x=>String(x)};
  vm.createContext(c);vm.runInContext(ESC+'\n'+GROUP_HELPERS+'\n'+RENDER_ENTRIES,c);c.renderEntries();
  const html=nodes.entryList.innerHTML,baseAt=html.indexOf('>Base<'),insAt=html.indexOf('>Inserts<');
  assert.ok(baseAt>=0&&insAt>baseAt);
  for(const n of ['Common Refractors','Rare Xfractors'])assert.ok(html.indexOf(n)>baseAt&&html.indexOf(n)<insAt,n);
  assert.ok(html.indexOf('Arrivals Refractor')>insAt);
});
function groupsOf(rows){
  const nodes={entryQuery:{value:''},entryCategory:{value:''},entrySort:{value:'source'},entryCount:{textContent:''},entryList:{innerHTML:''},showMore:{hidden:false},entrySerials:{checked:true}};
  const c={console,String,Number,Array,Boolean,JSON,Math,Date,Object,WeakMap,Set,encodeURIComponent,activeProduct:{rows},visibleLimit:500,document:{getElementById:id=>nodes[id]},fmtNum:x=>String(x)};
  vm.createContext(c);vm.runInContext(ESC+'\n'+GROUP_HELPERS+'\n'+RENDER_ENTRIES+'\n;this.__g=entryGroup;',c);
  return Object.fromEntries(rows.map(r=>[r.set_name,c.__g(r)]));
}
const R=(set_name,category,section='')=>({...base,set_name,category,section,measurement:{value:100,kind:'estimate',scope:'per_card'},serial_limit:null,checklist_size:null});
test('section audit: every parallel sits with its parent set',()=>{
  const g=groupsOf([R('Base','Base','Base'),R('Refractors','Parallels','Parallel'),R('Prism (Retail only)','Parallels','Parallel'),
    R('MVP Buybacks Prism','Inserts','Insert'),R('MVP Buybacks Refractor','Parallels','Parallel'),R('MVP Buybacks Autographs','Autographs','Autograph'),
    R('CPA Black & White Shimmer','Parallels','Parallel'),R('Veteran Class Base','Base','Base'),R('Veteran Class Red & Black','Parallels','Parallel'),
    R('Common Refractor','Parallels','Parallel'),R('Short Prints (#51-55)','Inserts','Insert'),R('Major League Material','Inserts','Insert'),
    R('Base (Chrome)','Other','Variation'),R('Base Chrome Short Print (SP)','Other','Variation'),R('Base — Alternate Jersey Variation','Base','Base - Parallel'),
    R('Sun','Other','Planetary Pursuits (All 10 Card Checklists)')]);
  assert.deepEqual(g,{'Base':'Base','Refractors':'Base','Prism (Retail only)':'Base','MVP Buybacks Prism':'Inserts','MVP Buybacks Refractor':'Inserts',
    'MVP Buybacks Autographs':'Autographs','CPA Black & White Shimmer':'Autographs','Veteran Class Base':'Base','Veteran Class Red & Black':'Base',
    'Common Refractor':'Base','Short Prints (#51-55)':'Variations','Major League Material':'Relics','Base (Chrome)':'Base',
    'Base Chrome Short Print (SP)':'Variations','Base — Alternate Jersey Variation':'Variations','Sun':'Inserts'});
});
