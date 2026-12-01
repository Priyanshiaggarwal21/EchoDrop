import dgram from 'node:dgram';
import net from 'node:net';
import {nearbyAddress,sameSubnet} from './nearby-address.mjs';

// Exact-name authoritative answers only. Never forward queries or become an
// open recursive resolver; no public DNS or host-file changes are necessary.
export function dnsReply(query,{names,address}){
 if(query.length<12||query.length>512||query.readUInt16BE(4)!==1||(query[2]&0xf8)!==0)return null;
 const labels=[];let offset=12;
 while(true){if(offset>=query.length)return null;const length=query[offset++];if(!length)break;
  if(length>63||offset+length>query.length)return null;
  const label=query.subarray(offset,offset+length).toString('ascii');if(!/^[a-z0-9_-]+$/i.test(label))return null;
  labels.push(label.toLowerCase());offset+=length;if(offset>267)return null;
 }
 if(offset+4>query.length)return null;
 const type=query.readUInt16BE(offset),klass=query.readUInt16BE(offset+2),end=offset+4;
 const known=names.includes(labels.join('.')),answer=known&&klass===1&&type===1;
 const header=Buffer.alloc(12);query.copy(header,0,0,2);
 header.writeUInt16BE(0x8000|(query.readUInt16BE(2)&0x0100)|(known?0x0400:0)|(known&&klass===1?0:5),2);
 header.writeUInt16BE(1,4);header.writeUInt16BE(answer?1:0,6);
 const record=Buffer.alloc(answer?16:0);
 if(answer){record.writeUInt16BE(0xc00c,0);record.writeUInt16BE(1,2);record.writeUInt16BE(1,4);record.writeUInt32BE(15,6);record.writeUInt16BE(4,10);Buffer.from(address.split('.').map(Number)).copy(record,12);}
 return Buffer.concat([header,query.subarray(12,end),record]);
}

export async function startNearbyDNS({address,names,port=53,interfaces}){
 const {netmask}=nearbyAddress(address,interfaces);
 if(!Array.isArray(names)||names.length!==2||new Set(names).size!==2||names.some(n=>typeof n!=='string'||n.length>253||!n.includes('.')||!n.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))))throw Error('Two exact trusted HTTPS hostnames are required.');
 let active=true;const udp=dgram.createSocket('udp4'),clients=new Set(),rates=new Map();
 function reply(bytes,peer){
  if(!active||!sameSubnet(peer,address,netmask))return null;
  const now=Math.floor(Date.now()/1000),rate=rates.get(peer);
  if(rate?.now===now&&rate.count>=30)return null;
  if(rate?.now===now)rate.count++;else{if(rates.size>=128)rates.clear();rates.set(peer,{now,count:1});}
  return dnsReply(bytes,{names,address});
 }
 udp.on('message',(bytes,peer)=>{const response=reply(bytes,peer.address);if(response)udp.send(response,peer.port,peer.address,()=>{});});
 const tcp=net.createServer(socket=>{
  clients.add(socket);socket.once('close',()=>clients.delete(socket));socket.on('error',()=>{});socket.setTimeout(2000,()=>socket.destroy());
  let buffer=Buffer.alloc(0);
  socket.on('data',chunk=>{buffer=Buffer.concat([buffer,chunk]);if(buffer.length>514){socket.destroy();return;}
   if(buffer.length<2)return;const size=buffer.readUInt16BE(0);if(size>512||size<12){socket.destroy();return;}
   if(buffer.length<size+2)return;const response=reply(buffer.subarray(2,2+size),socket.remoteAddress);
   if(!response){socket.destroy();return;}const length=Buffer.alloc(2);length.writeUInt16BE(response.length);socket.end(Buffer.concat([length,response]));
  });
 });tcp.maxConnections=16;
 let udpBound=false,tcpBound=false,stopping;
 const stop=()=>stopping??=(async()=>{active=false;for(const s of clients)s.destroy();if(udpBound)await new Promise(r=>udp.close(r));if(tcpBound)await new Promise(r=>tcp.close(r));})();
 try{
  await new Promise((resolve,reject)=>{udp.once('error',reject);udp.bind(port,address,()=>{udpBound=true;udp.removeListener('error',reject);resolve();});});
  await new Promise((resolve,reject)=>{tcp.once('error',reject);tcp.listen(udp.address().port,address,()=>{tcpBound=true;tcp.removeListener('error',reject);resolve();});});
 }catch(error){await stop();throw Error('Offline DNS could not bind this interface: '+error.code);}
 udp.on('error',()=>void stop());tcp.on('error',()=>void stop());
 return {address,port:udp.address().port,names:[...names],stop};
}
