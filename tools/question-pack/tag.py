import re, json, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
B = os.environ.get('PACK_WORK', '.')
T = {
'1.1.1 Planning': r'independent variable|dependent variable|control(led)? variables?|plan an? (investigation|experiment)|design an? (investigation|experiment)|hypothes[ie]s|null hypothesis|risk assessment|how (the|a) student could (improve|modify)',
'1.1.2 Implementing': r'serial dilution|method the student|describe how (the|a|you) (student|scientist)? ?(could|would|should)? ?(carry out|set up|prepare|measure)|procedure|aseptic',
'1.1.3 Analysis': r'standard deviation|chi[- ]?squared?|χ2|t[- ]test|spearman|correlation coefficient|statistical test|degrees of freedom|critical value|percentage (change|increase|decrease)|calculate the (mean|rate|percentage|magnification)|significant figures|rate of reaction|plot a graph|line of best fit',
'1.1.4 Evaluation': r'\bevaluate|reliab|validity|valid\b|accura|precis|uncertaint|percentage error|anomal|limitation|repeatab|reproducib|systematic error|random error',
'1.2.1 Practical skills': r'practical|apparatus|data ?logger',
'1.2.2 Use of apparatus and techniques': r'microscope|eyepiece graticule|stage micrometer|colorimeter|chromatograph|\bR ?f\b|potometer|respirometer|dissect|haemocytometer|quadrat|transect|electrophoresis|biuret|benedict|iodine (solution|test)|emulsion test|stain',
'2.1.1 Cell structure': r'organelle|nucleolus|nuclear envelope|ribosome|rough endoplasmic|smooth endoplasmic|golgi|lysosome|mitochondri(on|a) (structure)|centriole|cytoskeleton|flagell|cilia\b|cilium|prokaryot|eukaryot|magnification|resolution|electron micro|light micro|vesicle|cell wall|chloroplast structure|microtubule|photomicrograph|electron micrograph',
'2.1.2 Biological molecules': r'carbohydrate|glucose|starch|glycogen|cellulose|monosaccharide|disaccharide|polysaccharide|glycosidic|triglyceride|phospholipid|fatty acid|lipid|cholesterol|amino acid|peptide bond|protein structure|primary structure|secondary structure|tertiary structure|quaternary|haemoglobin|collagen|hydrogen bond|water molecule|polar|inorganic ion|condensation reaction|hydrolysis|fibrous|globular|reducing sugar|ester bond|disulfide|disulphide|keratin|elastin|amylose|amylopectin|ribose',
'2.1.3 Nucleotides and nucleic acids': r'nucleotide|\bDNA\b|genetic code|degenerate|DNA replication|semi-?conservative|transcription|translation|mRNA|tRNA|codon|anticodon|genetic code|base pair|purine|pyrimidine|DNA polymerase|helicase|phosphodiester|\bADP\b|\bATP\b structure|polynucleotide|RNA',
'2.1.4 Enzymes': r'enzyme|active site|substrate|inhibit|cofactor|coenzyme|prosthetic group|activation energy|denatur|induced fit|lock and key|V ?max|catalas|amylase|protease|lipase|trypsin',
'2.1.5 Biological membranes': r'membrane|fluid mosaic|diffusion|osmosis|active transport|facilitated|channel protein|carrier protein|endocytosis|exocytosis|water potential|permeab|glycoprotein|glycolipid|cell signalling|receptor',
'2.1.6 Cell division, cell diversity and cellular organisation': r'mitosis|meiosis|cell cycle|interphase|prophase|metaphase|anaphase|telophase|cytokinesis|chromatid|homologous|crossing over|independent assortment|stem cell|differentiat|totipotent|pluripotent|multipotent|specialised cell|tissue|meristem|checkpoint|erythrocyte|neutrophil|squamous|ciliated epithelium|xylem vessel|palisade|guard cell|root hair',
'3.1.1 Exchange surfaces': r'gas exchange|alveol|trachea|bronch|ventilation|spirometer|tidal volume|vital capacity|breathing rate|oxygen uptake|gill|lamellae|counter-?current|spiracle|tracheole|surface area to volume|SA ?: ?V|surface area:volume|intercostal|diaphragm|lung|inspiration|expiration|cartilage|goblet',
'3.1.2 Transport in animals': r'heart|cardiac|atri(um|a|al)\b|ventric|valve|artery|arteries|vein|capillar|blood pressure|tissue fluid|lymph|haemoglobin|oxygen dissociation|bohr|carbonic anhydrase|chloride shift|fetal haemoglobin|myogenic|sino-?atrial|SAN|AVN|purkyne|bundle of his|electrocardiogram|ECG|circulatory system|double circulation|plasma|erythrocyte|oxyhaemoglobin|blood vessel',
'3.1.3 Transport in plants': r'xylem|phloem|transpiration|translocation|sieve tube|companion cell|potometer|stomata|stoma\b|root pressure|cohesion|adhesion|apoplast|symplast|casparian|endodermis|xerophyte|hydrophyte|mass flow|assimilates|sucrose loading|marram',
'4.1.1 Communicable diseases, disease prevention and the immune system': r'pathogen|bacteri|virus|viral|fung|protoctist|tuberculosis|malaria|HIV|AIDS|influenza|ring rot|tobacco mosaic|blight|athlete|disease transmission|vector|immune|antibod|antigen|lymphocyte|phagocyt|neutrophil|macrophage|T (helper|killer)|B cell|plasma cell|memory cell|vaccin|immunity|antibiotic|MRSA|clostridium|opsonin|agglutinin|antitoxin|clonal|inflammation|autoimmune|callose|lignin|herd',
'4.2.1 Biodiversity': r'biodiversity|species richness|species evenness|simpson|index of diversity|sampling|random sampl|quadrat|transect|capture|genetic diversity|polymorphi|proportion of polymorphic|conservation|in situ|ex situ|seed bank|habitat|endangered|captive breeding|CITES|rio convention|Countryside Stewardship|keystone',
'4.2.2 Classification and evolution': r'classif|taxonom|kingdom|domain|phylum|genus|binomial|phylogen|evolution|natural selection|adaptation|anatomical|physiological adaptation|behavioural adaptation|variation (within|between) species|continuous variation|discontinuous|darwin|fossil|convergent|archaea|resistance to',
'5.1.1 Communication and homeostasis': r'homeosta|negative feedback|positive feedback|thermoregulat|ectotherm|endotherm|body temperature|core temperature|vasoconstrict|vasodilat|sweat|shivering',
'5.1.2 Excretion as an example of homeostatic control': r'liver|hepatocyte|ornithine cycle|urea|deamination|kidney|nephron|glomerul|bowman|ultrafiltration|selective reabsorption|loop of henle|collecting duct|proximal convoluted|distal convoluted|ADH|osmoregulat|dialysis|kidney transplant|urine|creatinine|detoxif|kupffer',
'5.1.3 Neuronal communication': r'neurone|neuron\b|action potential|resting potential|depolari|repolari|hyperpolari|refractory|myelin|schwann|node of ranvier|saltatory|synap|neurotransmitter|acetylcholine|cholinergic|receptor cell|pacinian|sensory receptor|summation|nerve impulse|sodium ion channel|transducer',
'5.1.4 Hormonal communication': r'hormone|endocrine|adrenal|adrenaline|pancreas|islets of langerhans|insulin|glucagon|blood glucose|diabetes|second messenger|cyclic AMP|cAMP|alpha cells|beta cells|glycogenesis|glycogenolysis|gluconeogenesis|cortisol',
'5.1.5 Plant and animal responses': r'auxin|gibberellin|abscisic|ethene|cytokinin|tropism|phototrop|geotrop|gravitrop|apical dominance|abscission|herbivory|plant hormone|brain|cerebrum|cerebellum|medulla|hypothalamus|pituitary|reflex|fight or flight|heart rate|cardiovascular centre|muscle|sarcomere|actin|myosin|neuromuscular|skeletal muscle|smooth muscle|autonomic|sympathetic|parasympathetic|chemoreceptor|baroreceptor',
'5.2.1 Photosynthesis': r'photosynthe|chloroplast|thylakoid|granum|grana|stroma|chlorophyll|photosystem|light-?dependent|light-?independent|calvin cycle|RuBP|rubisco|GP\b|TP\b|triose phosphate|photolysis|photophosphorylation|compensation point|limiting factor|light intensity|carbon dioxide concentration',
'5.2.2 Respiration': r'respir|glycolysis|link reaction|krebs|electron transport chain|oxidative phosphorylation|chemiosmo|ATP synthase|NAD|FAD|pyruvate|acetyl ?co ?a|lactate|ethanol|anaerobic|aerobic|respiratory quotient|\bRQ\b|mitochondri|cristae|matrix|yeast|respiratory substrate',
'6.1.1 Cellular control': r'mutation|lac operon|operon|transcription factor|gene expression|homeobox|hox|apoptosis|post-?transcriptional|post-?translational|introns?|exons?|splic|regulatory gene|structural gene|repressor|body plan|frameshift|point mutation|substitution|cyclic AMP',
'6.1.2 Patterns of inheritance': r'genotype|phenotype|allele|dominant|recessive|codominan|heterozygous|homozygous|dihybrid|monohybrid|epistasis|sex-?linked|autosomal|linkage|chi-?squared|punnett|genetic cross|\bF1\b|\bF2\b|offspring|phenotypic ratio|genetic drift|bottleneck|founder effect|hardy-?weinberg|allele frequenc|speciation|allopatric|sympatric|artificial selection|selective breeding|gene pool|stabilising|directional|disruptive',
'6.1.3 Manipulating genomes': r'DNA sequencing|sanger|genome|PCR|polymerase chain|electrophoresis|DNA profil|genetic fingerprint|restriction enzyme|ligase|plasmid|recombinant|genetic engineering|genetically modified|GM\b|gene therapy|transgenic|vector|bioinformatics|sticky end|primer|marker gene|golden rice|somatic|germ line|CRISPR',
'6.2.1 Cloning and biotechnology': r'clone|cloning|cuttings|tissue culture|micropropagation|embryo twinning|somatic cell nuclear transfer|biotechnology|fermenter|batch culture|continuous culture|immobilised|industrial|bioreactor|penicillin|downstream|culture of microorganisms|aseptic|growth curve|lag phase|log phase|stationary phase|exponential|bioremediation|microorganisms in food|yoghurt|cheese|mycoprotein|quorn',
'6.3.1 Ecosystems': r'ecosystem|biomass|trophic|food chain|food web|productivity|energy transfer|efficiency of energy|decomposer|nitrogen cycle|nitrogen fixation|nitrif|denitrif|ammonification|carbon cycle|succession|pioneer|climax|abiotic|biotic|primary producer|consumer|detritivore|rhizobium|nitrosomonas|nitrobacter|deflected succession',
'6.3.2 Populations and sustainability': r'population size|carrying capacity|limiting factor|predator|prey|competition|interspecific|intraspecific|sustainab|conservation|preservation|coppic|rotational|fishing|quota|galapagos|masai mara|terai|snowdonia|peat|ecotourism|human activit|environmental impact',
}
T_CHEM = {
'1.1.1 Planning': r'independent variable|dependent variable|control(led)? variables?|plan an? (investigation|experiment)|design an? (investigation|experiment)|hypothes[ie]s|risk assessment|safety precaution|hazard',
'1.1.2 Implementing': r'method the student|describe how (the|a|you) (student|chemist)? ?(could|would|should)? ?(carry out|set up|prepare|measure)|procedure|outline (a|an|the) (method|experiment)|plan for',
'1.1.3 Analysis': r'plot a graph|line of best fit|draw a tangent|significant figures|initial rate from the graph|gradient',
'1.1.4 Evaluation': r'\bevaluate|reliab|validity|accura|precis|uncertaint|percentage error|anomal|limitation|systematic error|random error|improve(ment)? (the|to the) (method|experiment|accuracy)',
'1.2.1 Practical skills': r'practical|apparatus',
'1.2.2 Use of apparatus and techniques': r'burette|pipette|volumetric flask|titration|titre|concordant|reflux|distillation|distil|separating funnel|recrystallis|melting point (apparatus|determination)|thin.?layer|water bath|gas syringe|colorimet|filtration|buchner|quickfit|heating under reflux|standard solution|weighing bottle|top.?pan balance',
'2.1.1 Atomic structure and isotopes': r'isotope|relative isotopic mass|relative atomic mass|mass number|atomic number|proton|neutron|mass spectrum|mass spectrometry|abundance|nucleon|subatomic',
'2.1.2 Compounds, formulae and equations': r'ionic equation|balanced equation|state symbols|formula of|construct an equation|write an equation|polyatomic ion|sulfate|nitrate|carbonate|ammonium',
'2.1.3 Amount of substance': r'\bmol\b|moles?\b|avogadro|6\.02 ?× ?10|molar mass|molar gas volume|24\.0 ?dm|ideal gas|pV ?= ?nRT|empirical formula|molecular formula|water of crystallisation|hydrated|anhydrous|percentage yield|atom economy|concentration|mol ?dm|limiting reagent|in excess|stoichiometr|titration|titre',
'2.1.4 Acids': r'\bacid\b|\bacids\b|\balkali|\bbase\b|neutralis|strong acid|weak acid|salt|titration|hydrochloric|sulfuric|nitric acid|ethanoic acid|hydroxide ion|H\+|proton donor|ammonia solution',
'2.1.5 Redox': r'oxidation number|oxidation state|redox|oxidis|reduc(ed|tion|ing agent)|oxidising agent|roman numeral|electrons? (lost|gained|transfer)|half.?equation|disproportionat',
'2.2.1 Electron structure': r'electron configuration|sub.?shell|orbital|1s2|\b[spd]-?block|\b[spd] ?sub|shell|energy level|ionisation energ|electron structure',
'2.2.2 Bonding and structure': r'ionic bond|covalent bond|dative|coordinate bond|metallic bond|giant (ionic|covalent|metallic)|lattice|shape of|bond angle|electron pairs?|lone pair|tetrahedral|pyramidal|trigonal|octahedral|linear|non-?linear|bent|VSEPR|electronegativ|polar|dipole|london forces|induced dipole|permanent dipole|hydrogen bond|intermolecular|simple molecular|dot.and.cross|boiling point|melting point',
'3.1.1 Periodicity': r'periodic table|period 2|period 3|periodicity|across a period|ionisation energ|first ionisation|successive ionisation|trend in|metallic bonding|giant covalent|block',
'3.1.2 Group 2': r'group 2|magnesium|calcium|strontium|barium|beryllium|Mg\(OH\)|Ca\(OH\)|BaSO|limewater|milk of magnesia|alkaline earth',
'3.1.3 The halogens': r'halogen|halide|group 17|group 7\b|fluorine|chlorine|bromine water|bromine|iodine|chloride|bromide|iodide|disproportionation|bleach|chlorate|water treatment|displacement reaction',
'3.1.4 Qualitative analysis': r'silver nitrate|test for|precipitate|effervescence|limewater|cream|yellow precipitate|white precipitate|identify the (ion|anion|cation)|test.?tube test|BaCl|barium chloride|barium nitrate|NH4\+|ammonium ion|sequence of tests',
'3.2.1 Enthalpy changes': r'enthalpy change|ΔH|enthalpy of (combustion|formation|neutralisation|reaction)|exothermic|endothermic|bond enthalp|average bond|hess|calorimet|specific heat capacity|mcΔT|standard conditions|enthalpy profile|kJ ?mol',
'3.2.2 Reaction rates': r'rate of reaction|reaction rate|collision theory|activation energy|boltzmann|catalys|catalyst|heterogeneous|homogeneous|frequency of collisions|rate increases|gas syringe',
'3.2.3 Chemical equilibrium': r'equilibrium|le chatelier|position of equilibrium|dynamic|reversible|\bK ?c\b|Kc|equilibrium constant|haber|contact process|⇌|closed system',
'4.1.1 Basic concepts of organic chemistry': r'homologous series|functional group|general formula|skeletal formula|displayed formula|structural formula|IUPAC|systematic name|name of|structural isomer|stereoisomer|E ?\/ ?Z|cis|trans|nomenclature|aliphatic|alicyclic|saturated|unsaturated|curly arrow|mechanism|homolytic|heterolytic|nucleophile|electrophile|radical',
'4.1.2 Alkanes': r'alkane|methane|ethane|propane|butane|hexane|octane|cyclohexane|radical substitution|initiation|propagation|termination|UV light|combustion|crude oil|fractional distillation|cracking|σ.?bond|sigma bond|branched',
'4.1.3 Alkenes': r'alkene|ethene|propene|butene|C ?= ?C|double bond|π.?bond|pi bond|electrophilic addition|markownikoff|markovnikov|carbocation|addition polymer|poly\(|polymer|polythene|monomer|repeat unit|hydrogenation|bromine water|stereoisomer|E\/Z|E ?isomer|Z ?isomer|cis-trans',
'4.2.1 Alcohols': r'alcohol|ethanol|methanol|propanol|butanol|primary alcohol|secondary alcohol|tertiary alcohol|dichromate|Cr2O7|acidified|dehydration|elimination|esterification|fermentation|-OH\b|hydroxy',
'4.2.2 Haloalkanes': r'haloalkane|halogenoalkane|chloroalkane|bromoalkane|iodoalkane|chloro|bromo|iodo|nucleophilic substitution|hydrolysis|C–X|C-X|carbon.halogen|CFC|ozone|chlorofluorocarbon|ozone depletion',
'4.2.3 Organic synthesis': r'synthesis|synthetic route|two.?step|three.?step|reagents? and conditions|reflux|distillation|redistil|purif|separating funnel|anhydrous|drying agent|quickfit|organic layer',
'4.2.4 Analytical techniques': r'infrared|\bIR\b|absorption|wavenumber|cm ?[−-] ?1|mass spectrum|molecular ion|m ?\/ ?z|fragment|M\+|spectrum|spectra|global warming|greenhouse',
'5.1.1 How fast?': r'rate equation|rate constant|order (of|with respect)|zero.?order|first.?order|second.?order|overall order|rate.?determining step|half.?life|initial rate|concentration.?time|rate.?concentration|arrhenius|ln ?k|1 ?\/ ?T|units of k|clock reaction|colorimetr',
'5.1.2 How far?': r'\bK ?c\b|\bK ?p\b|Kc|Kp|partial pressure|mole fraction|equilibrium constant|equilibrium concentration|equilibrium amount|ICE|atm\b',
'5.1.3 Acids, bases and buffers': r'\bpH\b|Ka|pKa|K ?w|ionic product of water|buffer|strong base|weak acid|brønsted|bronsted|conjugate|acid.base pair|neutralisation curve|titration curve|pH curve|equivalence point|indicator|dissociat|10 ?[−-] ?14|hydroxide ion concentration',
'5.2.1 Lattice enthalpy': r'lattice enthalpy|born.?haber|enthalpy of (atomisation|hydration|solution)|electron affinity|hydration|enthalpy of solution|ionic radius|ionic charge',
'5.2.2 Enthalpy and entropy': r'entropy|ΔS|\bS\b ?\/|free energy|gibbs|ΔG|feasib|spontaneous|J ?K ?[−-] ?1|ΔH ?[−-] ?TΔS',
'5.2.3 Redox and electrode potentials': r'electrode potential|E ?⦵|E ?o\b|standard (hydrogen|electrode)|half.?cell|salt bridge|cell potential|emf|e\.m\.f|electrochemical cell|fuel cell|storage cell|manganate|MnO4|KMnO4|thiosulfate|iodine.thiosulfate|redox titration|S2O3',
'5.3.1 Transition elements': r'transition (element|metal)|d.?block|complex ion|ligand|coordination number|octahedral|square planar|tetrahedral complex|bidentate|monodentate|multidentate|haem|cisplatin|ligand substitution|\[Cu|\[Co|\[Fe|\[Cr|copper\(II\)|cobalt|chromium|iron\(II\)|iron\(III\)|manganese|variable oxidation|coloured ions|catalytic',
'5.3.2 Qualitative analysis': r'NaOH\(aq\)|aqueous sodium hydroxide|aqueous ammonia|excess (NaOH|ammonia)|blue precipitate|green precipitate|orange.?brown precipitate|identify the (transition|metal) ion|test for (cation|anion)|Fe2\+|Fe3\+|Cu2\+|Mn2\+|Cr3\+',
'6.1.1 Aromatic compounds': r'benzene|aromatic|arene|phenyl|phenol|kekulé|kekule|delocalis|electrophilic substitution|nitration|nitrobenzene|halogen carrier|friedel|acylation|alkylation|directing|2.?position|4.?position|methylbenzene|C6H5|C6H6',
'6.1.2 Carbonyl compounds': r'carbonyl|aldehyde|ketone|propanal|propanone|ethanal|NaBH4|tetrahydridoborate|nucleophilic addition|HCN|cyanide|hydroxynitrile|2,4.?DNP|2,4.?dinitrophenylhydrazine|brady|tollens|silver mirror',
'6.1.3 Carboxylic acids and esters': r'carboxylic acid|ethanoic acid|propanoic|ester|esterif|acyl chloride|SOCl2|acid anhydride|anhydride|COOH|carboxylate|fat|oil|triglyceride|hydrolysis of (an )?ester|soap',
'6.2.1 Amines': r'amine|ammonium salt|NH2|aniline|phenylamine|azo|diazonium|nitrile reduction|reduction of nitroarene|Sn ?\/ ?HCl|tin and',
'6.2.2 Amino acids, amides and chirality': r'amino acid|zwitterion|amide|peptide|chiral|optical isomer|enantiomer|asymmetric carbon|stereocentre|non.?superimposable|racemic',
'6.2.3 Polyesters and polyamides': r'polyester|polyamide|condensation polymer|condensation polymerisation|nylon|kevlar|terylene|PET\b|poly\(lactic|biodegradable|hydrolysis of (the )?polymer|dicarboxylic|diol|diamine',
'6.2.4 Carbon–carbon bond formation': r'carbon.carbon bond|C–C bond formation|nitrile|cyanide|KCN|NaCN|hydroxynitrile|friedel|C≡N|lengthen the carbon chain|extend the carbon chain|grignard',
'6.2.5 Organic synthesis': r'multi.?step|synthetic route|synthesis|reagents? and conditions|intermediate|functional group interconversion|identify the (organic|compound)s?|deduce the structure|reaction sequence|flowchart',
'6.3.1 Chromatography and qualitative analysis': r'chromatograph|TLC|thin.?layer|R ?f\b|retention time|gas chromatography|stationary phase|mobile phase|test for (the )?functional group|tests? to (distinguish|identify)|distinguish between',
'6.3.2 Spectroscopy': r'NMR|nuclear magnetic|chemical shift|δ|ppm|13C|¹³C|1H|¹H|proton NMR|carbon.?13|splitting|doublet|triplet|quartet|singlet|multiplet|n ?\+ ?1|TMS|tetramethylsilane|D2O|deuterated|CDCl3|integration|environment',
}
from subjects import SUBJECT
if SUBJECT == 'chemistry': T = T_CHEM
CT = {k: re.compile(v, re.I) for k, v in T.items()}
GENERIC = {'1.1.1 Planning','1.1.2 Implementing','1.1.3 Analysis','1.1.4 Evaluation','1.2.1 Practical skills','1.2.2 Use of apparatus and techniques'}

