const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

function runtime(){
 const calls=[];let audioCreated=0;
 const context=vm.createContext({Number,Promise,Map,Error,Float32Array,ArrayBuffer,setTimeout,clearTimeout,navigator:{},EchoDropBootstrap:{parse:()=>({})},
  Worker:class{postMessage(data){calls.push(data);queueMicrotask(()=>this.onmessage({data:{id:data.id,...(data.type==='encode'?{waveform:new Float32Array([0,.1,0]).buffer}:{ready:true})}}));}terminate(){calls.push('terminated');}},WebAssembly:{},
  AudioContext:class{constructor(){audioCreated++;this.sampleRate=48000;}resume(){return Promise.resolve();}close(){return Promise.resolve();}createBuffer(){return{copyToChannel(){}};}createBufferSource(){return{connect(){},start(){calls.push('played');},stop(){calls.push('stopped');}};}createGain(){const gain={value:0};calls.push({gain});return{gain,connect(){}};}}
 });
 context.globalThis=context;vm.runInContext(fs.readFileSync(path.join(__dirname,'onboarding/browser.js'),'utf8'),context);
 return {api:context.EchoDropOnboarding,calls,audioCreated:()=>audioCreated};
}
test('no audio starts without explicit consent and bounded mode/volume',async()=>{
 const r=runtime();assert.equal(r.audioCreated(),0);
 for(const options of [undefined,{consent:false,mode:'audible',gain:.2},{consent:true,mode:'auto',gain:.2},{consent:true,mode:'audible',gain:1},{consent:true,mode:'audible',gain:NaN}])await assert.rejects(r.api.transmit('payload',()=>{},new AbortController().signal,()=>{},options),/consent/);
 assert.equal(r.audioCreated(),0);
});
test('approved near-ultrasonic and audible selections use exact selected gain and never auto-switch',async()=>{
 for(const mode of ['near-ultrasonic','audible']){const r=runtime(),signal=new AbortController();const stop=await r.api.transmit('payload',()=>{},signal.signal,()=>{},{consent:true,mode,gain:.15});assert.deepEqual(r.calls.filter(x=>x?.type==='encode').map(x=>x.mode),[mode]);assert.equal(r.calls.find(x=>x?.gain).gain.value,.15);assert(r.calls.includes('played'));stop();assert(r.calls.includes('stopped'));}
});
test('pre-cancelled playback and insecure microphone capture allocate no audio',async()=>{
 const r=runtime(),signal=new AbortController();signal.abort();await assert.rejects(r.api.transmit('payload',()=>{},signal.signal,()=>{},{consent:true,mode:'audible',gain:.2}),/stopped/);await assert.rejects(r.api.listen(()=>{},()=>{},new AbortController().signal),/Microphone/);assert.equal(r.audioCreated(),0);
});
