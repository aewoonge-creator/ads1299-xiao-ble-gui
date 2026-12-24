/* MCUboot / MCUmgr SMP v1 client. No signature verification is bypassed: the
 * bootloader validates the signed image. No automatic retry after ambiguous I/O. */
(function(root) {
  'use strict';
  const SERVICE = '8d53dc1d-1db7-4cd3-868b-8a527460aa84';
  const CHARACTERISTIC = 'da2e7828-fbce-4e01-ae9e-261174997c48';
  const concat = (...arrays) => {
    const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
    let p = 0; for (const a of arrays) { out.set(a, p); p += a.length; } return out;
  };
  function encode(value) {
    function head(type, n) {
      if (n < 24) return Uint8Array.of(type * 32 + n);
      if (n < 256) return Uint8Array.of(type * 32 + 24, n);
      if (n < 65536) return Uint8Array.of(type * 32 + 25, n >> 8, n);
      return Uint8Array.of(type * 32 + 26, n >>> 24, n >>> 16, n >>> 8, n);
    }
    if (typeof value === 'boolean') return Uint8Array.of(value ? 245 : 244);
    if (Number.isInteger(value) && value >= 0) return head(0, value);
    if (value instanceof Uint8Array) return concat(head(2, value.length), value);
    if (typeof value === 'string') { const b = new TextEncoder().encode(value); return concat(head(3, b.length), b); }
    if (Array.isArray(value)) return concat(head(4, value.length), ...value.map(encode));
    if (value && typeof value === 'object') {
      const entries = Object.entries(value);
      return concat(head(5, entries.length), ...entries.flatMap(([k,v]) => [encode(k), encode(v)]));
    }
    throw new Error('Unsupported CBOR value');
  }
  function decode(bytes) {
    let p = 0;
    const take = n => { if (p + n > bytes.length) throw new Error('Truncated CBOR'); const b = bytes.slice(p, p+n); p += n; return b; };
    function item(depth = 0) {
      if (depth > 20) throw new Error('CBOR nesting');
      const first = take(1)[0], type = first >> 5, ai = first & 31;
      if (first === 244 || first === 245) return first === 245;
      if (first === 246) return null;
      let n = ai;
      if (ai >= 24 && ai <= 26) { n = 0; for (const b of take(1 << (ai - 24))) n = n * 256 + b; }
      else if (ai >= 27 && ai !== 31) throw new Error('Unsupported CBOR length');
      if (ai === 31 && type !== 4 && type !== 5) throw new Error('Unsupported indefinite CBOR');
      if (type === 0) return n;
      if (type === 1) return -1 - n;
      if (type === 2) return take(n);
      if (type === 3) return new TextDecoder().decode(take(n));
      if (type === 4 || type === 5) {
        const result = type === 4 ? [] : Object.create(null);
        let i = 0;
        while (ai === 31 ? bytes[p] !== 255 : i < n) {
          const key = item(depth + 1);
          if (type === 4) result.push(key); else result[key] = item(depth + 1);
          i++;
        }
        if (ai === 31) take(1);
        return result;
      }
      throw new Error('Unsupported CBOR type');
    }
    const value = item();
    if (p !== bytes.length) throw new Error('Trailing CBOR bytes');
    return value;
  }
  function crc16(data) {
    let crc = 0;
    for (const b of data) { crc ^= b << 8; for (let i=0;i<8;i++) crc = ((crc << 1) ^ ((crc & 0x8000) ? 0x1021 : 0)) & 65535; }
    return crc;
  }
  const base64 = bytes => btoa(String.fromCharCode(...bytes));
  function serialFrames(packet) {
    const crc = crc16(packet), len = packet.length + 2;
    const data = concat(Uint8Array.of(len >> 8, len), packet, Uint8Array.of(crc >> 8, crc));
    const frames = [];
    for (let i=0; i<data.length; i+=90) frames.push(concat(Uint8Array.of(i ? 4 : 6, i ? 20 : 9), new TextEncoder().encode(base64(data.slice(i,i+90)) + '\n')));
    return frames;
  }
  class SerialDecoder {
    constructor(packet, text) { this.packet=packet; this.text=text; this.line=[]; this.partial=new Uint8Array(); this.expected=0; }
    feed(bytes) {
      for (const b of bytes) {
        this.line.push(b);
        if (this.line.length > 4096) { this.line=[]; this.partial=new Uint8Array(); this.expected=0; throw new Error('Serial line overflow'); }
        if (b !== 10) continue;
        const line = Uint8Array.from(this.line); this.line=[];
        const start=line[0]===6 && line[1]===9, more=line[0]===4 && line[1]===20;
        if (!start && !more) { this.text(new TextDecoder().decode(line)); continue; }
        const raw=Uint8Array.from(atob(new TextDecoder().decode(line.slice(2)).trim()), c=>c.charCodeAt(0));
        if (start) {
          if (raw.length<2) throw new Error('Short SMP frame');
          this.expected=(raw[0]<<8)|raw[1]; this.partial=raw.slice(2);
          if (this.expected<10 || this.expected>4096) throw new Error('Invalid SMP length');
        } else {
          if (!this.expected) continue;
          this.partial=concat(this.partial, raw);
        }
        if (this.partial.length < this.expected) continue;
        const data=this.partial, expected=this.expected;
        this.partial=new Uint8Array(); this.expected=0;
        if (data.length!==expected || crc16(data)!==0) throw new Error('SMP serial CRC/length mismatch');
        this.packet(data.slice(0,-2));
      }
    }
  }
  class Client {
    constructor(write) { this.write=write; this.sequence=0; this.pending=null; this.buffer=new Uint8Array(); }
    feed(bytes) {
      this.buffer=concat(this.buffer,bytes);
      while (this.buffer.length>=8) {
        const n=(this.buffer[2]<<8)|this.buffer[3];
        if (n>4096) { this.close(); throw new Error('Invalid SMP packet length'); }
        if (this.buffer.length<8+n) return;
        const frame=this.buffer.slice(0,8+n); this.buffer=this.buffer.slice(8+n);
        const p=this.pending;
        if (!p || frame[6]!==p.seq || frame[0]!==p.op+1 || ((frame[4]<<8)|frame[5])!==p.group || frame[7]!==p.id) continue;
        try {
          const value=decode(frame.slice(8));
          if (value.rc || value.err?.rc) throw new Error(`SMP error: ${JSON.stringify(value)}`);
          p.resolve(value);
        } catch(e) { p.reject(e); }
      }
    }
    close() { this.pending?.reject(new Error('DFU connection closed')); this.buffer=new Uint8Array(); }
    async request(op,group,id,body={}) {
      if (this.pending) throw new Error('SMP operation already in progress');
      const payload=encode(body), seq=this.sequence++ & 255;
      const packet=concat(Uint8Array.of(op,0,payload.length>>8,payload.length,group>>8,group,seq,id),payload);
      let timer;
      const response=new Promise((resolve,reject)=>{
        const finish=(error,value)=>{ clearTimeout(timer); this.pending=null; error?reject(error):resolve(value); };
        this.pending={op,group,id,seq,resolve:v=>finish(null,v),reject:e=>finish(e)};
        timer=setTimeout(()=>finish(new Error('DFU response timeout; reconnect before retry')),15000);
      });
      try { const [,result]=await Promise.all([this.write(packet),response]); return result; }
      catch(e) { this.pending?.reject(e); throw e; }
    }
    list() { return this.request(0,1,0); }
    async upload(bytes, progress=()=>{}) {
      const imageHash=readImageHash(bytes);
      const sha=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
      let off=0;
      while (off<bytes.length) {
        const size=Math.min(256,bytes.length-off);
        const body={off,data:bytes.slice(off,off+size)};
        if (!off) Object.assign(body,{len:bytes.length,sha});
        const response=await this.request(2,1,1,body);
        if (!Number.isInteger(response.off) || response.off!==off+size) throw new Error(`Unexpected DFU offset ${response.off}; expected ${off+size}`);
        off=response.off; progress(off/bytes.length);
      }
      const state=await this.list();
      const match=state.images?.find(i=>i.slot===1 && equal(i.hash,imageHash));
      if (!match) throw new Error('Uploaded image hash does not match slot 1');
      return imageHash;
    }
    test(hash) { return this.request(2,1,0,{hash,confirm:false}); }
    reset() { return this.request(2,0,5); }
    async confirm() {
      const state=await this.list();
      const active=state.images?.find(i=>i.active);
      if (!active?.hash) throw new Error('No active image hash');
      await this.request(2,1,0,{hash:active.hash,confirm:true});
      const after=await this.list();
      if (!after.images?.some(i=>i.active && i.confirmed && equal(i.hash,active.hash))) throw new Error('Image confirmation not verified');
      return after;
    }
  }
  function equal(a,b) { return a instanceof Uint8Array && b instanceof Uint8Array && a.length===b.length && a.every((v,i)=>v===b[i]); }
  function readImageHash(bytes) {
    if (bytes.length<32) throw new Error('Select MCUboot signed .bin, not HEX/ZIP');
    const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    if (v.getUint32(0,true)!==0x96f3b83d) throw new Error('Not a MCUboot image');
    const header=v.getUint16(8,true), protectedSize=v.getUint16(10,true), size=v.getUint32(12,true);
    let p=header+size+protectedSize;
    if (header<32 || p+4>bytes.length || v.getUint16(p,true)!==0x6907) throw new Error('Missing image TLV');
    const end=p+v.getUint16(p+2,true); p+=4;
    if (end>bytes.length) throw new Error('Truncated image TLV');
    let hash, signature=false;
    while (p+4<=end) {
      const type=v.getUint8(p), n=v.getUint16(p+2,true); p+=4;
      if (p+n>end) throw new Error('Truncated TLV entry');
      if (type===0x10 && n===32) hash=bytes.slice(p,p+n);
      if ([0x20,0x22,0x23,0x24].includes(type)) signature=true;
      p+=n;
    }
    if (!hash || !signature || p!==end) throw new Error('Signed image hash/signature missing');
    return hash;
  }
  async function bleClient(device) {
    const svc=await device.gatt.getPrimaryService(SERVICE);
    const ch=await svc.getCharacteristic(CHARACTERISTIC);
    const client=new Client(async bytes=>{
      for (let p=0;p<bytes.length;p+=20) {
        const chunk=bytes.slice(p,p+20);
        if (ch.properties.writeWithoutResponse) await ch.writeValueWithoutResponse(chunk);
        else await ch.writeValueWithResponse(chunk);
      }
    });
    const notify=e=>{ try { client.feed(new Uint8Array(e.target.value.buffer,e.target.value.byteOffset,e.target.value.byteLength)); } catch(e) { client.pending?.reject(e); } };
    ch.addEventListener('characteristicvaluechanged',notify);
    try { await ch.startNotifications(); } catch(e) { ch.removeEventListener('characteristicvaluechanged',notify); throw e; }
    client.dispose=()=>{ ch.removeEventListener('characteristicvaluechanged',notify); client.close(); };
    return client;
  }
  const api={SERVICE,CHARACTERISTIC,encode,decode,crc16,serialFrames,SerialDecoder,Client,readImageHash,bleClient};
  if (typeof module!=='undefined') module.exports=api;
  root.EegDfu=api;
})(typeof globalThis!=='undefined'?globalThis:this);
