// Compare both response series to the unmodified upstream Rust CPU reference.
use std::{env, fs};
use serde_json::Value;
use vf_neural::{ConnectomeSnapshot, CpuRuntime, NeuralParams, Stimulus};

fn main() {
    let args: Vec<_> = env::args().collect();
    let graph = ConnectomeSnapshot::load_dir(&args[1]).unwrap();
    let mut cpu = CpuRuntime::new(graph, NeuralParams::default());
    let mut initial = cpu.state();
    let bytes = fs::read(&args[2]).unwrap();
    for (w, b) in initial.weights.iter_mut().zip(bytes.chunks_exact(4)) {
        *w = f32::from_le_bytes(b.try_into().unwrap());
    }
    assert_eq!(initial.weights.len()*4, bytes.len());
    drop(bytes);
    let ports: Value = serde_json::from_slice(&fs::read(&args[3]).unwrap()).unwrap();
    let runs = fs::read_to_string(&args[4]).unwrap();
    for line in runs.lines() {
        let run: Value = serde_json::from_str(line).unwrap();
        let eye = run["eye"].as_str().unwrap();
        let pulse: Vec<_> = ports[eye].as_array().into_iter().flatten()
            .map(|v| Stimulus { neuron: v.as_u64().unwrap() as usize, current: 2.0 }).collect();
        cpu.load_state(&initial).unwrap();
        for (t, point) in run["series"].as_array().unwrap().iter().enumerate() {
            let result = cpu.step(if t == 0 { &pulse } else { &[] }, false).unwrap();
            let motor = ports["motor"].as_array().unwrap().iter()
                .filter(|i| cpu.spikes()[i.as_u64().unwrap() as usize] == 1).count();
            assert_eq!(point["positive"].as_u64().unwrap(), result.spike_count as u64, "{eye} step {t}");
            assert_eq!(point["motor"].as_u64().unwrap(), motor as u64, "{eye} motor step {t}");
        }
        println!("{eye}: reference counts match.");
    }
}
