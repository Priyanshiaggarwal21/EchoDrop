import test from 'node:test';
import assert from 'node:assert/strict';
import tls from 'node:tls';
import selfsigned from 'selfsigned';
import {once} from 'node:events';
import {verifyPublicOrigin} from './live-public-tls.mjs';

async function credentials({host='localhost',expired=false}={}){
 const options={
  keySize:2048,
  ...(expired?{
   notBeforeDate:new Date('2020-01-01T00:00:00Z'),
   notAfterDate:new Date('2020-01-02T00:00:00Z')
  }:{days:30}),
  extensions:[
   {name:'basicConstraints',cA:false},
   {name:'keyUsage',digitalSignature:true,keyEncipherment:true},
   {name:'extKeyUsage',serverAuth:true},
   {name:'subjectAltName',altNames:[{type:2,value:host}]}
  ]
 };
 const result=await selfsigned.generate([{name:'commonName',value:host}],options);
 return {certificate:result.cert,key:result.private};
}

async function rejectsCertificate(t,identity,{trustedTestRoot=false,hostname='preview.example.test',code}={}){
 const server=tls.createServer({cert:identity.certificate,key:identity.key});
 const sockets=new Set();
 server.on('connection',socket=>{sockets.add(socket);socket.once('close',()=>sockets.delete(socket));});
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 const port=server.address().port;
 const connect=tls.connect;
 t.mock.method(tls,'connect',options=>connect({
  ...options,
  host:'127.0.0.1',
  port,
  ...(trustedTestRoot?{ca:identity.certificate}:{})
 }));
 try{
  await assert.rejects(verifyPublicOrigin('https://'+hostname),error=>error.code===code);
 }finally{
  for(const socket of sockets)socket.destroy();
  await new Promise(resolve=>server.close(resolve));
 }
}

test('public preview TLS rejects an untrusted issuer',{timeout:10000},async t=>{
 await rejectsCertificate(t,await credentials(),{code:'DEPTH_ZERO_SELF_SIGNED_CERT'});
});

test('public preview TLS rejects an expired certificate',{timeout:10000},async t=>{
 await rejectsCertificate(t,await credentials({host:'preview.example.test',expired:true}),{
  trustedTestRoot:true,
  code:'CERT_HAS_EXPIRED'
 });
});

test('public preview TLS rejects a hostname mismatch',{timeout:10000},async t=>{
 await rejectsCertificate(t,await credentials({host:'different.example.test'}),{
  trustedTestRoot:true,
  code:'ERR_TLS_CERT_ALTNAME_INVALID'
 });
});
