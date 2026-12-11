"""Non official maths: topic tags + one combined list -> nonofficial.json (read by build_pack.py with PACK_SUBJECT=maths-nonofficial).

Usage: PACK_WORK=<dir> python3 madas_tags.py

Tags use the short codes of maths_tags.py (each adds Pure/Statistics/Mechanics, its big topic and its small topic).
A sheet is about one topic, so most items take the sheet's codes; mixed sheets add codes from keywords in the
question text (first match wins per rule list). Further Maths questions (sheet codes FP1-3 / SYNF, or Further-only
content) are left out, as are the off-spec sheets (general solutions of trig equations, volumes of revolution).
Hand corrections: madas-tag-overrides.txt ("<key> <codes>").
"""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from maths_tags import names

W = os.environ.get('PACK_WORK', '.')
HERE = os.path.dirname(os.path.abspath(__file__))

# keyword rules: (regex on question text, codes)
DIFF = [(r'implicit', 'P7.impl'), (r'parametric|\bt ?∈|x ?= ?.*t.*y ?= ?.*t', 'P7.param'),
        (r'rate|cm ?3 ?s|per second|increasing at|decreasing at', 'P7.rates'),
        (r'stationary|turning point|maximum|minimum', 'P7.stat'), (r'point of inflexion|inflection|concave|convex', 'P7.second'),
        (r'increasing|decreasing', 'P7.incdec'), (r'tangent|normal', 'P7.tan'), (r'first principles', 'P7.fp')]
INTEG = [(r'by parts', 'P8.parts'), (r'substitution', 'P8.sub'), (r'partial fractions', 'P8.pf'),
         (r'differential equation|dy ?dx ?=|d[a-zA-Z] ?dt', 'P8.de'), (r'parametric', 'P8.paramarea'),
         (r'trapezium|strips|ordinates', 'P9.trap'), (r'region|area|bounded|shaded', 'P8.area'),
         (r'sin|cos|tan|sec|cosec|cot', 'P8.trig')]
TRIG = [(r'R ?cos|R ?sin|R ?> ?0|in the form R', 'P5.rcos'), (r'sec|cosec|cot', 'P5.sec'),
        (r'arcsin|arccos|arctan', 'P5.graph'), (r'small angle|approximat', 'P5.small'),
        (r'radian|sector|arc length|segment', 'P5.rad'), (r'sine rule|cosine rule|triangle', 'P5.rule'),
        (r'sin ?2|cos ?2|tan ?2|sin ?\(|cos ?\(|double angle|compound|sin ?3|cos ?3', 'P5.dbl'),
        (r'graph|sketch', 'P5.graph'), (r'prove|show that|identity|≡', 'P5.proof')]
EXPLOG = [(r'straight line|log ?y|ln ?y.*against|plotted|linear relationship', 'P6.loggraph'),
          (r'model|population|grows|decay|temperature|value of|after t|t years|t days|t hours|t minutes', 'P6.model'),
          (r'log|ln', 'P6.logs'), (r'e', 'P6.exp')]
FUNC = [(r'\|', 'P2.mod'), (r'transformation|translation|stretch|reflect', 'P2.graph'),
        (r'f ?-1|inverse|composite|fg|gf|range|domain|one to one|many to one', 'P2.func'), (r'sketch|graph', 'P2.graph')]
NUMER = [(r'Newton|Raphson', 'P9.nr'), (r'iterat|x ?n ?\+ ?1|recurrence', 'P9.iter'), (r'trapezium|strips', 'P9.trap'),
         (r'change of sign|sign change|lies between|interval|root', 'P9.sign')]
PARAM = [(r'area|integral|∫', 'P8.paramarea'), (r'tangent|normal|gradient|d ?y ?d ?x|stationary', 'P7.param')]
STATS = [(r'hypothesis|significance|test', 'S5.bin'), (r'normal|N ?\(', 'S4.norm'), (r'B ?\(|binomial', 'S4.bin'),
         (r'conditional|given that|P ?\(.*\|', 'S3.cond'), (r'Venn|tree|probabilit|independent|mutually', 'S3.venn'),
         (r'correlation|regression|r ?=', 'S2.corr'), (r'mean|median|variance|standard deviation|quartile|coded|coding', 'S2.loc'),
         (r'histogram|box plot|cumulative', 'S2.diag'), (r'sampl', 'S1')]
MECH = [(r'projectile|projected|launched|thrown|fired|kicked', 'M7.proj'),
        (r'moment|rod|plank|beam|ladder|lamina|pivot|tilt', 'M9'), (r'friction|rough|μ', 'M8.fric'),
        (r'inclined|plane|slope|resolv', 'M8.resolve'), (r'pulley|string|tow|connected|lift|Newton', 'M8.newton'),
        (r'velocity vector|i ?\+|i ?−|position vector|\bi\b.*\bj\b', 'M7.vec'),
        (r'd ?v ?d ?t|t ?2|t ?3|variable|a ?= ?.*t|v ?= ?.*t', 'M7.calc'), (r'graph', 'M7.graph'),
        (r'accelerat|speed|velocity|distance|metres|seconds', 'M7.suvat'), (r'force|N\b', 'M8.newton')]