def score(text):
    sc = {}
    for k, rx in CT.items():
        hits = rx.findall(text)
        if hits: sc[k] = len(hits)
    return sc

def parts(text):
    ps = re.split(r'\n(?=\((?:[a-h])\))', text)
    return [p for p in ps if p.strip()]

def tag(q):
    text = q['text']; ms = q.get('ms_text', '')
    tags = {}
    if q['marks'] <= 1 and len(parts(text)) <= 1:
        sc = score(text + '\n' + ms)
        bio = {k: v for k, v in sc.items() if k not in GENERIC}
        if bio:
            top = max(bio.values()); tags = {k: v for k, v in bio.items() if v >= max(1, top * 0.6)}
            tags = dict(sorted(tags.items(), key=lambda x: -x[1])[:2])
        return sorted(tags)
    total = {}
    for p in parts(text):
        sc = score(p)
        bio = {k: v for k, v in sc.items() if k not in GENERIC}
        if bio:
            top = max(bio.values())
            for k, v in bio.items():
                if v >= max(1, top * 0.7): total[k] = total.get(k, 0) + v
    msc = score(ms)
    for k, v in msc.items():
        if k not in GENERIC: total[k] = total.get(k, 0) + 0.3 * v
    if total:
        top = max(total.values())
        keep = [k for k, v in total.items() if v >= max(2, top * 0.3)] or [max(total, key=total.get)]
        keep = sorted(keep, key=lambda k: -total[k])[:4]
    else: keep = []
    g = score(text)
    pr = [k for k in GENERIC if g.get(k, 0) >= 2]
    pr = sorted(pr, key=lambda k: -g[k])[:1]
    return sorted(set(keep + pr))

