"""Edexcel maths: split every paper + mark scheme (edexcel.py) and crop them to WebP -> out/, rendered.json.

Run after maths_prep.py. Files are "$PACK_WORK/papers/{past_papers,mark_schemes}/<Session> <QP|MS> <code>.pdf".
Prints any paper whose mark scheme has a different number of questions.
"""
import os, sys, json, glob, re
import numpy as np
import pymupdf
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import edexcel
from render import pix_img, collapse, save, render_ms

W = os.environ.get('PACK_WORK', '.')
OUT = W + '/out'
QZ = 2.0


def remove_rules(im):
    """Scanned / OCR'd pages: blank out answer lines (solid or dotted), i.e. thin rows with ink spread across
    most of the width and white space just above and below."""
    a = np.asarray(im.convert('L')).copy()
    dark = a < 235          # answer lines are printed light grey
    h, w = dark.shape
    bins = dark[:, : w // 16 * 16].reshape(h, -1, 16).any(axis=2).mean(axis=1)
    cand = bins > 0.75
    y = 0
    while y < h:
        if not cand[y]: y += 1; continue
        e = y
        while e < h and cand[e]: e += 1
        above, below = dark[max(0, y - 4):y].mean() if y else 0, dark[e:e + 4].mean() if e < h else 0
        if e - y <= 5 and above < 0.03 and below < 0.03:
            a[max(0, y - 1):e + 1, :] = 255
        y = e
    return Image.fromarray(a).convert('RGB')


def render_qp(qp, keyname):
    d = pymupdf.open(qp['path'])
    res = {}
    for q in qp['questions']:
        imgs = []
        for k, (p, y0, y1) in enumerate(q['regions']):
            clip = pymupdf.Rect(edexcel.LEFT, y0, edexcel.RIGHT, min(y1, edexcel.BOT))
            im = pix_img(d[p], clip, QZ)
            dr = ImageDraw.Draw(im)
            for (pp, x0, a0, x1, a1) in q['dots']:
                if pp != p: continue
                dr.rectangle([(x0 - edexcel.LEFT) * QZ, (a0 - y0) * QZ, (x1 - edexcel.LEFT) * QZ + 2, (a1 - y0) * QZ + 2], fill='white')
            if qp['ocr']: im = remove_rules(im)
            im = collapse(im)
            if im.height < 30: continue
            fn = f'{keyname}_q{q["n"]}_{k}.webp'
            meta = save(im, f'{OUT}/{fn}'); meta['file'] = fn; imgs.append(meta)
        res[q['n']] = imgs
    return res


def pairs():
    for qp in sorted(glob.glob(W + '/papers/past_papers/*.pdf')):
        m = re.match(r'(.+) QP (\dMA0)-(\d\d)\.pdf$', os.path.basename(qp))
        ms = qp.replace('past_papers', 'mark_schemes').replace(' QP ', ' MS ')
        yield m.group(1), f'{m.group(2)}/{m.group(3)}', qp, ms


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    only = sys.argv[1:]
    result = {}
    for sess, code, qpf, msf in pairs():
        k = f'{sess}|{code}'
        if only and k not in only: continue
        qp = edexcel.analyse_qp(qpf)
        ms = edexcel.analyse_ms(msf, len(qp['questions']))
        if len(ms['questions']) != len(qp['questions']):
            print('COUNT MISMATCH', k, len(qp['questions']), len(ms['questions']))
        kn = (sess + '_' + code).replace(' ', '').replace('/', '-')
        qimgs = render_qp(qp, kn); mimgs = render_ms(ms, kn)
        qs = []
        for q in qp['questions']:
            n = q['n']
            msq = next((x for x in ms['questions'] if x['n'] == n), None)
            qs.append(dict(n=n, marks=q['marks'], text=q['text'], ms_text=msq['text'] if msq else '',
                           ms_marks=msq['marks'] if msq else None,
                           q_images=qimgs[n], ms_images=mimgs.get(n, [])))
        result[k] = dict(session=sess, code=code, questions=qs)
        print(k, len(qs), sum(q['marks'] for q in qs), flush=True)
    json.dump(result, open(W + '/rendered%s.json' % ('_part' if only else ''), 'w'))
