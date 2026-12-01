export function browserPreviewAccess(value,{hostname,port,entry,now=Date.now()}){
 if(typeof entry!=='string'||!/^[^/\\\x00-\x1f<>:"|?*]+\.html?$/i.test(entry)||entry.startsWith('.'))throw Error('Use a plain HTML entry filename.');
 if(!Number.isInteger(port)||port<1||port>65535||!Number.isFinite(value?.expiresAt)||value.expiresAt<=now||value.expiresAt>now+6*60000)throw Error('Preview access is expired or its service is unavailable.');
 const url=new URL(value.url);
 if(url.protocol!=='http:'||url.hostname!==hostname||Number(url.port||80)!==port||url.username||url.password||url.search||url.hash||!/^\/p\/[a-f0-9]{64}\/$/.test(url.pathname))throw Error('Unexpected preview address.');
 url.pathname+=encodeURIComponent(entry);return {url:url.href,expiresAt:value.expiresAt};
}
