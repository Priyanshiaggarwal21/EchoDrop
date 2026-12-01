import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {cloudflareConfiguration} from './live-tunnel.mjs';
test('named tunnel routes terminate only at authenticated HTTPS entry points',()=>{
 const directory=path.resolve('local-connector-fixture');
 const config={tunnelId:'11111111-1111-4111-8111-111111111111',credentialsFile:path.join(directory,'credentials.json'),caFile:path.join(directory,'origin.pem'),origin:'https://preview.example.test',port:8444,enrollment:{origin:'https://join.example.test',port:443}};
 const result=cloudflareConfiguration(config);
 assert.equal(result.ingress[0].service,'https://127.0.0.1:8444');
 assert.equal(result.ingress[1].service,'https://127.0.0.1:443');
 assert.equal(result.ingress[0].originRequest.noTLSVerify,false);
 assert.equal(result.ingress[1].originRequest.httpHostHeader,'join.example.test');
 assert.deepEqual(result.ingress[2],{service:'http_status:404'});
 assert.ok(!JSON.stringify(result).includes('5173'));
 assert.throws(()=>cloudflareConfiguration({...config,tunnelId:'--token secret'}));
 assert.throws(()=>cloudflareConfiguration({...config,origin:'http://preview.example.test'}));
 assert.throws(()=>cloudflareConfiguration({...config,origin:'https://user:password@preview.example.test'}));
 assert.throws(()=>cloudflareConfiguration({...config,credentialsFile:'relative.json'}));
});
