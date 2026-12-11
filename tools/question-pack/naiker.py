"""Non official maths: naikermaths "Pure Mathematics 2 Practice Paper" J8–J11, M7–M10, M15, M16 + mark schemes
-> naiker.json. Papers without a mark scheme (J12, M12–M14) and the M11 scheme without its paper are skipped.

Usage: PACK_WORK=<dir> python3 naiker.py <folder with the papers>

Both the paper and the mark scheme are split at their "Question N" headings (questions can run over pages);
the page logo (top) and the www.naikermaths.com footer are left out.
"""
import os, sys, re, json, glob
import pymupdf
from madas import pix_img, ink_bbox, collapse, save, OUT, W, QZ

HEAD = re.compile(r'^\s*Question\s*(\d+)\s*$')
LOGO = 58


def blocks(path, skip_first):
    doc = pymupdf.open(path)
    out = []
    for pn, p in enumerate(doc):
        if skip_first and pn == 0: continue
        H = p.rect.height
        heads, foot = [], H - 30
        for b in p.get_text('dict')['blocks']:
            if b['type']: continue
            for l in b['lines']:
                t = ''.join(s['text'] for s in l['spans'])
                if HEAD.match(t): heads.append((l['bbox'][1], int(HEAD.match(t).group(1))))
                if 'naikermaths.com' in t and l['bbox'][1] > H * 0.8: foot = min(foot, l['bbox'][1] - 4)
        heads.sort()
        top = LOGO
        if out and (not heads or heads[0][0] > top + 20):
            out[-1]['regs'].append((pn, top, heads[0][0] - 4 if heads else foot))
        for i, (y, n) in enumerate(heads):
            out.append(dict(n=n, regs=[(pn, y - 4, heads[i + 1][0] - 4 if i + 1 < len(heads) else foot)]))
    return doc, out


def render(doc, regs, name):
    ims = []
    for pn, y0, y1 in regs:
        p = doc[pn]
        im = collapse(pix_img(p, pymupdf.Rect(18, y0, p.rect.width - 18, y1), QZ))
        bb = ink_bbox(im)
        if not bb or bb[3] - bb[1] < 12: continue
        ims.append(im.crop((max(0, bb[0] - 10), max(0, bb[1] - 6), min(im.width, bb[2] + 10), min(im.height, bb[3] + 6))))
    return [save(im, f'{name}_{i}.webp') for i, im in enumerate(ims)]


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    res = {}
    files = glob.glob(sys.argv[1] + '/**/*Practice-Paper-2-*.pdf', recursive=True)
    for qp in sorted(f for f in files if not re.search(r'scheme', f, re.I)):
        code = re.search(r'Paper-2-([JM]\d+)', qp).group(1)
        ms = [f for f in files if re.search(rf'-{code}-mark-scheme', f, re.I)]
        if not ms:
            print(f'skip {code}: no mark scheme'); continue
        qdoc, qb = blocks(qp, True)
        mdoc, mb = blocks(ms[0], False)
        if [b['n'] for b in qb] != [b['n'] for b in mb] or [b['n'] for b in qb] != list(range(1, len(qb) + 1)):
            print(f'{code}: question numbers differ', [b['n'] for b in qb], [b['n'] for b in mb]); continue
        items = []
        for q, m in zip(qb, mb):
            text = ' '.join(qdoc[pn].get_textbox(pymupdf.Rect(0, y0, 600, y1)) for pn, y0, y1 in q['regs'])
            marks = re.search(r'Total\s+(\d+)\s+marks', text)
            items.append(dict(n=q['n'], marks=int(marks.group(1)) if marks else None,
                              q=render(qdoc, q['regs'], f'nk_{code}_q{q["n"]}'),
                              ms=render(mdoc, m['regs'], f'nk_{code}_m{q["n"]}'),
                              text=' '.join(text.split())[:600]))
        res[code] = dict(path=qp, items=items)
        print(f'{len(items):3} questions  {code}  marks {sum(i["marks"] or 0 for i in items)}')
    json.dump(res, open(W + '/naiker.json', 'w'), indent=0)
