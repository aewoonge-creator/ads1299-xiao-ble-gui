'use strict';
// Normalized biquads. Each section has unity DC gain, so a new
// segment starts at the first sample level rather than at zero.
function scopeFilter(fs, cutoff, order, notch, notchOrder) {
  const stages = [];
  if (cutoff) {
    if (!(cutoff > 0 && cutoff < fs/2 && Number.isInteger(order) && order >= 1 && order <= 8))
      throw Error('LPF cutoff must be above 0 and below '+fs/2+' Hz (order 1?8).');
    const k = Math.tan(Math.PI*cutoff/fs);
    if (order % 2) stages.push([k/(1+k), k/(1+k), 0, (k-1)/(k+1), 0]);
    for (let j=0; j<Math.floor(order/2); j++) {
      const damping = 2*Math.sin(Math.PI*(2*j+1)/(2*order));
      const d = 1+damping*k+k*k, b = k*k/d;
      stages.push([b, 2*b, b, 2*(k*k-1)/d, (1-damping*k+k*k)/d]);
    }
  }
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
      const y=reset ? x : b0*x+z[0];
      z[0]=b1*x-a1*y+(reset ? (b2-a2)*x : z[1]);
      z[1]=b2*x-a2*y;
      x=y;
    }
    return x;
  };
}
if(typeof module!=='undefined') module.exports=scopeFilter;
