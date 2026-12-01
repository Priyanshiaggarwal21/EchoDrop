import https from 'node:https';
import fs from 'node:fs/promises';
import {X509Certificate,createPrivateKey,randomBytes} from 'node:crypto';
import {isIP} from 'node:net';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const onboarding=require('../../experiments/lan-connectivity/onboarding-assets.cjs');
export function validateEnrollmentTLS({origin,certificate,key}){
 const url=new URL(origin);if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash||url.origin!==origin)throw Error('Enter an HTTPS origin only, including its listening port.');
 const cert=new X509Certificate(certificate),host=url.hostname.replace(/^\[|\]$/g,'');if(Number(url.port||443)<1||isIP(host)===6)throw Error('Choose a reachable IPv4 address or DNS hostname and a nonzero HTTPS port.');if(Date.parse(cert.validFrom)>Date.now()||Date.parse(cert.validTo)<=Date.now()||!cert.subjectAltName||(isIP(host)?!cert.checkIP(host):!cert.checkHost(host))||!cert.checkPrivateKey(createPrivateKey(key)))throw Error('Provide a currently valid matching TLS key and certificate with a SAN for this hostname or IP.');
 return {origin:url.origin,host:url.host,port:Number(url.port||443),fingerprint:cert.fingerprint256};
}
export function createEnrollmentHTTPS(config,enrollment,liveOrigins=()=>[]){
 const validated=validateEnrollmentTLS(config);let server;
 const readinessPath='/_echo_ready/'+randomBytes(32).toString('base64url'),readinessId=randomBytes(32).toString('base64url');
 const assets=new Map([['/browser-live.mjs',new URL('./browser-live.mjs',import.meta.url)],['/join',new URL('./browser-join.html',import.meta.url)],['/https-chirp.mjs',new URL('./https-chirp.mjs',import.meta.url)],['/join.js',new URL('./browser-join.js',import.meta.url)],['/browser-identity.mjs',new URL('./browser-identity.mjs',import.meta.url)],['/join.css',new URL('./browser-join.css',import.meta.url)],['/join-fonts.css',new URL('./browser-fonts.local.css',import.meta.url)],['/qr-reader.js',require.resolve('jsqr')],['/browser-sha256.js',new URL('../../packages/transfer/browser-sha256.js',import.meta.url)]]);
 for(const name of ['secret-scan.mjs','project.mjs','secure-content.mjs','browser-sha256.js']) assets.set('/packages/transfer/'+name,new URL('../../packages/transfer/'+name,import.meta.url));
 assets.set('/apps/web/src/project-transfer-flow.mjs',new URL('../web/src/project-transfer-flow.mjs',import.meta.url));
 return{async start(){if(server)return validated;server=https.createServer({cert:config.certificate,key:config.key,minVersion:'TLSv1.3'},async(req,res)=>{
   try{res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self' "+liveOrigins().map(origin=>validateEnrollmentTLS({...config,origin}).origin).join(' ')+"; img-src 'self'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");res.setHeader('Permissions-Policy','camera=(self), microphone=(self)');
    req.socket.setTimeout(15000);
    if(req.headers.host!==validated.host)throw Error('Invalid host.');
    if(req.method==='GET'&&req.url===readinessPath){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({readinessId}));return;}
    if(await onboarding.serve(req,res))return;
    if(req.method==='GET' && /^\/font-assets\/[a-f0-9]{20}\.woff2$/.test(req.url)){
      const url=new URL('../web/src/fonts/'+req.url.slice('/font-assets/'.length),import.meta.url);
      const source=await fs.readFile(url);
      if(source.length<100||source.length>1500000||source.subarray(0,4).toString('ascii')!=='wOF2')throw Error('Invalid local font asset.');
      res.setHeader('Content-Type','font/woff2');res.setHeader('Cache-Control','private, max-age=86400');res.end(source);return;
    }
    if(req.method==='GET'&&assets.has(req.url)){res.setHeader('Content-Type',req.url==='/join'?'text/html; charset=utf-8':['/join.css','/join-fonts.css'].includes(req.url)?'text/css; charset=utf-8':'text/javascript; charset=utf-8');let source=await fs.readFile(assets.get(req.url));if(req.url==='/packages/transfer/browser-sha256.js')source=source.toString()+'\nexport {sha256File};';res.end(source);return;}
    if(req.method!=='POST'||req.headers.origin!==validated.origin||req.headers['content-type']!=='application/json'||!['/challenge','/prove'].includes(req.url))throw Error('Enrollment request denied.');
    let size=0;const parts=[];for await(const part of req){size+=part.length;if(size>1500000)throw Error('Request too large.');parts.push(part);}const value=JSON.parse(Buffer.concat(parts).toString('utf8'));const result=req.url==='/challenge'?await enrollment.challenge(value):await enrollment.prove(value,action=>{if(action==='content-complete')req.socket.setTimeout(30*60*1000);});res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));
   }catch(error){if(!res.destroyed){res.statusCode=400;res.setHeader('Content-Type','application/json');const known=new Map([
      ['Invitation unavailable.','This invitation is invalid, expired or already used.'],
      ['Enter a device name up to 80 characters.','Enter a device name (1–80 characters).'],
      ['Identity already registered or terminal. Use status/reconnect; revoked keys cannot re-enroll.','This browser identity already has a request. Use Refresh / recover request.'],
      ['Unknown device.','This browser identity has no enrollment request. Scan the invitation and request host approval.'],
      ['Host approval is required and must not have expired.','Host approval is pending or expired. Use Refresh / recover request.'],
      ['Challenge expired or already used.','The signed request timed out. Retry the action.']
    ]);res.end(JSON.stringify({error:known.get(error.message)||'The host denied this request. Check project access or recover the request status.'}));}}
 });server.maxConnections=32;server.requestTimeout=10000;server.headersTimeout=10000;server.on('connection',socket=>socket.setTimeout(15000,()=>socket.destroy()));try{await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(validated.port,config.bindAddress??'0.0.0.0',resolve);});}catch(error){server.close();server=undefined;throw error;}return validated;},async stop(){if(server){const current=server;server=undefined;current.closeAllConnections();await new Promise(resolve=>current.close(resolve));}},readiness:()=>({url:validated.origin+readinessPath,readinessId}),state:()=>({...validated,listening:Boolean(server?.listening)})};
}
