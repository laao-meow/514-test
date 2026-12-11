"""Non official maths: Madas / I.Y.G.B. topic sheets -> cropped questions + answers (WebP) -> madas.json.

Usage: PACK_WORK=<dir> python3 madas.py <folder with the sheets> [sheet name filter]

Sheet layout ("Question N" style): each question starts with a "Question N" heading; its short answers are in
small drawn boxes below the question, then one or more small framed previews of the handwritten worked solution.
The full-page background watermark is a single image and is deleted before rendering.
  question  = heading .. top of the answer boxes (or of the first solution preview)
  answer    = the answer boxes + each solution preview, rendered at high resolution.
Drill sheets (numbered parts "1.", "2." ...) are handled by madas_drill.py.
"""
import os, sys, re, json, glob
import numpy as np
import pymupdf
from PIL import Image

W = os.environ.get('PACK_WORK', '.')
OUT = W + '/out'
QZ = 2.0          # question zoom (144 dpi)
SZ = 5.0          # solution preview zoom: previews are ~150 pt wide scans at ~400 ppi -> ~750 px
TOP, BOTTOM = 70, 775   # page body (between "Created by T. Madas" header and footer)
HEAD = re.compile(r'^Question\s+(\d+)\b')


def pix_img(page, clip, zoom):
    pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=clip, alpha=False)
    return Image.frombytes('RGB', (pix.width, pix.height), pix.samples)


def ink_bbox(im, thresh=200):
    a = np.asarray(im.convert('L')) < thresh
    ys, xs = np.where(a)
    if not len(ys): return None
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def strip_frame(im):
    """Solution previews have a thick black frame with a drop shadow: from each edge, skip rows/columns that are
    blank or mostly dark, then trim white."""
    a = np.asarray(im.convert('L')) < 110
    h, w = a.shape
    t, b, l, r = 0, h, 0, w
    blank, dark = (lambda f: f < 0.004), (lambda f: f > 0.2)
    for test in (blank, dark, blank, dark):   # white margin, frame, shadow; the content's own margin is trimmed below
        while t < b - 1 and test(a[t, l:r].mean()): t += 1
        while b > t + 1 and test(a[b - 1, l:r].mean()): b -= 1
        while l < r - 1 and test(a[t:b, l].mean()): l += 1
        while r > l + 1 and test(a[t:b, r - 1].mean()): r -= 1
    if b - t < 20 or r - l < 20: return None
    im = im.crop((l, t, r, b))
    bb = ink_bbox(im, 215)
    if not bb: return None
    x0, y0, x1, y1 = bb
    return im.crop((max(0, x0 - 8), max(0, y0 - 8), min(im.width, x1 + 8), min(im.height, y1 + 8)))


def collapse(im, max_gap=40, keep=24, dark_thresh=200, dark_max=2):
    """Remove long blank vertical gaps (keep `keep` px of each) and trim the ends."""
    a = np.asarray(im.convert('L'))
    empty = (a < dark_thresh).sum(axis=1) <= dark_max
    rows, i, n = [], 0, len(empty)
    while i < n:
        if empty[i]:
            j = i
            while j < n and empty[j]: j += 1
            if i == 0 or j == n: rows.extend(range(i, i + min(j - i, 8)))
            elif j - i > max_gap: rows.extend(range(i, i + keep))
            else: rows.extend(range(i, j))
            i = j
        else:
            rows.append(i); i += 1
    if not rows: return im
    return Image.fromarray(np.asarray(im)[rows])


def save(im, name):
    im = im.convert('L')
    im.save(f'{OUT}/{name}', 'WEBP', quality=60, method=5)
    return dict(file=name, w=im.width, h=im.height)


