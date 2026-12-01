import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import tls from 'node:tls';
import {once} from 'node:events';
import {createTestCredentials} from './test-credentials.mjs';
import {verifyPublicEndpoint} from './live-public-tls.mjs';
test('readiness requires bounded JSON from the exact instance, with strict TLS and no redirects',async t=>{
 const {certificate,key}=await createTestCredentials('localhost',[{type:2,value:'localhost'}]);
 let status=200,body='{"sessionId":"expected"}',type='application/json';
 const server=https.createServer({cert:certificate,key},(req,res)=>{assert.equal(req.headers.origin,'https://join.example.test');res.writeHead(status,{'Content-Type':type,Location:'/other'});res.end(body);});
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>server.close(r)));
 const get=https.get;
 t.mock.method(https,'get',(url,options,callback)=>{
  assert.equal(options.rejectUnauthorized,true);assert.equal(options.ca,tls.rootCertificates);
  return get(new URL(`https://localhost:${server.address().port}${url.pathname}`),{...options,ca:certificate},callback);
 });
 const check=()=>verifyPublicEndpoint('https://preview.example.test/_echo_route/capability',{sessionId:'expected'},'https://join.example.test');
 await check();body='{"sessionId":"another-host"}';await assert.rejects(check());
 body='{"sessionId":"expected"}';status=302;await assert.rejects(check());
 status=200;type='text/html';await assert.rejects(check());type='application/json';body='x'.repeat(1025);await assert.rejects(check());
 assert.throws(()=>verifyPublicEndpoint('http://preview.example.test/x',{}));
 assert.throws(()=>verifyPublicEndpoint('https://127.0.0.1/x',{}));
});
