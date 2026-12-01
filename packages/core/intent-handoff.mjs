import {intentId} from './intentions.mjs';
export function validateIntentHandoffs(record){
 if(record.handoffs===undefined)return;const seen=new Set();if(!Array.isArray(record.handoffs)||record.handoffs.length>20)throw Error('Invalid responsibility history.');
 for(const h of record.handoffs){if(!h||Object.keys(h).some(k=>!['id','fromId','toId','status','offeredVersion','expiresAt','createdAt','decidedAt'].includes(k))||!['id','fromId','toId'].every(k=>intentId(h[k]))||h.fromId===h.toId||seen.has(h.id)||!['pending','accepted','declined','cancelled','stale','expired','revoked'].includes(h.status)||!Number.isSafeInteger(h.offeredVersion)||h.offeredVersion<1||!Number.isSafeInteger(h.createdAt)||!Number.isSafeInteger(h.expiresAt)||h.expiresAt<=h.createdAt||h.expiresAt-h.createdAt>3600000||h.decidedAt!==undefined&&!Number.isSafeInteger(h.decidedAt))throw Error('Invalid responsibility receipt.');seen.add(h.id);}
}
