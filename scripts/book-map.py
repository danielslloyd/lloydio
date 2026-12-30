"""Lay out the My Books map: rewrites every `pos` in src/data/book-map.json.

    pip install numpy umap-learn && python scripts/book-map.py

A book's vector is its themes (rarer themes count more, the first a little
extra), its cluster and its author; UMAP puts similar vectors close together,
then overlapping covers are pushed apart. Everything moves when this runs. To
add a few books, give them a cluster and themes and leave `pos` out instead:
src/lib/book-map.ts places them beside their nearest matches at build time.
"""
import json
from collections import Counter
from pathlib import Path

import numpy as np
import umap
import yaml

ROOT = Path(__file__).resolve().parent.parent
FILE = ROOT / 'src/data/book-map.json'
ASPECT = np.array([1.6, 1.0])  # the map is wider than it is tall
GAP = 0.040

data = json.loads(FILE.read_text('utf8'))
authors = {str(b['id']): b.get('author') for b in yaml.safe_load((ROOT / 'src/content/books.yaml').read_text('utf8'))}
ids = [i for i in data['books'] if i in authors]
books = [data['books'][i] for i in ids]
n = len(books)

df = Counter(t for b in books for t in b['themes'])
themes = {t: k for k, t in enumerate(df)}
clusters = {c['name']: k for k, c in enumerate(data['clusters'])}
repeat = {a: k for k, a in enumerate(a for a, c in Counter(authors[i] for i in ids).items() if a and c > 1)}

X = np.zeros((n, len(themes) + len(clusters) + len(repeat)))
for i, b in enumerate(books):
    for k, t in enumerate(b['themes']):
        X[i, themes[t]] = np.log(n / df[t]) * (1.15 if k == 0 else 1)
    X[i] /= np.linalg.norm(X[i])
    X[i, len(themes) + clusters[b['cluster']]] = 1.1
    if authors[ids[i]] in repeat:
        X[i, len(themes) + len(clusters) + repeat[authors[ids[i]]]] = 0.35

P = umap.UMAP(n_neighbors=30, min_dist=0.8, spread=1.3, metric='cosine', random_state=7).fit_transform(X)
# Blend with rank order to even out crowded and empty areas.
rank = P.argsort(0).argsort(0) / (n - 1)
P = 0.45 * (P - P.min(0)) / np.ptp(P, axis=0) + 0.55 * rank
Q = P * ASPECT
for _ in range(300):
    D = Q[:, None] - Q[None]
    L = np.sqrt((D**2).sum(-1)) + 1e-9
    np.fill_diagonal(L, 9)
    Q += (D / L[..., None] * np.clip(GAP - L, 0, None)[..., None] * 0.35).sum(1)
Q = (Q - Q.min(0)) / np.ptp(Q, axis=0)

for b, p in zip(books, Q):
    b['pos'] = [round(float(v), 4) for v in p]
# A label sits on its cluster's most central book, so never in a gap.
for c in data['clusters']:
    own = np.array([b['pos'] for b in books if b['cluster'] == c['name']])
    spread = np.linalg.norm((own[:, None] - own[None]) * ASPECT, axis=-1).sum(1)
    c['x'], c['y'] = (float(v) for v in own[spread.argmin()])

line = lambda v: json.dumps(v, ensure_ascii=False)
FILE.write_text(
    '{\n  "clusters": [\n' + ',\n'.join('    ' + line(c) for c in data['clusters'])
    + '\n  ],\n  "books": {\n' + ',\n'.join(f'    {line(i)}: {line(b)}' for i, b in data['books'].items())
    + '\n  }\n}\n', 'utf8')
