// Small orthographic depth buffer for the anatomical mesh when WebGL is unavailable.
// Project only the insect. Canvas draws the rest of the habitat at screen resolution.
export function dorsalImage(body) {
  const canvas=document.createElement('canvas'), size=208, span=8;
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d'),image=ctx.createImageData(size,size);
  const depth=new Float32Array(size*size),pixels=image.data,models=[];
  body.group.traverse(mesh=>{
    if(!mesh.isMesh)return;
    const geo=mesh.geometry,vertices=geo.attributes.position.array;
    const c=mesh.material.color.clone().convertLinearToSRGB();
    models.push({mesh,vertices,normals:geo.attributes.normal.array,tri:geo.index.array,
      screen:new Float32Array(vertices.length),light:new Float32Array(vertices.length/3),
      rgb:[c.r,c.g,c.b].map(x=>18+224*x),alpha:mesh.material.opacity});
  });
  models.sort((a,b)=>b.alpha-a.alpha);
  let last=-Infinity;
  function project(model,fly){
    const {vertices,normals,screen,light}=model,m=model.mesh.matrixWorld.elements,s=size/span;
    for(let i=0;i<vertices.length;i+=3){
      const x=vertices[i],y=vertices[i+1],z=vertices[i+2];
      screen[i]=size/2+s*(m[0]*x+m[4]*y+m[8]*z+m[12]-fly.x);
      screen[i+1]=size/2+s*(m[2]*x+m[6]*y+m[10]*z+m[14]-fly.z);
      screen[i+2]=m[1]*x+m[5]*y+m[9]*z+m[13];
      const nx=normals[i],ny=normals[i+1],nz=normals[i+2];
      const sun=(m[1]-.4*m[0]-.35*m[2])*nx+(m[5]-.4*m[4]-.35*m[6])*ny+(m[9]-.4*m[8]-.35*m[10])*nz;
      light[i/3]=.63+.34*Math.max(0,Math.min(1.3,sun));
    }
  }
  function paint({screen:p,light,tri,rgb,alpha}){
    for(let t=0;t<tri.length;t+=3){
      const ia=tri[t],ib=tri[t+1],ic=tri[t+2],a=ia*3,b=ib*3,c=ic*3;
      const ax=p[a],ay=p[a+1],bx=p[b],by=p[b+1],cx=p[c],cy=p[c+1];
      const dx=bx-ax,dy=by-ay,ex=cx-ax,ey=cy-ay,det=dx*ey-dy*ex;
      if(Math.abs(det)<.008)continue;
      const top=Math.max(0,Math.ceil(Math.min(ay,by,cy)-.5)),bottom=Math.min(size-1,Math.floor(Math.max(ay,by,cy)-.5));
      const left=Math.max(0,Math.ceil(Math.min(ax,bx,cx)-.5)),right=Math.min(size-1,Math.floor(Math.max(ax,bx,cx)-.5));
      for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
        const px=x+.5-ax,py=y+.5-ay,u=(px*ey-py*ex)/det,v=(dx*py-dy*px)/det,w=1-u-v;
        if(u<0||v<0||w<0)continue;
        const d=w*p[a+2]+u*p[b+2]+v*p[c+2],j=y*size+x;
        if(d<=depth[j])continue;
        depth[j]=d;
        const k=j*4,l=w*light[ia]+u*light[ib]+v*light[ic];
        const under=(1-alpha)*pixels[k+3]/255,coverage=alpha+under;
        for(let ch=0;ch<3;ch++)pixels[k+ch]=(rgb[ch]*l*alpha+pixels[k+ch]*under)/coverage;
        pixels[k+3]=255*coverage;
      }
    }
  }
  return function draw(g,fly){
    const now=performance.now();
    if(now-last>65){
      last=now;body.group.updateMatrixWorld(true);depth.fill(-Infinity);pixels.fill(0);
      for(const model of models){project(model,fly);paint(model);}
      ctx.putImageData(image,0,0);
    }
    g.drawImage(canvas,fly.x-span/2,fly.z-span/2,span,span);
  };
}
