import {BODY_SCALE} from './fly.mjs';

// Wrap the laboratory worker without letting its in-flight messages outlive a session.
export function startNeural(world,fly,onUpdate,onFail) {
  const worker=new Worker(new URL('../virtual-fly/worker.mjs',import.meta.url),{type:'module'});
  let stopped=false,busy=false,ready=false,elapsed=0;
  const f={...fly,altitude:0,flying:false};
  const state={fly:f,pose:null,milliseconds:0,motors:0,status:'Carregando corpo e rede…'};
  const fail=message=>{if(stopped)return;stop();onFail(message);};
  function stop(){stopped=true;worker.terminate();}
  worker.onerror=()=>fail('O navegador interrompeu a rede.');
  worker.onmessage=({data})=>{
    if(stopped)return;
    if(data.error){fail(data.error);return;}
    if(data.status)state.status=data.status;
    if(data.ready){ready=true;state.status='Rede ativa';}
    if(data.initial||data.pose){
      state.pose=data.pose||data.initial;
      const i=data.thorax*7;
      f.x=state.pose[i]*BODY_SCALE;f.z=-state.pose[i+1]*BODY_SCALE;
      f.height=state.pose[i+2]*BODY_SCALE;
      const [w,x,y,z]=state.pose.subarray(i+3,i+7);
      f.heading=-Math.atan2(2*(w*z+x*y),1-2*(y*y+z*z));
    }
    if(data.samples){
      busy=false;state.milliseconds=data.milliseconds;
      state.motors=data.samples.reduce((sum,s)=>sum+s.motor,0);
      DevilPetArena.stepWorld(world,(data.milliseconds-elapsed)/1000);
      elapsed=data.milliseconds;
    }
    onUpdate(state);
  };
  worker.postMessage({type:'load',start:'ground',arena:{scale:BODY_SCALE,radius:world.radius,x:f.x,z:f.z,heading:f.heading}});
  function advance(){
    if(!ready||busy||stopped)return;
    busy=true;
    const h=f.heading;
    const eye=side=>{
      const x=f.x+Math.cos(h)*.65+side*Math.sin(h)*.65;
      const z=f.z+Math.sin(h)*.65-side*Math.cos(h)*.65;
      let light=DevilPetArena.lightAt(world,x,z);
      for(const shadow of world.threats){
        const radius=1+6*Math.min(1,shadow.age/shadow.duration);
        const d=Math.hypot(x-shadow.x,z-shadow.z);
        if(d<radius)light*=.18+.82*d/radius;
      }
      return Math.max(0,Math.min(1,light));
    };
    worker.postMessage({type:'advance',light:{L:eye(1),R:eye(-1)}});
  }
  return {advance,stop,eye(side){if(ready)worker.postMessage(side);}};
}
