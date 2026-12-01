import {isProjectId} from './projects.mjs';
const statuses=['pending','accepted','declined','cancelled','expired','stale','revoked'];
export function validateTestingHandoffs(r){
 if(r.handoffs===undefined)return;
 if(r.kind!=='bug'||!Array.isArray(r.handoffs)||r.handoffs.length>30)throw Error('Invalid bug handoff history.');
 const ids=new Set();let pending=0;
 for(const h of r.handoffs){
  if(!h||Object.keys(h).some(k=>!['id','fromId','toId','requesterId','authorityRevision','offeredVersion','createdAt','expiresAt','status','decidedAt','decidedBy'].includes(k))||!['id','fromId','toId','requesterId'].every(k=>isProjectId(h[k]))||h.fromId===h.toId||ids.has(h.id)||!/^[a-f0-9]{64}$/.test(h.authorityRevision)||!Number.isSafeInteger(h.offeredVersion)||h.offeredVersion<1||h.offeredVersion>r.version||!Number.isSafeInteger(h.createdAt)||!Number.isSafeInteger(h.expiresAt)||h.expiresAt<=h.createdAt||h.expiresAt-h.createdAt>3600000||!statuses.includes(h.status))throw Error('Invalid bug handoff receipt.');
  ids.add(h.id);if(h.status==='pending'){pending++;if(h.decidedAt!==undefined||h.decidedBy!==undefined)throw Error('Pending handoff has a decision.');}
  else if(!Number.isSafeInteger(h.decidedAt)||h.decidedAt<h.createdAt||h.decidedBy!==undefined&&!isProjectId(h.decidedBy)||['accepted','declined'].includes(h.status)&&h.decidedBy!==h.toId||h.status==='accepted'&&h.decidedAt>=h.expiresAt)throw Error('Invalid bug handoff decision.');
 }
 if(pending>1||JSON.stringify(r.history.at(-1)?.handoffs)!==JSON.stringify(r.handoffs))throw Error('Bug handoff history mismatch.');
}
