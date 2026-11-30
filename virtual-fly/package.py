"""Pack an official incoming CSR snapshot into outgoing rows for frozen inference."""
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

snapshot, weights, output = map(Path, sys.argv[1:4])
output.mkdir(exist_ok=True, parents=True)
manifest = json.loads((snapshot / "manifest.json").read_text())
expected = "e4384d5c0c77b788bfc918517ee289876c97e1472c23204965b0614b563bd706"
with weights.open("rb") as f:
    assert hashlib.file_digest(f, "sha256").hexdigest() == expected
reference = json.loads(Path(sys.argv[4]).read_text())
assert manifest["source_sha256"] == reference["source_data"]["male_cns"]["source_sha256"]
n, e = manifest["neuron_count"], manifest["edge_count"]
assert (n, e) == (166700, 25582938)
pre = np.fromfile(snapshot / manifest["pre_indices_file"], "<u4")
rows = np.fromfile(snapshot / manifest["row_offsets_file"], "<u4")
nt = np.fromfile(snapshot / manifest["neurotransmitters_file"], "u1")
role = np.fromfile(snapshot / manifest["modulator_roles_file"], "u1")
magnitudes = np.fromfile(weights, "<f4")
assert len(magnitudes) == len(pre) == e
post = np.repeat(np.arange(n, dtype="<u4"), np.diff(rows).astype(np.intp))
# Stable order within each source. Summing active sources in ascending order
# preserves upstream's incoming CSR addition order for every destination.
order = np.argsort(pre, kind="stable")
offsets = np.r_[0, np.cumsum(np.bincount(pre, minlength=n))].astype("<u4")
sign = np.choose(nt, [0, 1, -1, -1, 0, 0, 0, -1]).astype("f4")
sign[role == 1] = 0  # modulation cannot affect frozen weights or membrane
offsets.tofile(output / "offsets.bin")
post[order].tofile(output / "targets.bin")
(magnitudes[order] * sign[pre[order]]).astype("<f4").tofile(output / "strength.bin")
a = pd.read_feather(snapshot / "annotations.feather")
assert np.array_equal(a.bodyId.to_numpy(), np.fromfile(snapshot / manifest["body_ids_file"], "<u8"))
eyes = a.type.eq("R1-R6")
ports = {s: np.flatnonzero(eyes & a.rootSide.eq(s)).tolist() for s in ("L", "R")}
ports["motor"] = np.flatnonzero(a.superclass.eq("vnc_motor")).tolist()
# Use only annotated chordotonal afferents entering each leg nerve.
chordotonal = (a.superclass.eq("vnc_sensory") & a["class"].eq("mechanosensory_proprioceptive")
               & a.subclass.eq("chordotonal organ"))
ports["legs"] = {}
for segment, nerves in {"f": ["ProLN", "ProCN"], "m": ["MesoLN"], "h": ["MetaLN"]}.items():
    for side in ("L", "R"):
        mask = chordotonal & a.entryNerve.isin(nerves) & a.rootSide.eq(side)
        indices = np.flatnonzero(mask).tolist()
        assert indices
        ports["legs"][side.lower()+segment] = indices
assert all(ports.values())
(output / "ports.json").write_text(json.dumps(ports))
