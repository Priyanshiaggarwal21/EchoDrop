import {safeContentName} from '../../../packages/transfer/secure-content.mjs';
import {access,owner} from './browser-workspace.mjs';
import {contextAccess} from '../../../packages/core/collaboration.mjs';

export const imageLimit=4*1024*1024;
const textLimit=256*1024, outputLimit=16*1024*1024;
const ext=path=>path.split('.').pop()?.toLowerCase();
const imageTypes={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg'};
const privatePart=/^(?:[._]|node_modules$|private(?:\.|$)|secrets?(?:\.|$)|credentials?(?:\.|$)|config(?:\.|$)|.*\.(?:private|secret)\.)/i;
const ensure=(condition,message)=>{if(!condition)throw Error(message);};
export function previewSizeLimit(path){
 const parts=path.split('/');
 ensure(path.length<=512&&parts.length<=16&&!parts.some(part=>privatePart.test(part)||!safeContentName(part)),'Private or unsafe preview path.');
 const type=ext(path);
 if(Object.hasOwn(imageTypes,type))return imageLimit;
 ensure(['html','htm','css'].includes(type),'Unsupported preview file type.');
 return textLimit;
}
export async function authorizePreview(projectId,contextId){
 const s=await access();owner(s,projectId);
 if(contextId!==undefined)ensure(contextAccess(s.collaboration,projectId,contextId,s.collaboration.localPrincipalId).canRead,'Preview context access denied.');
}
export function selectPreviewFiles(files){
 ensure(files.length<=256,'Select at most 256 files.');
 const entries=new Map();
 for(const file of files){
  const path=file.webkitRelativePath||file.name;
  if(!/\.(?:html?|css|png|jpe?g)$/i.test(path)||path.split('/').some(part=>privatePart.test(part)))continue;
  previewSizeLimit(path);ensure(!entries.has(path),'Ambiguous preview filename.');
  entries.set(path,async()=>file);
 }
 ensure(entries.size,'Select supported HTML, CSS, PNG or JPEG files.');return entries;
}
function relative(base,reference){
 if(typeof reference!=='string'||!reference||reference.startsWith('/')||/[\\:%?#\x00-\x1f]/.test(reference))return null;
 const path=base.split('/');path.pop();
 for(const part of reference.split('/')){
  if(part==='..'){if(!path.length)return null;path.pop();}
  else if(part&&part!=='.')path.push(part);
 }
 return path.join('/');
}
const escape=text=>String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tags=new Set('main header footer nav section article aside div span p h1 h2 h3 h4 h5 h6 ul ol li dl dt dd blockquote pre code strong em b i u small s sub sup br hr figure figcaption table caption thead tbody tfoot tr th td details summary img a'.split(' '));
const properties=new Set('display position top bottom left right width height min-width min-height max-width max-height margin margin-left margin-right margin-top margin-bottom padding padding-left padding-right padding-top padding-bottom box-sizing border border-radius border-width border-style border-color color background-color font-size font-family font-style font-weight line-height letter-spacing text-align text-decoration text-transform white-space overflow overflow-wrap gap row-gap column-gap flex flex-direction flex-wrap align-items align-content justify-content grid-template-columns grid-template-rows grid-column grid-row opacity box-shadow list-style-type object-fit vertical-align'.split(' '));
const plainValue=/^[\w\s.,#%+"'*/()-]{1,256}$/;
const safeFunctions=new Set(['rgb','rgba','hsl','hsla','calc','min','max','clamp','repeat','minmax','fit-content']);
const csp="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; font-src 'none'; media-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'";
function dimensions(bytes,type){
 const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(type==='image/png'){
  ensure(bytes.length>=24&&data.getUint32(0)===0x89504e47&&data.getUint32(4)===0x0d0a1a0a&&data.getUint32(12)===0x49484452,'Invalid PNG image.');
  return [data.getUint32(16),data.getUint32(20)];
 }
 ensure(bytes[0]===255&&bytes[1]===216,'Invalid JPEG image.');
 for(let i=2;i+8<bytes.length;){
  ensure(bytes[i++]===255,'Invalid JPEG segment.');
  while(bytes[i]===255)i++;
  const marker=bytes[i++],size=data.getUint16(i);
  if([192,193,194].includes(marker))return [data.getUint16(i+5),data.getUint16(i+3)];
  ensure(size>=2&&marker!==218,'Unsupported JPEG encoding.');i+=size;
 }
 throw Error('Missing JPEG dimensions.');
}
export async function renderPreview(entries,entry,guard){
 await guard();
 const images=new Map(),texts=new Map(),warnings=new Set(),css=[];
 let bytesRead=0,pixels=0,length=0,nodes=0,rules=0;
 const budget=n=>{length+=n;ensure(length<=outputLimit,'Rendered preview exceeds 16 MiB.');};
 async function read(path){
  await guard();ensure(entries.has(path),'Selected entry is unavailable.');
  const file=await entries.get(path)();
  ensure(file instanceof Blob&&file.size<=previewSizeLimit(path),'Preview file exceeds its size limit.');
  bytesRead+=file.size;ensure(bytesRead<=8*1024*1024,'Referenced files exceed 8 MiB.');
  return new Uint8Array(await file.arrayBuffer());
 }
 async function text(path){
  if(!texts.has(path))texts.set(path,new TextDecoder('utf-8',{fatal:true}).decode(await read(path)));
  return texts.get(path);
 }
 async function raster(path){
  if(!entries.has(path)||!Object.hasOwn(imageTypes,ext(path??''))){warnings.add('Unavailable or external images were omitted.');return '';}
  if(!images.has(path)){
   const b=await read(path),type=imageTypes[ext(path)],[w,h]=dimensions(b,type);
   pixels+=w*h;ensure(w>0&&h>0&&w*h<=12000000&&pixels<=24000000,'Image dimensions exceed the preview limit.');
   const uri=await new Promise((ok,fail)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>fail(Error('Cannot read selected image.'));r.readAsDataURL(new Blob([b],{type}));});
   const img=new Image();img.src=uri;await img.decode();images.set(path,uri);
  }
  const uri=images.get(path);budget(uri.length);return uri;
 }
 async function declarations(style,path){
  const result=[];
  for(const prop of style){
   const value=style.getPropertyValue(prop).trim();
   if(prop==='background-image'){
    const match=/^url\("([^"]+)"\)$/.exec(value);const uri=match&&await raster(relative(path,match[1]));
    if(uri)result.push('background-image:url("'+uri+'")');continue;
   }
   if(properties.has(prop)&&plainValue.test(value)&&Array.from(value.matchAll(/([\w-]+)\s*\(/g),m=>m[1].toLowerCase()).every(f=>safeFunctions.has(f)))
    result.push(prop+':'+value+(style.getPropertyPriority(prop)?' !important':''));
  }
  return result.join(';');
 }
 async function sheet(source,path){
  const parsed=new CSSStyleSheet();parsed.replaceSync(source);
  for(const rule of parsed.cssRules){
   ensure(++rules<=1500,'Too many CSS rules.');
   if(rule.type!==CSSRule.STYLE_RULE||!/^[\w\s.#:>+~*(),=\[\]"'-]{1,300}$/.test(rule.selectorText))continue;
   css.push(rule.selectorText+'{'+await declarations(rule.style,path)+'}');
  }
 }
 async function node(n,depth){
  ensure(++nodes<=6000&&depth<=64,'HTML complexity exceeds preview limits.');
  if(n.nodeType===3)return escape(n.data);
  if(n.nodeType!==1||n.namespaceURI!=='http://www.w3.org/1999/xhtml')return '';
  const tag=n.localName;
  if(tag==='style'){await sheet(n.textContent,entry);return '';}
  if(tag==='link'){
   if(n.getAttribute('rel')?.toLowerCase()==='stylesheet'){
    const path=relative(entry,n.getAttribute('href'));
    if(entries.has(path)&&ext(path)==='css')await sheet(await text(path),path);
    else warnings.add('Unavailable or external stylesheets were omitted.');
   }
   return '';
  }
  if(!tags.has(tag))return '';
  const attrs=[];
  for(const key of ['id','class','title','alt','dir','lang','colspan','rowspan','width','height']){
   const v=n.getAttribute(key);if(v&&v.length<=256)attrs.push(key+'="'+escape(v)+'"');
  }
  if(n.hasAttribute('style'))attrs.push('style="'+escape(await declarations(n.style,entry))+'"');
  if(tag==='img'){
   const src=await raster(relative(entry,n.getAttribute('src')));
   if(src)attrs.push('src="'+src+'"');
  }
  const start='<'+tag+' '+attrs.join(' ')+'>';
  if(['img','hr','br'].includes(tag))return start;
  let children='';for(const child of n.childNodes)children+=await node(child,depth+1);
  return start+children+'</'+tag+'>';
 }
 let body='';
 if(ext(entry)==='css')body='<pre>'+escape(await text(entry))+'</pre>';
 else if(Object.hasOwn(imageTypes,ext(entry)))body='<img alt="Selected image" src="'+await raster(entry)+'">';
 else{
  ensure(/\.html?$/i.test(entry),'Choose a supported entry.');
  // Template contents stay inert, including image loads, while rebuilding the allowed nodes.
  const template=document.createElement('template');template.innerHTML=await text(entry);
  for(const child of template.content.childNodes)body+=await node(child,0);
 }
 await guard();
 const html='<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+csp+'"><meta name="referrer" content="no-referrer"><style>'+css.join('\n')+'</style></head><body>'+body+'</body></html>';
 ensure(html.length<=outputLimit,'Rendered preview exceeds 16 MiB.');return {html,warnings:[...warnings]};
}