class Page:
    """Layout of one page with the watermark removed."""
    def __init__(self, doc, pn):
        p = doc[pn]
        self.page, self.pn = p, pn
        thumbs, self.figs = [], []
        for im in p.get_image_info(xrefs=True):
            r = pymupdf.Rect(im['bbox'])
            if r.width > 500 and r.height > 700:
                try: p.delete_image(im['xref'])
                except Exception: pass
                continue
            ppi = im['width'] / max(r.width, 1) * 72
            (thumbs if ppi >= 200 else self.figs).append(r)
        self.lines = []
        for b in p.get_text('dict')['blocks']:
            if b['type']: continue
            for l in b['lines']:
                t = ''.join(s['text'] for s in l['spans']).strip()
                y0, y1 = l['bbox'][1], l['bbox'][3]
                if not t or 'Created by T. Madas' in t or y1 < TOP - 8 or y0 > BOTTOM + 5: continue
                self.lines.append((pymupdf.Rect(l['bbox']), t))
        self.heads = [(r.y0, int(m.group(1))) for r, t in self.lines if r.x0 < 130 and (m := HEAD.match(t))]
        segs = []
        self.drawings = p.get_drawings()
        for d in self.drawings:
            r = d['rect']
            if r.y1 < TOP - 8 or r.y0 > BOTTOM + 5: continue
            segs.append(r)
        self.segs = segs
        # visible part of each solution preview (the image itself may be a whole scanned page, clipped)
        self.thumbs = []
        for r in thumbs:
            r = r & p.rect
            im = pix_img(p, r, 1)
            for o in [lr for lr, _ in self.lines] + [d['rect'] for d in self.drawings if d['type'] == 's']:
                if (o + (-1, -1, 1, 1)).intersects(r):   # page text and answer-box strokes over the image's area are not the preview
                    im.paste((255, 255, 255), (int(o.x0 - r.x0) - 1, int(o.y0 - r.y0) - 1, int(o.x1 - r.x0) + 2, int(o.y1 - r.y0) + 2))
            bb = ink_bbox(im, 230)
            if not bb: continue
            v = pymupdf.Rect(r.x0 + bb[0], r.y0 + bb[1], r.x0 + bb[2], r.y0 + bb[3])
            self.thumbs.append(v)
        self.thumbs.sort(key=lambda r: (r.y0, r.x0))

    def boxes(self):
        if not hasattr(self, '_boxes'): self._boxes = self._find_boxes()
        return self._boxes

    def _find_boxes(self):
        """Answer boxes: pairs of vertical strokes with the same top and bottom, joined by a horizontal stroke."""
        vert = [r for r in self.segs if r.width < 2 and 9 <= r.height <= 90]
        hor = [r for r in self.segs if r.height < 2 and r.width > 6]
        out = []
        for i, a in enumerate(vert):
            for b in vert[i + 1:]:
                if abs(a.y0 - b.y0) > 1.5 or abs(a.y1 - b.y1) > 1.5 or abs(a.x0 - b.x0) < 6: continue
                x0, x1 = sorted((a.x0, b.x0))
                if any(abs(h.y0 - a.y0) < 2 and h.x0 <= x0 + 2 and h.x1 >= x1 - 2 for h in hor):
                    out.append(pymupdf.Rect(x0, a.y0, x1, a.y1))
        for r in self.rects():      # rectangles drawn in one go
            out.append(r)
        # drop boxes inside other boxes and boxes around solution previews
        out = [r for r in out if not any(pymupdf.Rect(r).contains((t.tl + t.br) / 2) for t in self.thumbs)]
        out = [r for r in out if not any(o != r and o.contains(r) for o in out)]
        return sorted(set((round(r.x0, 1), round(r.y0, 1), round(r.x1, 1), round(r.y1, 1)) for r in out), key=lambda r: (r[1], r[0]))

    def rects(self):
        out = []
        for d in self.drawings:
            for it in d['items']:
                if it[0] == 're':
                    r = it[1]
                    if 9 <= r.height <= 90 and r.width > 8 and d.get('fill') is None: out.append(r)
        return out


def answer_cluster(boxes, y_from, y_to, below=None):
    """The group of answer boxes just above `below` (the first solution preview), or the lowest group in
    [y_from, y_to]; groups are joined while the vertical gap is under 26 pt."""
    bs = [b for b in boxes if b[1] >= y_from and b[3] <= y_to + 1]
    if below is not None: bs = [b for b in bs if b[3] <= below + 4]
    if not bs: return None
    bs.sort(key=lambda b: b[1])
    top, bot = bs[-1][1], bs[-1][3]
    if below is not None and below - bot > 120: return None     # boxes far above the preview: part of the question
    for b in reversed(bs[:-1]):
        if top - b[3] < 26: top = min(top, b[1])
        else: break
    return top, max(b[3] for b in bs if b[1] >= top)


def grow_up(segs, top, bot):
    """Raise the answer band's top over strokes that start just above it and reach into it (a taller box whose
    sides were not recognised, a big bracket...)."""
    while True:
        up = [r.y0 for r in segs if top - 45 <= r.y0 < top - 0.5 and r.y1 > top + 2 and r.y1 <= bot + 2]
        if not up: return top
        top = min(up)


LETTER = re.compile(r'^([a-h])\)')