# Chemistry: which spec modules each paper can test (spec section 2: component 01 = modules 1, 2, 3, 5;
# 02 = 1, 2, 4, 6; 03 = all; AS H032 = 1-4). Out-of-paper tags map to their AS-level counterpart or are dropped.
ALLOWED = {'H432/01': '1235', 'H432/02': '1246', 'H432/03': '123456', 'H032/01': '1234', 'H032/02': '1234'}
AS_EQUIV = {'5.1.1': '3.2.2', '5.1.2': '3.2.3', '5.1.3': '2.1.4', '5.2.1': '3.2.1', '5.2.2': '3.2.1', '5.2.3': '2.1.5',
            '5.3.2': '3.1.4', '6.2.4': '4.2.3', '6.2.5': '4.2.3', '6.3.1': '3.1.4', '6.3.2': '4.2.4'}

def restrict(tags, code):
    ok = ALLOWED.get(code)
    if not ok: return tags
    full = {t.split()[0]: t for t in T}
    out = set()
    for t in tags:
        c = t.split()[0]
        if c[0] in ok: out.add(t)
        elif AS_EQUIV.get(c, 'x')[0] in ok: out.add(full[AS_EQUIV[c]])
    return sorted(out)

if __name__ == '__main__':
    r = json.load(open(B + '/rendered.json'))
    from collections import Counter
    c = Counter(); none = 0
    for k, v in r.items():
        for q in v['questions']:
            q['tags'] = tag(q)
            if SUBJECT == 'chemistry': q['tags'] = restrict(q['tags'], v['code'])
            c.update(q['tags'])
            if not q['tags']: none += 1
    json.dump(r, open(B + '/tagged.json', 'w'))
    for k, n in sorted(c.items()): print(f'{n:4} {k}')
    print('untagged', none)
