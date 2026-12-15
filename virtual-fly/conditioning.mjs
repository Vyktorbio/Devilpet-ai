import {FrozenNetwork} from './engine.mjs';

// Experimental browser rule on measured KC→MBON edges. Not a reconstruction
// of biological learning rates, dopamine compartments or appetitive choice.
export class Conditioning {
  constructor(net, groups) {
    if (groups.neurons !== net.n) throw Error('O mapa de cheiros não corresponde à rede.');
    const {n, offsets, targets, strength} = net;
    for(const k of ['A','B','pam','kc','mbon']) {
      if(!groups[k]?.length || groups[k].some(i=>!Number.isInteger(i)||i<0||i>=n))
        throw Error('Grupo neural inválido: '+k);
    }
    this.groups=groups;
    this.source=net;
    this.cue=null; this.pairings={A:0,B:0}; this.changed=new Map();
    const outputs=new Set(groups.mbon);
    this.edges=[];
    for(const src of groups.kc)
      for(let edge=offsets[src];edge<offsets[src+1];edge++)
        if(strength[edge]>0 && outputs.has(targets[edge])) this.edges.push({src,edge,dst:targets[edge],base:strength[edge]});
    if(!this.edges.length)throw Error('Não há sinapses KC → MBON elegíveis.');
  }
  simulate(label,{pair=false}={}) {
    if(!['A','B'].includes(label))throw Error('Escolha o estímulo A ou B.');
    const {offsets,targets,strength,motors,n}=this.source, g=this.groups;
    const brain=new FrozenNetwork(offsets,targets,strength,motors);
    const memory=new Float32Array(n);
    const eligibility=pair?new Float64Array(this.edges.length):null;
    const output=new Uint16Array(g.mbon.length);
    let motor=0,kcSpikes=0,dopamine=0;
    for(let t=0;t<48;t++) {
      const inputs=t<24&&t%4===0?g[label]:[];
      const reward=pair&&t>=16&&t<36&&t%4===0;
      const stats=brain.step(reward?[...inputs,...g.pam]:inputs);
      motor+=stats.motor;
      if(reward)for(const k of g.pam) dopamine+=brain.events[k]===1;
      for(let j=0;j<g.mbon.length;j++)output[j]+=brain.events[g.mbon[j]]===1;
      for(const k of g.kc){
        const spike=brain.events[k]===1;
        kcSpikes+=spike;
        memory[k]=memory[k]*.8+(spike?1:0);
      }
      if(pair&&t>=16&&t<36)
        for(let i=0;i<this.edges.length;i++){
          const {src,dst}=this.edges[i];
          if(brain.events[dst]===1)eligibility[i]+=memory[src];
        }
    }
    this.cue=label;
    if(pair&&dopamine){
      this.pairings[label]++;
      for(let i=0;i<this.edges.length;i++){
        if(eligibility[i]<.02)continue;
        const {edge,base}=this.edges[i];
        const next=Math.fround(Math.min(base*1.8,strength[edge]+base*.20*Math.min(1,eligibility[i])));
        if(strength[edge]!==next){strength[edge]=next;this.changed.set(edge,next);}
      }
    }
    return {label,kcSpikes,motor,mbon:output.reduce((a,b)=>a+b,0),profile:Array.from(output),dopamine};
  }
  reset(){
    for(const {edge,base} of this.edges)if(this.changed.has(edge))this.source.strength[edge]=base;
    this.changed.clear();this.cue=null;this.pairings={A:0,B:0};
  }
  status(){return {adjusted:this.changed.size,pairings:{...this.pairings}};}
}
