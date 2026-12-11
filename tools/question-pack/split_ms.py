import pymupdf, re, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from pdfx import segments

def is_back(ss):
    t = ' '.join(s.text for s in ss[:6])
    return 'If you ever have any ques' in t or 'OCR (Oxford Cambridge and' in t

def is_ao_grid(ss):
    return any(s.compact == 'AO' and s.y0 < 130 for s in ss)

def analyse_ms(path, nq=None):
    d = pymupdf.open(path)
    pages, started, hx = [], False, 75
    for pn in range(len(d)):
        pg = d[pn]
        if pg.rect.width < pg.rect.height: continue
        ss = [s for s in segments(pg) if s.x0 > 20]
        if started and is_back(ss): break
        hdr = [s for s in ss if s.compact.startswith('Question') and s.x0 < 150 and s.y0 < 140]
        if hdr: started = True
        if not started: continue
        H = pg.rect.height
        foot = H - 40
        if hdr:
            hx = hdr[0].x0; top = max(t.y1 for t in ss if abs(t.y0 - hdr[0].y0) < 14 and re.match(r'(?i)^(question|answer|marks?|guidance|ao|element|additional)', t.compact)) + 1
        else:
            run = [s for s in ss if s.y1 < 52]
            top = max([s.y1 for s in run] + [45]) + 3
            hw = [t for t in ss if top - 3 <= t.y0 < top + 30 and re.match(r'(?i)^(question|answer|marks?|guidance|ao|element|additional)$', t.compact)]
            if hw: top = max(t.y1 for t in hw) + 1
        pnum = [s for s in ss if s.compact.isdigit() and s.y0 > H - 70 and abs((s.x0 + s.x1) / 2 - pg.rect.width / 2) < 40]
        if pnum: foot = min(foot, min(s.y0 for s in pnum) - 2)
        body = [s for s in ss if s.y0 >= top - 3 and s.y1 < foot]
        dr = [x['rect'] for x in pg.get_drawings() if x['rect'].y1 < foot and x['rect'].y0 > top - 20 and x['rect'].height < H * 0.9]
        bottom = max([s.y1 for s in body] + [r.y1 for r in dr] + [top + 10])
        pages.append(dict(pn=pn, segs=body, hx=hx, top=top, bottom=bottom, W=pg.rect.width))
    starts, nxt = [], 1
    for p in pages:
        segs = p['segs']
        for s in segs:
            if s.x0 < p['hx'] + 28:
                m = re.match(r'^(\d{1,2})(?![\d.])', s.text)
                val = int(m.group(1)) if m else None
                if m and s.compact.isdigit() and len(s.compact) == 1:
                    below = [t for t in segs if abs(t.x0 - s.x0) < 2 and 6 < t.y0 - s.y0 < 16 and t.compact[:1].isdigit()]
                    if below and val != nxt: val = int(s.compact + below[0].compact[0])
                if m and val == nxt and (nq is None or nxt <= nq):
                    starts.append((nxt, p['pn'], s.y0)); nxt += 1
    pmap = {p['pn']: p for p in pages}
    qs = []
    for i, (n, pn, y) in enumerate(starts):
        last = i + 1 == len(starts)
        epn, ey = (starts[i+1][1], starts[i+1][2]) if not last else (pages[-1]['pn'], None)
        regs = []
        for q in range(pn, epn + 1):
            if q not in pmap: continue
            P = pmap[q]
            y0 = y - 4 if q == pn else P['top']
            y1 = (ey - 4) if (q == epn and ey is not None) else P['bottom'] + 2
            if y1 - y0 > 8: regs.append([q, y0, y1])
        text = []
        for q, y0, y1 in regs:
            for s in pmap[q]['segs']:
                if s.y0 >= y0 - 1 and s.y1 <= y1 + 3: text.append(s.text)
        qs.append(dict(n=n, regions=regs, text='\n'.join(text)))
    return dict(path=path, questions=qs, W={p['pn']: p['W'] for p in pages})

if __name__ == '__main__':
    for f in sys.argv[1:]:
        r = analyse_ms(f)
        print(os.path.basename(f)[:45].ljust(45), 'Q:', len(r['questions']), [len(q['regions']) for q in r['questions']])