PURE = [(r'vector|i ?\+|position', 'P10.basic'), (r'circle', 'P3.circ'), (r'parametric', 'P3.param'),
        (r'contradiction', 'P1.con'), (r'prove|proof', 'P1.ded'), (r'binomial|expansion|ascending powers', 'P4.binn'),
        (r'arithmetic|geometric|series|sequence|sum to|u ?n|∑', 'P4.ap'),
        (r'Newton|Raphson|iterat', 'P9.nr'), (r'trapezium', 'P9.trap'), (r'partial fractions', 'P2.pf'),
        (r'by parts', 'P8.parts'), (r'substitution', 'P8.sub'), (r'differential equation', 'P8.de'),
        (r'∫|integra|area', 'P8.area'), (r'implicit', 'P7.impl'), (r'rate|increasing at|per second', 'P7.rates'),
        (r'd ?y ?d ?x|differentiat|stationary|tangent|normal|gradient', 'P7.tan'),
        (r'sin|cos|tan|sec|cot|radian', 'P5.ideq'), (r'log|ln|e ?x', 'P6.logs'),
        (r'f ?-1|inverse|composite|range|domain|f ?\( ?x ?\)', 'P2.func'), (r'\|', 'P2.mod'), (r'inequalit', 'P2.ineq'),
        (r'polynomial|factor|remainder|cubic', 'P2.poly'), (r'sketch|graph|transform', 'P2.graph')]

# sheet -> (fixed codes, keyword rules that may add one more code)
SHEETS = {
    'binomial_series_expansions_exam_questions': (['P4.binn'], [(r'partial fractions', 'P2.pf')]),
    'binomial_series_expansions_practice': (['P4.binn'], []),
    'curve_sketching_exam_questions': (['P2.graph'], []),
    'differentiation_ii_exam_questions': ([], DIFF + [(r'.', 'P7.chain')]),
    'differentiation_practice_ii_exam_questions': ([], DIFF + [(r'.', 'P7.chain')]),
    'equations_advanced_skills': ([], [(r'simultaneous', 'P2.sim'), (r'.', 'P2.quad')]),
    'exponentials_logarithms_exam_questions': ([], EXPLOG),
    'exponentials_logarithms_practice': ([], EXPLOG),
    'function_exam_questions': ([], FUNC + [(r'.', 'P2.func')]),
    'function_practice': (['P2.func'], []),
    'implicit_differentiation': (['P7.impl'], []),
    'implicit_equations_exam_questions': (['P7.impl'], []),
    'inequalities': (['P2.ineq'], [(r'\|', 'P2.mod')]),
    'integration_areas': (['P8.area'], [(r'between|curves? .* and .* line|and the straight line|and the line', 'P8.between')]),
    'integration_numerical': (['P9.trap'], []),
    'integration_structured_exam_questions_part_i': ([], INTEG + [(r'.', 'P8.std')]),
    'modulus_function_exam_questions': (['P2.mod'], []),
    'modulus_function_practice': (['P2.mod'], []),
    'numerical_solutions_of_equations': ([], NUMER + [(r'.', 'P9.sign')]),
    'odes_context_modelling': (['P8.de'], [(r'proportional|form a differential|show that .*d', 'P7.form')]),
    'odes_separable_no_context': (['P8.de'], []),
    'parametric_equations': (['P3.param'], []),
    'parametric_equations_exam_questions': (['P3.param'], PARAM),
    'parametric_integration_exam_questions': (['P8.paramarea'], []),
    'polynomials': (['P2.poly'], []),
    'related_rates_of_change': (['P7.rates'], []),
    'transformations_of_graphs_exam_questions': (['P2.graph'], []),
    'trigonometric_equations': (['P5.ideq'], []),
    'trigonometric_equations_introduction': (['P5.ideq'], []),
    'trigonometric_graphs': (['P5.graph'], []),
    'trigonometric_inverse_functions': (['P5.graph'], []),
    'trigonometry_compound_angle_identities': (['P5.dbl'], []),
    'trigonometry_double_angle_identities': (['P5.dbl'], []),
    'trigonometry_exam_questions': ([], TRIG + [(r'.', 'P5.ideq')]),
    'trigonometry_introduction_exam_equations': (['P5.ideq'], []),
    'trigonometry_minor_trig_ratios': (['P5.sec'], []),
    'trigonometry_pythagorean_identities': (['P5.ideq'], []),
    'trigonometry_r_transformations': (['P5.rcos'], []),
    # drill sheets
    'trigonometric_identities_with_solutions': (['P5.proof'], []),
    'integration_basics': (['P8.std'], []),
    'integration_by_parts': (['P8.parts'], []),
    'integration_by_reverse_chain_rule': (['P8.sub'], []),
    'integration_by_substitution': (['P8.sub'], []),
    'integration_by_trigonometric_identities': (['P8.trig'], []),
    'integration_indefinite_mix': (['P8.std'], []),
    'integration_partial_fractions': (['P8.pf'], []),
}
LEAVE_OUT_SHEETS = {'trigonometric_general_solutions'}
# differentiation_practice_ii sections (by "Question N" in its answers half)
DIFF_DRILL = [(14, 'P7.chain'), (17, 'P7.prod'), (20, 'P7.quot')]
FURTHER = re.compile(r'\b(FP[123]|SYNF)\b|Simpson|mid-?ordinate|\b(sinh|cosh|tanh|arsinh|arcosh|artanh)\b|'
                     r'hyperbolic|Maclaurin|polar|complex number|revolved|revolution|arc length|'
                     r'general solution.*\b(sin|cos|tan)|\b(sin|cos|tan).*general solution', re.I)


