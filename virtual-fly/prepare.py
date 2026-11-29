"""Run upstream preparation with bounded-memory input filtering for CI."""
import sys
from pathlib import Path

import numpy as np
import pyarrow as pa

root = Path(sys.argv.pop(1)).resolve()
sys.path[:0] = [str(root / "scripts/data"), str(root / "src")]
import prepare_malecns as upstream


def build_connectivity(path, bodies, minimum):
    pieces = []
    with pa.memory_map(str(path)) as source:
        reader = pa.ipc.open_file(source)
        for i in range(reader.num_record_batches):
            batch = reader.get_batch(i)
            def column(name):
                return batch.column(batch.schema.get_field_index(name)).to_numpy()
            pre, keep_pre = upstream.membership_indices(column("body_pre"), bodies)
            post, keep_post = upstream.membership_indices(column("body_post"), bodies)
            counts = column("weight")
            keep = keep_pre & keep_post & (counts >= minimum)
            pieces.append(tuple(col[keep].astype("<u4") for col in (pre, post, counts)))
    pre, post, counts = (np.concatenate(group) for group in zip(*pieces))
    del pieces
    order = np.lexsort((pre, post))
    offsets = np.r_[0, np.cumsum(np.bincount(post, minlength=len(bodies)))].astype("<u4")
    return offsets, pre[order], counts[order]


upstream.build_connectivity = build_connectivity
upstream.main()
