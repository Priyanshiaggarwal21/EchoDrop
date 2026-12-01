import tls from 'node:tls';
import https from 'node:https';
import {isIP} from 'node:net';

// Use public roots explicitly. A development CA installed only on the host
// cannot establish that a teammate's ordinary browser will trust the link.
export function verifyPublicOrigin(origin) {
  const url = new URL(origin);
  if (url.origin !== origin || url.protocol !== 'https:' || url.port ||
      isIP(url.hostname) || !url.hostname.includes('.') || url.hostname.endsWith('.local')) {
    throw Error('Public sharing requires an HTTPS hostname on port 443.');
  }
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host: url.hostname, port: 443, servername: url.hostname,
      rejectUnauthorized: true, ca: tls.rootCertificates, minVersion: 'TLSv1.2'
    });
    const timeout = setTimeout(() => socket.destroy(Error('Public TLS check timed out.')), 3500);
    socket.once('secureConnect', () => { socket.destroy(); resolve(); });
    socket.once('error', reject);
    socket.once('close', () => clearTimeout(timeout));
  });
}

// Require the actual host instance through the edge, not merely valid DNS/TLS.
export function verifyPublicEndpoint(address,expected,origin){
 const url=new URL(address);
 if(url.protocol!=='https:'||url.port||url.username||url.password||url.search||url.hash||isIP(url.hostname)||!url.hostname.includes('.')||url.hostname.endsWith('.local'))throw Error('Invalid public readiness endpoint.');
 return new Promise((resolve,reject)=>{
  const req=https.get(url,{agent:false,ca:tls.rootCertificates,minVersion:'TLSv1.2',rejectUnauthorized:true,headers:{...(origin?{Origin:origin}:{}),'Cache-Control':'no-store'},signal:AbortSignal.timeout(3500)},res=>{
   let bytes=Buffer.alloc(0);
   res.on('error',reject);
   res.on('data',part=>{if(bytes.length+part.length>1024){res.destroy(Error('Oversized readiness response.'));return;}bytes=Buffer.concat([bytes,part]);});
   res.on('end',()=>{try{if(res.statusCode!==200||!String(res.headers['content-type']).startsWith('application/json'))throw Error();const body=JSON.parse(bytes);if(!Object.entries(expected).every(([key,value])=>body[key]===value))throw Error();resolve();}catch{reject(Error('Public route does not reach this live session.'));}});
  });req.on('error',reject);
 });
}
