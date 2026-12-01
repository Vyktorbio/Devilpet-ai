import {dorsalImage} from './dorsal.mjs';
const colors={banana:'#e9bc4b',levedura:'#e6c397',amarga:'#8b548d',agua:'#75c0d3'};
export function createMap(canvas){
  const g=canvas.getContext('2d'),center={x:0,z:0};
  let w=0,h=0,k=1,detail=1,wide=1,flyImage,panX=0,panZ=0;
  function resize(){
    const r=canvas.getBoundingClientRect(),d=Math.min(2,devicePixelRatio||1);
    w=r.width;h=r.height;canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);g.setTransform(d,0,0,d,0,0);
  }
  new ResizeObserver(resize).observe(canvas);resize();
  function ellipse(x,y,rx,ry,angle,color){
    g.beginPath();g.ellipse(x,y,rx,ry,angle,0,Math.PI*2);g.fillStyle=color;g.fill();
  }
  const soil=document.createElement('canvas');soil.width=soil.height=192;
  const brush=soil.getContext('2d');let seed=17;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let i=0;i<680;i++){
    brush.fillStyle=i%3?'rgba(44,37,26,.11)':'rgba(228,209,143,.22)';
    brush.beginPath();brush.ellipse(random()*192,random()*192,random()*4+.25,random()+.3,random()*Math.PI,0,Math.PI*2);brush.fill();
  }
  const litter=g.createPattern(soil,'repeat');
  function draw({world,fly,follow}){
    const R=world.radius,light=DevilPetArena.daylight(world);
    k=follow?Math.min(w,h)/(13*detail):Math.min(w,h)/((R*2+5)*wide);
    center.x=follow?fly.x:panX;center.z=follow?fly.z:panZ;
    g.fillStyle='#23332c';g.fillRect(0,0,w,h);
    g.save();g.translate(w/2,h/2);g.scale(k,k);g.translate(-center.x,-center.z);
    g.beginPath();g.arc(0,0,R,0,2*Math.PI);
    const ground=g.createRadialGradient(R*.14,-R*.18,0,0,0,R*1.12);
    ground.addColorStop(0,'#bdac84');ground.addColorStop(.64,'#a39970');ground.addColorStop(1,'#697c58');
    g.fillStyle=ground;g.fill();g.lineWidth=.22;g.strokeStyle='#92a789';g.stroke();
    g.save();g.clip();g.scale(.06,.06);g.fillStyle=litter;g.fillRect(-R/.06,-R/.06,2*R/.06,2*R/.06);g.restore();
    const s=world.shade;
    ellipse(s.x,s.z,s.r,s.r,0,'rgba(32,65,43,.22)');
    for(let i=0;i<7;i++){
      const a=i*2.4,k=s.r*.43;
      g.save();g.translate(s.x,s.z);g.rotate(a);g.scale(k,k);
      const blade=g.createLinearGradient(0,-.38,0,.38);
      blade.addColorStop(0,'#456547');blade.addColorStop(.48,'#6f905c');blade.addColorStop(.5,'#88a16b');blade.addColorStop(1,'#50764c');
      g.beginPath();g.moveTo(0,0);g.bezierCurveTo(.58,-.5,1.55,-.46,2.12,-.08);
      g.bezierCurveTo(1.48,.43,.51,.49,0,0);g.fillStyle=blade;g.fill();
      g.lineWidth=.018;g.strokeStyle='rgba(212,217,158,.6)';g.beginPath();
      g.moveTo(.10,0);g.quadraticCurveTo(1.1,.03,2.1,-.08);
      for(let j=1;j<=5;j++){
        const u=j*.3,half=.26*Math.sin(u/2.12*Math.PI);
        for(const sign of [-1,1]){g.moveTo(u,0);g.quadraticCurveTo(u+.13,half*sign*.65,u+.27,half*sign);}
      }
      g.stroke();g.restore();
    }
    for(const item of [...world.foods,...world.waters]){
      const kind=item.kind||'agua',size=(.45+.55*Math.sqrt(item.amount));
      g.save();g.translate(item.x,item.z);g.scale(size,size);
      ellipse(.10,.17,1,.65,0,'rgba(38,34,24,.23)');
      if(kind==='banana'){
        g.beginPath();g.arc(-.13,-.22,.78,.08,Math.PI*.87);g.strokeStyle=colors.banana;g.lineCap='round';g.lineWidth=.43;g.stroke();
      }else if(kind==='levedura'){
        for(let j=0;j<8;j++){
          const ang=j*2.4,r=j===0?0:.53;
          const x=Math.cos(ang)*r,y=Math.sin(ang)*r;
          const grad=g.createRadialGradient(x-.1,y-.13,.04,x,y,.46);
          grad.addColorStop(0,'#f3deaf');grad.addColorStop(1,'#ad8254');
          ellipse(x,y,.43,.35,ang,grad);
        }
      }else if(kind==='agua'){
        const pool=g.createRadialGradient(-.25,-.24,.05,0,0,1.19);
        pool.addColorStop(0,'#c2e4df');pool.addColorStop(.44,'#77afb3');pool.addColorStop(.8,'#528b98');pool.addColorStop(1,'#8ac7ce');
        ellipse(0,0,1.15,.78,-.42,pool);
        ellipse(-.33,-.22,.26,.07,-.42,'rgba(250,255,250,.9)');
        ellipse(.51,-.1,.09,.045,-.6,'#e3f7ea');
      }else{
        const fruit=g.createRadialGradient(-.22,-.25,.02,0,0,.82);
        fruit.addColorStop(0,'#bda4b4');fruit.addColorStop(.4,'#826588');fruit.addColorStop(1,'#534157');
        ellipse(0,0,.75,.69,-.42,fruit);
        for(let j=0;j<5;j++){const a=j*1.2566;ellipse(.21+Math.cos(a)*.11,-.25+Math.sin(a)*.11,.13,.05,a,'#4e5542');}
      }
      g.restore();
    }
    for(const t of world.threats)ellipse(t.x,t.z,1+Math.min(1,t.age/t.duration)*6,1+Math.min(1,t.age/t.duration)*6,0,'rgba(39,33,43,.3)');
    if(light<.9){
      g.fillStyle='rgba(15,30,48,'+(.38*(1-light))+')';
      g.fillRect(center.x-w/k,center.z-h/k,2*w/k,2*h/k);
    }
    if(flyImage){
      ellipse(fly.x+.13,fly.z+.18,1.4,.67,fly.heading,'rgba(42,39,26,.23)');
      flyImage(g,fly);
    }else{
      ellipse(fly.x,fly.z,.36,.36,0,'#39291f');
    }
    g.restore();
  }
  return {name:'Vista dorsal 2D',attach(model){flyImage=dorsalImage(model);},draw,
    point(x,y){const r=canvas.getBoundingClientRect();return [center.x+(x-r.left-w/2)/k,center.z+(y-r.top-h/2)/k];},
    drag(dx,dy,follow){if(!follow){panX-=dx/k;panZ-=dy/k;}},
    zoom(f,follow){if(follow)detail=Math.max(.5,Math.min(4,detail*f));else wide=Math.max(.4,Math.min(2.5,wide*f));}
  };
}
