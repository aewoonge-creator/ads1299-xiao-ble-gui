(function(root){
'use strict';
const UUID=n=>`a129900${n}-7c10-4b18-9a70-129954150001`;
const RATES=[16000,8000,4000,2000,1000,500,250], GAINS=[1,2,4,6,8,12,24];
const NAMES=['ID','CONFIG1','CONFIG2','CONFIG3','LOFF',...Array.from({length:8},(_,i)=>`CH${i+1}SET`),'BIAS_SENSP','BIAS_SENSN','LOFF_SENSP','LOFF_SENSN','LOFF_FLIP','LOFF_STATP','LOFF_STATN','GPIO','MISC1','MISC2','CONFIG4'];
const DEFAULTS=[0x3e,0x96,0xc0,0xe0,0,...Array(8).fill(0x60),...Array(11).fill(0)];
const ERRORS={1:'Malformed command',2:'Acquisition busy',3:'SPI / device error',4:'Unsupported register value or sample rate',5:'Enable notifications; ATT MTU >= 64 required',6:'ADC ID is not an 8-channel ADS1299',7:'Hold the XIAO USER button while enabling DFU',8:'DFU is enabled: exit DFU before acquisition'};
const WINDOWS={'None':[1],'Hanning':[.5,.5],'Hamming':[.54,.46],'Blackman-Harris':[.35875,.48829,.14128,.01168],'Exact Blackman':[.4265907137,.4965606191,.0768486672],'Blackman':[.42,.5,.08],'Flat Top':[.21557895,.41663158,.277263158,.083578947,.006947368],'4 Term B-Harris':[.35875,.48829,.14128,.01168],'7 Term B-Harris':[.2712203606,.4334446123,.21800412,.0657853433,.0107618673,.0007700127,.00001368088],'Low Sidelobe':[.3635819,.4891775,.1365995,.0106411]};
function decodePacket(input){
 const b=input instanceof Uint8Array?input:new Uint8Array(input.buffer,input.byteOffset,input.byteLength);
 if(b.length<4||b[0]!==0xa9||b[1]!==1||!b[2]||b[3]>6||b.length!==4+31*b[2])throw Error('Invalid BLE sample packet');
 const d=new DataView(b.buffer,b.byteOffset,b.byteLength),rows=[];
 for(let off=4;off<b.length;off+=31){
  const seq=d.getUint32(off,true),status=(b[off+4]<<16)|(b[off+5]<<8)|b[off+6];
  if(status>>>20!==12)throw Error('Invalid ADS1299 status prefix');
  const codes=[];for(let j=off+7;j<off+31;j+=3){let v=(b[j]<<16)|(b[j+1]<<8)|b[j+2];codes.push(v&0x800000?v-0x1000000:v);}
  rows.push({seq,status,codes});
 }
 return {rows,fs:RATES[b[3]]};
}
function validRegister(a,v){
 if(!Number.isInteger(a)||!Number.isInteger(v)||a<0||a>23||v<0||v>255||[0,18,19,22].includes(a))return false;
 if(a===1)return (v&0x98)===0x90&&(v&7)<7;
 if(a===2)return (v&0xe8)===0xc0&&(v&3)!==2;
 if(a===3)return (v&0x60)===0x60;
 if(a===4)return !(v&0x10);
 if(a>=5&&a<=12)return ((v>>4)&7)<7;
 if(a===21)return !(v&~0x20);
 if(a===23)return !(v&~10);
 return true;
}
function volts(code,reg,reference=4.5,inputReferred=true){return code*reference/8388607/(inputReferred?GAINS[(reg>>4)&7]:1);}
function windowValues(name,n){return Float64Array.from({length:n},(_,i)=>WINDOWS[name].reduce((sum,a,k)=>sum+(-1)**k*a*Math.cos(2*Math.PI*k*i/n),0));}
function fft(real){
 const n=real.length;if(n<2||(n&(n-1)))throw Error('FFT length must be a power of two');
 const re=Float64Array.from(real),im=new Float64Array(n);
 for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j)[re[i],re[j]]=[re[j],re[i]];}
 for(let len=2;len<=n;len*=2){const angle=-2*Math.PI/len;
  for(let i=0;i<n;i+=len)for(let j=0;j<len/2;j++){const a=angle*j,c=Math.cos(a),s=Math.sin(a),k=i+j+len/2;
   const tr=re[k]*c-im[k]*s,ti=re[k]*s+im[k]*c;re[k]=re[i+j]-tr;im[k]=im[i+j]-ti;re[i+j]+=tr;im[i+j]+=ti;
  }
 }
 return {re,im};
}
function spectrum(values,fs,fullscale,name='None',reference='dBFS'){
 const n=2**Math.floor(Math.log2(values.length));if(n<8)throw Error('At least 8 samples are required');
 const y=values.slice(-n),w=windowValues(name,n),sum=w.reduce((a,b)=>a+b,0),sum2=w.reduce((a,b)=>a+b*b,0);
 const {re,im}=fft(y.map((v,i)=>v*w[i])),amp=[],power=[],freq=[];
 for(let i=0;i<=n/2;i++){const mag=re[i]**2+im[i]**2,factor=(i===0||i===n/2)?1:2;amp.push(Math.sqrt(mag)*factor/sum);power.push(mag*factor/(n*sum2));freq.push(i*fs/n);}
 const base=reference==='dBc'?amp.slice(1).reduce((a,b)=>Math.max(a,b),1e-30):fullscale;
 return {n,freq,power,db:amp.map(a=>20*Math.log10(Math.max(a/base,1e-15)))};
}
function histogram(values,bins){
 let min=Infinity,max=-Infinity;for(const v of values){min=Math.min(min,v);max=Math.max(max,v);}
 if(min===max){min-=.5e-6;max+=.5e-6;}
 const width=(max-min)/bins,counts=Array(bins).fill(0);
 for(const v of values)counts[Math.min(bins-1,Math.max(0,Math.floor((v-min)/width)))]++;
 return {x:counts.map((_,i)=>min+(i+.5)*width),counts,edges:Array.from({length:bins+1},(_,i)=>min+i*width)};
}
function timeStats(y){
 const n=y.length,mean=y.reduce((a,b)=>a+b,0)/n;let min=Infinity,max=-Infinity,sq=0,varsum=0;
 for(const v of y){min=Math.min(min,v);max=Math.max(max,v);sq+=v*v;varsum+=(v-mean)**2;}
 return {'Mean (V)':mean,'RMS (V)':Math.sqrt(sq/n),'Standard deviation (V)':Math.sqrt(varsum/Math.max(1,n-1)),'Peak-to-peak (V)':max-min,'Minimum (V)':min,'Maximum (V)':max,'Samples':n};
}
function spectralStats(y,fs,full,p={}){
 const opts={window:'None',harmonics:6,dcBins:5,fundBins:15,harmBins:3,inputVpp:.5,low:50,high:100,...p};
 const {freq,power:q,n}=spectrum(y,fs,full,opts.window),usable=q.map((_,i)=>i>opts.dcBins);
 if(!usable.some(Boolean))throw Error('DC leakage bins exclude the whole spectrum');
 let fundamental=0;for(let i=opts.dcBins+1;i<q.length;i++)if(!fundamental||q[i]>q[fundamental])fundamental=i;
 const sig=q.map((_,i)=>usable[i]&&Math.abs(i-fundamental)<=opts.fundBins),dist=q.map(()=>false);
 for(let h=2;h<=opts.harmonics;h++){let hz=(freq[fundamental]*h)%fs;hz=Math.min(hz,fs-hz);const k=Math.round(hz/(fs/n));for(let i=0;i<q.length;i++)if(usable[i]&&!sig[i]&&Math.abs(i-k)<=opts.harmBins)dist[i]=true;}
 let signal=0,noise=0,distortion=0,spur=0,spurBin=0,band=0;
 for(let i=0;i<q.length;i++){if(sig[i])signal+=q[i];else if(dist[i])distortion+=q[i];else if(usable[i])noise+=q[i];if(usable[i]&&!sig[i]&&q[i]>spur){spur=q[i];spurBin=i;}if(freq[i]>=opts.low&&freq[i]<=opts.high)band+=q[i];}
 const ratio=(a,b)=>a>0&&b>0?10*Math.log10(a/b):NaN,fullPower=full*full/2,sinad=ratio(signal,noise+distortion);
 const detail={};for(let h=2;h<=opts.harmonics;h++){let hz=(freq[fundamental]*h)%fs;hz=Math.min(hz,fs-hz);const k=Math.round(hz*n/fs);let power=0;for(let i=Math.max(0,k-opts.harmBins);i<=Math.min(q.length-1,k+opts.harmBins);i++)if(usable[i]&&!sig[i])power+=q[i];detail[`H${h} aliased (Hz)`]=hz;detail[`H${h} (dBc)`]=ratio(power,signal);}
 return {'SNR (dBFS)':ratio(fullPower,noise),'SNR (dB)':ratio(signal,noise),'THD (dBc)':ratio(distortion,signal),'SINAD (dB)':sinad,'SFDR (dBc)':ratio(signal,spur),'ENOB':(sinad-1.76)/6.02,'Fundamental (Hz)':freq[fundamental],'Fundamental (dBFS)':ratio(signal,fullPower),'CMRR (dB)':ratio((opts.inputVpp/(2*Math.sqrt(2)))**2,signal),'Band SNR (dBFS)':ratio(fullPower,band),'FFT samples':n,'Maximum spur (Hz)':freq[spurBin],'Maximum spur (dBFS)':ratio(spur,fullPower),...detail};
}
class Capture{
 constructor({regs,reference,target,continuous}){this.regs=Array.from(regs);this.reference=reference;this.fs=RATES[regs[1]&7];this.target=target;this.continuous=continuous;this.rows=[];this.offset=0;this.total=0;this.missing=0;this.expected=0;}
 append(packet){
  if(packet.fs!==this.fs)throw Error('Sample rate changed during acquisition');
  for(const row of packet.rows){
   if(!this.continuous&&this.total>=this.target)break;
   const gap=(row.seq-this.expected)>>>0;if(gap>0x7fffffff)throw Error('Duplicate or out-of-order sample');
   this.missing+=gap;this.expected=(row.seq+1)>>>0;this.rows.push(row);this.total++;
  }
  if(this.continuous){this.offset=Math.max(0,this.rows.length-this.target);if(this.offset>2048){this.rows=this.rows.slice(this.offset);this.offset=0;}}
  return !this.continuous&&this.total>=this.target;
 }
 retained(){return this.rows.slice(this.offset);}
 contiguous(){const rows=this.retained();return rows.every((r,i)=>!i||r.seq===((rows[i-1].seq+1)>>>0));}
 channel(ch,inputReferred=true){return this.retained().map(r=>volts(r.codes[ch],this.regs[5+ch],this.reference,inputReferred));}
}
function serialPacket(bytes){
 const crc=EegDfu.crc16(bytes),checked=new Uint8Array([...bytes,crc>>8,crc&255]);
 return new TextEncoder().encode('@'+btoa(String.fromCharCode(...checked))+'\n');
}
function decodeSerialPacket(line){
 if(!line.startsWith('@'))throw Error('Invalid USB frame prefix');
 const b=Uint8Array.from(atob(line.slice(1).trim()),c=>c.charCodeAt(0));
 if(b.length<5||EegDfu.crc16(b))throw Error('USB frame CRC/length mismatch');
 return b.slice(0,-2);
}
class Transport extends EventTarget{
 constructor(){super();this.device=null;this.pending=null;this.tid=0;this.chain=Promise.resolve();this.generation=0;}
 emit(type,detail){this.dispatchEvent(new CustomEvent(type,{detail}));}
 async connect(){
  if(!globalThis.isSecureContext)throw Error('Open this GUI through HTTPS or localhost');
  if(!navigator.bluetooth)throw Error('Web Bluetooth is unavailable. Use Chrome or Edge with Bluetooth enabled.');
  await this.disconnect();const generation=++this.generation;
  const device=await navigator.bluetooth.requestDevice({filters:[{services:[UUID(0)]}],optionalServices:[EegDfu.SERVICE]});
  if(generation!==this.generation)throw Error('Connection cancelled');
  this.device=device;this.mode='ble';
  device.addEventListener('gattserverdisconnected',()=>{if(this.device===device&&generation===this.generation){this.disconnect();}});
  try{
   const server=await device.gatt.connect();if(generation!==this.generation)throw Error('Connection cancelled');
   const service=await server.getPrimaryService(UUID(0));
   this.control=await service.getCharacteristic(UUID(1));this.response=await service.getCharacteristic(UUID(2));this.data=await service.getCharacteristic(UUID(3));
   this.response.addEventListener('characteristicvaluechanged',event=>{if(this.device===device&&generation===this.generation)this.onResponse(new Uint8Array(event.target.value.buffer,event.target.value.byteOffset,event.target.value.byteLength));});
   this.data.addEventListener('characteristicvaluechanged',event=>{if(this.device===device&&generation===this.generation)this.emit('samples',new Uint8Array(event.target.value.buffer,event.target.value.byteOffset,event.target.value.byteLength).slice());});
   await this.response.startNotifications();await this.data.startNotifications();await this.syncRegisters();this.emit('connected',true);
  }catch(e){this.disconnect();throw e;}
 }
 async syncRegisters(){try{await this.command(1);}catch(e){if(![3,6].includes(e.deviceStatus))throw e;this.emit('fault',e);}}
 rejectPending(error){if(this.pending){clearTimeout(this.pending.timer);this.pending.reject(error);this.pending=null;}}
 disconnect(){
  this.generation++;this.rejectPending(Error('Transport disconnected'));clearInterval(this.keepalive);
  this.dfu?.dispose?.();this.dfu?.close();this.dfu=null;
  const d=this.device,reader=this.reader,writer=this.writer,port=this.port,loop=this.readLoop;
  this.device=null;this.reader=null;this.writer=null;this.port=null;this.mode=null;
  if(d?.gatt?.connected)d.gatt.disconnect();this.emit('connected',false);
  const previous=this.closing||Promise.resolve();
  this.closing=(async()=>{await previous;try{await reader?.cancel();}catch{}try{await loop;}catch{}try{writer?.releaseLock();}catch{}try{await port?.close();}catch{}})();
  return this.closing;
 }
 async connectSerial(){
  if(!globalThis.isSecureContext||!navigator.serial)throw Error('USB Serial requires Chrome/Edge on HTTPS or localhost');
  await this.disconnect();const generation=++this.generation;
  const port=await navigator.serial.requestPort();
  if(generation!==this.generation)throw Error('Connection cancelled');
  try {
   await port.open({baudRate:1000000,bufferSize:65536});
   if(generation!==this.generation){await port.close();throw Error('Connection cancelled');}
   this.port=port;this.mode='usb';this.device={name:'XIAO USB Serial'};
   const writer=this.writer=port.writable.getWriter(),reader=this.reader=port.readable.getReader();
   this.control={writeValueWithResponse:bytes=>writer.write(serialPacket(bytes))};
   const client=this.dfu=new EegDfu.Client(async bytes=>{for(const f of EegDfu.serialFrames(bytes))await writer.write(f);});
   const decoder=new EegDfu.SerialDecoder(bytes=>client.feed(bytes),line=>{
    if(generation!==this.generation||!line.startsWith('@'))return;
    const b=decodeSerialPacket(line);
    if(b[0]===0xac)this.onResponse(b);else if(b[0]===0xa9)this.emit('samples',b);
   });
   this.readLoop=(async()=>{try{while(generation===this.generation){const {value,done}=await reader.read();if(done)break;decoder.feed(value);}}catch(e){if(generation===this.generation)this.emit('fault',e);}finally{reader.releaseLock();if(generation===this.generation){this.readLoop=null;void this.disconnect();}}})();
   await this.syncRegisters();this.emit('connected',true);
   this.keepalive=setInterval(()=>{if(!this.pending&&!client.pending)this.command(9).catch(e=>{this.emit('fault',e);void this.disconnect();});},2000);
  }catch(e){await this.disconnect();throw e;}
 }
 async dfuClient(){
  if(this.dfu)return this.dfu;
  if(!this.device?.gatt?.connected)throw Error('Connect USB or BLE first');
  const generation=this.generation,client=await EegDfu.bleClient(this.device);
  if(generation!==this.generation){client.dispose();throw Error('Connection changed');}
  return this.dfu=client;
 }
 command(op,payload=[]){
  const generation=this.generation;
  const next=this.chain.then(()=>this.execute(op,payload,generation));this.chain=next.catch(()=>{});return next;
 }
 async execute(op,payload,generation){
  if(generation!==this.generation||!(this.mode==='usb'?this.writer:this.device?.gatt?.connected))throw Error('Transport is not connected');
  const tid=this.tid=(this.tid+1)&255;
  let pending;
  const done=new Promise((resolve,reject)=>{pending={tid,op,resolve,reject,timer:setTimeout(()=>{if(this.pending===pending)this.pending=null;reject(Error(`Command ${op}: device response timed out`));},5000)};this.pending=pending;});
  done.catch(()=>{});
  try{await this.control.writeValueWithResponse(new Uint8Array([1,tid,op,...payload]));return await done;}
  catch(e){if(this.pending===pending)this.rejectPending(e);throw e;}
 }
 onResponse(b){
  const p=this.pending;if(!p||b.length<5||b[0]!==0xac||b[1]!==1||b[2]!==p.tid)return;
  this.pending=null;clearTimeout(p.timer);
  if(b[3]!==p.op)return p.reject(Error('Response opcode mismatch'));
  if(b[4]){const e=Error(ERRORS[b[4]]||`Device error ${b[4]}`);e.deviceStatus=b[4];return p.reject(e);}
  if([1,2,5].includes(p.op)){if(b.length!==29)return p.reject(Error('Incomplete register response'));this.emit('registers',b.slice(5));}
  p.resolve(b);
 }
}
const api={UUID,RATES,GAINS,NAMES,DEFAULTS,WINDOWS,decodePacket,validRegister,volts,fft,spectrum,histogram,timeStats,spectralStats,Capture,Transport,serialPacket,decodeSerialPacket};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.ADS=api;
})(globalThis);
