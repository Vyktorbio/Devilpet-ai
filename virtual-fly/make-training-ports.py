"""Build the training port map from the published MaleCNS v1 annotations."""
import hashlib
import json
import sys
from pathlib import Path
import pandas as pd
path, published, out = map(Path, sys.argv[1:])
digest = hashlib.sha256(path.read_bytes()).hexdigest()
assert digest == '2177e246113e4cfbf1e7772ec37c6da1955ff22e8063d0b1f833101f99a9a3b2'
df = pd.read_feather(path)
col = lambda name: df[name].fillna('').astype(str).str.strip()
df = (df[col('superclass').ne('') & col('status').str.lower().ne('glia') &
         col('statusLabel').str.lower().ne('glia')].drop_duplicates('bodyId')
      .sort_values('bodyId').reset_index(drop=True))
assert len(df) == 166700
def ids(mask):
    return df.index[mask].tolist()
control = json.loads(published.read_text())
for side in 'LR':
    assert ids(df.type.eq('R1-R6') & df.rootSide.eq(side)) == control[side]
assert ids(df.superclass.eq('vnc_motor')) == control['motor']
groups = {'A': ids(df.type.eq('DA1_lPN')), 'B': ids(df.type.eq('DL3_lPN')),
          'pam': ids(df.type.eq('PAM08')), 'kc': ids(df['class'].eq('Kenyon_Cell')),
          'mbon': ids(df['class'].eq('MBON'))}
assert all(groups.values())
out.write_text(json.dumps({'source':'male-cns:v1.0','sha256':digest,
                           'neurons':len(df), **groups}, separators=(',',':'))+'\n')
print({k:len(v) for k,v in groups.items()})
