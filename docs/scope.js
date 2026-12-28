'use strict';
// Cascaded Butterworth sections, bilinear transform with prewarped cutoff.
function scopeFilter(fs, cutoff, order, notch, notchOrder, highCutoff=0, highOrder=2) {
  const stages = [];
  function butterworth(hz, n, high) {
    if (hz===0) return;
    if (!(hz>0 && hz<fs/2 && Number.isInteger(n) && n>=1 && n<=8))
      throw Error('Invalid '+(high?'HPF':'LPF')+' cutoff or order.');
    const k=Math.tan(Math.PI*hz/fs), sign=high?-1:1;
    if (n%2) {
      const b=(high?1:k)/(1+k);
      stages.push([b,sign*b,0,(k-1)/(k+1),0]);
    }
    for(let j=0;j<Math.floor(n/2);j++){
      const damping=2*Math.sin(Math.PI*(2*j+1)/(2*n));
      const d=1+damping*k+k*k, b=(high?1:k*k)/d;
      stages.push([b,sign*2*b,b,2*(k*k-1)/d,(1-damping*k+k*k)/d]);
    }
  }
  if(highCutoff && cutoff && highCutoff>=cutoff)
    throw Error('HPF cutoff must be lower than LPF cutoff.');
  butterworth(highCutoff,highOrder,true);
  const highStages=stages.length;
  butterworth(cutoff,order,false);
  if (notch) {
    if (!(notch>0 && notch<fs/2 && [2,4,6,8].includes(notchOrder)))
      throw Error('Invalid notch frequency or order.');
    const w=2*Math.PI*notch/fs, alpha=Math.sin(w)/(2*30), b=1/(1+alpha), a=-2*Math.cos(w)*b;
    for (let j=0; j<notchOrder/2; j++) stages.push([b,a,b,a,(1-alpha)*b]);
  }
  const state=stages.map(()=>[0,0]);
  let next;
  return (x,seq)=>{
    const reset=seq!==next;
    next=(seq+1)>>>0;
    for(let i=0;i<stages.length;i++){
      const [b0,b1,b2,a1,a2]=stages[i], z=state[i];
      // Initialize at the steady state for a constant input after each gap.
      const y=reset ? (i<highStages?0:x) : b0*x+z[0];
      z[0]=reset ? y-b0*x : b1*x-a1*y+z[1];
      z[1]=b2*x-a2*y;
      x=y;
    }
    return x;
  };
}
if(typeof module!=='undefined') module.exports=scopeFilter;
