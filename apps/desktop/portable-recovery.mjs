import fs from 'node:fs/promises';
import {createHash,createCipheriv,createDecipheriv,randomBytes,randomUUID} from 'node:crypto';
import {regularFile} from './secure-content-store.mjs';
import {isProjectId,validateProjectPatch} from '../../packages/core/projects.mjs';

export const PORTABLE_POLICY='selected-content-copy/no-authority/v1';
export const RECOVERY_LIMITS=Object.freeze({maxFiles:64,maxBytes:32*1024*1024,maxFileBytes:8*1024*1024});
export const RECOVERY_BOUNDS=Object.freeze({maxFiles:256,maxBytes:64*1024*1024,maxFileBytes:16*1024*1024});
export function recoveryLimits(value=RECOVERY_LIMITS){
 if(!value||typeof value!=='object'||Object.keys(value).sort().join(',')!=='maxBytes,maxFileBytes,maxFiles')throw Error('Invalid recovery limits.');
 for(const key of Object.keys(RECOVERY_BOUNDS))if(!Number.isSafeInteger(value[key])||value[key]<1||value[key]>RECOVERY_BOUNDS[key])throw Error('Recovery limit outside safe bounds.');
 if(value.maxFileBytes>value.maxBytes)throw Error('Per-file limit exceeds snapshot limit.');
 return {...value};
}
const hash=b=>createHash('sha256').update(b).digest('hex');
const exact=(value,keys)=>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!==[...keys].sort().join(','))throw Error('Unsupported portable backup structure.');};
export function portableMetadata(value){
 exact(value,['name','description','status','pinned']);return validateProjectPatch(value);
}
export function createPortablePackage(sourceProjectId,metadata,files,now=Date.now()){
 if(!isProjectId(sourceProjectId))throw Error('Invalid source project.');
 portableMetadata(metadata);
 const clear=Buffer.from(JSON.stringify({metadata,files})),key=randomBytes(32),iv=randomBytes(12);
 if(clear.length>96*1024*1024)throw Error('Portable backup exceeds safe bounds.');
 const manifest={version:1,policy:PORTABLE_POLICY,backupId:randomUUID(),sourceProjectId,createdAt:new Date(now).toISOString(),contentSha256:hash(clear)};
 try{const cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(JSON.stringify(manifest)));const bytes=Buffer.concat([cipher.update(clear),cipher.final()]);
 return {envelope:{manifest,iv:iv.toString('hex'),tag:cipher.getAuthTag().toString('hex'),ciphertext:bytes.toString('base64')},recoveryKey:{version:1,backupId:manifest.backupId,key:key.toString('hex')}};
 }finally{key.fill(0);clear.fill(0);}
}
async function json(file,limit){const info=await regularFile(file);if(info.size>limit)throw Error('Portable backup exceeds safe bounds.');return JSON.parse(await fs.readFile(file,'utf8'));}
export async function openPortablePackage(backupFile,keyFile){
 const envelope=await json(backupFile,128*1024*1024),secret=await json(keyFile,1024);
 exact(envelope,['manifest','iv','tag','ciphertext']);exact(secret,['version','backupId','key']);
 const m=envelope.manifest;exact(m,['version','policy','backupId','sourceProjectId','createdAt','contentSha256']);
 if(m.version!==1||m.policy!==PORTABLE_POLICY||!isProjectId(m.backupId)||!isProjectId(m.sourceProjectId)||!Number.isFinite(Date.parse(m.createdAt))||!/^[a-f0-9]{64}$/.test(m.contentSha256)||secret.version!==1||secret.backupId!==m.backupId||!/^[a-f0-9]{64}$/.test(secret.key)||!/^[a-f0-9]{24}$/.test(envelope.iv)||!/^[a-f0-9]{32}$/.test(envelope.tag)||typeof envelope.ciphertext!=='string')throw Error('Portable backup identity or format mismatch.');
 const encrypted=Buffer.from(envelope.ciphertext,'base64');if(encrypted.length>96*1024*1024||encrypted.toString('base64')!==envelope.ciphertext)throw Error('Invalid portable ciphertext.');
 const key=Buffer.from(secret.key,'hex');let clear;
 try{const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(envelope.iv,'hex'));decipher.setAAD(Buffer.from(JSON.stringify(m)));decipher.setAuthTag(Buffer.from(envelope.tag,'hex'));clear=Buffer.concat([decipher.update(encrypted),decipher.final()]);if(hash(clear)!==m.contentSha256)throw Error('Portable backup integrity failed.');const content=JSON.parse(clear.toString('utf8'));exact(content,['metadata','files']);portableMetadata(content.metadata);return {manifest:m,...content};
 }catch{throw Error('Portable backup or recovery key is invalid; nothing imported.');}finally{key.fill(0);clear?.fill(0);}
}
export async function writePortableExclusive(file,value){const handle=await fs.open(file,'wx',0o600);try{await handle.writeFile(JSON.stringify(value));await handle.sync();}finally{await handle.close();}}
