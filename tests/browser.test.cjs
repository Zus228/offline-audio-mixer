const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
function wav(value) {
  const rate=44100, frames=rate*2, width=2;
  const buf=Buffer.alloc(44+frames*width);
  buf.write('RIFF',0);buf.writeUInt32LE(buf.length-8,4);buf.write('WAVEfmt ',8);
  buf.writeUInt32LE(16,16);buf.writeUInt16LE(1,20);buf.writeUInt16LE(1,22);
  buf.writeUInt32LE(rate,24);buf.writeUInt32LE(rate*width,28);buf.writeUInt16LE(width,32);buf.writeUInt16LE(16,34);
  buf.write('data',36);buf.writeUInt32LE(frames*width,40);
  for(let frame=0;frame<frames;frame++)buf.writeInt16LE(value,44+frame*width);
  return buf;
}
test('reads local WAVs with network off, previews and exports the crossfade as WAV',{skip:!process.env.PLAYWRIGHT_MODULE},async()=>{
  const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mixer-browser-test.'));
  try{
    const context=await browser.newContext({offline:true,acceptDownloads:true});
    const page=await context.newPage();
    const errors=[], external=[];
    page.on('pageerror',e=>errors.push(String(e)));
    page.on('request',r=>{if(/^https?:/.test(r.url()))external.push(r.url());});
    await page.goto(pathToFileURL(path.resolve(__dirname,'..','index.html')).href);
    await page.locator('#files').setInputFiles([
      {name:'tone-a.wav',mimeType:'audio/wav',buffer:wav(6553)},
      {name:'tone-b.wav',mimeType:'audio/wav',buffer:wav(-19660)}
    ]);
    await page.waitForFunction(()=>document.querySelectorAll('#tracks > li').length===2);
    await page.getByRole('button',{name:'Выше: tone-b.wav'}).click();
    assert.match(await page.locator('#tracks > li').first().textContent(),/tone-b/);
    await page.getByRole('button',{name:'Выше: tone-a.wav'}).click();
    await page.locator('#fade').fill('0.5');await page.locator('#fade').press('Tab');
    await page.locator('#play').click();
    await page.waitForFunction(()=>document.querySelector('#play').textContent==='Пауза');
    await page.waitForFunction(()=>Number(document.querySelector('#seek').value)>.1);
    await page.locator('#play').click();
    await page.locator('#stop').click();
    assert.equal(await page.locator('#seek').inputValue(),'0');
    await page.locator('#export').click();
    await page.locator('#download').waitFor();
    const downloadPromise=page.waitForEvent('download');
    await page.locator('#download').click();
    const download=await downloadPromise;
    const out=path.join(tmp,'out.wav');await download.saveAs(out);
    const result=fs.readFileSync(out),rate=result.readUInt32LE(24);
    assert.equal(result.toString('ascii',0,4),'RIFF');
    assert.equal(result.readUInt16LE(22),2);
    assert.equal(result.readUInt32LE(40)/4/rate,3.5);
    function sample(t,ch=0){return result.readInt16LE(44+Math.round(t*rate)*4+ch*2);}
    assert(Math.abs(sample(.5)-6553)<=2);
    assert(Math.abs(sample(1.75)-(-6553))<=2);
    assert(Math.abs(sample(2.5)-(-19659))<=3);
    assert.equal(sample(.5,0),sample(.5,1));
    assert.deepEqual(errors,[]);
    assert.deepEqual(external,[]);
  }finally{await browser.close();fs.rmSync(tmp,{recursive:true,force:true});}
});

