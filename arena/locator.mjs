// Fixed overview for placing resources relative to the fly when following it.
export function drawLocator(canvas,world,fly){
  const g=canvas.getContext('2d'),size=canvas.width,r=size*.44;
  const scale=r/world.radius,mid=size/2;
  const dot=(x,z,radius,color)=>{
    g.fillStyle=color;g.beginPath();g.arc(mid+x*scale,mid+z*scale,radius,0,Math.PI*2);g.fill();
  };
  g.clearRect(0,0,size,size);
  dot(0,0,r,'#405448');
  g.strokeStyle='#91a27f';g.lineWidth=2;g.stroke();
  const shade=world.shade;dot(shade.x,shade.z,shade.r*scale,'#263d32');
  for(const f of world.foods)dot(f.x,f.z,3.8,{banana:'#f8d564',levedura:'#eace9b',amarga:'#cd9bd1'}[f.kind]);
  for(const w of world.waters)dot(w.x,w.z,4,'#87d5e1');
  g.save();g.translate(mid+fly.x*scale,mid+fly.z*scale);g.rotate(fly.heading);
  g.fillStyle='#effaaa';g.strokeStyle='#233820';g.lineWidth=1.7;g.beginPath();
  g.moveTo(7,0);g.lineTo(-4,4.5);g.lineTo(-2.5,0);g.lineTo(-4,-4.5);g.closePath();g.fill();g.stroke();g.restore();
}
