const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Network = require('../fly/shiu-worker.js');
const dir = process.argv[2];
const ports = JSON.parse(fs.readFileSync(path.join(dir,'ports.json'),'utf8'));
const bytes = fs.readFileSync(path.join(dir,'graph.bin'));
let state = 42;
const net = new Network(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength), ports,
  () => ((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296));
assert.ok(ports.nodes>100000 && ports.edges>1000000);
assert.equal(net.step(false,1000),0);
let spikes=0;
for(let i=0;i<16 && !spikes;i++) spikes+=net.step(true,2500);
assert.ok(spikes>0,'MN9 must respond to sugar input on the published graph');
console.log(ports.nodes,'neurons,',ports.edges,'signed edges; MN9 responded.');
