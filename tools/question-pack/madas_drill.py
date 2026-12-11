"""Non official maths: Madas drill sheets (numbered parts "1.", "2." ...) -> one item per part -> madas_drill.json.

Usage: PACK_WORK=<dir> python3 madas_drill.py <folder with the sheets>

Each part is one line (or a tall line with fractions) with the answer printed after the first "=":
  question = the part up to its first "=" (whole part for "≡" identities, which are proofs)
  answer   = the whole part + its worked solutions, if any: previews beside the part (one each), or a page of
             previews after the "Question N" page (shared by all its parts).
"""
import os, sys, re, json, glob
import pymupdf
from madas import Page, pix_img, ink_bbox, strip_frame, save, OUT, W, QZ, SZ, TOP, BOTTOM

NUM = re.compile(r'^(\d{1,3})\.$')
SHEETS = {   # sheet: first page to use (1-based); differentiation_practice_ii pages 2-44 repeat 45-85 without answers
    'differentiation_practice_ii': 45, 'trigonometric_identities_with_solutions': 1, 'integration_basics': 1,
    'integration_by_parts': 1, 'integration_by_reverse_chain_rule': 1, 'integration_by_substitution': 1,
    'integration_by_trigonometric_identities': 1, 'integration_indefinite_mix': 1, 'integration_partial_fractions': 1,
}


def numbers(pg):
    """Part numbers: a span that is just 'N.' at the left margin."""
    out = []
    for b in pg.page.get_text('dict')['blocks']:
        if b['type']: continue
        for l in b['lines']:
            for s in l['spans']:
                m = NUM.match(s['text'].strip())
                if m and s['bbox'][0] < 140 and TOP - 5 < s['bbox'][1] < BOTTOM:
                    out.append((int(m.group(1)), pymupdf.Rect(s['bbox'])))
    out.sort(key=lambda t: t[1].y0)
    return out


def chars(pg):
    out = []
    for b in pg.page.get_text('rawdict')['blocks']:
        if b['type']: continue
        for l in b['lines']:
            for s in l['spans']:
                for c in s['chars']: out.append((c['c'], pymupdf.Rect(c['bbox'])))
    return out


def process(path, tag, first_page):
    doc = pymupdf.open(path)
    pages = [Page(doc, i) for i in range(first_page - 1, len(doc))]
    items, problems, group = [], [], []      # group: parts of the current "Question N", for shared solutions
    heading = None
    for pg in pages:
        nums = numbers(pg)
        if pg.heads: heading = pg.heads[0][1]; group = []
        if not nums:
            # a page of solution previews: shared by every part of the preceding question
            sol = [strip_frame(pix_img(pg.page, t, SZ)) for t in pg.thumbs]
            sol = [s for s in sol if s is not None]
            for it in group:
                it['_shared'].extend(sol)
            continue
        cs = chars(pg)
        texts = ' '.join(t for _, t in pg.lines)
        proof_only = bool(re.search(r'Prove that', texts)) and not pg.thumbs
        head_y1 = max((r.y1 for r, t in pg.lines if re.match(r'^(Question \d+|Integrate|Carry out|Differentiate|Prove|Find)', t)
                       and r.x0 < 130), default=TOP)
        cen = [(r.y0 + r.y1) / 2 for _, r in nums]
        for i, (n, r) in enumerate(nums):
            top = (cen[i - 1] + cen[i]) / 2 if i else max(head_y1 + 2, cen[i] - 26)
            bot = (cen[i] + cen[i + 1]) / 2 if i + 1 < len(nums) else min(cen[i] + 30, BOTTOM)
            last = i + 1 == len(nums)
            own = [t for t in pg.thumbs if top - 4 <= (t.y0 + t.y1) / 2 and ((t.y0 + t.y1) / 2 < bot + 30 or last) and t.x0 > 250]
            if last:     # last part on the page: stop above anything far below
                below = [t.y0 for t in pg.thumbs if t.y0 > cen[i] + 8 and t not in own]
                if below: bot = min(bot, min(below) - 2)
            if proof_only: continue
            band = pymupdf.Rect(40, top, 575, bot)
            eq = [c for c, cr in cs if c in '=≡' and band.contains(cr) and cr.x0 > r.x1 + 8]
            eqx = min((cr.x0 for c, cr in cs if c in '=' and band.contains(cr) and cr.x0 > r.x1 + 8), default=None)
            identity = any(c == '≡' for c in eq)
            if not identity and eqx is None and not own:
                problems.append(f'{tag} p{pg.pn + 1} part {n}: no answer'); continue
            q = pix_img(pg.page, pymupdf.Rect(40, top, (eqx - 1) if (eqx and not identity) else 575, bot), QZ)
            full = pix_img(pg.page, band, QZ)
            for im, x0 in ((q, 40), (full, 40)):
                for t in pg.thumbs:
                    if t.y1 > top and t.y0 < bot:
                        im.paste((255, 255, 255), (int((t.x0 - 6 - x0) * QZ), int(max(0, t.y0 - 6 - top) * QZ),
                                                   int((t.x1 + 8 - x0) * QZ), int((t.y1 + 8 - top) * QZ)))
            def trim(im):
                bb = ink_bbox(im)
                return im.crop((max(0, bb[0] - 8), max(0, bb[1] - 6), min(im.width, bb[2] + 8), min(im.height, bb[3] + 6))) if bb else None
            q, full = trim(q), trim(full)
            if q is None: problems.append(f'{tag} p{pg.pn + 1} part {n}: empty'); continue
            sol = [s for s in (strip_frame(pix_img(pg.page, t, SZ)) for t in own) if s is not None]
            it = dict(n=n, q_n=heading, page=pg.pn + 1, identity=identity, _q=q, _a=([] if identity else [full]) + sol, _shared=[],
                      text=' '.join(t for rr, t in pg.lines if top <= rr.y0 < bot)[:300])
            items.append(it); group.append(it)
    # save images (shared solution images once per group)
    saved = {}
    for k, it in enumerate(items):
        base = f'{tag}_p{it["page"]}_{it["n"]}'
        it['q'] = [save(it.pop('_q'), base + '_q.webp')]
        it['ms'] = [save(im, f'{base}_a{j}.webp') for j, im in enumerate(it.pop('_a'))]
        for im in it.pop('_shared'):
            if id(im) not in saved: saved[id(im)] = save(im, f'{tag}_shared{len(saved)}.webp')
            it['ms'].append(saved[id(im)])
        if len(it['ms']) == 0: problems.append(f'{tag} part {it["n"]}: no answer')
    return [i for i in items if i['ms']], problems


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    res = {}
    for f in sorted(glob.glob(sys.argv[1] + '/**/*.pdf', recursive=True)):
        name = os.path.basename(f)[:-4]
        if name not in SHEETS: continue
        items, problems = process(f, name, SHEETS[name])
        res[name] = dict(path=f, items=items, problems=problems)
        print(f'{len(items):4} parts  {len(problems):3} problems  {name}')
        for p in problems[:6]: print('     ', p)
    json.dump(res, open(W + '/madas_drill.json', 'w'), indent=0)
