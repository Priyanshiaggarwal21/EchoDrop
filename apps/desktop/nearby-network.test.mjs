import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough,Writable} from 'node:stream';
import {nearbyAddress,nearbyInterfaces,sameSubnet} from './nearby-address.mjs';
import {dnsReply} from './nearby-dns.mjs';
import {createNearbyNetwork} from './nearby-network.mjs';
const interfaces={wifi:[{family:'IPv4',internal:false,address:'192.168.44.1',netmask:'255.255.255.0'},{family:'IPv4',internal:false,address:'8.8.8.8',netmask:'255.255.255.0'}],loopback:[{family:'IPv4',internal:true,address:'127.0.0.1',netmask:'255.0.0.0'}]};
export function question(name,type=1){const h=Buffer.alloc(12);h.writeUInt16BE(1234);h.writeUInt16BE(0x100,2);h.writeUInt16BE(1,4);const tail=Buffer.alloc(5);tail.writeUInt16BE(type,1);tail.writeUInt16BE(1,3);return Buffer.concat([h,...name.split('.').map(label=>Buffer.concat([Buffer.from([label.length]),Buffer.from(label)])),tail]);}
test('nearby selection excludes public, loopback, missing and stale interfaces',()=>{
 assert.equal(nearbyInterfaces(interfaces).length,1);assert.equal(nearbyAddress('192.168.44.1',interfaces).netmask,'255.255.255.0');
 for(const ip of ['0.0.0.0','8.8.8.8','127.0.0.1','192.168.44.2'])assert.throws(()=>nearbyAddress(ip,interfaces));
 assert.equal(sameSubnet('192.168.44.2','192.168.44.1','255.255.255.0'),true);assert.equal(sameSubnet('192.168.45.2','192.168.44.1','255.255.255.0'),false);
});
test('offline DNS is exact-name, nonrecursive, bounded, IPv4-only and rejects malformed packets',()=>{
 const settings={names:['join.example.test','preview.example.test'],address:'192.168.44.1'},reply=dnsReply(question('JOIN.example.test'),settings);
 assert.equal(reply.readUInt16BE(0),1234);assert.equal(reply.readUInt16BE(6),1);assert.equal(reply[3]&0x80,0);assert.deepEqual([...reply.subarray(-4)],[192,168,44,1]);
 assert.equal(dnsReply(question('elsewhere.example.test'),settings)[3]&15,5);
 assert.equal(dnsReply(question('join.example.test',28),settings).readUInt16BE(6),0);
 assert.equal(dnsReply(question('join.example.test',255),settings).readUInt16BE(6),0);
 for(const malformed of [Buffer.alloc(3),Buffer.alloc(513),Buffer.from([0,0,0,0,0,1,0,0,0,0,0,0,0xc0,12]),question('join.example.test').subarray(0,-1)])assert.equal(dnsReply(malformed,settings),null);
});
test('Wi-Fi helper credentials stay off argv, lifecycle is explicit and stop is idempotent',async()=>{
 let invocation,secret,child;
 const launch=(exe,args,options)=>{
  invocation={exe,args,options};child=new EventEmitter();child.exitCode=null;child.stdout=new PassThrough();child.stderr=new PassThrough();
  const exit=()=>{if(child.exitCode!==null)return;child.exitCode=0;child.emit('exit',0);};child.kill=exit;
  child.stdin=new Writable({write(chunk,_encoding,done){const text=chunk.toString();if(text==='stop\n')exit();else{secret=JSON.parse(text);queueMicrotask(()=>child.stdout.write('{"started":true}\n'));}done();},final(done){exit();done();}});return child;
 };
 const network=createNearbyNetwork({launch,platform:'win32',interfaces:()=>interfaces});
 const state=await network.start();assert.match(state.passphrase,/^[A-Za-z0-9_-]{24}$/);assert.equal(state.passphrase,secret.passphrase);assert.equal(state.wifiRunning,true);
 assert.ok(!JSON.stringify(invocation).includes(secret.passphrase));assert.equal(invocation.options.windowsHide,true);assert.equal(invocation.options.shell,false);assert.equal(network.status().passphrase,undefined);
 await assert.rejects(network.start(),/already/);await network.stop();await network.stop();assert.equal(network.status().wifiRunning,false);
 await assert.rejects(network.bindDNS('8.8.8.8',['join.example.test','preview.example.test']),/private/);
});
