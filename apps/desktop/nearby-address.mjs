import {networkInterfaces} from 'node:os';
import {isIP} from 'node:net';

export const privateIPv4=value=>isIP(value)===4&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(value);
export function nearbyInterfaces(interfaces=networkInterfaces()){
 return Object.entries(interfaces).flatMap(([name,entries])=>entries.filter(n=>n.family==='IPv4'&&!n.internal&&privateIPv4(n.address)).map(n=>({name,address:n.address,netmask:n.netmask})));
}
export function nearbyAddress(address,interfaces=networkInterfaces()){
 const entry=nearbyInterfaces(interfaces).find(n=>n.address===address);
 if(!entry)throw Error('Select a private IPv4 address currently assigned to this computer.');
 return entry;
}
const number=ip=>ip.split('.').reduce((value,part)=>(value*256+Number(part))>>>0,0);
export function sameSubnet(peer,address,netmask){
 return isIP(peer)===4&&isIP(netmask)===4&&((number(peer)&number(netmask))===(number(address)&number(netmask)));
}
