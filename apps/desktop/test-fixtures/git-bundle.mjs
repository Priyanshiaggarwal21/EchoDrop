import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
export function bundleFixture(){
 const hash=b=>createHash('sha1').update(b).digest(),tree=hash(Buffer.from('tree 0\0'));
 const body=Buffer.from('tree '+tree.toString('hex')+'\nauthor Test <fixture@invalid> 1 +0000\ncommitter Test <fixture@invalid> 1 +0000\n\nFixture\n');
 const id=hash(Buffer.concat([Buffer.from('commit '+body.length+'\0'),body])).toString('hex');
 function pack(type,bytes){let n=bytes.length,first=type*16+(n%16),header=[];n=Math.floor(n/16);while(n){header.push(first|128);first=n%128;n=Math.floor(n/128);}header.push(first);return Buffer.concat([Buffer.from(header),deflateSync(bytes)]);}
 const data=Buffer.concat([Buffer.from('PACK\0\0\0\x02\0\0\0\x02','binary'),pack(1,body),pack(2,Buffer.alloc(0))]);
 return {id,bytes:Buffer.concat([Buffer.from('# v2 git bundle\n'+id+' HEAD\n\n'),data,hash(data)])};
}