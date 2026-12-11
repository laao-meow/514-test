import pymupdf, re, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from pdfx import segments

TOP, BOT = 55, 777   # content area of portrait QP pages (points)

def is_dots(s):
    t = s.compact
    return t.count('.') >= 15 and len(re.sub(r'[.…]', '', t)) <= 3

def mark_of(s):
    for i, c in enumerate(s.cs):
        if c[0] == '[' and c[1][0] > 470:
            m = re.match(r'\[\s*(\d{1,2})\s*\]?\s*$', ''.join(x[0] for x in s.cs[i:]))
            if m: return int(m.group(1))
    return None

def analyse_qp(path):
    d = pymupdf.open(path)
    pages = []
    end = None
    for pn in range(1, len(d)):
        segs = [s for s in segments(d[pn]) if s.y0 > TOP - 8 and s.y0 < 772 and s.x0 < 565 and not s.text.startswith('©')]
        for s in segs:
            if 'ENDOFQUESTIONPAPER' in s.compact.upper():
                end = (pn, s.y0)
        pages.append((pn, segs))
        if end: break
    # question starts
    starts = []
    nxt = 1
    for pn, segs in pages:
        for s in segs:
            if s.x0 < 60:
                m = re.match(r'^(\d{1,2})(?![\d.])', s.text)
                lead = s.cs[:len(m.group(1))] if m else []
                if m and all(c[3] for c in lead) and int(m.group(1)) == nxt:
                    starts.append((nxt, pn, s.y0)); nxt += 1
    qs = []
    for i, (n, pn, y) in enumerate(starts):
        if i + 1 < len(starts): epn, ey = starts[i+1][1], starts[i+1][2]
        else: epn, ey = end if end else (pages[-1][0], BOT)
        regions = []
        for p in range(pn, epn + 1):
            y0 = y - 5 if p == pn else TOP - 5
            y1 = ey - 6 if p == epn else BOT
            if y1 - y0 > 12: regions.append([p, y0, y1])
        text, marks, dots = [], 0, []
        for p, y0, y1 in regions:
            for s in dict(pages)[p]:
                if s.y0 >= y0 - 1 and s.y0 < y1 - 2:
                    if s.compact == 'Turnover' or re.match(r'(?i)^(section[ab]|answerallthequestions|blankpage|pleasedonotwrite|youshouldspend|writeyouranswer|donotwriteinthis)', s.compact):
                        dots.append([p, s.x0 - 2, s.y0 - 1, s.x1 + 2, s.y1 + 1]); continue
                    mk = mark_of(s)
                    if mk is not None: marks += mk
                    if s.compact.lower().startswith('extraanswerspace'):
                        dots.append([p, s.x0, s.y0, s.x1, s.y1]); continue
                    dc = [c for c in s.cs if c[0] in '.…']
                    if len(dc) >= 15:
                        xs = [c[1][0] for c in dc]
                        dots.append([p, min(xs) - 1, s.y0, max(c[1][2] for c in dc) + 1, s.y1])
                        rest = ''.join(c[0] for c in s.cs if c[0] not in '.…')
                        if len(re.sub(r'\s|\[\d+\]', '', rest)) > 3: text.append(rest)
                        continue
                    if mk is None: text.append(s.text)
        qs.append(dict(n=n, regions=regions, marks=marks, dots=dots, text='\n'.join(text)))
    return dict(path=path, pages=len(d), end=end, questions=qs)

if __name__ == '__main__':
    for f in sys.argv[1:]:
        r = analyse_qp(f)
        print(os.path.basename(f)[:45].ljust(45), 'Q:', len(r['questions']), 'marks:', sum(q['marks'] for q in r['questions']), 'end:', bool(r['end']),
              [q['marks'] for q in r['questions']])
