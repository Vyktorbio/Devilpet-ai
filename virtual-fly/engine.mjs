// Frozen membrane/event dynamics from Virtual Fly's CPU reference (see LICENSE).
export class FrozenNetwork {
  constructor(offsets, targets, strength, motors) {
    this.offsets = offsets;
    this.targets = targets;
    this.strength = strength;
    this.motors = motors;
    this.n = offsets.length - 1;
    if (offsets[this.n] !== targets.length || targets.length !== strength.length) {
      throw Error("Arquivos de conexões incompatíveis.");
    }
    this.v = new Float32Array(this.n);
    this.current = new Float32Array(this.n);
    this.events = new Int8Array(this.n);
    this.cooldown = new Uint8Array(this.n);
  }
  step(stimulated = []) {
    const {current, events, offsets, targets, strength, cooldown, v} = this;
    current.fill(0);
    for (const i of stimulated) current[i] += 2;
    for (let i = 0; i < this.n; ++i) {
      const event = events[i];
      if (!event) continue;
      for (let j = offsets[i]; j < offsets[i + 1]; ++j) {
        current[targets[j]] += strength[j] * event;
      }
    }
    let count = 0;
    for (let i = 0; i < this.n; ++i) {
      events[i] = 0;
      if (cooldown[i]) { cooldown[i]--; continue; }
      v[i] = Math.fround(v[i] * Math.fround(0.95)) + current[i];
      if (Math.abs(v[i]) >= 1) {
        events[i] = Math.sign(v[i]);
        if (events[i] === 1) count++;
        v[i] = 0;
        cooldown[i] = 2;
      }
    }
    return {positive: count, motor: this.motors.reduce((s,i) => s + (events[i] === 1), 0)};
  }
}
