// Opt-in automated native lifecycle; no client enrollment, DNS or firewall changes.
import assert from 'node:assert/strict';
import {networkInterfaces} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {createNearbyNetwork} from '../apps/desktop/nearby-network.mjs';
const network=createNearbyNetwork(),before=networkInterfaces();
try{
 const probe=await network.probe();assert.equal(probe.capability.apiAvailable,true,probe.capability.error);
 const started=await network.start();assert.equal(started.wifiRunning,true);
 await delay(1500);assert.equal(network.status().wifiRunning,true);
 const now=networkInterfaces();
 for(const [name,entries] of Object.entries(before))for(const entry of entries.filter(v=>v.family==='IPv4'&&!v.internal))assert.ok(now[name]?.some(v=>v.address===entry.address),'Existing interface changed: '+name);
 console.log(JSON.stringify({apiAvailable:true,started:true,existingIPv4Preserved:true,nearbyInterfaces:network.status().interfaces.map(v=>({name:v.name,address:v.address}))}));
}finally{await network.stop();assert.equal(network.status().wifiRunning,false);console.log('Owned nearby Wi-Fi helper stopped; no credentials logged.');}
