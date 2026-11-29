'use strict';
/* Experimental server-owned document purchase handler, not a live endpoint.
 * The authenticated session must supply actor. authorize is trusted server
 * code, not client position or a client-provided "in city hall" flag.
 * This alone cannot protect the current client-controlled account_save. */
const {normalizeLogin}=require('./account-store.cjs');
const PRICES=Object.freeze({passport:500,driver:1000,weapon:5000});
const MAX=2147483647;
function fail(code){const e=Error(code);e.code=code;throw e;}
function createDocumentIssueLab(db,accounts,authorize){
 if(!accounts || typeof accounts.save!=='function' || typeof authorize!=='function')throw TypeError('invalid_configuration');
 const get=db.prepare('SELECT state_json,revision FROM accounts WHERE login_key=?');
 return function issue({actor,revision,payload}){
  if(!db.inTransaction)fail('transaction_required');
  if(typeof actor!=='string'||!actor||normalizeLogin(actor)!==actor||!Number.isSafeInteger(revision)||revision<0)fail('invalid');
  if(!payload||typeof payload!=='object'||Array.isArray(payload)||Object.keys(payload).join(',')!=='kind'||typeof payload.kind!=='string'||!Object.hasOwn(PRICES,payload.kind))fail('invalid_document');
  if(authorize(actor)!==true)fail('not_authorized');
  const row=get.get(actor);if(!row||!row.state_json)fail('no_account_state');if(row.revision!==revision)fail('conflict');
  let state;try{state=JSON.parse(row.state_json);}catch{fail('invalid_state');}
  if(!state||typeof state!=='object'||Array.isArray(state)||!Number.isSafeInteger(state.money)||state.money<0||state.money>MAX)fail('invalid_state');
  const docs=state.documents===undefined?{}:state.documents;
  if(!docs||typeof docs!=='object'||Array.isArray(docs)||Object.keys(docs).some(k=>!Object.hasOwn(PRICES,k)||typeof docs[k]!=='boolean'))fail('invalid_state');
  const kind=payload.kind;
  if(docs[kind]===true)fail('already_owned');
  if(kind!=='passport' && docs.passport!==true)fail('passport_required');
  const price=PRICES[kind];if(state.money<price)fail('insufficient_funds');
  state.money-=price;state.documents={...docs,[kind]:true};
  const saved=accounts.save(actor,state,revision,null);if(!saved.ok)fail(saved.error || 'save_failed');
  return {kind,price,revision:saved.revision};
 };
}
module.exports={createDocumentIssueLab,DOCUMENT_PRICES:PRICES};
