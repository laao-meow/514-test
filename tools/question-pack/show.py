import json, re, sys, os
r = json.load(open(os.environ.get('PACK_WORK', '.') + '/tagged.json'))
keys = [k for k in r if re.search(sys.argv[1], k)]
for k in keys:
    print('##', k)
    for q in r[k]['questions']:
        t = re.sub(r'\s+', ' ', q['text'])
        t = re.sub(r'Your answer|\[\d+\]', '', t)
        if q['marks'] > 1:
            ps = re.split(r'\((?:[a-h])\)', t)
            t = ' / '.join(p.strip()[:55] for p in ps if p.strip())
        print(f"{q['n']}|{q['marks']}|{','.join(x.split()[0] for x in q['tags'])}|{t[:int(sys.argv[2]) if len(sys.argv)>2 else 160]}")
