const assert=require('node:assert/strict'),filter=require('../web/scope.js');
function gain(freq,...params){
 const f=filter(250,...params);
 let power=0;
 for(let i=0;i<5000;i++){
  const y=f(Math.sin(2*Math.PI*freq*i/250),i);
  if(i>=2500)power+=y*y;
 }
 return Math.sqrt(power/1250);
}
for(let n=1;n<=8;n++){
 assert.ok(Math.abs(gain(40,40,n,0,2)-Math.SQRT1_2)<1e-6);
 assert.ok(gain(90,40,n,0,2)<0.3);
}
for(const hz of [50,60])for(const n of [2,4,6,8]){
 assert.ok(gain(hz,0,4,hz,n)<1e-6);
 assert.ok(gain(10,0,4,hz,n)>0.99);
}
const f=filter(250,40,4,60,2);
assert.equal(f(20,0),20);assert.equal(f(-10,3),-10);
assert.throws(()=>filter(250,125,4,0,2));
console.log('Scope response and gap tests passed');
