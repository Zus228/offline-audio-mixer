const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const code=html.match(/<script id="mix-core">([\s\S]*?)<\/script>/)[1];
const mixer=vm.runInNewContext(code+'\nMixer;', {ArrayBuffer,DataView});
function p(x){return JSON.parse(JSON.stringify(x));}
test('uses short-track crossfade without three-way overlaps',()=>{
  const plan=mixer.timeline([100,30,100],55,1000);
  assert.deepEqual(p(plan),{frames:200,clips:[
    {index:0,start:0,end:100,fadeIn:0,fadeOut:15},
    {index:1,start:85,end:115,fadeIn:15,fadeOut:15},
    {index:2,start:100,end:200,fadeIn:15,fadeOut:0}
  ]});
  for(let n=0;n<plan.frames;n++){
    const gains=plan.clips.filter(c=>c.start<=n&&n<c.end).map(c=>mixer.weight(c,n));
    assert(gains.length<=2);
    assert(Math.abs(gains.reduce((sum,g)=>sum+g,0)-1)<1e-12);
  }
});
test('repeats and reaches exactly 30 min rather than exceeding WAV size',()=>{
  const rate=44100, max=rate*30*60, plan=mixer.timeline([rate*25,rate*37],rate*2,max,true);
  assert.equal(plan.frames,max);
  assert.equal(plan.clips.at(-1).end,max);
  assert(plan.clips.length>30);
  const header=Buffer.from(mixer.wavHeader(plan.frames,rate));
  assert.equal(header.readUInt32LE(40),317520000);
  assert.equal(header.readUInt32LE(4),317520036);
  assert.equal(header.readUInt32LE(24),rate);
  assert.equal(header.toString('ascii',0,4),'RIFF');
  assert.equal(header.toString('ascii',8,12),'WAVE');
  assert.equal(header.toString('ascii',36,40),'data');
});
test('sums stereo transition, avoids clipping, and renders identical output in blocks',()=>{
  const plan=mixer.timeline([100,100],30,1000);
  const samples=(v)=>Float32Array.from({length:100},()=>v);
  const render=mixer.renderer([{left:samples(.2),right:samples(.1)},{left:samples(.8),right:samples(.5)}],plan,100);
  const pcm=Buffer.from(render(0,plan.frames));
  assert.equal(pcm.readInt16LE(0),0);
  assert.equal(pcm.readInt16LE(pcm.length-2),0);
  assert(Math.abs(pcm.readInt16LE(85*4)-16384)<=1);
  assert(Math.abs(pcm.readInt16LE(85*4+2)-9830)<=1);
  assert.deepEqual(Buffer.concat([Buffer.from(render(0,81)),Buffer.from(render(81,plan.frames-81))]),pcm);
  assert.equal(mixer.toPCM(2),32767);
  assert.equal(mixer.toPCM(-2),-32768);
  assert.equal(mixer.toPCM(NaN),0);
});
test('rejects invalid limits and makes a one-pass, zero-crossfade list',()=>{
  assert.throws(()=>mixer.timeline([0],1,99));
  assert.throws(()=>mixer.wavHeader(0,44100));
  const plan=mixer.timeline([100,80],0,99);
  assert.equal(plan.frames,99);
  assert.equal(plan.clips.length,1);
});

