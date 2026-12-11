"""Non official maths: I.Y.G.B. MP2 / MMS practice papers + their handwritten solutions -> madas_papers.json.

Usage: PACK_WORK=<dir> python3 madas_papers.py <folder with the papers>

Questions start at "Question N" headings (several per page). Each question's solution pages are listed in
madas-solutions.txt (read by hand from the scanned page headers); pages marked "r" were scanned sideways.
MMS papers have "SECTION 1 - STATISTICS" and "SECTION 2 - MECHANICS"; the section is kept for tagging.
"""
import os, sys, re, json, glob
import pymupdf
from PIL import Image
from madas import Page, pix_img, ink_bbox, collapse, save, OUT, W, QZ, TOP, BOTTOM

HERE = os.path.dirname(os.path.abspath(__file__))


def solution_map():
    out = {}
    for line in open(os.path.join(HERE, 'madas-solutions.txt')):
        line = line.split('#')[0].strip()
        if not line: continue
        name, rest = line.split(':')
        qs = []
        for part in rest.split('|'):
            pages = []
            for rng in part.split():
                a, _, b = rng.partition('-')
                rot = a.endswith('r')
                a, b = int(a.rstrip('r')), int((b or a).rstrip('r'))
                pages += [(p, rot) for p in range(a, b + 1)]
            qs.append(pages)
        out[name.strip()] = qs
    return out


def render_solution(doc, pn, rot):
    p = doc[pn - 1]
    z = 1100 / max(p.rect.width, p.rect.height)
    im = pix_img(p, p.rect, z)
    if rot: im = im.rotate(-90, expand=True)
    bb = ink_bbox(im, 170)        # trim the empty paper around the writing (grid lines are lighter than 170)
    if bb: im = im.crop((max(0, bb[0] - 12), max(0, bb[1] - 12), min(im.width, bb[2] + 12), min(im.height, bb[3] + 12)))
    if im.width > 900: im = im.resize((900, round(im.height * 900 / im.width)))
    return im


def process(qpath, spath, name, sols):
    doc, sdoc = pymupdf.open(qpath), pymupdf.open(spath)
    pages = [Page(doc, i) for i in range(len(doc))]
    blocks, section = [], None
    for pg in pages:
        marks = sorted([(y, ('head', n)) for y, n in pg.heads] +
                       [(r.y0, ('section', t)) for r, t in pg.lines if t.upper().startswith('SECTION')])
        if not marks:
            if blocks and pg.lines: blocks[-1]['regs'].append((pg.pn, TOP, BOTTOM))
            continue
        if blocks and marks[0][0] > TOP + 30: blocks[-1]['regs'].append((pg.pn, TOP, marks[0][0] - 6))
        for i, (y, (kind, v)) in enumerate(marks):
            y1 = marks[i + 1][0] - 6 if i + 1 < len(marks) else BOTTOM
            if kind == 'section':
                section = 'Statistics' if 'STATISTIC' in v.upper() else 'Mechanics' if 'MECHANIC' in v.upper() else None
                continue
            blocks.append(dict(n=v, section=section, regs=[(pg.pn, y - 5, y1)]))
    problems = []
    if [b['n'] for b in blocks] != list(range(1, len(sols) + 1)):
        problems.append(f'{name}: questions {[b["n"] for b in blocks]} but {len(sols)} solutions listed')
        return [], problems
    items = []
    for b, sp in zip(blocks, sols):
        q = []
        for pn, y0, y1 in b['regs']:
            if y1 - y0 < 10: continue
            im = collapse(pix_img(pages[pn].page, pymupdf.Rect(40, y0, 560, y1), QZ))
            if ink_bbox(im): q.append(im)
        ms = [render_solution(sdoc, p, r) for p, r in sp]
        items.append(dict(n=b['n'], section=b['section'], pages=[r[0] + 1 for r in b['regs']],
                          q=[save(im, f'{name}_q{b["n"]}_{i}.webp') for i, im in enumerate(q)],
                          ms=[save(im, f'{name}_s{b["n"]}_{i}.webp') for i, im in enumerate(ms)],
                          text=' '.join(t for pn, y0, y1 in b['regs'] for r, t in pages[pn].lines if y0 <= r.y0 < y1)[:600]))
    return items, problems


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    smap, res = solution_map(), {}
    for name, sols in smap.items():
        qp = glob.glob(f'{sys.argv[1]}/**/{name}.pdf', recursive=True)[0]
        sp = glob.glob(f'{sys.argv[1]}/**/{name}_solutions.pdf', recursive=True)[0]
        items, problems = process(qp, sp, name, sols)
        res[name] = dict(path=qp, items=items, problems=problems)
        print(f'{len(items):4} questions  {name}', *problems)
    json.dump(res, open(W + '/madas_papers.json', 'w'), indent=0)
