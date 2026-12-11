import sys, os, re, glob, json
sys.path.insert(0, os.path.dirname(__file__))
from split_qp import analyse_qp
from split_ms import analyse_ms
from subjects import C, expected_marks
B = os.environ.get('PACK_WORK', '.') + '/papers'

_codes = {}
def code_of(f):
    """Paper code (e.g. H420/02) read from the PDF's first pages; file names are unreliable."""
    if f not in _codes:
        import pymupdf
        d = pymupdf.open(f)
        t = re.sub(r'\s+', '', ' '.join(d[i].get_text() for i in range(min(3, len(d)))))
        m = re.search(r'(%s|%s)A?/0([123])' % (C['alevel'], C['as_']), t)
        _codes[f] = m.group(1) + '/0' + m.group(2) if m else None
    return _codes[f]

def key(f):
    b = os.path.basename(f)
    m = re.match(r'(June|Nov|November) (\d{4}) (QP|MS|IN|INS)', b)
    sess = ('June' if m.group(1) == 'June' else 'November') + ' ' + m.group(2)
    return sess, code_of(f), m.group(3)

def papers():
    out = {}
    for f in glob.glob(B + '/*/*.pdf'):
        s, c, k = key(f)
        if k in ('IN', 'INS'): continue  # inserts identified by content later
        if c is None: raise SystemExit(f'No paper code found in {f}')
        if k in out.get((s, c), {}): raise SystemExit(f'Two {k} files for {s} {c}: {out[(s, c)][k]} and {f}')
        out.setdefault((s, c), {})[k] = f
    return out

if __name__ == '__main__':
    res = {}
    for (s, c), fs in sorted(papers().items()):
        qp = analyse_qp(fs['QP']); ms = analyse_ms(fs['MS'], len(qp['questions']))
        tot = sum(q['marks'] for q in qp['questions'])
        exp = expected_marks(c)
        flag = '' if len(qp['questions']) == len(ms['questions']) and tot == exp else '  <<<'
        print(f'{s:14} {c} QP {len(qp["questions"]):2} MS {len(ms["questions"]):2} marks {tot:3}/{exp}{flag}')
        res[f'{s}|{c}'] = dict(qp=qp, ms=ms, files=fs, exp=exp)
    json.dump(res, open(B + '/../analysis.json', 'w'))
