"""Rename Physics & Maths Tutor style Edexcel maths files to "<Session> <QP|MS> <code>.pdf" in $PACK_WORK/papers.

Usage: python3 maths_prep.py <unzipped folder with past_papers/ and mark_schemes/>
The paper code comes from the file name; for Sample/Specimen papers (whose QP and MS names disagree) it is read from the PDF. The specimen AS Statistics + Mechanics paper is cut into its two halves.
"""
import os, re, sys, glob, shutil, pymupdf

SRC = sys.argv[1]
DST = os.environ.get('PACK_WORK', '.') + '/papers'


def code_from_name(b):
    as_ = bool(re.search(r'(\s|\))AS\b', b))
    if as_:
        if 'stats and mech' in b: return '8MA0/02'
        if '(Stats)' in b: return '8MA0/21'
        if '(Mech)' in b: return '8MA0/22'
        return '8MA0/01'
    if '(Stats)' in b: return '9MA0/31'
    if '(Mech)' in b: return '9MA0/32'
    if '(2)' in b: return '9MA0/03'
    if '(1)' in b: return '9MA0/02'
    return '9MA0/01'


def code_of(path):
    b = os.path.basename(path)
    guess = code_from_name(b)
    # Exam-series files follow one naming pattern; only Sample/Specimen names disagree between QP and MS.
    if not b.startswith(('Sample', 'Specimen')): return guess
    d = pymupdf.open(path)
    t = ' '.join(d[i].get_text() for i in range(min(4, len(d))))
    found = {f'{a}MA0/{c}' for a, c in re.findall(r'([89])\s*MA\s*0\s*[/_\-–]?\s*(3[12]|2[12]|0[123])(?!\d)', t)}
    found |= {('8' if guess.startswith('8') else '9') + 'MA0/' + p.zfill(2)
              for p in re.findall(r'Paper\s*(\d{1,2})\s*:?\s*Pure', t)}
    if guess in found or not found: return guess
    # A-level Stats/Mech 2019 call themselves 9MA0/03 and 9MA0/31: prefer the more specific code.
    if len(found) == 1: return found.pop()
    specific = [c for c in found if c[-2] in '23']
    return specific[0] if len(specific) == 1 else guess


def session(b):
    m = re.match(r'(June|October|November) (\d{4})', b)
    if m: return f'{m.group(1)} {m.group(2)}'
    return 'Sample' if b.startswith('Sample') else 'Specimen'


def split_pdf(src, cut, a, b):
    d = pymupdf.open(src)
    for name, (s, e) in ((a, (0, cut - 1)), (b, (cut, len(d) - 1))):
        o = pymupdf.open(); o.insert_pdf(d, from_page=s, to_page=e); o.save(name)


if __name__ == '__main__':
    for kind, folder in (('QP', 'past_papers'), ('MS', 'mark_schemes')):
        os.makedirs(f'{DST}/{folder}', exist_ok=True)
        seen = {}
        for f in sorted(glob.glob(f'{SRC}/{folder}/*.pdf')):
            b = os.path.basename(f)
            s = session(b)
            if s == 'Specimen' and 'stats and mech' in b:
                # One file holding two 35-minute papers: Statistics, then Mechanics (numbered from 1 again).
                cut = 6 if kind == 'QP' else 5
                split_pdf(f, cut, f'{DST}/{folder}/Specimen {kind} 8MA0-21.pdf', f'{DST}/{folder}/Specimen {kind} 8MA0-22.pdf')
                continue
            c = code_of(f)
            out = f'{DST}/{folder}/{s} {kind} {c.replace("/", "-")}.pdf'
            if out in seen:
                if open(f, 'rb').read() != open(seen[out], 'rb').read() and pymupdf.open(f).page_count != pymupdf.open(seen[out]).page_count:
                    print('DUPLICATE CODE (kept first):', b, 'and', os.path.basename(seen[out]))
                else:
                    print('duplicate file skipped:', b)
                continue
            seen[out] = f
            shutil.copy(f, out)
    print(len(glob.glob(f'{DST}/past_papers/*.pdf')), 'question papers,', len(glob.glob(f'{DST}/mark_schemes/*.pdf')), 'mark schemes')
