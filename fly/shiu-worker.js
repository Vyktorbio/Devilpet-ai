/* Browser implementation of Shiu et al.'s LIF equations (v630, default_params).
 * Voltages are in mV relative to -52 mV; dt is 0.1 ms. */
class ShiuNetwork {
  constructor(graph, ports, random = Math.random) {
    const {nodes, edges} = ports;
    if (graph.byteLength !== 4 * (nodes + 1 + 2 * edges)) throw Error('Grafo incompleto');
    this.offsets = new Uint32Array(graph, 0, nodes + 1);
    this.targets = new Uint32Array(graph, 4 * (nodes + 1), edges);
    this.weights = new Float32Array(graph, 4 * (nodes + 1 + edges), edges);
    this.sugar = new Set(ports.sugar);
    this.mn9 = ports.mn9;
    this.random = random;
    this.v = new Float64Array(nodes);
    this.g = new Float64Array(nodes);
    this.ready = new Uint32Array(nodes);
    this.active = new Set();
    this.queue = Array.from({length:19}, () => []);
    this.tick = 0;
  }
  step(contact, ticks = 250) {
    const vm = Math.exp(-0.1/20), gs = Math.exp(-0.1/5);
    const coupling = (vm-gs)/3;
    let motor = 0;
    for (let i=0; i<ticks; i++, this.tick++) {
      const now = this.tick;
      const later = this.queue[(now+18)%19];
      for (const id of this.active) {
        if (this.ready[id] <= now) this.v[id] = vm*this.v[id] + coupling*this.g[id];
        this.g[id] *= gs;
        if (this.v[id] > 7 && this.ready[id] <= now) {
          later.push(id);
          if (id === this.mn9) motor++;
          this.g[id] = this.v[id] = 0;
          this.ready[id] = now + (this.sugar.has(id) ? 0 : 22);
        }
        if (Math.abs(this.g[id])+Math.abs(this.v[id]) < 1e-8) this.active.delete(id);
      }
      const due = this.queue[now%19];
      for (const src of due) {
        for (let e=this.offsets[src]; e<this.offsets[src+1]; e++) {
          const id=this.targets[e];
          this.g[id] += this.weights[e]*0.275;
          this.active.add(id);
        }
      }
      due.length=0;
      if (contact) for (const id of this.sugar) {
        if (this.random() < 0.015) {
          this.v[id] += 68.75;
          this.active.add(id);
        }
      }
    }
    return motor;
  }
}

if (typeof module !== 'undefined') module.exports = ShiuNetwork;
else {
  let brain;
  self.onmessage = async ({data}) => {
    try {
      if (!brain) {
        const responses = await Promise.all(['ports.json','graph.bin'].map(p=>fetch('../shiu-data/'+p)));
        if (responses.some(r=>!r.ok)) throw Error('Dados do conectoma indisponíveis');
        const ports = await responses[0].json();
        brain = new ShiuNetwork(await responses[1].arrayBuffer(), ports);
        postMessage({ready:true,nodes:ports.nodes});
      } else postMessage({spikes:brain.step(data.contact),epoch:data.epoch});
    } catch (err) { postMessage({error:err.message}); }
  };
}
