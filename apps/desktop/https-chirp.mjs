// Audio transports an invitation only; enrollment still requires signed proof and host approval.
const pattern=/^EDB1:([a-f0-9]{64}):([-_A-Za-z0-9]{43})$/;
async function binding(origin){const url=new URL(origin);if(url.protocol!=='https:'||url.origin!==origin)throw Error('Trusted HTTPS origin required.');return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(origin)))].map(x=>x.toString(16).padStart(2,'0')).join('');}
export async function encodeInvitation(origin,token){if(!/^[-_A-Za-z0-9]{43}$/.test(token))throw Error('Invalid invitation.');return 'EDB1:'+await binding(origin)+':'+token;}
export async function decodeInvitation(origin,payload){const match=typeof payload==='string'&&pattern.exec(payload);if(!match||match[1]!==await binding(origin))throw Error('Audio invitation belongs to another host or is invalid. Use QR/manual.');return match[2];}
