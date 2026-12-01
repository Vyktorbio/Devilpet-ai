import {mountBody} from './body/view.mjs';
const $ = selector => document.querySelector(selector);
const status = $('#status'), load = $('#load'), controls = $('#controls');
let worker, ready=false, paused=false, busy=false, raf=0;
let latestPose;
let surface,history=[],lastChart=0;
function schedule(){
  if(!ready||paused||busy||document.hidden||raf)return;
  raf=requestAnimationFrame(()=>{
    raf=0;
    busy=true;
    worker.postMessage('advance');
  });
}
function stopFrame(){cancelAnimationFrame(raf);raf=0;}
document.addEventListener('visibilitychange',()=>document.hidden?stopFrame():schedule());
$('#pause').onclick=()=>{
  paused=!paused;
  $('#pause').textContent=paused?'Continuar':'Pausar';
  controls.querySelectorAll('button').forEach(b=>b.disabled=paused);
  status.textContent=paused?'Simulação pausada.':'Simulação em andamento.';
  if(paused)stopFrame();else schedule();
};
$('#start-mode').onchange=()=>surface?.preview($('#start-mode').value);
mountBody($('#body-canvas')).then(v=>{
  $('#orientation').textContent='Arraste para girar e use + ou − para ajustar o zoom.';
  surface=v; if(latestPose)v.pose(latestPose); else v.preview($('#start-mode').value); return v;
}).catch(err=>{ $('#orientation').textContent='Visualização 3D indisponível neste navegador: '+err.message;return null; });
function fail(message) {
  stopFrame();ready=false;busy=false;worker?.terminate();
  $('#pause').disabled=true;$('#start-mode').disabled=false;
  controls.hidden = true; load.hidden = false; load.disabled = false;
  status.textContent = message;
}
function show(samples) {
  $('#results').hidden = false;
  const motor = samples.reduce((s,x) => s+x.motor,0);
  $('#stats').textContent = motor + ' eventos motores nos últimos ' + samples.length + ' passos.';
  const canvas = $('#results canvas'), ctx = canvas.getContext('2d');
  ctx.clearRect(0,0,canvas.width,canvas.height);
  const scale = Math.log1p(Math.max(1,...samples.map(x=>x.positive)));
  for (const [field,color] of [['positive','#a5e9c9'],['motor','#fac773']]) {
    ctx.beginPath(); ctx.strokeStyle=color; ctx.lineWidth=2;
    samples.forEach((d,i)=>{
      const x=4+i*(canvas.width-8)/(samples.length-1), y=140-132*Math.log1p(d[field])/scale;
      if (i) ctx.lineTo(x,y); else ctx.moveTo(x,y);
    });
    ctx.stroke();
  }
  const table=$('tbody');
  table.replaceChildren();
  samples.forEach((d,i)=>{
    const row=table.insertRow();
    for (const value of [i+1,d.positive,d.motor]) row.insertCell().textContent=value;
  });
}
load.onclick = () => {
  load.disabled=true;$('#start-mode').disabled=true;paused=false;history=[];lastChart=0;
  worker = new Worker(new URL('./worker.mjs', import.meta.url), {type:'module'});
  worker.onerror = () => fail('O navegador interrompeu o processamento. Você pode tentar carregar novamente.');
  worker.onmessage = ({data}) => {
    if (data.error) return fail(data.error);
    if (data.status) status.textContent=data.status;
    if(data.initial){latestPose=data.initial;surface?.pose(latestPose);}
    if (data.ready) {
      load.hidden=true; controls.hidden=false;
      ready=true;$('#pause').disabled=false;$('#pause').textContent='Pausar';
      controls.querySelectorAll('button').forEach(b=>b.disabled=false);
      status.textContent='Simulação em andamento.';schedule();
    }
    if (data.samples) {
      busy=false;
      latestPose=data.pose;surface?.pose(latestPose);
      $('#clock').textContent=Math.round(data.milliseconds)+' ms simulados';
      history=history.concat(data.samples).slice(-32);
      if(performance.now()-lastChart>300){show(history);lastChart=performance.now();}
      schedule();
    }
  };
  worker.postMessage({type:'load',start:$('#start-mode').value});
};
controls.onclick = ({target}) => {
  if (!target.dataset.eye) return;
  worker.postMessage(target.dataset.eye);
};