def split_parts(pg, n, regs, tag):
    """Lettered parts (a), b), ...) that each have their own answer box on the same row -> one item per part:
    question = the instruction above the parts + the part left of its box; answer = the row + the solution previews."""
    _, y0, y1 = regs[0]
    labels = sorted(((r, LETTER.match(t).group(1)) for r, t in pg.lines if r.x0 < 140 and y0 < r.y0 < y1 and LETTER.match(t)),
                    key=lambda x: x[0].y0)
    if len(labels) < 2: return None
    rows = []
    for i, (r, l) in enumerate(labels):
        nxt = labels[i + 1][0].y0 - 2 if i + 1 < len(labels) else r.y1 + 40
        bx = [b for b in pg.boxes() if r.y0 - 6 <= (b[1] + b[3]) / 2 <= nxt and b[0] > r.x1 + 40]
        if not bx: return None
        rows.append((r, l, min(b[0] for b in bx), max(b[3] for b in bx), min(b[1] for b in bx)))
    th = [t for t in pg.thumbs if y0 <= t.y0 < y1]
    sols = [s for s in (strip_frame(pix_img(pg.page, t, SZ)) for t in th) if s is not None]
    intro = pix_img(pg.page, pymupdf.Rect(40, y0, 560, min(min(r.y0 for r, *_ in rows), rows[0][4]) - 4), QZ)
    def trim(im):
        bb = ink_bbox(im)
        return im.crop((max(0, bb[0] - 8), max(0, bb[1] - 6), min(im.width, bb[2] + 8), min(im.height, bb[3] + 6))) if bb else None
    intro = trim(collapse(intro))
    out, shared = [], None
    cen = [(r.y0 + r.y1) / 2 for r, *_ in rows]
    for i, (r, l, bx0, bbot, btop) in enumerate(rows):
        top = min(btop - 3, (cen[i - 1] + cen[i]) / 2 if i else r.y0 - 14)
        bot = max(bbot + 3, (cen[i] + cen[i + 1]) / 2 if i + 1 < len(rows) else r.y1 + 14)
        if i + 1 < len(rows): bot = min(bot, rows[i + 1][4] - 3)
        if th: bot = min(bot, min(t.y0 for t in th) - 2)
        q_clip = pymupdf.Rect(40, top, 590, btop - 2) if btop > r.y1 - 2 else pymupdf.Rect(40, top, bx0 - 3, bot)
        q = trim(pix_img(pg.page, q_clip, QZ))
        a = trim(pix_img(pg.page, pymupdf.Rect(40, top, 590, bot), QZ))
        if q is None or a is None: return None
        base = f'{tag}_q{n}{l}'
        if shared is None: shared = [save(s_, f'{tag}_s{n}_sol{j}.webp') for j, s_ in enumerate(sols)]
        out.append(dict(n=n, part=l, stars='', warn=[], pages=[pg.pn + 1],
                        q=([save(intro, base + '_0.webp')] if intro else []) + [save(q, base + '_1.webp')],
                        ms=[save(a, base + '_a.webp')] + shared,
                        text=' '.join(t for rr, t in pg.lines if y0 <= rr.y0 < r.y0 - 4 or top <= rr.y0 < bot)[:600]))
    return out


