"""Split Pearson Edexcel maths papers (9MA0 / 8MA0) and their mark schemes into questions.

Question papers: a question starts with "N." in the left margin and ends at "(Total for Question N is M marks)".
Mark schemes: a question starts with "N" / "N(a)" in the Question column, after the previous one's "(M marks)" line.
PDFs whose text can't be read (scans, scrambled fonts) are read with tesseract OCR instead.
"""
import pymupdf, re, sys, os, subprocess, tempfile, json
sys.path.insert(0, os.path.dirname(__file__))
from pdfx import segments

TOP, BOT = 50, 796        # content area of QP pages (points)
LEFT, RIGHT = 36, 562     # clip off the "DO NOT WRITE IN THIS AREA" margins


class Line:
    """A run of text on one line with its box, in PDF points (from the PDF itself or from OCR)."""
    def __init__(self, text, x0, y0, x1, y1):
        self.text, self.x0, self.y0, self.x1, self.y1 = text, x0, y0, x1, y1
    @property
    def compact(self): return re.sub(r'\s+', '', self.text)
    def __repr__(self): return f'<{self.x0:.0f},{self.y0:.0f} {self.text[:60]!r}>'


def needs_ocr(doc, ms=False):
    """Scanned or scrambled PDFs have (almost) no real English words in their text layer."""
    text = ' '.join(p.get_text() for p in doc)
    few_words = len(re.findall(r'\b(the|and|of|is|for|to|that|with)\b', text)) < 15 * max(1, len(doc) // 4)
    no_marks = not re.search(r'Total\s+for\s+Question\s+\d+\s+is|\(Total\s*\d+\s*marks?\)|\(\d+\s*marks?\)', text)
    return few_words or (no_marks and not ms)


_ocr_cache = {}
def ocr_lines(page, dpi=300):
    key = (page.parent.name, page.number)
    if key in _ocr_cache: return _ocr_cache[key]
    # OCR is slow: keep results on disk between runs.
    cdir = os.environ.get('PACK_WORK', '.') + '/ocr_cache'
    cfile = f"{cdir}/{os.path.basename(page.parent.name)}.{page.number}.json"
    if os.path.exists(cfile):
        _ocr_cache[key] = [Line(*x) for x in json.load(open(cfile))]
        return _ocr_cache[key]
    pix = page.get_pixmap(dpi=dpi, alpha=False)
    with tempfile.TemporaryDirectory() as t:
        pix.save(t + '/p.png')
        tsv = subprocess.run(['tesseract', t + '/p.png', '-', '--psm', '4', 'tsv'], capture_output=True, text=True).stdout
    k = 72 / dpi
    groups = {}
    for row in tsv.splitlines()[1:]:
        f = row.split('\t')
        if len(f) < 12 or not f[11].strip() or float(f[10]) < 0: continue
        x, y, w, h = map(int, f[6:10])
        groups.setdefault((f[2], f[3], f[4]), []).append((x, y, w, h, f[11]))
    out = []
    for words in groups.values():
        words.sort()
        # Split a line where words are far apart, like the PDF text runs.
        run = [words[0]]
        for wd in words[1:]:
            if wd[0] - (run[-1][0] + run[-1][2]) > 14 / k:
                out.append(run); run = [wd]
            else: run.append(wd)
        out.append(run)
    lines = [Line(' '.join(w[4] for w in r), min(w[0] for w in r) * k, min(w[1] for w in r) * k,
                  max(w[0] + w[2] for w in r) * k, max(w[1] + w[3] for w in r) * k) for r in out]
    lines.sort(key=lambda l: (l.y0, l.x0))
    os.makedirs(cdir, exist_ok=True)
    json.dump([[l.text, l.x0, l.y0, l.x1, l.y1] for l in lines], open(cfile, 'w'))
    _ocr_cache[key] = lines
    return lines


def word_lines(page):
    """Lines from PyMuPDF's word list (used where the character trace gives odd coordinates)."""
    groups = {}
    for x0, y0, x1, y1, w, b, l, _ in page.get_text('words'):
        groups.setdefault((b, l), []).append((x0, y0, x1, y1, w))
    out = []
    for words in groups.values():
        words.sort()
        run = [words[0]]
        for wd in words[1:]:
            if wd[0] - run[-1][2] > 14: out.append(run); run = [wd]
            else: run.append(wd)
        out.append(run)
    lines = [Line(' '.join(w[4] for w in r), min(w[0] for w in r), min(w[1] for w in r),
                  max(w[2] for w in r), max(w[3] for w in r)) for r in out]
    return sorted(lines, key=lambda l: (l.y0, l.x0))


def page_lines(doc, pn, ocr):
    if ocr: return ocr_lines(doc[pn])
    lines = [Line(s.text, s.x0, s.y0, s.x1, s.y1) for s in segments(doc[pn])]
    if any(l.x0 < -5 for l in lines): return word_lines(doc[pn])
    return lines


TOTAL_RE = re.compile(r'Total\s*for\s*Question\s*(\d+)\s*is\s*(\d+)\s*marks?', re.I)
TOTAL2_RE = re.compile(r'^\(Total(\d+)marks?\)$', re.I)   # older style: "(Total 6 marks)"
JUNK_RE = re.compile(r'(?i)^(question\d+continued|turnover|blankpage|\*?[pps]\d{4,}a\d+\*?|donotwrite|section[ab]|answerallquestions'
                     r'|totalforsection|totalfor(this)?paper|leaveblank|\(totalfor)')


def is_rule(line):
    """Answer lines: runs of underscores or dots."""
    t = line.compact
    return len(t) >= 12 and len(re.sub(r'[_.…\-–—]', '', t)) <= 2


def analyse_qp(path):
    d = pymupdf.open(path)
    ocr = needs_ocr(d)
    pages = []
    for pn in range(1, len(d)):
        ls = [l for l in page_lines(d, pn, ocr) if TOP - 6 < l.y0 < BOT and l.x0 > LEFT - 6 and l.x0 < RIGHT]
        pages.append((pn, ls))
    totals, cands = {}, []
    for pn, ls in pages:
        for l in ls:
            m = TOTAL_RE.search(l.text) or TOTAL_RE.search(l.compact)
            if m and int(m.group(1)) not in totals:
                totals[int(m.group(1))] = (pn, l.y1, int(m.group(2)))
            m2 = TOTAL2_RE.match(l.compact)
            if m2 and cands and cands[-1][0] not in totals:
                totals[cands[-1][0]] = (pn, l.y1, int(m2.group(1)))
            if l.x0 < 66:
                m = re.match(r'^(\d{1,2})(\s?[.,]($|\s|[A-Za-z(])|\s+(?=[A-Z(]))', l.text.strip())
                if m: cands.append((int(m.group(1)), pn, l.y0))
    # Question n starts at its own "n." after question n-1's total line; if OCR missed the
    # number, it starts right after that total line.
    starts, prev = [], (pages[0][0], TOP - 4)
    for n in range(1, 40):
        after = [c for c in cands if c[0] == n and (c[1], c[2]) > prev]
        if after: start = after[0]
        elif n in totals:
            pn, y = prev
            start = (n, pn, y + 6) if y < BOT - 40 else (n, pn + 1, TOP)
        else: break
        starts.append(start)
        prev = (totals[n][0], totals[n][1]) if n in totals else (start[1], start[2] + 1)
    pmap = dict(pages)
    last_page = pages[-1][0]
    qs = []
    for i, (n, pn, y) in enumerate(starts):
        if n in totals: epn, ey = totals[n][0], totals[n][1] + 4
        elif i + 1 < len(starts): epn, ey = starts[i + 1][1], starts[i + 1][2] - 6
        else: epn, ey = last_page, BOT
        regions = []
        for p in range(pn, epn + 1):
            y0 = y - 5 if p == pn else TOP - 4
            y1 = ey if p == epn else BOT
            if y1 - y0 > 12: regions.append([p, y0, y1])
        text, white, marks = [], [], 0
        for p, y0, y1 in regions:
            for l in pmap.get(p, []):
                if not (y0 - 1 <= l.y0 < y1 - 2): continue
                if is_rule(l) or JUNK_RE.match(l.compact) and not TOTAL_RE.search(l.text) and not TOTAL2_RE.match(l.compact):
                    white.append([p, l.x0 - 2, l.y0 - 1, l.x1 + 2, l.y1 + 1]); continue
                mk = re.fullmatch(r'\((\d{1,2})\)', l.compact)
                if mk and l.x0 > 440: marks += int(mk.group(1))
                elif not TOTAL_RE.search(l.text) and not TOTAL2_RE.match(l.compact): text.append(l.text)
        total = totals[n][2] if n in totals else marks
        qs.append(dict(n=n, regions=regions, marks=total, part_marks=marks, dots=white, text='\n'.join(text)))
    return dict(path=path, pages=len(d), ocr=ocr, questions=qs)


MS_TOTAL = re.compile(r'^\(?(\d{1,2})\s*marks?\)?$', re.I)
MS_HEAD = re.compile(r'(?i)^(question|scheme|marks|aos?|notes)$')


INTRO_RE = re.compile(r'(?i)generalmarkingguidance|generalinstructions|generalprinciplesfor|abbreviations|methodmarkforsolving|'
                      r'edexcelandbtecqualifications|pearson:helpingpeople|marksschemesshould|markschemeswillfirstly')


def analyse_ms(path, nq=None):
    d = pymupdf.open(path)
    ocr = needs_ocr(d, ms=True)
    pages = []
    for pn in range(0, len(d)):
        pg = d[pn]; H, W = pg.rect.height, pg.rect.width
        ls = page_lines(d, pn, ocr)
        flat = ''.join(l.compact for l in ls)
        # The back page (Pearson's address) ends the scheme; the last question can share that page.
        back = [l.y0 for l in ls if re.search(r'Registered\s*company|Pearson\s*Education\s*Limited\.\s*Registered', l.text)]
        if pages and back and not any(MS_HEAD.match(l.compact) or MS_TOTAL.match(l.compact) for l in ls): break
        has_table = sum(1 for l in ls if MS_HEAD.match(l.compact) and l.y0 < 160) >= 2 or any(re.match(r'^Qu(estion)?\.?\d', l.compact) for l in ls)
        if not pages and not has_table and (INTRO_RE.search(flat) or pn == 0 and 'MarkScheme' in flat and len(ls) < 25): continue
        heads = [l for l in ls if MS_HEAD.match(l.compact) and l.y0 < 140]
        top = max(l.y1 for l in heads) + 2 if len(heads) >= 2 else 30
        pnum = [l for l in ls if l.compact.isdigit() and l.y0 > H - 60]
        foot = min([l.y0 - 2 for l in pnum] + [H - 25] + [y - 30 for y in back])
        # "Qu 3" sits in the header row of some schemes: keep it, and start the page's crop there.
        qu = [l for l in ls if re.match(r'^Qu(estion)?\.?\d', l.compact) and l.y0 < top]
        if qu: top = min(l.y0 for l in qu) - 2
        body = [l for l in ls if l.y0 >= top - 1 and l.y1 <= foot + 2]
        dr = [x['rect'] for x in pg.get_drawings() if top - 5 < x['rect'].y1 < foot and x['rect'].height < H * 0.9]
        bottom = max([l.y1 for l in body] + [r.y1 for r in dr] + [top + 10])
        pages.append(dict(pn=pn, lines=body, top=top, bottom=min(bottom + 2, foot), W=W))
        if back and len(pages) > 1: break
    # A question starts at its number ("3", "3(a)", "3a") in the Question column, after the previous question's start.
    def label(l):
        t = l.text.strip()
        if re.match(r'^\d+\.\d', t): return None          # AO codes like 1.1b, decimals
        m = re.match(r'^(Qu(?:estion)?\.?\s*)?(\d{1,2})(\s*\.)?(\s*\(|\s*[a-h]\)|\s*$)', t)
        if not m and re.fullmatch(r'\d{1,2}[a-h]', l.compact):     # "4a" style; "2x" is maths, not a label
            m = re.match(r'^()(\d{1,2})()()', t)
        if not m: return None
        if len(l.compact) > 12 and not (m.group(1) or m.group(3) or '(' in (m.group(4) or '')): return None
        return int(m.group(2))
    import collections
    col = collections.Counter(round(l.x0 / 4) * 4 for p in pages for l in p['lines']
                              if l.x0 < 125 and re.match(r'^(Qu\S*)?\d{1,2}\.?\(a\)', l.compact))
    colx = max(col) if col else None      # rightmost "N(a)" label: question numbers never sit further right
    starts, totals, nxt = [], {}, 1
    for p in pages:
        for l in sorted(p['lines'], key=lambda l: (l.y0, l.x0)):
            mt = MS_TOTAL.match(l.compact)
            if mt and l.x0 > 250 and starts and 'mark' in l.compact.lower():
                totals.setdefault(starts[-1][0], int(mt.group(1)))
            near = l.x0 < (colx + 20 if colx is not None else 112)
            # A number run together with the scheme text ("5 Must end up…") counts only at the top of a page.
            n = label(l)
            if n is None and l.y0 < p['top'] + 25:
                m = re.match(r'^(\d{1,2})\s+[A-Z]', l.text.strip())
                n = int(m.group(1)) if m else None
            if near and n == nxt and (nq is None or nxt <= nq):
                starts.append((nxt, p['pn'], l.y0)); nxt += 1
    pmap = {p['pn']: p for p in pages}
    qs = []
    for i, (n, pn, y) in enumerate(starts):
        last = i + 1 == len(starts)
        epn, ey = (starts[i + 1][1], starts[i + 1][2]) if not last else (pages[-1]['pn'], None)
        regs = []
        for q in range(pn, epn + 1):
            if q not in pmap: continue
            P = pmap[q]
            y0 = y - 4 if q == pn else P['top']
            y1 = (ey - 4) if (q == epn and ey is not None) else P['bottom']
            if y1 - y0 > 8: regs.append([q, y0, y1])
        text = [l.text for q, y0, y1 in regs for l in pmap[q]['lines'] if y0 - 1 <= l.y0 and l.y1 <= y1 + 3]
        qs.append(dict(n=n, regions=regs, marks=totals.get(n), text='\n'.join(text)))
    return dict(path=path, questions=qs, W={p['pn']: p['W'] for p in pages}, ocr=ocr)


if __name__ == '__main__':
    for f in sys.argv[1:]:
        r = analyse_qp(f) if ' QP' in f else analyse_ms(f)
        print(os.path.basename(f)[:45].ljust(45), 'OCR' if r['ocr'] else '   ', 'Q:', len(r['questions']),
              'marks:', sum(q['marks'] or 0 for q in r['questions']), [q['marks'] for q in r['questions']])
