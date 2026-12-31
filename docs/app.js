(function(){
'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)], A=ADS;
const link=new A.Transport(), colors=['#fff','#ff3333','#33ff33','#00ffff','#ff44ff','#ffff00','#ffa500','#6688ff'];
let regs=Array.from(A.DEFAULTS),confirmed=false,online=false,busy=false,running=false,starting=false,capture=null,lastPacket=0,dirty=true,dfuBusy=false,dfuArmed=false;
const fields=[],plots=[], hex=v=>'0x'+v.toString(16).padStart(2,'0').toUpperCase();
function el(tag,attrs={},parent){const x=document.createElement(tag);for(const [k,v]of Object.entries(attrs)){if(k==='text')x.textContent=v;else if(k==='class')x.className=v;else x.setAttribute(k,v);}if(parent)parent.append(x);return x;}
function button(text,fn,parent,cls=''){const b=el('button',{text,class:cls},parent);b.onclick=fn;return b;}
function select(items,parent){const s=el('select',{},parent);for(const [v,t]of items)el('option',{value:v,text:t},s);return s;}
function input(id,title,value,min,max,parent,step='1'){const l=el('label',{text:title},parent);return el('input',{id,type:'number',value,min,max,step},l);}
function labeledSelect(title,items,parent,id){const l=el('label',{text:title},parent),s=select(items,l);if(id)s.id=id;return s;}
function group(title,parent){const f=el('fieldset',{},parent);el('legend',{text:title},f);return f;}
function notice(text,error=false){$('#status').textContent=text;$('#status').classList.toggle('error',error);}
function tabs(parent,names,main=false){const wrap=main?parent:el('div',{class:'sub-layout'},parent),nav=main?$('#main-tabs'):el('nav',{class:'tabs vertical'},wrap),body=main?$('#content'):el('div',{class:'sub-content'},wrap),pages=[];
 names.forEach((name,i)=>{const p=el('section',{class:main?'panel':'sub-panel'},body),b=button(name,()=>{for(const page of pages){page.p.classList.remove('active');page.b.classList.remove('active');}p.classList.add('active');b.classList.add('active');dirty=true;},nav);pages.push({p,b});if(!i){p.classList.add('active');b.classList.add('active');}});return pages;
}
const pages=tabs(null,['About','ADC Register','Analysis','Save'],true);
pages[0].p.innerHTML='<div class="about"><h1>ADS1299EEG-FE Evaluation Software</h1><p>XIAO nRF54L15 · SPI / USB Serial / Bluetooth Low Energy</p><p>TI ADS1299EEG-FE 1.0.2 / Build 16 및 SLAU443B의 화면 구성을 기준으로 만든 독립 구현입니다.</p><p>ADC Register → Analysis (Scope / Histogram / FFT) → Save</p><p>8 channels · 24 bit · 250–1000 SPS streaming / 2–16 kSPS RAM capture<br>Chrome / Edge에서 Connect BLE에서 ADS1299-BLE를 선택하거나 Connect USB로 XIAO 자체 USB 포트를 연결하세요.</p><p class="note">실제 보드 연결·전송률은 실물 검증이 필요합니다. 2–16 kSPS는 최대 2048 samples/ch RAM 수집 후 전송합니다. Single-shot은 한 번에 1 sample/ch입니다. TI 독점 파일 형식은 지원하지 않습니다. FFT 수치는 TI와 동일성 검증 전입니다.</p><p><a href="firmware/xiao-initial.hex" download>Download initial MCUboot + firmware (.hex)</a> · <a href="https://github.com/aewoonge-creator/ads1299-xiao-ble-gui">Source / hardware settings</a> · <a href="https://www.ti.com/lit/ug/slau443b/slau443b.pdf">TI user guide</a></p></div>';
const rp=tabs(pages[1].p,['Channel Registers','LOFF and BIAS','GPIO and OTHER Registers','Register Map']);
const binary=[[0,'Disabled'],[1,'Enabled']],indexed=a=>a.map((x,i)=>[i,x]);
function field(parent,title,a,shift,options,mask){const s=title?labeledSelect(title,options,parent):select(options,parent);mask=mask??Math.max(...options.map(x=>x[0]));fields.push({s,a,shift,mask});s.classList.add('reg-control');s.onchange=()=>perform(async()=>{const v=(regs[a]&~(mask<<shift))|(Number(s.value)<<shift);await write(a,v);});return s;}
const g=el('div',{class:'field-grid'},group('Global Channel Registers',rp[0].p));
field(g,'Daisy-chain / Multiple readback',1,6,[[0,'Daisy Chain Mode'],[1,'Multiple Readback']]);
field(g,'CLKOUT Connection',1,5,binary);
const rateField=field(g,'Output Data Rate',1,0,indexed(A.RATES.map((r,i)=>r+' SPS'+(i<4?' (RAM capture ≤2048)':''))),7);
field(g,'TEST Source',2,4,[[0,'Driven Externally'],[1,'Generated Internally']]);
field(g,'Test Signal Amplitude',2,2,[[0,'1 × (VREFP−VREFN)/2400'],[1,'2 × (VREFP−VREFN)/2400']]);
field(g,'Test Signal Frequency',2,0,[[0,'fCLK / 2^21'],[1,'fCLK / 2^20'],[3,'DC']],3);
field(g,'Reference Buffer',3,7,binary);field(g,'BIAS Measurement',3,4,binary);field(g,'BIASREF Signal Source',3,3,[[0,'External'],[1,'Internal (AVDD+AVSS)/2']]);field(g,'BIAS Buffer',3,2,binary);
field(g,'Comparator Threshold (+ / −)',4,5,indexed([95,92.5,90,87.5,85,80,75,70].map(p=>p+'% / '+(100-p)+'%')),7);
field(g,'Lead-off Current Magnitude',4,2,indexed(['6 nA','24 nA','6 µA','24 µA']),3);field(g,'Lead-off Frequency',4,0,indexed(['DC','7.8 Hz','31.2 Hz','fDR / 4']),3);
const cg=group('Channel Control Registers',rp[0].p),table=el('table',{class:'channel-table'},el('div',{class:'channel-scroll'},cg)),head=el('tr',{},table);
['Channel','Power Down','PGA Gain','SRB2','Input Multiplexer'].forEach(t=>el('th',{text:t},head));
const mux=['Normal Electrode','Input Short','BIAS Measurement','MVDD Supply','Temperature Sensor','Test Signal','BIAS Positive Electrode','BIAS Negative Electrode'];
for(let ch=0;ch<8;ch++){const r=el('tr',{},table);el('td',{text:'CH'+(ch+1)},r);field(el('td',{},r),'',ch+5,7,binary);field(el('td',{},r),'',ch+5,4,indexed(A.GAINS),7);field(el('td',{},r),'',ch+5,3,binary);field(el('td',{},r),'',ch+5,0,indexed(mux),7);}
const ar=el('div',{class:'all-row'},rp[0].p),ag=select(indexed(A.GAINS),ar),am=select(indexed(mux),ar);ag.value=6;
button('Set All Channels',()=>perform(async()=>{for(let a=5;a<=12;a++)await write(a,(regs[a]&0x88)|(Number(ag.value)<<4)|Number(am.value));}),ar,'reg-control');
for(const [title,addresses]of [['Lead-Off Detection and Current Direction Control Registers',[15,16,17]],['BIAS Control Registers',[13,14]]]){const f=group(title,rp[1].p);for(const a of addresses){const m=el('div',{class:'matrix'},f);button('Set All '+A.NAMES[a],()=>perform(()=>write(a,regs[a]===255?0:255)),m,'reg-control');for(let ch=0;ch<8;ch++)field(m,'CH'+(ch+1),a,ch,[[0,'OFF'],[1,'ON']]);}if(addresses[0]===13)field(f,'BIAS Lead-off Sense',3,1,binary);}
const gp=el('div',{class:'field-grid'},group('General Purpose I/O Register (GPIO)',rp[2].p));for(let ch=0;ch<4;ch++)field(gp,'GPIO'+(ch+1)+' Direction',20,ch,[[0,'Output'],[1,'Input']]);for(let ch=0;ch<4;ch++)field(gp,'GPIO'+(ch+1)+' Data',20,ch+4,[[0,'Low'],[1,'High']]);
const other=el('div',{class:'field-grid'},group('Other Registers',rp[2].p));field(other,'SRB1 Connection',21,5,binary);field(other,'Lead-off Comparators',23,1,binary);field(rp[2].p,'Conversion mode',23,3,[[0,'Continuous'],[1,'Single-shot (1 sample/ch)']]);
const regTable=el('table',{class:'registers'},rp[3].p),rh=el('tr',{},regTable);['Register','Address','Value',...Array.from({length:8},(_,i)=>'D'+(7-i))].forEach(t=>el('th',{text:t},rh));const regRows=A.NAMES.map((n,a)=>{const r=el('tr',{},regTable);return [n,hex(a),'—',...Array(8).fill('—')].map(t=>el('td',{text:t},r));});
const rr=el('div',{class:'button-row'},rp[3].p);button('Refresh Registers',()=>perform(()=>link.command(1)),rr,'reg-control');button('Reset ADS1299',()=>perform(()=>link.command(5)),rr,'reg-control device-reset');
const ap=tabs(pages[2].p,['Scope','Histogram','FFT']);
for(const [i,name]of ['Scope','Histogram','FFT'].entries()){const container=el('div',{class:'plot-panel'},ap[i].p),wrap=el('div',{class:'plot-wrap'},container),canvas=el('canvas',{'aria-label':name+' plot'},wrap),legend=el('div',{class:'legend'},wrap);colors.forEach((c,ch)=>{const row=el('span',{},legend);el('i',{style:'background:'+c},row);el('b',{text:'CH'+(ch+1)},row);});const controls=el('div',{class:'plot-controls'},container);
 if(i===1)input('bins','Histogram Bins',10,2,1024,controls);
 button('Auto Scale',()=>{plots[i].view=null;dirty=true;},controls);button(name+' Analysis',()=>showStats(i),controls);const sel=labeledSelect('Plot',[[-1,'All Channels'],...indexed(Array.from({length:8},(_,j)=>'Channel '+(j+1)))],controls);sel.onchange=()=>{plots[i].view=null;dirty=true;};const foot=el('div',{class:'plot-footnote',text:'No acquired data'},container);
 plots.push({canvas,sel,foot,legend,view:null,series:[],name});
 if(i===2){const fp=el('div',{class:'fft-grid'},group('AC Analysis Parameters',container));input('harmonics','Number of Harmonics',6,2,20,fp);labeledSelect('Windowing',Object.keys(A.WINDOWS).map(x=>[x,x]),fp,'window');labeledSelect('Reference',[['dBFS','dBFS'],['dBc','dBc']],fp,'fft-ref');input('dc-bins','DC Leakage Bins',5,0,1000,fp);input('fund-bins','Fundamental Leakage Bins',15,0,1000,fp);input('harm-bins','Harmonic Leakage Bins',3,0,1000,fp);input('desired','Desired Ain Frequency (Hz)',60,0,8000,fp,'any');el('output',{id:'ideal',text:'Ideal Ain: — Hz'},fp);input('input-vpp','Input Amplitude (Vpp)',.5,.000001,11,fp,'any');input('low','Low Frequency (Hz)',50,0,8000,fp,'any');input('high','High Frequency (Hz)',100,0,8000,fp,'any');}
 canvas.addEventListener('wheel',ev=>{ev.preventDefault();const p=plots[i];if(!p.bounds)return;const b=p.view||p.bounds,f=ev.deltaY>0?1.2:.8,c=(b[0]+b[1])/2;p.view=[c+(b[0]-c)*f,c+(b[1]-c)*f,b[2],b[3]];dirty=true;},{passive:false});let drag=null;canvas.onpointerdown=ev=>{if(plots[i].bounds){drag={x:ev.clientX,b:[...(plots[i].view||plots[i].bounds)]};canvas.setPointerCapture(ev.pointerId);}};canvas.onpointermove=ev=>{if(drag){const dx=(ev.clientX-drag.x)/(canvas.clientWidth-90)*(drag.b[1]-drag.b[0]);plots[i].view=[drag.b[0]-dx,drag.b[1]-dx,drag.b[2],drag.b[3]];dirty=true;}};canvas.onpointerup=()=>drag=null;canvas.onpointercancel=()=>drag=null;canvas.ondblclick=()=>{plots[i].view=null;dirty=true;};
}
const save=el('div',{class:'save-layout'},pages[3].p),checks=el('div',{},save),channelChecks=el('div',{},save),form=el('div',{class:'form'},save),saveNames=['Scope Analysis','FFT Analysis','Histogram Analysis','Register Settings','Data - Codes','Data - Volts','FFT Data','Histogram Data'];
function check(title,parent,checked){const l=el('label',{class:'check'},parent),c=el('input',{type:'checkbox'},l);c.checked=checked;l.append(document.createTextNode(title));return c;}
el('h3',{text:'Select Items to Save'},checks);const saveItems=saveNames.map(n=>check(n,checks,['Register Settings','Data - Codes'].includes(n)));el('h3',{text:'Channels'},channelChecks);const saveChannels=colors.map((_,i)=>check('CH'+(i+1),channelChecks,true));
const filenameLabel=el('label',{text:'File name (without extension)'},form);el('input',{id:'filename',placeholder:'e.g. Set5_Lv1_no_limit',maxlength:120},filenameLabel);const recordLabel=el('label',{text:'Record Number'},form);el('input',{id:'record',value:'0',maxlength:60},recordLabel);const commentLabel=el('label',{text:'User Comments'},form);el('textarea',{id:'comments'},commentLabel);input('reference','Actual VREFP − VREFN (V)',4.5,.1,5.5,form,'any');el('p',{text:'Save CSV exports selected channels as raw ADC codes in one file, including timing, sample counts, reference voltage, gains and register metadata. File name is optional; empty uses the measurement timestamp. The analysis item checkboxes apply only to the optional ZIP export. Stop acquisition and save before the next run or reload.'},form);button('Save CSV',()=>saveSingleCsv().catch(error),form,'save-button');button('Export analysis ZIP (optional)',()=>saveFiles().catch(error),form,'save-button');
function controls(){const idle=online&&confirmed&&!busy&&!dfuBusy&&!dfuArmed&&!running&&!starting;$$('.reg-control').forEach(x=>x.disabled=!idle);$('#acquire').disabled=$('#continuous').disabled=!idle;$('#stop').disabled=!running||busy;$('#duration').disabled=$('#reference').disabled=running||starting;$('#connect').disabled=$('#connect-usb').disabled=online||busy||dfuBusy;$('#disconnect').disabled=!online&&!busy;$('#poll-lead').disabled=!idle;$$('.save-button').forEach(b=>b.disabled=running||starting||busy||!capture?.total);$$('.dfu-panel button').forEach(b=>b.disabled=!online||busy||running||dfuBusy);$('#dfu-file').disabled=dfuBusy;$('.device-reset').disabled=!(online&&!busy&&!dfuBusy&&!dfuArmed&&!running&&!starting);}
function refresh(){for(const f of fields)f.s.value=(regs[f.a]>>f.shift)&f.mask;for(let a=0;a<24;a++){regRows[a][2].textContent=confirmed?hex(regs[a]):'—';for(let j=0;j<8;j++)regRows[a][j+3].textContent=confirmed?((regs[a]>>(7-j))&1):'—';}$('#rate').textContent=confirmed?A.RATES[regs[1]&7]+' SPS':'— SPS';controls();}
async function write(a,v){if(!A.validRegister(a,v))throw Error('Invalid register value');await link.command(2,[a,v]);}
async function perform(fn){if(busy)return;busy=true;controls();try{await fn();notice('Registers synchronized');}catch(e){link.disconnect();error(e);}finally{busy=false;refresh();}}
function error(e){notice(e.message||String(e),true);}
link.addEventListener('registers',e=>{regs=Array.from(e.detail);confirmed=true;refresh();updateLead((regs[18]<<12)|(regs[19]<<4));});
link.addEventListener('connected',e=>{online=e.detail;if(!online){if(running)finishTiming('disconnect');running=starting=false;confirmed=false;dfuArmed=false;}$('#device').textContent=online?(link.device.name||'ADS1299-BLE'):'No device';notice(online?(confirmed?'Connected — registers synchronized':'Connected — ADC unavailable; DFU remains available'):'Disconnected — acquisition stopped');refresh();});
$('#connect').onclick=async()=>{busy=true;controls();try{await link.connect();}catch(e){error(e);}finally{busy=false;controls();}};$('#disconnect').onclick=()=>link.disconnect();
$('#connect-usb').onclick=async()=>{busy=true;controls();try{await link.connectSerial();}catch(e){error(e);}finally{busy=false;controls();}};
link.addEventListener('fault',e=>error(e.detail));
// Use the PC clock for session boundaries, never the time of the ZIP download.
function localISO(ms){
 const d=new Date(ms), offset=-d.getTimezoneOffset();
 const pad=n=>String(n).padStart(2,'0');
 return new Date(ms+offset*60000).toISOString().slice(0,-1)
  +(offset<0?'-':'+')+pad(Math.floor(Math.abs(offset)/60))+':'+pad(Math.abs(offset)%60);
}
function updateElapsed(seconds){
 const two=n=>String(Math.floor(n)).padStart(2,'0');
 $('#elapsed').textContent=two(seconds/3600)+':'+two(seconds/60%60)+':'+two(seconds%60)+'.'+Math.floor(seconds*10)%10;
 if(!capture.continuous)$('#progress').value=Math.min(100,seconds/capture.duration*100);
}
function finishTiming(reason){
 if(!capture || capture.endedAt!==undefined)return;
 capture.endedAt=Date.now();
 capture.elapsedSeconds=Number(((performance.now()-capture.startTick)/1000).toFixed(3));
 capture.endReason=reason;
 updateElapsed(capture.elapsedSeconds);
 if(capture.continuous)$('#progress').value=0;
 else if(reason==='complete')$('#progress').value=100;
}
async function begin(continuous){
 if(!online||busy||dfuBusy||dfuArmed||running)return;
 const fs=A.RATES[regs[1]&7],single=!!(regs[23]&8);
 let duration=null,reference,target=Infinity;
 try{
  reference=number('#reference');
  if(continuous && (single||fs>1000))throw Error('CONTINUOUS requires continuous conversion at 250, 500 or 1000 SPS.');
  if(!continuous){
   duration=single?1/fs:number('#duration');
   target=Math.round(fs*duration);
   if(!Number.isSafeInteger(target)||target<1)throw Error('Enter a duration of at least '+1/fs+' seconds.');
   if(fs>1000 && target>2048)throw Error('Maximum duration at '+fs+' SPS is '+2048/fs+' seconds.');
  }
 }catch(e){error(e);return;}
 try{
 capture=new A.Capture({regs,reference,target,continuous});
 capture.duration=duration;
 capture.buffered=fs>1000||single;
 pages[2].b.click();ap[0].b.click();updateScope();
 plots.forEach(p=>p.view=null);updateElapsed(0);
 if(continuous)$('#progress').removeAttribute('value');
 starting=true;running=true;busy=true;dirty=true;lastPacket=performance.now();controls();capture.startedAt=Date.now();capture.startTick=performance.now();await link.command(3,capture.buffered?[target&255,(target>>>8)&255,0,0]:[]);if(running)notice('Acquiring — USB/BLE samples');}catch(e){if(running)finishTiming('start-error');running=false;link.disconnect();error(e);}finally{starting=false;busy=false;controls();}}
async function stop(reason='manual'){if(!running)return;finishTiming(reason);running=false;plots[0].view=null;busy=true;controls();try{await link.command(4);notice(`Stopped — ${capture.total} samples/ch; missing ${capture.missing}`);}catch(e){link.disconnect();error(e);}finally{busy=false;dirty=true;controls();}}
$('#acquire').onclick=()=>begin(false);$('#continuous').onclick=()=>begin(true);$('#stop').onclick=()=>stop();
link.addEventListener('samples',e=>{if(!running||!capture)return;try{const packet=A.decodePacket(e.detail),complete=capture.append(packet);lastPacket=performance.now();updateLead(packet.rows.at(-1).status);$('#notice').textContent=`${capture.total} samples/ch received · retained ${capture.rows.length-capture.offset} · missing ${capture.missing} · ${capture.fs} SPS`;dirty=true;if(complete)stop('complete');}catch(e){stop('error').finally(()=>error(e));}});
setInterval(()=>{
 if(!running||starting)return;
 const seconds=(performance.now()-capture.startTick)/1000;
 updateElapsed(seconds);
 if(!capture.continuous && !capture.buffered && seconds>=capture.duration){
  const empty=!capture.total;
  stop('complete').then(()=>{if(empty)error(Error('No samples received during the selected duration.'));});
 }
},50);
setInterval(()=>{if(running&&!starting&&performance.now()-lastPacket>Math.max(5000,(capture?.buffered?capture.target/capture.fs*1000+5000:5000)))stop('timeout').finally(()=>error(Error('No sample notifications for 5 seconds. Check ADS1299 DRDY / clock / SPI.')));},1000);
function number(id){const x=$(id);if(!x.checkValidity()||!Number.isFinite(Number(x.value)))throw Error('Invalid '+(x.parentElement.textContent||id));return Number(x.value);}
function params(){const p={window:$('#window').value,harmonics:number('#harmonics'),dcBins:number('#dc-bins'),fundBins:number('#fund-bins'),harmBins:number('#harm-bins'),inputVpp:number('#input-vpp'),low:number('#low'),high:number('#high')};if(p.low>=p.high)throw Error('Low frequency must be below high frequency');return p;}
function full(ch){return capture.reference/($('#input-ref').checked?A.GAINS[(capture.regs[5+ch]>>4)&7]:1);}
function channel(ch){return capture.channel(ch,$('#input-ref').checked);}
function requireData(fft=false){if(!capture?.total)throw Error('No acquired data');if(fft&&(capture.regs[23]&8))throw Error('FFT requires continuous conversion mode');if(fft&&!capture.contiguous())throw Error('FFT unavailable: retained data contains missing samples');}
function statistics(i,ch){const y=channel(ch);return i===2?A.spectralStats(y,capture.fs,full(ch),params()):A.timeStats(y);}
function showStats(i){try{requireData(i===2);const d=$('#analysis-dialog');d.querySelector('h2').textContent=plots[i].name+' Analysis';const t=el('table'),h=el('tr',{},t);['Parameter',...colors.map((_,i)=>'CH'+(i+1))].forEach(x=>el('th',{text:x},h));const data=colors.map((_,ch)=>statistics(i,ch));for(const k of Object.keys(data[0])){const r=el('tr',{},t);el('td',{text:k},r);data.forEach(v=>el('td',{text:Number.isFinite(v[k])?v[k].toPrecision(7):'—'},r));}d.querySelector('.table-wrap').replaceChildren(t);d.showModal();}catch(e){error(e);}}
$$('.close-dialog').forEach(b=>b.onclick=()=>b.closest('dialog').close());
const leadCells=[];['Channel','Positive','Negative'].forEach(t=>el('b',{text:t},$('#lead-grid')));for(let ch=0;ch<8;ch++){el('span',{text:'CH'+(ch+1)},$('#lead-grid'));leadCells.push([el('span',{text:'—'},$('#lead-grid')),el('span',{text:'—'},$('#lead-grid'))]);}
function updateLead(status){for(let ch=0;ch<8;ch++)for(let side=0;side<2;side++){const enabled=(regs[15+side]>>ch)&1,off=(status>>(side?4+ch:12+ch))&1,c=leadCells[ch][side];c.textContent=enabled?(off?'OFF':'ON'):'Disabled';c.className=enabled?(off?'off':'on'):'disabled-state';}}
$('#lead').onclick=()=>$('#lead-dialog').showModal();$('#poll-lead').onclick=()=>perform(()=>link.command(1));
setInterval(()=>{if($('#lead-dialog').open&&online&&confirmed&&!busy&&!dfuBusy&&!dfuArmed&&!running&&!starting)perform(()=>link.command(1));},1500);
function draw(p){const canvas=p.canvas,w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;const scale=devicePixelRatio||1;canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);const c=canvas.getContext('2d');c.scale(scale,scale);c.fillStyle='#000';c.fillRect(0,0,w,h);const left=72,right=w-18,top=18,bottom=h-43;let bounds=p.view;
 if(!bounds){let xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity;for(const s of p.series)for(let i=0;i<s.x.length;i++){const x=s.x[i],y=s.y[i];if(Number.isFinite(x)&&Number.isFinite(y)){xmin=Math.min(xmin,x);xmax=Math.max(xmax,x);ymin=Math.min(ymin,y);ymax=Math.max(ymax,y);}}if(!Number.isFinite(xmin)){xmin=0;xmax=1;ymin=-1;ymax=1;}if(xmin===xmax)xmax=xmin+1;if(ymin===ymax){ymin-=1e-6;ymax+=1e-6;}const pad=(ymax-ymin)*.07;bounds=[xmin,xmax,ymin-pad,ymax+pad];}p.bounds=bounds;const [x0,x1,y0,y1]=bounds,X=x=>left+(x-x0)/(x1-x0)*(right-left),Y=y=>bottom-(y-y0)/(y1-y0)*(bottom-top);c.font='11px Arial';c.lineWidth=1;
 for(let j=0;j<=5;j++){const x=left+(right-left)*j/5,y=top+(bottom-top)*j/5;c.strokeStyle='#174717';c.beginPath();c.moveTo(x,top);c.lineTo(x,bottom);c.moveTo(left,y);c.lineTo(right,y);c.stroke();c.fillStyle='#ccc';c.textAlign='center';c.fillText((x0+(x1-x0)*j/5).toPrecision(4),x,bottom+17);c.textAlign='right';c.fillText((y1-(y1-y0)*j/5).toPrecision(3),left-6,y+4);}
 c.fillStyle='#ddd';c.textAlign='center';c.fillText(p.name==='Scope'?'Time (s)':p.name==='Histogram'?'Voltage (V)':'Frequency (Hz)',(left+right)/2,h-7);c.save();c.translate(13,(top+bottom)/2);c.rotate(-Math.PI/2);c.fillText(p.name==='Scope'?'Voltage (V)':p.name==='Histogram'?'Count':$('#fft-ref').value,0,0);c.restore();c.save();c.beginPath();c.rect(left,top,right-left,bottom-top);c.clip();
 for(const s of p.series){c.strokeStyle=colors[s.ch];c.lineWidth=1;c.beginPath();let pen=false;const stride=Math.max(1,Math.floor(s.x.length/Math.max(1000,w*3)));for(let i=0;i<s.x.length;i+=stride){let lo=i,hi=i,gap=false;for(let j=i;j<Math.min(i+stride,s.x.length);j++){if(s.y[j]<s.y[lo])lo=j;if(s.y[j]>s.y[hi])hi=j;if(s.breaks?.has(j))gap=true;}if(gap)pen=false;for(const j of (gap?Array.from({length:Math.min(stride,s.x.length-i)},(_,k)=>i+k):[...new Set([i,lo,hi,Math.min(i+stride-1,s.x.length-1)])].sort((a,b)=>a-b))){if(!Number.isFinite(s.y[j])){pen=false;continue;}const x=X(s.x[j]),y=Y(s.y[j]);if(!pen||s.breaks?.has(j)){c.moveTo(x,y);pen=true;}else c.lineTo(x,y);}}c.stroke();}c.restore();
 if(!p.series.length){c.fillStyle='#bbb';c.textAlign='center';c.fillText('No acquired data',w/2,h/2);}
}
const scopeBar=el('div',{class:'scope-tools'});
plots[0].canvas.closest('.plot-panel').prepend(scopeBar);
const liveLabel=el('output',{text:'IDLE'},scopeBar);
const seconds=labeledSelect('Live window',[2,5,10,20].map(n=>[n,n+' s']),scopeBar,'scope-window');
seconds.value='5';
const orders=ns=>ns.map(n=>[n,n]);
function scopeGroup(){return el('div',{class:'scope-group'},scopeBar);}
function passControls(name,id,hz,n,cutoffId){
 const group=scopeGroup();
 const toggle=el('input',{type:'checkbox',id},el('label',{text:name},group));
 const freq=input(cutoffId,'Hz',hz,0.1,124.9,group,'0.1');
 freq.required=true;
 freq.setAttribute('aria-label',name+' cutoff (Hz)');
 const order=labeledSelect('Order',orders([1,2,3,4,5,6,7,8]),group,id+'-order');
 order.setAttribute('aria-label',name+' order');
 order.value=n;
 return [toggle,freq,order];
}
const [high,highCutoff,highOrder]=passControls('HPF','hpf',0.5,2,'hpf-cutoff');
const [low,cutoff,lowOrder]=passControls('LPF','lpf',40,4,'cutoff');
const notchGroup=scopeGroup();
const notch=labeledSelect('Notch',[[0,'Off'],[50,'50 Hz'],[60,'60 Hz']],notchGroup,'notch');
const notchOrder=labeledSelect('Order',orders([2,4,6,8]),notchGroup,'notch-order');
notchOrder.setAttribute('aria-label','Notch order');
function updateScope(){
 highCutoff.disabled=highOrder.disabled=!high.checked;
 cutoff.disabled=lowOrder.disabled=!low.checked;
 notchOrder.disabled=!Number(notch.value);
 highCutoff.max=cutoff.max=(capture?.fs || A.RATES[regs[1]&7])/2-0.1;
 plots[0].view=null;
 dirty=true;
}
scopeBar.oninput=updateScope;
updateScope();
let cacheKey,filtered;
function scopeSeries(p,channels){
 const fs=capture.fs,ref=$('#input-ref').checked;
 highCutoff.max=cutoff.max=fs/2-0.1;
 if(low.checked && !cutoff.checkValidity())throw Error('Set LPF cutoff from 0.1 to '+cutoff.max+' Hz for '+fs+' SPS.');
 if(high.checked && !highCutoff.checkValidity())throw Error('Set HPF cutoff from 0.1 to '+highCutoff.max+' Hz for '+fs+' SPS.');
 const settings=[fs,low.checked?number('#cutoff'):0,+lowOrder.value,+notch.value,+notchOrder.value,high.checked?number('#hpf-cutoff'):0,+highOrder.value];
 const key=[running,seconds.value,...settings].join('/');
 if(key!==cacheKey || filtered.source!==capture){
  filtered={source:capture, bank:colors.map(()=>scopeFilter(...settings)), values:new WeakMap()};
  cacheKey=key;
 }
 const first=running?Math.max(capture.offset,capture.rows.length-fs*Number(seconds.value)):capture.offset;
 const rows=capture.rows.slice(first),x=[],breaks=new Set();
 let t=0;
 rows.forEach((row,i)=>{
  if(i){
   const delta=(row.seq-rows[i-1].seq)>>>0;
   if(delta!==1)breaks.add(i);
   t+=delta/fs;
  }
  x.push(t);
  if(!filtered.values.has(row))filtered.values.set(row,row.codes.map((v,ch)=>filtered.bank[ch](v,row.seq)));
 });
 if(running)for(let j=0;j<x.length;j++)x[j]-=t;
 for(const ch of channels){
  const factor=A.volts(1,capture.regs[5+ch],capture.reference,ref);
  p.series.push({ch,x,breaks,y:rows.map(r=>filtered.values.get(r)[ch]*factor)});
 }
 p.foot.textContent=rows.length+' shown / '+capture.total+' received per channel · '+capture.missing+' missing · Filters affect Scope only. Statistics, FFT and exports use raw samples.';
}

function render(){if(!dirty)return;dirty=false;for(const [i,p]of plots.entries()){if(!p.canvas.closest('.panel').classList.contains('active')||!ap[i].p.classList.contains('active'))continue;p.series=[];
 if(i===0){
  liveLabel.textContent=running?(capture.buffered?'BUFFERING':capture.total?'LIVE':'WAITING'):capture?.total?'STOPPED':'IDLE';
  liveLabel.classList.toggle('live',running && !capture.buffered && capture.total>0);
 }
 try{if(capture?.total){requireData(i===2);const channels=Number(p.sel.value)<0?colors.map((_,j)=>j):[Number(p.sel.value)];
 if(i===0){scopeSeries(p,channels);draw(p);continue;}
 const rows=capture.retained(),breaks=new Set(rows.flatMap((r,j)=>j&&r.seq!==((rows[j-1].seq+1)>>>0)?[j]:[]));for(const ch of channels){const y=channel(ch);if(i===1){const hist=A.histogram(y,number('#bins'));p.series.push({ch,x:hist.x,y:hist.counts});}else{const fft=A.spectrum(y,capture.fs,full(ch),$('#window').value,$('#fft-ref').value);p.series.push({ch,x:fft.freq,y:fft.db});const desired=number('#desired'),k=Math.max(1,Math.min(fft.n/2-1,Math.round(desired*fft.n/capture.fs)));$('#ideal').textContent='Ideal Ain: '+(k*capture.fs/fft.n).toPrecision(7)+' Hz';}}p.foot.textContent=`${rows.length} retained samples/ch · missing ${capture.missing} · scroll to zoom / drag to pan / double-click to reset`+(i===2?' · FFT uses last power-of-two sample count':'');}else p.foot.textContent='No acquired data';}catch(e){p.foot.textContent=e.message;}draw(p);}}
$$('input,select').forEach(x=>x.addEventListener('change',()=>{dirty=true;}));new ResizeObserver(()=>dirty=true).observe($('#content'));setInterval(render,60);
function sessionFields(){
 return {
  MeasurementStart:localISO(capture.startedAt),
  MeasurementEnd:localISO(capture.endedAt),
  Duration_s:capture.elapsedSeconds,
  SamplingRate_Hz:capture.fs
 };
}
function csv(rows){
 const fields=sessionFields();
 return rows.map((row,i)=>row.concat(i?Object.values(fields):Object.keys(fields)).map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n';}
function exportFileName(ext){
 let name=$('#filename').value.trim().replace(/\.(csv|zip)$/i,'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[. ]+$/g,'').trim();
 if(!name)name='ADS1299_'+localISO(capture.startedAt).replace(/[:+]/g,'-').replace(/\.\d{3}/,'');
 if(/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(name))name='_'+name;
 return name+'.'+ext;
}
function downloadCsvFile(blob,name){
 const url=URL.createObjectURL(blob),a=el('a',{href:url,download:name},document.body);
 a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
async function saveSingleCsv(){
 requireData();if(running||starting||busy)throw Error('Stop acquisition before saving');
 const ch=saveChannels.flatMap((c,i)=>c.checked?[i]:[]);
 if(!ch.length)throw Error('Select at least one channel');
 const rows=capture.retained(),timing=sessionFields();
 if(!rows.length)throw Error('No retained samples');
 const counts={Mode:capture.continuous?'continuous':'acquire',RequestedDuration_s:capture.duration,EndReason:capture.endReason,ReceivedPerChannel:capture.total,SavedPerChannel:rows.length,Missing:capture.missing,FirstSavedSequence:rows[0].seq,LastSavedSequence:rows.at(-1).seq,SavedSampleDuration_s:rows.length/capture.fs};
 const fileName=exportFileName('csv');
 const gains=ch.map(c=>A.GAINS[(capture.regs[5+c]>>4)&7]);
 const meta={schema:'ADS1299 single CSV v1',measurement:{...timing,...counts},timeBasis:'PC local ISO 8601 with UTC offset. START request to final packet, stop request or disconnect. Duration uses monotonic elapsed time. Sample times are nominal.',fileName,record:$('#record').value,comments:$('#comments').value,created:new Date().toISOString(),sampleRate:capture.fs,referenceVolts:capture.reference,rawUnit:'ADC code (signed 24-bit)',inputReferred:$('#input-ref').checked,channels:ch.map(c=>c+1),gains,retained:rows.length,totalReceived:capture.total,missing:capture.missing,continuous:capture.continuous,registers:Array.from(capture.regs)};
 const header=['Sequence','NominalTime_s','Status',...ch.map(c=>'CH'+(c+1)),'ReferenceVolts',...ch.map(c=>'Gain_CH'+(c+1)),...Object.keys(counts),'MetadataJSON'];
 const first=[capture.reference,...gains,...Object.values(counts),JSON.stringify(meta)];
 const data=[header,...rows.map((r,i)=>[r.seq,r.seq/capture.fs,hex(r.status),...ch.map(c=>r.codes[c]),...(i===0?first:Array(first.length).fill(''))])];
 downloadCsvFile(new Blob([csv(data)],{type:'text/csv;charset=utf-8'}),fileName);
 notice('Saved '+rows.length+' samples/ch to '+fileName);
}
async function saveFiles(){requireData();if(running)throw Error('Stop acquisition before saving');const ch=saveChannels.flatMap((c,i)=>c.checked?[i]:[]),selected=saveNames.filter((_,i)=>saveItems[i].checked);if(!ch.length||!selected.length)throw Error('Select channels and items to save');if(selected.some(n=>n.includes('FFT')))requireData(true);const zip=new JSZip(),rows=capture.retained(),p=params(),inputRef=$('#input-ref').checked,values=selected.some(n=>n==='Data - Volts'||n==='FFT Data'||n==='Histogram Data')?ch.map(c=>channel(c)):[];
 const timing=sessionFields();
 const counts={Mode:capture.continuous?'continuous':'acquire',RequestedDuration_s:capture.duration,EndReason:capture.endReason,ReceivedPerChannel:capture.total,
  SavedPerChannel:rows.length,Missing:capture.missing,FirstSavedSequence:rows[0].seq,
  LastSavedSequence:rows.at(-1).seq,SavedSampleDuration_s:rows.length/capture.fs};
 zip.file('measurement.csv',csv([Object.keys(counts),Object.values(counts)]));
 const meta={measurement:{...timing,...counts},timeBasis:'PC local ISO 8601 with UTC offset. START request to final packet, stop request or disconnect. Duration uses monotonic elapsed time. Sample times are nominal.',record:$('#record').value,comments:$('#comments').value,created:new Date().toISOString(),sampleRate:capture.fs,referenceVolts:capture.reference,inputReferred:inputRef,channels:ch.map(c=>c+1),retained:rows.length,totalReceived:capture.total,missing:capture.missing,continuous:capture.continuous,analysis:p,registers:capture.regs};zip.file('metadata.json',JSON.stringify(meta,null,2));
 for(const name of selected){if(name==='Register Settings')zip.file('registers.csv',csv([['Register','Address','Value'],...A.NAMES.map((n,a)=>[n,hex(a),hex(capture.regs[a])])]));else if(name.startsWith('Data -')){const volts=name.endsWith('Volts');zip.file(volts?'data-volts.csv':'data-codes.csv',csv([['Sequence','NominalTime_s','Status',...ch.map(c=>'CH'+(c+1))],...rows.map((r,i)=>[r.seq,r.seq/capture.fs,hex(r.status),...ch.map((c,j)=>volts?values[j][i]:r.codes[c])])]));}else if(name.endsWith('Analysis')){const i=name.startsWith('FFT')?2:name.startsWith('Histogram')?1:0,data=ch.map(c=>statistics(i,c));zip.file(name.toLowerCase().replaceAll(' ','-')+'.csv',csv([['Parameter',...ch.map(c=>'CH'+(c+1))],...Object.keys(data[0]).map(k=>[k,...data.map(d=>Number.isFinite(d[k])?d[k]:'')])]));}else for(const [j,c]of ch.entries()){if(name==='FFT Data'){const s=A.spectrum(values[j],capture.fs,full(c),p.window,$('#fft-ref').value);zip.file('fft-ch'+(c+1)+'.csv',csv([['Frequency_Hz',$('#fft-ref').value,'Power_V2'],...s.freq.map((f,i)=>[f,s.db[i],s.power[i]])]));}else{const s=A.histogram(values[j],number('#bins'));zip.file('histogram-ch'+(c+1)+'.csv',csv([['Lower_V','Upper_V','Count'],...s.counts.map((n,i)=>[s.edges[i],s.edges[i+1],n])]));}}}
 const blob=await zip.generateAsync({type:'blob'}),url=URL.createObjectURL(blob),a=el('a',{href:url,download:exportFileName('zip')},document.body);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);notice('Saved '+rows.length+' samples/ch');
}
async function dfuRun(fn){
 if(dfuBusy||busy||running||!online)return;
 dfuBusy=true;controls();
 try{await fn();}catch(e){$('#dfu-status').textContent=e.message;error(e);}finally{dfuBusy=false;controls();}
}
$('#dfu-arm').onclick=()=>dfuRun(async()=>{await link.command(6);dfuArmed=true;$('#dfu-status').textContent='DFU 허용됨 (5분). 서명된 BIN을 선택하거나 현재 이미지를 확정하세요.';});
$('#dfu-exit').onclick=()=>dfuRun(async()=>{await link.command(7);dfuArmed=false;$('#dfu-status').textContent='DFU 종료 — 측정 가능';});
$('#dfu-list').onclick=()=>dfuRun(async()=>{$('#dfu-status').textContent=JSON.stringify(await (await link.dfuClient()).list(),(k,v)=>v instanceof Uint8Array?Array.from(v,b=>b.toString(16).padStart(2,'0')).join(''):v,2);});
$('#dfu-upload').onclick=()=>dfuRun(async()=>{
 if(!dfuArmed)throw Error('먼저 USER 버튼을 누른 채 DFU 허용을 클릭하세요.');
 const file=$('#dfu-file').files[0];if(!file)throw Error('서명된 xiao-update.bin을 선택하세요.');
 const bytes=new Uint8Array(await file.arrayBuffer());EegDfu.readImageHash(bytes);
 const client=await link.dfuClient();$('#dfu-status').textContent='업로드 중 — 전원과 연결을 유지하세요.';
 const hash=await client.upload(bytes,p=>$('#dfu-progress').value=p*100);
 await client.test(hash);$('#dfu-status').textContent='시험 이미지 지정 완료. 재부팅 후 다시 연결하여 측정을 확인하고 펌웨어를 확정하세요.';
 await client.reset();await link.disconnect();
});
$('#dfu-confirm').onclick=()=>dfuRun(async()=>{if(!dfuArmed)throw Error('USER 버튼을 누른 채 DFU 허용을 클릭하세요.');await (await link.dfuClient()).confirm();$('#dfu-status').textContent='현재 펌웨어 확정 확인 완료';});
pages[1].b.click();refresh();
})();
