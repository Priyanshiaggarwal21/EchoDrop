// Stores only non-extractable WebCrypto keys. The host remains the authority on expiry/revocation.
function indexedStore(indexedDB){
 async function transaction(mode,operation){
  const db=await new Promise((resolve,reject)=>{const request=indexedDB.open('echodrop-browser-identity-v1',1);request.onupgradeneeded=()=>request.result.createObjectStore('keys');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(Error('Private identity storage unavailable.'));});
  try{return await new Promise((resolve,reject)=>{const tx=db.transaction('keys',mode);let result;operation(tx.objectStore('keys'),value=>{result=value;});tx.oncomplete=()=>resolve(result);tx.onabort=tx.onerror=()=>reject(Error('Private identity storage could not be updated.'));});}finally{db.close();}
 }
 return {
  read:()=>transaction('readonly',(store,done)=>{const request=store.get('identity');request.onsuccess=()=>done(request.result);}),
  install:candidate=>transaction('readwrite',(store,done)=>{const read=store.get('identity');read.onsuccess=()=>{const value=read.result||candidate;if(!read.result)store.add(candidate,'identity');done(value);};}),
  remove:()=>transaction('readwrite',(store)=>{store.delete('identity');})
 };
}
export function createBrowserIdentity({crypto=globalThis.crypto,store=indexedStore(globalThis.indexedDB)}={}){
 let keys,queue=Promise.resolve();
 const serial=operation=>{const task=queue.then(operation);queue=task.catch(()=>{});return task;};
 function validate(value){if(!value||value.privateKey?.type!=='private'||value.privateKey.extractable!==false||value.privateKey.algorithm?.name!=='ECDSA'||value.privateKey.algorithm.namedCurve!=='P-256'||!value.privateKey.usages.includes('sign')||value.publicKey?.type!=='public')throw Error('Unsupported saved identity.');return value;}
 async function get(remember){
  if(typeof remember!=='boolean')throw Error('Choose whether to remember this identity.');
  if(!keys){keys=remember?await store.read():undefined;if(!keys)keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);}
  validate(keys);
  if(remember){const installed=validate(await store.install(keys));const current=await crypto.subtle.exportKey('spki',keys.publicKey),saved=await crypto.subtle.exportKey('spki',installed.publicKey);if(BufferLike(current)!==BufferLike(saved))throw Error('Another browser identity is already saved. Reload before changing persistence.');}
  else await store.remove();
  return keys;
 }
 return {hasSaved:()=>serial(async()=>Boolean(await store.read())),get:remember=>serial(()=>get(remember)),forget:()=>serial(async()=>{await store.remove();keys=undefined;})};
}
function BufferLike(buffer){return Array.from(new Uint8Array(buffer)).join(',');}
