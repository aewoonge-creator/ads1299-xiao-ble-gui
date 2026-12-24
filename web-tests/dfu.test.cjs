const test=require('node:test');
const assert=require('node:assert/strict');
const D=require('../web/dfu.js');
const response=(request,body)=>{
  const p=D.encode(body), r=new Uint8Array(8+p.length);
  r.set(request.slice(0,8)); r[0]++; r[2]=p.length>>8; r[3]=p.length; r.set(p,8); return r;
};
test('CBOR decodes Zephyr indefinite maps and preserves byte strings',()=>{
  const bytes=Uint8Array.of(0xbf,0x63,105,109,103,0x9f,0x01,0x02,0xff,0xff);
  assert.deepEqual(Array.from(D.decode(bytes).img),[1,2]);
  const value=D.decode(D.encode({off:70000,data:Uint8Array.of(0,255),confirm:false}));
  assert.equal(value.off,70000); assert.deepEqual(value.data,Uint8Array.of(0,255)); assert.equal(value.confirm,false);
  assert.throws(()=>D.decode(Uint8Array.of(0x63,65)),/Truncated/);
});
test('SMP serial framing survives arbitrary byte fragmentation and interleaved text',()=>{
  assert.equal(D.crc16(new TextEncoder().encode('123456789')),0x31c3);
  const packet=Uint8Array.from({length:600},(_,i)=>i&255), received=[],text=[];
  const decoder=new D.SerialDecoder(p=>received.push(p),s=>text.push(s));
  const frames=D.serialFrames(packet);
  decoder.feed(new TextEncoder().encode('PONG\n'));
  for(const frame of frames) for(const b of frame) decoder.feed(Uint8Array.of(b));
  assert.deepEqual(received,[packet]); assert.deepEqual(text,['PONG\n']);
  const bad=D.serialFrames(Uint8Array.of(0,0,0,0,0,0,0,0)); bad[0][5]=bad[0][5]===65?66:65;
  assert.throws(()=>decoder.feed(bad[0]),/CRC|length/);
});
test('SMP ignores unrelated response and reassembles BLE notifications',async()=>{
  let req;
  const c=new D.Client(async p=>{req=p;});
  const pending=c.list();
  const wrong=response(req,{images:[]}); wrong[7]=9; c.feed(wrong);
  assert.ok(c.pending);
  const reply=response(req,{images:[{slot:0,active:true,hash:Uint8Array.of(1,2)}]});
  for(let i=0;i<reply.length;i+=3)c.feed(reply.slice(i,i+3));
  assert.equal((await pending).images[0].active,true);
});
test('SMP propagates device errors and disconnect without retry',async()=>{
  let writes=0;
  const c=new D.Client(async p=>{writes++;c.feed(response(p,{rc:8}));});
  await assert.rejects(c.list(),/SMP error/); assert.equal(writes,1);
  const x=new D.Client(async()=>{}); const p=x.list(); x.close(); await assert.rejects(p,/closed/);
});
test('write failure rejects request and releases transaction lock',async()=>{
  const c=new D.Client(async()=>{throw new Error('USB unplugged');});
  await assert.rejects(c.list(),/USB unplugged/); assert.equal(c.pending,null);
});
function signedFixture() {
  const data=new Uint8Array(32+600+4+36+68), v=new DataView(data.buffer);
  v.setUint32(0,0x96f3b83d,true);v.setUint16(8,32,true);v.setUint32(12,600,true);
  v.setUint16(632,0x6907,true);v.setUint16(634,108,true);
  data[636]=0x10;v.setUint16(638,32,true);data.fill(0x5a,640,672);
  data[672]=0x22;v.setUint16(674,64,true);return data;
}
test('upload checks every offset and slot image hash before test boot',async()=>{
  const data=signedFixture(), hash=D.readImageHash(data), offsets=[];
  const c=new D.Client(async p=>{
    const body=D.decode(p.slice(8)); let result;
    if(p[7]===1){ offsets.push(body.off); result={off:body.off+body.data.length}; }
    else result={images:[{slot:1,hash}]};
    c.feed(response(p,result));
  });
  assert.deepEqual(await c.upload(data),hash);assert.deepEqual(offsets,[0,256,512]);
  const bad=new D.Client(async p=>bad.feed(response(p,{off:0})));
  await assert.rejects(bad.upload(data),/offset/);
  assert.throws(()=>D.readImageHash(new Uint8Array(60)),/MCUboot/);
});
