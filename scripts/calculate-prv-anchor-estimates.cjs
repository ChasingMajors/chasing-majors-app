// Schema 5: one pack format, serial-numbered anchors with box odds, plus unnumbered rows
// estimated from the anchor-implied pack count. CI recomputes every estimate from the inputs.
const model=require('../shared/vault-model.js');
const median=a=>{const s=[...a].sort((x,y)=>x-y),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;};
// Multi-format: each format's pack count = median of serial anchors exclusive to that format;
// estimates sum copies over formats. Shared serial rows are reported against the model.
function calculateMulti(input){
 const m=input.method,F=input.formats;
 if(!Array.isArray(F)||F.length<2||F.some(x=>typeof x!=='string'||!x))throw Error('Formats required');
 if(!input.sources?.odds_source||!input.sources?.checklist_url||!/^\d{4}-\d{2}-\d{2}$/.test(input.sources.reviewed_date||''))throw Error('Source provenance required');
 const ok=o=>Array.isArray(o)&&o.length===F.length&&o.every(d=>d===null||(Number.isInteger(d)&&d>0))&&o.some(d=>d!==null);
 const seen=new Set();
 for(const r of input.records){if(!r.id||seen.has(r.id))throw Error('Duplicate record');seen.add(r.id);
  if(!r.name||!Number.isInteger(r.subjects)||r.subjects<=0||!['serial_limit','estimate'].includes(r.kind)||!ok(r.odds_by_format))throw Error('Invalid record '+r.id);
  if(r.kind==='serial_limit'&&!(Number.isInteger(r.serial_limit)&&r.serial_limit>0))throw Error('Invalid serial '+r.id);}
 const packs=F.map((_,i)=>{
  const ex=input.records.filter(r=>r.kind==='serial_limit'&&r.anchor===true&&r.odds_by_format.every((d,j)=>j===i?d!==null:d===null));
  if(ex.length<3)throw Error('At least three exclusive anchors required for '+F[i]);
  const v=ex.map(r=>r.subjects*r.serial_limit*r.odds_by_format[i]),p=median(v);
  if(ex.some(r=>Math.abs(r.subjects*r.serial_limit*r.odds_by_format[i]/p-1)>m.max_anchor_spread))throw Error('Anchors disagree beyond tolerance for '+F[i]);
  return p;});
 const copies=r=>r.odds_by_format.reduce((s,d,i)=>s+(d===null?0:packs[i]/d),0);
 const checks=input.records.filter(r=>r.kind==='serial_limit'&&r.odds_by_format.filter(d=>d!==null).length>1&&r.odds_by_format.every(d=>d===null||d>=20)).map(r=>({id:r.id,model_vs_serial:Math.round((copies(r)/(r.subjects*r.serial_limit)-1)*1000)/1000}));
 // Shared serial parallels validate the per-format pack counts: summed copies must land on the serial.
 if(!(m.max_shared_spread>0))throw Error('max_shared_spread required');
 if(input.records.some(r=>r.kind==='estimate'&&r.odds_by_format.filter(d=>d!==null).length>1)&&checks.length<2)throw Error('At least two shared serial checks required for cross-format estimates');
 const bad=checks.filter(c=>Math.abs(c.model_vs_serial)>m.max_shared_spread);
 if(bad.length)throw Error('Shared serial check failed for '+bad.map(c=>c.id+' ('+c.model_vs_serial+')').join(', '));
 const rows=input.records.map((r,i)=>{
  let value,notes;
  if(r.kind==='serial_limit'){value=r.serial_limit;notes=value>1?'Serial-numbered per card.':'One-of-one per card.';}
  else{value=Math.max(1,Math.round(copies(r)/r.subjects/(m.round_to||1))*(m.round_to||1));
   if(r.printRun!==value)throw Error('Estimate does not match recomputation for '+r.id+' (expected '+value+')');
   notes='Estimated copies per card across '+F.filter((_,j)=>r.odds_by_format[j]!==null).join(' + ')+' packs ('+F.map((x,j)=>x+' '+Math.round(packs[j])).join(', ')+').';}
  const raw={code:input.code,setType:r.setType,setLine:r.name,printRun:value,serial:r.kind==='serial_limit'?(r.serial_limit===1?'1/1':'/'+r.serial_limit):'',subSetSize:r.subjects,notes,cmURL:input.sources.cm_url||''};
  const row=model.row(raw,input.code,i+1);row.id=input.code+':anchor:'+r.id;row.category=r.setType;
  row.measurement={value,kind:r.kind,unit:'cards',scope:'per_card'};
  row.calculation={method:m.name,subjects:r.subjects,odds_by_format:r.odds_by_format,implied_packs:packs.map(Math.round),unrounded_estimate:null};
  row.source={odds_source:input.sources.odds_source,checklist_url:input.sources.checklist_url,serial_source:input.sources.serial_source};
  return row;});
 return {schema_version:2,meta:input.meta,rows,calculation_provenance:{method:m,formats:F,implied_packs:packs.map(Math.round),shared_checks:checks,sources:input.sources,withheld:input.withheld}};
}
function calculate(input){
 if(input.schema_version===5&&input.method?.name==='multi_format_exclusive_anchor_v1'&&input.code&&input.meta?.code===input.code)return calculateMulti(input);
 const f=input.format||{},m=input.method||{};
 if(input.schema_version!==5||!input.code||input.meta?.code!==input.code||m.name!=='single_format_anchor_estimate_v1')throw Error('Invalid anchor-estimate input');
 if(!f.name)throw Error('Pack format required');
 if(input.records.some(r=>r.slots_per_pack==='remainder')&&!(Number.isInteger(f.cards_per_pack)&&f.cards_per_pack>0))throw Error('Cards per pack required for remainder estimates');
 if(input.records.some(r=>r.kind==='estimate'&&r.slots_per_pack!=='remainder'&&!(Number.isFinite(r.per_pack)&&r.per_pack>0)&&!(Number.isInteger(r.odds_denominator)&&r.odds_denominator>0&&r.slots_per_pack===undefined)))throw Error('Odds estimates need an odds denominator');
 if(!input.sources?.odds_source||!input.sources?.checklist_url||!/^\d{4}-\d{2}-\d{2}$/.test(input.sources.reviewed_date||''))throw Error('Source provenance required');
 const seen=new Set();
 for(const r of input.records){if(!r.id||seen.has(r.id))throw Error('Duplicate record');seen.add(r.id);
  if(!r.name||!Number.isInteger(r.subjects)||r.subjects<=0)throw Error('Invalid record');
  if(!['serial_limit','estimate'].includes(r.kind))throw Error('Invalid record kind');
  if(r.kind==='serial_limit'&&!(Number.isInteger(r.serial_limit)&&r.serial_limit>0&&Number.isInteger(r.odds_denominator)&&r.odds_denominator>0))throw Error('Serial rows need serial and odds');}
 const anchors=input.records.filter(r=>r.kind==='serial_limit'&&r.anchor===true);
 if(anchors.length<3)throw Error('At least three anchors required');
 const implied=anchors.map(r=>r.subjects*r.serial_limit*r.odds_denominator),packs=median(implied);
 const tight=anchors.filter(r=>r.odds_denominator>=20);
 if(tight.length<2||tight.some(r=>Math.abs(r.subjects*r.serial_limit*r.odds_denominator/packs-1)>(m.max_anchor_spread||0)))throw Error('Anchors disagree beyond tolerance');
 const perPack=input.records.filter(r=>r.kind==='serial_limit').reduce((s,r)=>s+1/r.odds_denominator,0);
 const rows=input.records.map((r,i)=>{
  let value,notes;
  if(r.kind==='serial_limit'){value=r.serial_limit;notes=value>1?'Serial-numbered per card.':'One-of-one per card.';}
  else{const slots=r.slots_per_pack==='remainder'?f.cards_per_pack-perPack:(Number.isFinite(r.per_pack)?r.per_pack:1/r.odds_denominator);if(!(slots>0))throw Error('Invalid estimate slots');
   const raw=slots*packs/r.subjects;value=Math.max(1,Math.round(raw/(m.round_to||1))*(m.round_to||1));
   if(r.printRun!==value)throw Error('Estimate does not match recomputation for '+r.id+' (expected '+value+')');
   notes=`Estimated copies per card: ${slots.toFixed(4)} per pack x ${Math.round(packs)} ${f.name} packs (median of ${anchors.length} serial anchors) / ${r.subjects} cards.`;}
  const raw={code:input.code,setType:r.setType,setLine:r.name,printRun:value,serial:r.kind==='serial_limit'?(r.serial_limit===1?'1/1':'/'+r.serial_limit):'',subSetSize:r.subjects,notes,cmURL:input.sources.cm_url||''};
  const row=model.row(raw,input.code,i+1);row.id=input.code+':anchor:'+r.id;row.category=r.setType;
  row.measurement={value,kind:r.kind,unit:'cards',scope:'per_card'};
  row.calculation={method:m.name,subjects:r.subjects,odds_denominator:r.odds_denominator??null,implied_packs:Math.round(packs),unrounded_estimate:null};
  row.source={odds_source:input.sources.odds_source,checklist_url:input.sources.checklist_url,serial_source:input.sources.serial_source};
  return row;});
 return {schema_version:2,meta:input.meta,rows,calculation_provenance:{method:m,format:f,implied_packs:Math.round(packs),anchors:anchors.map(r=>({id:r.id,implied:r.subjects*r.serial_limit*r.odds_denominator})),sources:input.sources}};
}
module.exports={calculate};
