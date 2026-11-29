"""Pack Shiu v630's signed graph in the original completeness-table order."""
import csv
import json
import sys
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq

source, dest = map(Path, sys.argv[1:])
dest.mkdir(parents=True, exist_ok=True)
with (source / "2023_03_23_completeness_630_final.csv").open() as f:
    rows = csv.reader(f)
    next(rows)
    neurons = {row[0]: i for i, row in enumerate(rows)}

# IDs from example.ipynb at philshiu/Drosophila_brain_model@91bdd1e.
sugar = [
    "720575940624963786",
    "720575940630233916",
    "720575940637568838",
    "720575940638202345",
    "720575940617000768",
    "720575940630797113",
    "720575940632889389",
    "720575940621754367",
    "720575940621502051",
    "720575940640649691",
    "720575940639332736",
    "720575940616885538",
    "720575940639198653",
    "720575940620900446",
    "720575940617937543",
    "720575940632425919",
    "720575940633143833",
    "720575940612670570",
    "720575940628853239",
    "720575940629176663",
    "720575940611875570"
]
columns = ["Presynaptic_Index", "Postsynaptic_Index", "Excitatory x Connectivity"]
table = pq.read_table(source / "2023_03_23_connectivity_630_final.parquet", columns=columns)
pre, post, weights = [table[c].to_numpy() for c in columns]
n = len(neurons)
assert pre.min() >= 0 and post.min() >= 0 and max(pre.max(), post.max()) < n
order = np.argsort(pre, kind="stable")
offsets = np.empty(n + 1, dtype="<u4")
offsets[0] = 0
offsets[1:] = np.bincount(pre.astype(int), minlength=n).cumsum()
with (dest / "graph.bin").open("wb") as f:
    offsets.tofile(f)
    post[order].astype("<u4").tofile(f)
    weights[order].astype("<f4").tofile(f)
(dest / "ports.json").write_text(json.dumps(dict(nodes=n, edges=len(pre),
    sugar=[neurons[x] for x in sugar], mn9=neurons["720575940660219265"])))
