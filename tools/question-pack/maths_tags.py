"""Maths topic tags: short codes used in maths-tag-overrides.txt -> topic names in the detailed 9MA0 preset.

Every question gets each small topic listed for it plus that topic's big topic (e.g. P7.chain -> 'P7 Differentiation'
and 'P7 Chain rule'). Big topics without small ones (S1, M6, M9) are written as just their code.
Usage: PACK_WORK=... python3 maths_tags.py   (rendered.json + overrides -> final.json)
"""
import json, os, re, sys

SMALL = {
    'P1.ded': 'Proof by deduction, exhaustion and counter-example', 'P1.con': 'Proof by contradiction',
    'P2.ind': 'Indices and surds', 'P2.quad': 'Quadratics', 'P2.sim': 'Simultaneous equations', 'P2.ineq': 'Inequalities',
    'P2.poly': 'Polynomials and the factor theorem', 'P2.graph': 'Graph sketching and transformations',
    'P2.func': 'Functions (domain, range, composite, inverse)', 'P2.mod': 'Modulus', 'P2.pf': 'Partial fractions',
    'P2.model': 'Modelling with functions',
    'P3.line': 'Straight lines', 'P3.circ': 'Circles', 'P3.param': 'Parametric equations',
    'P4.binp': 'Binomial expansion (positive n)', 'P4.binn': 'Binomial expansion (any n)',
    'P4.seq': 'Sequences and recurrence relations', 'P4.ap': 'Arithmetic series and sigma', 'P4.gp': 'Geometric series',
    'P4.model': 'Modelling with sequences',
    'P5.rule': 'Sine and cosine rules', 'P5.rad': 'Radians, arcs and sectors', 'P5.small': 'Small angle approximations',
    'P5.graph': 'Trig graphs and inverse trig', 'P5.sec': 'Sec, cosec and cot', 'P5.ideq': 'Trig identities and equations',
    'P5.dbl': 'Addition and double angle formulae', 'P5.rcos': 'R cos(θ ± α) form', 'P5.proof': 'Trig proof',
    'P5.model': 'Trig modelling',
    'P6.exp': 'Exponentials and e', 'P6.logs': 'Laws of logs and solving equations',
    'P6.loggraph': 'Log graphs (straight-line form)', 'P6.model': 'Exponential modelling',
    'P7.fp': 'First principles', 'P7.xn': 'Differentiating xⁿ', 'P7.std': 'Differentiating eˣ, ln x and trig',
    'P7.tan': 'Tangents and normals', 'P7.stat': 'Stationary points and optimisation',
    'P7.second': 'Second derivative, concave/convex and inflection', 'P7.incdec': 'Increasing and decreasing functions',
    'P7.chain': 'Chain rule', 'P7.prod': 'Product rule', 'P7.quot': 'Quotient rule', 'P7.rates': 'Connected rates of change',
    'P7.impl': 'Implicit differentiation', 'P7.param': 'Parametric differentiation', 'P7.form': 'Forming differential equations',
    'P8.xn': 'Integrating xⁿ', 'P8.std': 'Integrating eˣ, 1/x and trig', 'P8.area': 'Definite integrals and area under a curve',
    'P8.between': 'Area between curves', 'P8.paramarea': 'Area under parametric curves', 'P8.sub': 'Integration by substitution',
    'P8.parts': 'Integration by parts', 'P8.pf': 'Integration with partial fractions', 'P8.trig': 'Integration using trig identities',
    'P8.limit': 'Integration as the limit of a sum', 'P8.de': 'Solving differential equations',
    'P9.sign': 'Locating roots (sign change)', 'P9.iter': 'Iteration', 'P9.nr': 'Newton-Raphson', 'P9.trap': 'Trapezium rule',
    'P10.basic': 'Vector basics (magnitude, direction, 3D)', 'P10.geom': 'Vectors in geometry',
    'S2.diag': 'Diagrams (histograms, box plots, cumulative frequency)', 'S2.loc': 'Location and spread (incl. coding and interpolation)',
    'S2.corr': 'Correlation and regression', 'S2.out': 'Outliers and cleaning data', 'S2.lds': 'Large data set',
    'S3.venn': 'Venn and tree diagrams', 'S3.cond': 'Conditional probability',
    'S4.bin': 'Binomial distribution', 'S4.norm': 'Normal distribution', 'S4.choose': 'Choosing and approximating distributions',
    'S5.bin': 'Binomial tests', 'S5.corr': 'Correlation tests', 'S5.norm': 'Normal mean tests',
    'M7.graph': 'Motion graphs', 'M7.suvat': 'SUVAT', 'M7.calc': 'Variable acceleration (calculus)', 'M7.proj': 'Projectiles',
    'M7.vec': 'Kinematics with vectors',
    'M8.newton': 'Newton’s laws and connected particles', 'M8.resolve': 'Resolving forces and inclined planes', 'M8.fric': 'Friction',
}
BIG = {
    'P1': 'P1 Proof', 'P2': 'P2 Algebra and functions', 'P3': 'P3 Coordinate geometry in the (x, y) plane',
    'P4': 'P4 Sequences and series', 'P5': 'P5 Trigonometry', 'P6': 'P6 Exponentials and logarithms', 'P7': 'P7 Differentiation',
    'P8': 'P8 Integration', 'P9': 'P9 Numerical methods', 'P10': 'P10 Vectors', 'S1': 'S1 Statistical sampling',
    'S2': 'S2 Data presentation and interpretation', 'S3': 'S3 Probability', 'S4': 'S4 Statistical distributions',
    'S5': 'S5 Statistical hypothesis testing', 'M6': 'M6 Quantities and units in mechanics', 'M7': 'M7 Kinematics',
    'M8': 'M8 Forces and Newton’s laws', 'M9': 'M9 Moments',
}

AREA = {'P': 'Pure', 'S': 'Statistics', 'M': 'Mechanics'}


def names(code):
    """'P7.chain' -> ['Pure', 'P7 Differentiation', 'P7 Chain rule']; 'M9' -> ['Mechanics', 'M9 Moments']."""
    big = code.split('.')[0]
    out = [AREA[big[0]], BIG[big]]
    if '.' in code: out.append(f'{big} {SMALL[code]}')
    return out


if __name__ == '__main__':
    W = os.environ.get('PACK_WORK', '.')
    r = json.load(open(W + '/rendered.json'))
    ov = {}
    for line in open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'maths-tag-overrides.txt')):
        line = line.split('#')[0].strip()
        if not line: continue
        k, rest = line.rsplit('|', 1)
        n, tags = rest.split('=')
        ov[(k, int(n))] = sorted({t for c in tags.split(',') for t in names(c.strip())})
    missing = []
    for k, v in r.items():
        for q in v['questions']:
            q['tags'] = ov.get((k, q['n']), [])
            if not q['tags']: missing.append((k, q['n']))
    extra = set(ov) - {(k, q['n']) for k, v in r.items() for q in v['questions']}
    print('tagged', len(ov), 'untagged', missing[:20], len(missing), 'unknown keys', extra)
    json.dump(r, open(W + '/final.json', 'w'))