def further(text):
    """Further Maths content. "General solution" is only Further for trig equations, not differential equations."""
    m = FURTHER.search(text)
    return bool(m) and not ('general solution' in m.group(0).lower() and 'differential' in text.lower())
TITLES = {}


def first(rules, text):
    for rx, code in rules:
        if re.search(rx, text, re.I if rx != r'\|' else 0): return code
    return None


def pretty(sheet):
    t = sheet.replace('_', ' ').replace('odes', 'differential equations').replace(' ii', ' II').replace(' i', ' I')
    return t[:1].upper() + t[1:]


def main():
    out, dropped = [], {}
    ov = {}
    path = os.path.join(HERE, 'madas-tag-overrides.txt')
    if os.path.exists(path):
        for line in open(path):
            line = line.split('#')[0].split()
            if len(line) >= 2: ov[line[0]] = line[1].split(',')

    def add(key, label, codes, it, sheet):
        codes = ov.get(key, codes)
        if codes == ['drop']: dropped[sheet] = dropped.get(sheet, 0) + 1; return
        tags = sorted({t for c in codes for t in names(c)})
        out.append(dict(key=key, label=label, tags=tags, q=it['q'], ms=it['ms']))

    r = json.load(open(W + '/madas.json'))
    for sheet, v in r.items():
        if sheet in LEAVE_OUT_SHEETS:
            dropped[sheet] = len(v['items']); continue
        fixed, rules = SHEETS[sheet]
        seen = {}
        for it in v['items']:
            if further(it['text']): dropped[sheet] = dropped.get(sheet, 0) + 1; continue
            extra = first(rules, it['text'])
            codes = fixed + ([extra] if extra and extra not in fixed else [])
            part = it.get('part') or ''
            k = f"{it['n']}{part}"
            seen[k] = seen.get(k, 0) + 1          # some sheets restart their numbering in a later section
            sec = f"-{seen[k]}" if seen[k] > 1 else ''
            add(f"madas:{sheet}:p{it['pages'][0]}:q{it['n']}{part}", f"{pretty(sheet)} · Q{it['n']}{part}{sec and ' (section ' + sec[1:] + ')'}",
                codes, it, sheet)
    d = json.load(open(W + '/madas_drill.json'))
    for sheet, v in d.items():
        fixed, _ = SHEETS.get(sheet, ([], []))
        for it in v['items']:
            if sheet == 'differentiation_practice_ii':
                fixed = [next(c for last, c in DIFF_DRILL if it['q_n'] <= last)]
            if further(it['text']): dropped[sheet] = dropped.get(sheet, 0) + 1; continue
            qn = f"Q{it['q_n']}." if it['q_n'] else ''
            add(f"madas:{sheet}:p{it['page']}:{it['n']}", f"{pretty(sheet)} · {qn}{it['n']}", fixed, it, sheet)
    p = json.load(open(W + '/madas_papers.json'))
    for paper, v in p.items():
        kind, letter = paper.split('_')
        for it in v['items']:
            rules = STATS if it['section'] == 'Statistics' else MECH if it['section'] == 'Mechanics' else PURE
            code = first(rules, it['text']) or ('S2.loc' if it['section'] == 'Statistics' else 'M7.suvat' if it['section'] else 'P2.func')
            add(f"iygb:{paper}:q{it['n']}", f"I.Y.G.B. {'MP2' if kind == 'mp2' else 'MMS'} Practice Paper {letter.upper()} · Q{it['n']}",
                [code], it, paper)
    n = json.load(open(W + '/naiker.json'))
    for code, v in n.items():
        for it in v['items']:
            c = first(PURE, it['text']) or 'P2.func'
            add(f"naiker:{code}:q{it['n']}", f"Pure 2 Practice Paper {code} · Q{it['n']}", [c], it, code)
    json.dump(out, open(W + '/nonofficial.json', 'w'))
    print(len(out), 'items; left out:', dropped)


if __name__ == '__main__':
    main()
