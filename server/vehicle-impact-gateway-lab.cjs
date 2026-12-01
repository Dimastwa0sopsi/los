'use strict';
/* Isolated test adapter, NOT connected to the live WebSocket server.
 * The surrounding server must bind a socket to an authenticated, currently
 * active account and session. Impact dispatch must only originate from a
 * trusted server simulation, never a message sent by a client. */
function createImpactGatewayLab({coordinator,sessionFor}) {
 if(typeof coordinator!=='function'||typeof coordinator.recover!=='function'||typeof coordinator.readCurrent!=='function'||typeof sessionFor!=='function')throw TypeError('invalid_configuration');
 const validId=x=>typeof x==='string'&&x.length>0&&x.length<=100;
 const reject=reason=>({status:'rejected',reason});
 function handle(socket,raw) {
  if(typeof raw!=='string'||Buffer.byteLength(raw,'utf8')>2048)return reject('invalid_message');
  let msg;try{msg=JSON.parse(raw);}catch{return reject('invalid_message');}
  if(!msg||typeof msg!=='object'||Array.isArray(msg))return reject('invalid_message');
  try {
   const principal=sessionFor(socket);
   if(!principal||!validId(principal.driver)||!validId(principal.session))return reject('unauthorized');
   if(msg.type==='impact_receipt' && Object.keys(msg).sort().join(',')==='eventId,type' && validId(msg.eventId))
    return coordinator.recover({eventId:msg.eventId,driver:principal.driver,session:principal.session});
   if(msg.type==='impact_health' && Object.keys(msg).join(',')==='type')
    return coordinator.readCurrent({targetId:principal.driver,session:principal.session});
   // No client-dispatched collision, no identity/health/position fields.
   return reject('invalid_message');
  } catch {
   // Do not leak SQLite or authentication details to the socket.
   return reject('temporarily_unavailable');
  }
 }
 return {handle,dispatchTrusted:input=>coordinator(input)};
}
module.exports={createImpactGatewayLab};