def process(path, tag):
    doc = pymupdf.open(path)
    pages = [Page(doc, i) for i in range(len(doc))]
    # question blocks: list of (n, [(pn, y0, y1)])
    blocks = []
    for pg in pages:
        heads = sorted(pg.heads)
        if not heads:
            if blocks and (pg.lines or pg.thumbs): blocks[-1][1].append((pg.pn, TOP, BOTTOM))
            continue
        if blocks and heads[0][0] > TOP + 40 and any(r.y1 < heads[0][0] - 4 for r, _ in pg.lines):
            blocks[-1][1].append((pg.pn, TOP, heads[0][0] - 6))
        for i, (y, n) in enumerate(heads):
            y1 = heads[i + 1][0] - 6 if i + 1 < len(heads) else BOTTOM
            blocks.append((n, [(pg.pn, y - 5, y1)]))
    items, problems = [], []
    for n, regs in blocks:
        parts = split_parts(pages[regs[0][0]], n, regs, tag) if len(regs) == 1 else None
        if parts:
            items.extend(parts); continue
        # last region holding a solution preview or boxes is where the answer is
        ans = None
        for k in range(len(regs) - 1, -1, -1):
            pn, y0, y1 = regs[k]
            pg = pages[pn]
            th = [t for t in pg.thumbs if t.y0 >= y0 - 2 and t.y0 < y1]
            first = min((t.y0 for t in th), default=None)
            cl = answer_cluster(pg.boxes(), y0 + 12, y1, first)
            if cl or th:
                ans = (k, pn, cl, th, first)
                break
        if not ans:
            problems.append(f'{tag} Q{n}: no answer found'); continue
        k, pn, cl, th, first = ans
        pg = pages[pn]
        if cl: cl = (grow_up(pg.segs, cl[0], cl[1]), cl[1])
        qcut = cl[0] - 3 if cl else first - 3
        q_imgs, s_imgs = [], []
        for j, (p2, y0, y1) in enumerate(regs[:k + 1]):
            if j == k: y1 = qcut
            if y1 - y0 < 8: continue
            P = pages[p2]
            im = pix_img(P.page, pymupdf.Rect(40, y0, 560, y1), QZ)
            for t in P.thumbs:        # white out previews that sit beside the question text
                if t.y1 > y0 and t.y0 < y1:
                    x0, yy0 = (t.x0 - 40 - 6) * QZ, (t.y0 - y0 - 6) * QZ
                    im.paste((255, 255, 255), (int(x0), int(max(0, yy0)), int((t.x1 - 40 + 8) * QZ), int((t.y1 - y0 + 8) * QZ)))
            im = collapse(im)
            if ink_bbox(im): q_imgs.append(im)
        if cl:
            a_y1 = cl[1] + 3
            X0, Y0 = 8, cl[0] - 3
            orig = pix_img(pg.page, pymupdf.Rect(X0, Y0, 590, a_y1), QZ)
            im = orig.copy()
            px = lambda x0, y0, x1, y1: (int((x0 - X0) * QZ), int(max(0, y0 - Y0) * QZ), int((x1 - X0) * QZ), int((y1 - Y0) * QZ))
            for t in pg.thumbs:       # previews' frames poking into the band: blank them, but keep the boxes
                if t.y1 > Y0 and t.y0 < a_y1: im.paste((255, 255, 255), px(t.x0 - 6, t.y0 - 6, t.x1 + 8, t.y1 + 8))
            for b in pg.boxes():
                if b[3] > Y0 and b[1] < a_y1:
                    bx = px(b[0] - 3, b[1] - 3, b[2] + 3, b[3] + 3)
                    im.paste(orig.crop(bx), bx[:2])
            bb = ink_bbox(im)
            if bb: s_imgs.append(im.crop((max(0, bb[0] - 10), max(0, bb[1] - 6), min(im.width, bb[2] + 10), min(im.height, bb[3] + 6))))
        for t in th:
            im = strip_frame(pix_img(pg.page, t, SZ))
            if im is not None: s_imgs.append(im)
        # previews on later regions of the same block (rare)
        for p2, y0, y1 in regs[k + 1:]:
            for t in pages[p2].thumbs:
                if y0 <= t.y0 < y1:
                    im = strip_frame(pix_img(pages[p2].page, t, SZ))
                    if im is not None: s_imgs.append(im)
        if not q_imgs: problems.append(f'{tag} Q{n}: empty question'); continue
        warn = []
        if cl:    # text in the answer band that is not inside a box: maybe part of the question
            def inbox(r):     # mostly covered by boxes on its row
                cov = sum(max(0, min(r.x1, b[2]) - max(r.x0, b[0])) for b in pg.boxes() if b[1] - 3 <= r.y0 and r.y1 <= b[3] + 3)
                return cov >= 0.5 * r.width
            loose = [t for r, t in pg.lines if cl[0] - 1 <= r.y0 and r.y1 <= cl[1] + 1 and not inbox(r)
                     and not re.fullmatch(r'[\s,.;]*(and|or)?[\s,.;]*', t)]
            if loose: warn.append('loose: ' + ' | '.join(loose)[:80])
        stars = ''
        for r, t in pages[regs[0][0]].lines:
            if HEAD.match(t) and abs(r.y0 - regs[0][1] - 5) < 3:
                m = re.search(r'\(([*+]+)\)', t)
                stars = m.group(1) if m else ''
        items.append(dict(n=n, stars=stars, warn=warn, pages=[r[0] + 1 for r in regs],
                          q=[save(im, f'{tag}_q{n}_{i}.webp') for i, im in enumerate(q_imgs)],
                          ms=[save(im if im.width <= 1100 else im.resize((1100, round(im.height * 1100 / im.width))),
                                   f'{tag}_s{n}_{i}.webp') for i, im in enumerate(s_imgs)],
                          text=' '.join(t for p2, y0, y1 in regs[:k + 1] for r, t in pages[p2].lines if y0 <= r.y0 < y1)[:600]))
    return items, problems


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    src = sys.argv[1]
    only = sys.argv[2] if len(sys.argv) > 2 else None
    res = json.load(open(W + '/madas.json')) if os.path.exists(W + '/madas.json') else {}
    skip = re.compile(r'Practice-Paper|mms_|mp2_|student_version|\(1\)|special_manipulation|volume_of_revolution')
    for f in sorted(glob.glob(src + '/**/*.pdf', recursive=True)):
        name = os.path.basename(f)[:-4]
        if skip.search(f) or (only and not re.search(only, name)): continue
        items, problems = process(f, name)
        res[name] = dict(path=f, items=items, problems=problems)
        print(f'{len(items):4} questions  {len(problems):3} problems  {name}')
        for p in problems[:5]: print('     ', p)
    json.dump(res, open(W + '/madas.json', 'w'), indent=0)
