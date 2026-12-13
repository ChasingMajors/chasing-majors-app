'use strict';
const model=require('../shared/vault-model.js');
const method='reviewed_creator_estimates_v1',LAB='print_run_lab_estimates_v1';
function validateTarget(input,cv){
 const matches=cv.filter(p=>p.Code===input.code);
 if(matches.length!==1)throw Error('Reviewed estimate requires one existing exact CV identity');
 for(const [meta,key]of [['code','Code'],['displayName','DisplayName'],['sport','sport'],['year','year'],['manufacturer','manufacturer'],['product','product']]){
  if(input.meta?.[meta]!==matches[0][key])throw Error('Reviewed estimate CV metadata conflict: '+meta);
 }
}
function sourceURL(value){
 let url;try{url=new URL(value);}catch{throw Error('Reviewed estimate source URL required');}
 if(url.protocol!=='https:'||url.username||url.password)throw Error('Reviewed estimate source must be a public HTTPS URL');
 return url.href;
}
function calculate(input){
 const lab=input.method?.name===LAB;
 if(input.schema_version!==4||![method,LAB].includes(input.method?.name)||!input.code||input.meta?.code!==input.code||!input.meta?.displayName||!input.meta?.sport)throw Error('Invalid reviewed estimate identity or method');
 if(input.anchors!==undefined||input.formats!==undefined||input.odds_rows!==undefined||input.estimated_packs!==undefined||input.method.round_estimates_to!==undefined)throw Error('Direct estimates cannot use odds calibration or rounding');
 const url=sourceURL(input.sources?.estimate_url),date=input.sources?.reviewed_date;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date||'')||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw Error('Valid estimate review date required');
 if(!Array.isArray(input.records)||!input.records.length)throw Error('Reviewed estimate records required');
 const seen=new Set(),groups=new Set(),types={Base:'Base',Insert:'Insert',Autograph:'Auto'};
 const rows=input.records.map((r,i)=>{
  if(typeof r.id!=='string'||!r.id||seen.has(r.id))throw Error('Duplicate or missing reviewed estimate ID');seen.add(r.id);
  if(typeof r.name!=='string'||!r.name.trim()||!Object.hasOwn(types,r.category)||!Number.isInteger(r.subjects)||r.subjects<0)throw Error('Invalid reviewed estimate label or checklist size');
  const serialRow=lab&&r.kind==='serial',listedRow=lab&&r.kind==='listed';
  if(serialRow){if(!Number.isInteger(r.serial_limit)||r.serial_limit<=0||r.estimate!==undefined||typeof r.serial_source!=='string'||!r.serial_source)throw Error('Print Run Lab serial rows need a sourced serial limit and no estimate');}
  else if(listedRow){if(r.estimate!==undefined||r.serial_limit!==null)throw Error('Listed rows carry no print run or serial');}
  else if(r.kind!=='estimate'||!Number.isFinite(r.estimate)||r.estimate<=0||r.estimate>Number.MAX_SAFE_INTEGER||r.serial_limit!==null)throw Error('Reviewed estimates must stay unnumbered estimates');
  if(['odds','odds_denominator','odds_by_format','proof','round_to'].some(k=>r[k]!==undefined))throw Error('Direct estimates cannot invent odds, proofs or rounding');
  if(r.parallel!==undefined&&typeof r.parallel!=='string')throw Error('Invalid reviewed estimate parallel');
  const group=JSON.stringify([r.category,r.name.trim(),r.parallel||'']);if(groups.has(group))throw Error('Duplicate reviewed estimate subset');groups.add(group);
  const notes=lab?'Print Run Lab estimate of copies per card (weighted fit of the official odds to numbered anchors; passed the leave-one-anchor-out stability rule). Not manufacturer-confirmed.':'Unverified creator estimate of copies per card; not manufacturer-confirmed. Source-reported estimate retained exactly, without rounding.';
  if(listedRow){
   // On the official odds sheet / checklist, but no print run can be determined: the row is shown, with no number.
   const raw={code:input.code,setType:types[r.category],setLine:r.name.trim(),parallel:r.parallel||'',printRun:'',serial:'',subSetSize:r.subjects||'',
    notes:'Listed on the official odds sheet; '+(r.listed_reason||'no print run can be determined from the odds')+'. No number is shown rather than guessing.',cmURL:url};
   const row=model.row(raw,input.code,i+1);row.id=input.code+':print-run-lab:'+r.id;
   row.measurement={value:null,kind:'unknown',unit:'cards',scope:'per_card',basis:'listed_without_print_run'};
   row.source={url,reviewed_date:date};row.estimate_provenance={method:input.method.name,listed_only:true,source_page:r.page??null};
   return row;
  }
  if(serialRow){
   const v=r.serial_limit,raw={code:input.code,setType:types[r.category],setLine:r.name.trim(),parallel:r.parallel||'',printRun:v,serial:'/'+v,subSetSize:r.subjects||'',
    notes:v>1?'Serial-numbered parallel: at most '+v+' copies of each card ('+r.serial_source+'). Not an estimate.':'One-of-one serial designation per card ('+r.serial_source+').',cmURL:url};
   const row=model.row(raw,input.code,i+1);row.id=input.code+':print-run-lab:'+r.id;
   row.measurement={value:v,kind:v>1?'upper_bound':'serial_limit',unit:'cards',scope:'per_card',basis:'nominal_serial_ceiling',upper_bound:v};
   row.source={url,reviewed_date:date,serial_source:r.serial_source};row.estimate_provenance={method:input.method.name,serial_only:true,source_page:r.page??null};
   return row;
  }
  const provisional=lab&&r.stable===false;
  // Base cards (owner method, Dec 2026). Topps lists base as 1:1 even when packs hold several base cards.
  //  basis card_accounting: cards printed (packs x cards per pack) minus every other card on the odds sheet, over the base set.
  //  bound at_least: the pack-odds value, published as a minimum because the pack makeup isn't known for every format.
  const accounted=lab&&r.basis==='card_accounting',minimum=lab&&r.bound==='at_least';
  if(r.basis!==undefined&&r.basis!=='card_accounting')throw Error('Unknown estimate basis');
  if(r.bound!==undefined&&r.bound!=='at_least')throw Error('Unknown estimate bound');
  if(r.estimate_from_odds!==undefined&&!(accounted&&Number.isFinite(r.estimate_from_odds)&&r.estimate_from_odds>0))throw Error('Odds comparison is only for card-accounted base rows');
  const rowNotes=accounted?'Copies of each base card, from Print Run Lab card accounting: every card printed (packs x cards per pack) minus every parallel, insert, autograph and relic on the official odds sheet, divided by the base set size.'+(r.estimate_from_odds?' The odds sheet alone (base listed as 1:1) gives '+Math.round(r.estimate_from_odds).toLocaleString('en-US')+', which undercounts packs with several base cards.':'')+' Not manufacturer-confirmed.'
   :minimum?'At least this many copies of each base card. Topps lists base as 1:1, but packs often hold several base cards, so the pack odds can only undercount; the exact figure needs the cards per pack of every format. Not manufacturer-confirmed.'
   :provisional?'Provisional Print Run Lab estimate of copies per card (weighted fit of the official odds to numbered anchors). It did not pass the stability check: it moves up to '+r.max_change_pct+'% when one anchor ('+(r.worst_anchor||'unknown')+') is removed. Treat as a rough figure; not manufacturer-confirmed.':notes;
  const raw={code:input.code,setType:types[r.category],setLine:r.name.trim(),parallel:r.parallel||'',printRun:r.estimate,serial:'',subSetSize:r.subjects||'',notes:rowNotes,cmURL:url};
  const row=model.row(raw,input.code,i+1);
  if(row.serial_limit!==null)throw Error('Reviewed estimate label cannot claim a serial limit');
  row.id=input.code+(lab?':print-run-lab:':':reviewed-estimate:')+r.id;
  row.measurement=minimum?{value:r.estimate,kind:'lower_bound',unit:'cards',scope:'per_card',basis:'print_run_lab_odds_minimum',lower_bound:r.estimate,verified:false,...(provisional?{confidence:'provisional'}:{})}
   :{value:r.estimate,kind:'estimate',unit:'cards',scope:'per_card',basis:accounted?'print_run_lab_card_accounting':lab?'print_run_lab_estimate':'reviewed_creator_estimate',verified:false,...(provisional?{confidence:'provisional'}:{}),
     ...(accounted&&r.estimate_from_odds?{estimate_from_odds:r.estimate_from_odds}:{})};
  row.source={url,reviewed_date:date};
  row.estimate_provenance={method:input.method.name,reported_value:r.estimate,rounded:false,source_page:r.page??null};
  return row;
 });
 // Print Run Lab inputs may carry the product's reviewed serial-ceiling input (schema 3) so those rows are kept.
 if(lab&&input.numbered_input!==undefined){
  const n=input.numbered_input;if(n.code!==input.code)throw Error('Numbered input must be for the same product');
  const extra=require('./calculate-prv-numbered.cjs').calculate(n).rows;
  for(const r of extra){if(rows.some(x=>x.id===r.id))throw Error('Duplicate PRV row id');rows.push(r);}
 }
 return {schema_version:2,meta:input.meta,rows,calculation_provenance:{method:input.method,sources:input.sources,basis:lab?'print_run_lab_estimate':'reviewed_creator_estimate',verified:false,...(lab?{lab_provenance:input.lab_provenance,numbered_method:input.numbered_input?.method??null}:{})}};
}
module.exports={calculate,validateTarget};
