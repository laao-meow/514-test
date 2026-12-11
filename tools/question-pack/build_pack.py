import json, re, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from subjects import C, paper_name
B = os.environ.get('PACK_WORK', '.')
r = None if C.get('source') else json.load(open(B + '/final.json'))
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../src/lib/specPresets.ts')).read()
blk = src[src.index("id: '%s'" % C['preset']):]
blk = blk[blk.index('topics: ['):blk.index(']')]
topics = re.findall(r"'([^']+)'", blk)
assert len(topics) == C['ntopics'], len(topics)
MONTHS = {'June': 0, 'October': 1, 'November': 2}
def session_parts(s):
    """'June 2024' -> ('June', '2024'); 'Specimen' -> ('Specimen', '') (sample/specimen papers have no exam date)."""
    mon, _, yr = s.partition(' ')
    return mon, yr
def order(k):
    s, code = k.split('|'); mon, yr = session_parts(s)
    return (int(yr) if yr else 0, MONTHS.get(mon, -1), mon, code)
images, data, questions = [], bytearray(), []
def add_img(meta):
    b = open(f"{B}/out/{meta['file']}", 'rb').read()
    images.append(dict(o=len(data), l=len(b), w=meta['w'], h=meta['h'])); data.extend(b)
    return len(images) - 1
cache = {}
def img(meta):
    if meta['file'] not in cache: cache[meta['file']] = add_img(meta)
    return cache[meta['file']]
def build_list():
    """A ready list of items (non official packs): {key, label, tags, q, ms}; marks are not used."""
    for it in json.load(open(B + '/' + C['source'])):
        questions.append(dict(key=it['key'], label=it['label'], marks=0, topics=sorted(topics.index(t) for t in it['tags']),
                              q=[img(m) for m in it['q']], ms=[img(m) for m in it['ms']]))
for k in (sorted(r, key=order) if r is not None else []):
    s, code = k.split('|'); mon, yr = session_parts(s)
    sess = f"{mon[:3] if mon in ('November', 'October') else mon} {yr}".strip()
    when = f"{yr}-{mon[:3].lower()}" if yr else mon.lower()
    for q in r[k]['questions']:
        ms = q['ms_images']
        if len(ms) > 1: ms = [m for m in ms if m['h'] >= 45] or ms
        questions.append(dict(
            key=f"{C['key_prefix']}:{when}:{code}:q{q['n']}",
            label=f"{sess} · {paper_name(code)} · Q{q['n']}",
            marks=q['marks'],
            topics=sorted(topics.index(t) for t in q['tags']),
            q=[img(m) for m in q['q_images']], ms=[img(m) for m in ms]))
if r is None: build_list()
index = dict(version=1, name=C['title'], official=C.get('official', True),
             subject=C['subject'], topics=topics, images=images, questions=questions)
js = json.dumps(index, separators=(',', ':')).encode()
os.makedirs(B + '/pack', exist_ok=True)
out = B + '/pack/' + C['out']
with open(out, 'wb') as f:
    f.write(b'QBPACK1\n' + str(len(js)).encode() + b'\n' + js + bytes(data))
print(len(questions), 'questions', len(images), 'images', os.path.getsize(out) // 1024 // 1024, 'MB',
      'marks', sum(q['marks'] for q in questions))
