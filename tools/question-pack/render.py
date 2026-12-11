import pymupdf, re, sys, os, json, glob
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))
from pdfx import segments
from pair import key, B

OUT = B + '/../out'
QZ, MZ = 2.0, 1.6

def pix_img(page, clip, zoom):
    pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=clip, alpha=False)
    return Image.frombytes('RGB', (pix.width, pix.height), pix.samples)

def collapse(im, max_gap=34, keep=20, dark_thresh=200, dark_max=10):
    a = np.asarray(im.convert('L'))
    dark = (a < dark_thresh).sum(axis=1)
    empty = dark <= dark_max
    rows, i, n = [], 0, len(empty)
    while i < n:
        if empty[i]:
            j = i
            while j < n and empty[j]: j += 1
            run = j - i
            if i == 0 or j == n: rows.extend(range(i, i + min(run, 6)))   # trim ends
            elif run > max_gap: rows.extend(range(i, i + keep))
            else: rows.extend(range(i, j))
            i = j
        else:
            rows.append(i); i += 1
    arr = np.asarray(im)[rows]
    return Image.fromarray(arr)

def save(im, path):
    im.save(path, 'WEBP', quality=72, method=5)
    return dict(w=im.width, h=im.height)

def render_qp(qp, keyname):
    d = pymupdf.open(qp['path'])
    res = {}
    for q in qp['questions']:
        imgs = []
        for k, (p, y0, y1) in enumerate(q['regions']):
            page = d[p]
            y0 = max(y0, 58)
            clip = pymupdf.Rect(38, y0, 562, min(y1, 777))
            im = pix_img(page, clip, QZ)
            from PIL import ImageDraw
            dr = ImageDraw.Draw(im)
            for (pp, x0, a0, x1, a1) in q['dots']:
                if pp != p: continue
                dr.rectangle([(x0 - 38) * QZ, (a0 - y0 - 1) * QZ, (x1 - 38) * QZ + 2, (a1 - y0 + 1) * QZ], fill='white')
            im = collapse(im)
            if im.height < 30: continue
            fn = f'{keyname}_q{q["n"]}_{k}.webp'
            meta = save(im, f'{OUT}/{fn}'); meta['file'] = fn; imgs.append(meta)
        res[q['n']] = imgs
    return res

def render_ms(ms, keyname):
    d = pymupdf.open(ms['path'])
    res = {}
    for q in ms['questions']:
        imgs = []
        for k, (p, y0, y1) in enumerate(q['regions']):
            page = d[p]; W = page.rect.width
            clip = pymupdf.Rect(28, y0, W - 28, y1)
            im = collapse(pix_img(page, clip, MZ), dark_max=14)
            if im.height < 16: continue
            fn = f'{keyname}_m{q["n"]}_{k}.webp'
            meta = save(im, f'{OUT}/{fn}'); meta['file'] = fn; imgs.append(meta)
        res[q['n']] = imgs
    return res

INS_RE = re.compile(r'(?i)(in|on|see)\s*the\s*insert\b|insert\s*\)')

def inserts():
    """Map (session, code) -> list of (page_image_meta, figure_question_numbers)."""
    out = {}
    for f in glob.glob(B + '/past_papers/*IN*.pdf'):
        d = pymupdf.open(f)
        s, code, _ = key(f)
        kn = (s + '_' + code).replace(' ', '').replace('/', '-')
        pages = []
        for pn in range(1, len(d)):
            pg = d[pn]; ss = segments(pg)
            stop = [s_.y0 for s_ in ss if 'Copyright Information' in s_.text or s_.compact.startswith('OxfordCambridgeandRSA')]
            figs = set()
            for s_ in ss:
                m = re.match(r'^Fig\.?\s*(\d{1,2})', s_.text.strip())
                if m: figs.add(int(m.group(1)))
            y1 = (min(stop) - 30) if stop else 770
            if y1 < 120: continue
            im = collapse(pix_img(pg, pymupdf.Rect(38, 58, 562, y1), QZ))
            if im.height < 60: continue
            fn = f'{kn}_ins{pn}.webp'
            meta = save(im, f'{OUT}/{fn}'); meta['file'] = fn
            pages.append((meta, sorted(figs)))
        out[(s, code)] = pages
    return out

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    a = json.load(open(B + '/../analysis.json'))
    only = sys.argv[1:] 
    ins = inserts()
    result = {}
    for k, v in a.items():
        if only and k not in only: continue
        s, code = k.split('|')
        kn = (s + '_' + code).replace(' ', '').replace('/', '-')
        qimgs = render_qp(v['qp'], kn); mimgs = render_ms(v['ms'], kn)
        qs = []
        for q in v['qp']['questions']:
            n = q['n']
            extra = []
            if INS_RE.search(q['text']) and (s, code) in ins:
                pages = ins[(s, code)]
                mine = [m for m, figs in pages if n in figs]
                extra = mine or [m for m, figs in pages]
            msq = next((x for x in v['ms']['questions'] if x['n'] == n), None)
            qs.append(dict(n=n, marks=q['marks'], text=q['text'], ms_text=msq['text'] if msq else '',
                           q_images=qimgs[n] + extra, ms_images=mimgs.get(n, []),
                           uses_insert=bool(INS_RE.search(q['text'])), insert_found=bool(extra)))
        result[k] = dict(session=s, code=code, questions=qs)
        print(k, len(qs), flush=True)
    json.dump(result, open(B + '/../rendered%s.json' % ('_part' if only else ''), 'w'))
