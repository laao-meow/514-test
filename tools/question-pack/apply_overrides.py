import json, re, os, sys
B = os.environ.get('PACK_WORK', '.')
r = json.load(open(B + '/tagged.json'))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from tag import T
from subjects import C
full = {k.split()[0]: k for k in T}
ov = {}
for line in open(os.path.join(os.path.dirname(os.path.abspath(__file__)), C['overrides'])):
    line = line.strip()
    if not line: continue
    s, code, rest = line.split('|'); n, tags = rest.split('=')
    ov[(s + '|' + code, int(n))] = [full[t] for t in tags.split(',')]
used = 0
for k, v in r.items():
    for q in v['questions']:
        if (k, q['n']) in ov: q['tags'] = sorted(ov[(k, q['n'])]); used += 1
missing = set(ov) - {(k, q['n']) for k, v in r.items() for q in v['questions']}
print('applied', used, 'of', len(ov), 'missing', missing)
un = [(k, q['n'], re.sub(r'\s+', ' ', q['text'])[:150]) for k, v in r.items() for q in v['questions'] if not q['tags']]
for u in un: print('UNTAGGED', u)
json.dump(r, open(B + '/final.json', 'w'))
