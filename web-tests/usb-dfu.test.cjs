const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../web');
const server=http.createServer((req,res)=>{const file=path.join(root,req.url==='/'?'index.html':req.url.split('?')[0]);try{res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(file));}catch{res.writeHead(404).end();}});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
 const page=await browser.newPage({viewport:{width:1440,height:1050}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  const state=window.fixture={opened:0,closed:0,armed:false,button:false,confirmed:false,offset:0,reset:false,adc:true,commands:[],smp:[]};
  let sink,decoder,port,regs=[0x3e,0x96,0xc0,0xe0,0,...Array(8).fill(0x60),...Array(11).fill(0)];
  const hash=new Uint8Array(32).fill(0x42);
  const emit=bytes=>{for(let n=0;n<bytes.length;n+=11)sink.enqueue(bytes.slice(n,n+11));};
  const images=()=>({images:[{slot:0,active:true,confirmed:state.confirmed,hash},...(state.offset?[{slot:1,active:false,hash}]:[])]});
  Object.defineProperty(navigator,'serial',{value:{async requestPort(){
   port={async open(){state.opened++;this.readable=new ReadableStream({start(c){sink=c;}});this.writable=new WritableStream({write(bytes){decoder.feed(bytes);}});
    decoder=new EegDfu.SerialDecoder(bytes=>{
     const body=EegDfu.decode(bytes.slice(8)),group=(bytes[4]<<8)|bytes[5],id=bytes[7],op=bytes[0];state.smp.push([op,group,id]);let reply={};
     if(op===2&&!state.armed)reply={rc:8};
     else if(group===1&&id===1){assertOffset(body.off,state.offset);state.offset+=body.data.length;reply={off:state.offset};}
     else if(group===1&&id===0){if(op===2&&body.confirm)state.confirmed=true;reply=images();}
     else if(group===0&&id===5)state.reset=true;
     const payload=EegDfu.encode(reply),packet=new Uint8Array([op+1,0,payload.length>>8,payload.length&255,bytes[4],bytes[5],bytes[6],id,...payload]);
     for(const frame of EegDfu.serialFrames(packet))emit(frame);
    },line=>{
     const b=ADS.decodeSerialPacket(line),op=b[2];state.commands.push(Array.from(b));let status=0;
     if(op===6){status=state.button?0:7;state.armed=!status;}
     if(op===7)state.armed=false;
     if(op===1&&!state.adc)status=3;
     if(op===2)regs[b[3]]=b[4];
     emit(ADS.serialPacket(new Uint8Array([0xac,1,b[1],op,status,...(!status&&[1,2,5].includes(op)?regs:[])])));
    });
   },async close(){if(this.readable.locked||this.writable.locked)throw Error('Port still locked');state.closed++;}};return port;
  }}});
  function assertOffset(a,b){if(a!==b)throw Error('Upload offset mismatch');}
  window.emitUsb=(n,rate=6)=>{for(let i=0;i<n;i++){const b=new Uint8Array(35);b.set([0xa9,1,1,rate]);new DataView(b.buffer).setUint32(4,i,true);b[8]=0xc0;b[11]=0x80;b[14]=0x7f;b[15]=0xff;b[16]=0xff;emit(ADS.serialPacket(b));}};
  window.corruptUsb=()=>emit(new TextEncoder().encode('@AAAAAA==\n'));
 });
 await page.goto('http://127.0.0.1:'+server.address().port+'/');
 await page.click('#connect-usb');await page.waitForFunction(()=>!document.querySelector('#acquire').disabled);
 await page.fill('#duration','0.128');await page.click('#acquire');await page.evaluate(()=>emitUsb(32));await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Stopped'));
 await page.locator('.dfu-panel summary').click();
 await page.click('#dfu-arm');await page.waitForFunction(()=>document.querySelector('#dfu-status').textContent.includes('USER'));assert.equal(await page.locator('#acquire').isDisabled(),false);
 await page.evaluate(()=>fixture.button=true);await page.click('#dfu-arm');await page.waitForFunction(()=>document.querySelector('#dfu-status').textContent.includes('허용됨'));assert.equal(await page.locator('#acquire').isDisabled(),true);
 await page.click('#dfu-list');await page.waitForFunction(()=>document.querySelector('#dfu-status').textContent.includes('images'));
 await page.click('#dfu-confirm');await page.waitForFunction(()=>document.querySelector('#dfu-status').textContent.includes('확인 완료'));assert.equal(await page.evaluate(()=>fixture.confirmed),true);
 // A synthetic signed-image-shaped fixture only tests the upload workflow. It cannot boot.
 const bin=Buffer.alloc(32+300+4+36+5);bin.writeUInt32LE(0x96f3b83d,0);bin.writeUInt16LE(32,8);bin.writeUInt32LE(300,12);bin.writeUInt16LE(0x6907,332);bin.writeUInt16LE(45,334);bin[336]=0x10;bin.writeUInt16LE(32,338);bin.fill(0x42,340,372);bin[372]=0x22;bin.writeUInt16LE(1,374);bin[376]=1;
 await page.setInputFiles('#dfu-file',{name:'test-only.bin',mimeType:'application/octet-stream',buffer:bin});await page.click('#dfu-upload');await page.waitForFunction(()=>fixture.reset&&fixture.closed===1);assert.equal(await page.evaluate(()=>fixture.offset),bin.length);
 await page.click('#connect-usb');await page.waitForFunction(()=>!document.querySelector('#acquire').disabled);
 // All seven ADC rates are selectable; high-rate acquisition sends a bounded burst request.
 await page.getByRole('button',{name:'ADC Register',exact:true}).click();await page.getByRole('button',{name:'Channel Registers',exact:true}).click();
 await page.locator('select.reg-control').nth(2).selectOption('0');await page.waitForFunction(()=>document.querySelector('#rate').textContent==='16000 SPS'&&!document.querySelector('#acquire').disabled);
 await page.fill('#duration','0.002');await page.click('#acquire');assert.ok(await page.evaluate(()=>fixture.commands.some(b=>b[2]===3&&b.length===7&&b[3]===32)));await page.evaluate(()=>emitUsb(32,0));await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Stopped'));
 await page.getByRole('button',{name:'ADC Register',exact:true}).click();await page.getByRole('button',{name:'GPIO and OTHER Registers',exact:true}).click();await page.getByLabel('Conversion mode').selectOption('1');await page.waitForFunction(()=>!document.querySelector('#acquire').disabled);await page.fill('#duration','1');await page.click('#acquire');await page.evaluate(()=>emitUsb(1,0));await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('1 samples/ch'));assert.ok(await page.evaluate(()=>fixture.commands.some(b=>b[2]===2&&b[3]===23&&(b[4]&8))));
 await page.getByRole('button',{name:'ADC Register',exact:true}).click();await page.getByLabel('Conversion mode').selectOption('0');await page.waitForFunction(()=>!document.querySelector('#acquire').disabled);
 await page.click('#continuous');await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('CONTINUOUS requires'));
 // ADC absent still permits connection and DFU; acquisition stays disabled.
 assert.equal(await page.evaluate(()=>fixture.closed),1);await page.click('#disconnect');await page.waitForFunction(()=>fixture.closed===2);await page.evaluate(()=>fixture.adc=false);await page.click('#connect-usb');await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('ADC unavailable'));assert.equal(await page.locator('#acquire').isDisabled(),true);assert.equal(await page.locator('#dfu-arm').isDisabled(),false);assert.equal(await page.locator('.device-reset').isDisabled(),false);
 await page.click('#disconnect');await page.waitForFunction(()=>fixture.closed===3);await page.evaluate(()=>fixture.adc=true);
 await page.click('#connect-usb');await page.waitForFunction(()=>!document.querySelector('#acquire').disabled);await page.evaluate(()=>corruptUsb());await page.waitForFunction(()=>fixture.closed===4);
 assert.deepEqual(errors,[]);console.log('USB/DFU browser workflow passed: CRC framing, acquisition, USER denial, arm, image list/confirm, chunk upload/test/reset, high-rate burst, ADC-absent DFU, corruption disconnect, four port closes.');
 await page.screenshot({path:path.resolve(__dirname,'../usb-dfu-preview.png'),fullPage:true});
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
