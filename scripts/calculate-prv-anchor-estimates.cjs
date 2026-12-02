// Schema 5: one pack format, serial-numbered anchors with box odds, plus unnumbered rows
// estimated from the anchor-implied pack count. CI recomputes every estimate from the inputs.
const model=require('../shared/vault-model.js');
const median=a=>{const s=[...a].sort((x,y)=>x-y),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;};
function calculate(input){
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
