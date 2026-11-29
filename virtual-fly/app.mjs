import {mountBody} from './body/view.mjs';
const $ = selector => document.querySelector(selector);
const status = $('#status'), load = $('#load'), controls = $('#controls');
let worker;
const view=mountBody($('#body-canvas')).then(v=>{
  $('#orientation').textContent='Arraste para girar. Após o pulso, deslize a barra para examinar cada passo.';
  return v;
}).catch(err=>{ $('#orientation').textContent='Visualização 3D indisponível neste navegador: '+err.message;return null; });
function fail(message) {
  worker?.terminate();
  controls.hidden = true; load.hidden = false; load.disabled = false;
  status.textContent = message;
}
function show(samples, elapsed) {
  $('#results').hidden = false;
  const motor = samples.reduce((s,x) => s+x.motor,0);
  $('#stats').textContent = motor + ' eventos motores em 32 passos · ' + Math.round(elapsed) + ' ms de processamento.';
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
  load.disabled=true;
  worker = new Worker(new URL('./worker.mjs', import.meta.url), {type:'module'});
  worker.onerror = () => fail('O navegador interrompeu o processamento. Você pode tentar carregar novamente.');
  worker.onmessage = ({data}) => {
    if (data.error) return fail(data.error);
    if (data.status) status.textContent=data.status;
    if (data.ready) {
      load.hidden=true; controls.hidden=false;
      status.textContent='Rede pronta. Escolha um estímulo.';
    }
    if (data.samples) {
      show(data.samples,data.elapsed);
      view.then(v=>v?.play(data.frames));
      status.textContent='Medição concluída.';
    }
    if (data.ready || data.samples) controls.querySelectorAll('button').forEach(b=>b.disabled=false);
  };
  worker.postMessage('load');
};
controls.onclick = ({target}) => {
  if (!target.dataset.eye) return;
  controls.querySelectorAll('button').forEach(b=>b.disabled=true);
  status.textContent='Calculando…'; $('#results').hidden=true;
  worker.postMessage(target.dataset.eye);
};
