"""Per-subject settings. Choose with PACK_SUBJECT=biology|chemistry|maths (default biology)."""
import os
SUBJECT = os.environ.get('PACK_SUBJECT', 'biology')
CONFIG = {
    'biology': dict(
        key_prefix='ocr-bio', subject='Biology', alevel='H420', as_='H020', preset='ocr-a-bio-h420', ntopics=31,
        overrides='biology-tag-overrides.txt', out='OCR-Biology-past-papers.qbpack',
        title='OCR A Level Biology A (H420 + AS H020): past papers June 2016 – June 2025'),
    'chemistry': dict(
        key_prefix='ocr-chem', subject='Chemistry', alevel='H432', as_='H032', preset='ocr-a-chem-h432', ntopics=45,
        overrides='chemistry-tag-overrides.txt', out='OCR-Chemistry-past-papers.qbpack',
        title='OCR A Level Chemistry A (H432/01–03 + AS H032): past papers June 2016 – June 2025'),
    'maths': dict(
        key_prefix='edx-maths', subject='Maths', alevel='9MA0', as_='8MA0', preset='edexcel-maths-9ma0-detailed', ntopics=109,
        overrides='maths-tag-overrides.txt', out='Edexcel-Maths-past-papers.qbpack',
        title='Pearson Edexcel A Level Mathematics (9MA0 + AS 8MA0): past papers 2018 – 2025, sample and specimen papers'),
    'maths-nonofficial': dict(
        key_prefix='', subject='Maths', preset='edexcel-maths-9ma0-detailed', ntopics=109, official=False,
        source='nonofficial.json', out='Maths-non-official.qbpack',
        title='Non official A Level Maths practice: Madas / I.Y.G.B. topic sheets and practice papers, naikermaths Pure 2 practice papers'),
}
C = CONFIG[SUBJECT]
GENERIC = {'1.1.1 Planning', '1.1.2 Implementing', '1.1.3 Analysis', '1.1.4 Evaluation', '1.2.1 Practical skills',
           '1.2.2 Use of apparatus and techniques'}

def expected_marks(code):
    """AS papers and A-level paper 3 are out of 70, A-level papers 1 and 2 out of 100."""
    return 70 if code.startswith(C['as_']) or code.endswith('/03') else 100

MATHS_PAPERS = {'01': 'Pure 1', '02': 'Pure 2', '03': 'Statistics and Mechanics', '31': 'Statistics', '32': 'Mechanics',
                '21': 'Statistics', '22': 'Mechanics'}

def paper_name(code):
    level = 'AS' if code.startswith(C['as_']) else 'A-level'
    if SUBJECT == 'maths':
        num = code[-2:]
        name = 'Pure' if level == 'AS' and num == '01' else 'Statistics and Mechanics' if level == 'AS' and num == '02' else MATHS_PAPERS[num]
        return f'{level} {name}'
    return level + ' Paper ' + code[-1]
