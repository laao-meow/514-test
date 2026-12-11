"""Character-level text extraction (robust to the oddly encoded PDFs) and line building."""
import pymupdf, re

def chars(page):
    out = []
    M = page.rotation_matrix
    rot = page.rotation != 0
    for sp in page.get_texttrace():
        bold = bool(sp['flags'] & 16) or 'Bold' in sp['font']
        for (u, gid, origin, bbox) in sp['chars']:
            if u < 0: continue
            c = chr(u)
            if rot:
                r = pymupdf.Rect(bbox) * M; bbox = (r.x0, r.y0, r.x1, r.y1)
                o = pymupdf.Point(origin) * M; origin = (o.x, o.y)
            out.append((c, bbox, origin, bold, sp['size']))
    return out

class Seg:
    def __init__(s, cs):
        s.cs = cs
        s.text = ''.join(c[0] for c in cs)
        s.x0 = min(c[1][0] for c in cs); s.x1 = max(c[1][2] for c in cs)
        s.y0 = min(c[1][1] for c in cs); s.y1 = max(c[1][3] for c in cs)
        s.base = cs[0][2][1]
        s.bold = sum(1 for c in cs if c[3] and not c[0].isspace()) >= max(1, sum(1 for c in cs if not c[0].isspace())) * 0.6
        s.size = max(c[4] for c in cs)
    @property
    def compact(s): return re.sub(r'\s+', '', s.text)
    def __repr__(s): return f'<{s.x0:.0f},{s.y0:.0f} {"B" if s.bold else ""} {s.text[:60]!r}>'

def segments(page, gap=14):
    cs = [c for c in chars(page) if not (c[0].isspace() and False)]
    # group by baseline
    cs.sort(key=lambda c: (round(c[2][1]), c[1][0]))
    rows = []
    for c in cs:
        if rows and abs(rows[-1][-1][2][1] - c[2][1]) < 2.0 and abs(rows[-1][0][2][1]-c[2][1])<2.5:
            rows[-1].append(c)
        else:
            rows.append([c])
    segs = []
    for r in rows:
        r.sort(key=lambda c: c[1][0])
        cur = [r[0]]
        for c in r[1:]:
            prev_x1 = max(p[1][2] for p in cur if not p[0].isspace()) if any(not p[0].isspace() for p in cur) else cur[-1][1][2]
            if c[1][0] - prev_x1 > gap and not c[0].isspace():
                segs.append(cur); cur = [c]
            else:
                cur.append(c)
        segs.append(cur)
    out = []
    for g in segs:
        g = [c for c in g]
        while g and g[-1][0].isspace(): g.pop()
        while g and g[0][0].isspace(): g.pop(0)
        if g: out.append(Seg(g))
    out.sort(key=lambda s: (s.y0, s.x0))
    return out
