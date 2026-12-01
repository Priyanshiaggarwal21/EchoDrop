import test from 'node:test';import assert from 'node:assert/strict';import {webcrypto} from 'node:crypto';import {createBrowserIdentity} from './browser-identity.mjs';
function fixture(){let saved;return {store:{read:async()=>saved,install:async keys=>saved??=keys,remove:async()=>{saved=undefined;}},saved:()=>saved};}
const publicKey=keys=>webcrypto.subtle.exportKey('jwk',keys.publicKey);
test('remembered non-extractable identity survives restart; unchecked persistence is memory-only',async()=>{
 const f=fixture(),first=createBrowserIdentity({crypto:webcrypto,store:f.store}),a=await first.get(true);assert.equal(a.privateKey.extractable,false);await assert.rejects(webcrypto.subtle.exportKey('jwk',a.privateKey));
 const next=createBrowserIdentity({crypto:webcrypto,store:f.store});assert.deepEqual(await publicKey(await next.get(true)),await publicKey(a));
 assert.deepEqual(await publicKey(await next.get(false)),await publicKey(a));assert.equal(f.saved(),undefined);
 const fresh=createBrowserIdentity({crypto:webcrypto,store:f.store});assert.notDeepEqual(await publicKey(await fresh.get(false)),await publicKey(a));assert.equal(f.saved(),undefined);
});
test('forget removes saved credentials and a later session generates a distinct identity',async()=>{const f=fixture(),identity=createBrowserIdentity({crypto:webcrypto,store:f.store}),a=await identity.get(true);await identity.forget();assert.equal(f.saved(),undefined);assert.notDeepEqual(await publicKey(await identity.get(true)),await publicKey(a));});
test('storage failure and extractable saved credentials fail closed',async()=>{const unsafe=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);const f=fixture();await f.store.install(unsafe);await assert.rejects(createBrowserIdentity({crypto:webcrypto,store:f.store}).get(true),/Unsupported/);await assert.rejects(createBrowserIdentity({crypto:webcrypto,store:{read:async()=>{throw Error('Storage denied');}}}).get(true),/Storage denied/);});
