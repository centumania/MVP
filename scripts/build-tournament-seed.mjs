// Builds supabase/migrations/041_tournament_seed.sql from the owner's master plan
// (docs/MASTER-30D-PAPER1-40D-PAPER2-PLAN.md, sections 3 and 4, as rectified on
// 18 Dec 2026: no "skip shield"; Paper II re-ordered so the fully made subjects come first).
// Run: node scripts/build-tournament-seed.mjs
//
// Status of a task: draft = the lesson/video exists but is not loaded into the
// site with approved questions; to_build = not made yet. Nothing is "ready"
// until its questions are loaded and the owner has reviewed them.
import fs from 'node:fs'

const N = {
  R01: 'Number Series', R02: 'Letter & Alphanumeric Series', R03: 'Coding & Decoding', R04: 'Mathematical Operators with New Meanings',
  R05: 'Analogy & Odd One Out', R06: 'Blood Relations', R07: 'Directions, Ranking & Order', R08: 'Syllogism', R09: 'Venn-Type Reasoning in Words',
  R10: 'Assertion–Reason & Statement–Conclusion', R11: 'Matching Puzzles', R12: 'Selection & Grouping Puzzles', R13: 'Clocks, Calendars, Dice/Cubes & Non-Verbal Figures',
  Q01: 'Number System', Q02: 'Simplification, Fractions, LCM & HCF', Q03: 'Percentage', Q04: 'Ratio & Proportion', Q05: 'Averages', Q06: 'Linear Equations & Ages',
  Q07: 'Profit, Loss & Discount', Q08: 'Simple & Compound Interest', Q09: 'Time & Work', Q10: 'Time, Speed & Distance', Q11: 'Mensuration (2D & 3D)',
  Q12: 'Data Interpretation', Q13: 'Circle-Tangent Geometry, Surds & Indices, Alligation & Unit Digits',
  EN01: 'Reading Comprehension Method', EN02: 'Active/Passive Voice & Reported Speech', EN03: 'Tenses & Conditionals', EN04: 'Prepositions & Subject–Verb Agreement',
  EN05: 'Synonyms, Antonyms & One-Word Substitution', EN06: 'Reading Comprehension Practice & Cloze Test', EN07: 'Idioms, Phrases & Phrasal Verbs',
  EN08: 'Para-Jumbles & Sentence Rearrangement', EN09: 'Error Spotting', EN10: 'Question Tags, Modals & Determiners', EN11: 'Spelling & Sentence Improvement', EN12: 'Full Mixed English PYQ Mastery',
  E01: 'What Ethics Is', E02: 'Judging by Results', E03: 'Judging by Duty & Law', E04: 'Character, Freedom & Fairness', E05: 'How Moral Thinking Develops',
  E06: 'Ethics in Public Life', E07: 'Plain Definitions & Indian/Greek Thinkers',
  C01: 'Inside a Computer', C02: 'Software, Operating Systems, Networks & Cyber Safety', C03: 'Artificial Intelligence — The Basics', C04: 'Machine Learning & Deep Learning',
  C05: 'Data, Big Data & Analytics', C06: 'MS Office, Shortcuts & C Basics', C07: 'Networking Protocols & DBMS/SQL',
  'W1-S14': 'Two-Statement Elimination Technique', GK: 'Static GK Rapid-Fire',
  // Paper I general awareness is 30 of the 100 marks; one test per area (added 20 Dec 2026).
  'GA-01': 'General Awareness: Polity & Constitution', 'GA-02': 'General Awareness: History & Culture', 'GA-03': 'General Awareness: Geography & Environment',
  'GA-04': 'General Awareness: Economy & Government Schemes', 'GA-05': 'General Awareness: General Science', 'GA-06': 'General Awareness: Current Affairs',
  'POL-01': 'Constituent Assembly', 'POL-02': 'Preamble', 'POL-03': 'Union & Its Territory', 'POL-04': 'Citizenship', 'POL-05': 'Fundamental Rights', 'POL-06': 'Directive Principles of State Policy',
  'POL-07': 'Fundamental Duties', 'POL-08': 'President', 'POL-09': 'Vice President', 'POL-10': 'Prime Minister', 'POL-11': 'Council of Ministers', 'POL-12A': 'Parliament — Part 1',
  'POL-12B': 'Parliament — Part 2', 'POL-13': 'Governor', 'POL-14': 'Chief Minister', 'POL-15': 'State Legislature', 'POL-16': 'Panchayati Raj & Municipalities', 'POL-17': 'Judiciary',
  'POL-18': 'Constitutional Bodies', 'POL-19': 'Non-Constitutional Bodies', 'POL-20': 'Union Territories & Tribal Areas', 'POL-21': 'Centre–State Relations', 'POL-22': 'Public Finance, Property & Trade',
  'POL-23': 'Civil Services & Tribunals', 'POL-24': 'Elections, Special Classes & Official Languages', 'POL-25': 'Emergency Provisions', 'POL-26': 'Constitutional Amendments, Art 370/371 & Schedules',
  'POL-DRILL': 'Polity Statement-Trap Pack',
  V01: 'Advent of Europeans & Decline of Mughals', V02: 'British Expansion, Wars & Annexation', V03: 'Governors-General & Viceroys', V04: 'Economic Impact of British Rule & Drain of Wealth',
  V05: 'Tribal, Peasant & Civil Uprisings', M09: 'Revolt of 1857', V06: 'Constitutional Development & Acts (1773–1935)', V07: 'Socio-Religious Reform Movements', V08: 'Rise of Nationalism & Early INC',
  V09: 'Partition of Bengal, Swadeshi & Surat Split', V10: 'Home Rule, Lucknow Pact & Early Revolutionary Phase', V11: 'Gandhian Era Part 1 (1915–1929)', V12: 'Gandhian Era Part 2 (1930–1939)',
  V13: 'Quit India, INA, Cabinet Mission & Independence (1940–1947)', 'PI-01': 'Post-Independence India 1947–1977', 'PI-02': 'Post-Independence India 1977–Present',
  'GEO-01': 'Universe & Solar System', 'GEO-02': 'Earth, Latitudes, Longitudes, IST & IDL', 'GEO-03': 'India — Location, Borders & Census', 'GEO-04': 'Islands, Himalayas, Passes & Peaks',
  'GEO-05': 'Plateaus, Plains & Coasts', 'GEO-06': 'Oceans, Soils & Agriculture', 'GEO-07': 'Forests, Climate & Monsoons', 'GEO-08': 'Rivers, Dams & Lakes', 'GEO-09': 'World Geography, Straits & Boundaries',
  'GEO-10': 'National Parks, Power & Transport', 'GEO-11': 'Cities, Agriculture & Grand Finale', 'GEO-12': 'Physical Geography', 'GEO-13': 'Landforms, Climatology & Corals',
  'GEO-14': 'Minerals, Tribes, Disasters & NavIC', 'GEO-15': 'Human Geography Theories & Dam Traps', 'ENV-01': 'Environmental Conventions, Acts, Ramsar & Reserves', 'ENV-02': 'Ecology Concepts, Biodiversity & Pollution',
  'ECON-01': 'Microeconomics & Market Structures', 'ECON-02': 'National Income, Multipliers & Curves', 'ECON-03': 'Money, Inflation & RBI Monetary Policy', 'ECON-04': 'Indian Banking, NPA, Basel III & Digital Payments',
  'ECON-05': 'Public Finance, Budget Deficits, FRBM & 16th Finance Commission', 'ECON-06': 'Indian Taxation — Direct Taxes & GST', 'ECON-07': 'Economic Planning, Five-Year Plans, NITI Aayog & LPG 1991',
  'ECON-08': 'Green Revolution, Agriculture, MSP, Poverty & Schemes', 'ECON-09': 'External Sector, BoP, FEMA, IMF, World Bank & WTO', 'ECON-10': 'Accounting Rules, Ratios, Break-Even & CAG Audit',
  'ECON-11': 'Economic Systems, Thinkers & Types of Goods', 'ECON-12': 'Industry, Rural Economy, Population & Markets', 'ECON-13': 'Macro Models, RBI Transmission Drills & Commerce Quick-Ref',
  'WLD-01': 'Mesopotamia & Ancient World Civilizations', 'WLD-02': 'Renaissance & Reformation', 'WLD-03': 'Industrial Revolution', 'WLD-04': 'American & French Revolutions, Napoleon',
  'WLD-05': 'Unification of Italy & Germany', 'WLD-06': 'Imperialism & Colonialism', 'WLD-07': 'First World War & Treaty of Versailles', 'WLD-08': 'Russian Revolution (1917)',
  'WLD-09': 'Great Depression & Inter-War Dictatorships', 'WLD-10': 'Second World War', 'WLD-11': 'United Nations, Bretton Woods & Decolonization',
  'WLD-12': 'Cold War, NAM & Collapse of the USSR', 'WLD-13': 'Chinese Revolution, Middle East & European Union',
  'COM-01': 'Commerce: Companies Act, Costing, Contract Act & Marketing',
  'CA-01': 'Geopolitics & Summits 2026', 'CA-02': 'Space, Defence & Future Tech 2026', 'CA-03': 'Polity, Supreme Court & Who’s Who 2026', 'CA-04': 'Economy, Union Budget & Global Rankings 2026',
  'CA-05': 'Environment, Ramsar, Tigers & Cyclones 2026', 'CA-06': 'Awards & Sports 2026', 'CA-07': 'Tamil Nadu & Puducherry 2026', 'CA-08': 'Important Days, Themes & Chronology',
  'CA-09': 'Central Government Schemes Function-Matcher', 'CA-10': 'Late 2025 – Early 2026 Tail', 'CA-11': 'Oct–Dec 2026 Late Top-Up', 'PUD-01': 'Puducherry UT Power Pack',
  'ANC-01': 'Prehistoric & Stone Age', 'ANC-02': 'Indus Valley', 'ANC-03': 'Vedic Civilization', 'ANC-04': 'Mahajanapadas, Magadha & Invasions', 'ANC-05': 'Buddhism', 'ANC-06': 'Jainism',
  'ANC-07': 'Mauryan Empire & Ashoka', 'ANC-08': 'Post-Mauryan India', 'ANC-09': 'Sangam Age', 'ANC-10': 'Gupta Empire', 'ANC-11': 'Post-Gupta, Harshavardhana & Tripartite Struggle',
  'ANC-12': 'Early Medieval South & Deccan', 'ANC-13': 'Ancient Art, Architecture, Philosophy & Travellers',
  'MV-01': 'Early Medieval India, Tripartite Struggle & Rajputs', 'MV-09': 'Marathas & Decline of the Mughals',
  'MV-02': 'Cholas', 'MV-03': 'Delhi Sultanate (Slave–Khilji)', 'MV-04': 'Delhi Sultanate (Tughlaq–Lodi)', 'MV-05': 'Vijayanagara & Bahmani', 'MV-06': 'Bhakti & Sufi',
  'MV-07': 'Mughals (Babur–Akbar)', 'MV-08': 'Mughals (Jahangir–Aurangzeb)', 'MED-DRILL': 'Medieval Statement Drill',
  'BIO-01': 'Taxonomy', 'BIO-02': 'Five Kingdoms', 'BIO-03': 'Plant Kingdom', 'BIO-04': 'Animal Kingdom', 'BIO-05': 'Tissues', 'BIO-06': 'Cell Structure', 'BIO-07': 'Biomolecules, Vitamins & Nutrition',
  'BIO-08': 'Cell Cycle & Division', 'BIO-09': 'Plant Transport', 'BIO-10': 'Photosynthesis', 'BIO-11': 'Cellular Respiration', 'BIO-12': 'Human Digestive System',
  'BIO-13': 'Breathing & Exchange of Gases', 'BIO-14': 'Excretion', 'BIO-15': 'Human Circulatory System', 'BIO-16': 'Locomotion, Skeleton & Movement',
  'BIO-17': 'Neural Control, Brain & Sense Organs', 'BIO-18': 'Chemical Coordination & Endocrine System', 'BIO-19': 'Reproduction in Plants & Humans',
  'BIO-20': 'Genetics: Principles of Inheritance', 'BIO-21': 'Molecular Basis of Inheritance', 'BIO-22': 'Evolution', 'BIO-23': 'Human Health, Immunity & Disease',
  'BIO-24': 'Microbes, Antibiotics & Agriculture', 'BIO-25': 'Biotechnology & Its Applications', 'BIO-26': 'Ecology, Ecosystems & Environmental Issues',
  'CHM-01': 'Basic Concepts & Matter', 'CHM-02': 'Atomic Structure', 'CHM-03': 'Periodic Table', 'CHM-04': 'Chemical Bonding', 'CHM-05': 'States of Matter', 'CHM-06': 'Thermodynamics',
  'CHM-07': 'Equilibrium & Catalysis', 'CHM-08': 'Acids, Bases & Salts', 'CHM-09': 'Redox Reactions', 'CHM-10': 'Hydrogen & Water',
  'CHM-11': 's-Block Elements: Alkali & Alkaline Earth Metals', 'CHM-12': 'p-Block Elements: Groups 13–18', 'CHM-13': 'd- and f-Block Elements & Metallurgy', 'CHM-14': 'Coordination Compounds',
  'CHM-15': 'Organic Chemistry Fundamentals', 'CHM-16': 'Hydrocarbons, Coal & Fuels', 'CHM-17': 'Haloalkanes & Haloarenes', 'CHM-18': 'Alcohols, Phenols & Ethers',
  'CHM-19': 'Aldehydes, Ketones & Carboxylic Acids', 'CHM-20': 'Amines & Nitrogen Compounds', 'CHM-21': 'Polymers, Biomolecules & Everyday Chemistry',
  'CHM-22': 'Electrochemistry & Batteries', 'CHM-23': 'Chemical Kinetics & Atmospheric Chemistry',
  'PHY-01': 'Units & Measurements', 'PHY-02': 'Motion & Kinematics', 'PHY-03': 'Laws of Motion & Friction', 'PHY-04': 'Work, Energy & Power', 'PHY-05': 'Gravitation & Satellites',
  'PHY-06': 'Properties of Matter & Fluids', 'PHY-07': 'Thermal Physics', 'PHY-08': 'Thermodynamics', 'PHY-09': 'Oscillations & SHM', 'PHY-10': 'Waves',
  'PHY-11': 'Sound & Doppler Effect', 'PHY-12': 'Ray Optics & Optical Instruments', 'PHY-13': 'Wave Optics', 'PHY-14': 'Electrostatics', 'PHY-15': 'Current Electricity',
  'PHY-16': 'Magnetic Effects of Current & Magnetism', 'PHY-17': 'Electromagnetic Induction', 'PHY-18': 'Alternating Current & Transformers', 'PHY-19': 'Electromagnetic Waves',
  'PHY-20': 'Modern Physics: Dual Nature', 'PHY-21': 'Atomic Physics', 'PHY-22': 'Nuclear Physics & Radioactivity', 'PHY-23': 'Semiconductor Electronics',
  'STAT-01': 'Statistics 1', 'STAT-02': 'Statistics 2', 'STAT-03': 'Statistics 3', 'STAT-04': 'Statistics 4', 'MATH-01': 'Degree Maths 1', 'MATH-02': 'Degree Maths 2', 'MATH-03': 'Degree Maths 3',
  'SCI-REV': 'Science, Maths & Statistics full revision',
}
// Not made yet, per the master plan's red marks.
const TO_BUILD = new Set(['GA-01', 'GA-02', 'GA-03', 'GA-04', 'GA-05', 'GA-06', 'COM-01', 'R13', 'Q13', 'EN04', 'EN05', 'EN06', 'EN07', 'EN08', 'EN09', 'EN10', 'EN11', 'EN12', 'E07', 'C06', 'C07', 'W1-S14', 'GK', 'POL-DRILL', 'PI-01', 'PI-02',
  'GEO-15', 'ENV-01', 'ENV-02', 'ECON-13', 'CA-09', 'CA-10', 'CA-11', 'PUD-01', 'MED-DRILL', 'STAT-02', 'STAT-03', 'STAT-04', 'MATH-01', 'MATH-02', 'MATH-03', 'SCI-REV'])

const t = (kind, code, title, status, counts = 'task') => ({ kind, code, title: title ?? N[code], status: status ?? (TO_BUILD.has(code) ? 'to_build' : 'draft'), counts })
const tests = (...codes) => codes.map((c) => { if (!N[c]) throw new Error('no title: ' + c); return t('test', c, `${N[c]} — timed test`) })
const classes = (...codes) => codes.map((c) => { if (!N[c]) throw new Error('no title: ' + c); return t('class', c) })
const sci = (...codes) => codes.map((c) => { if (!N[c]) throw new Error('no title: ' + c); return t('science', c) })
const made = (kind, title, counts = 'task') => t(kind, '', title, 'to_build', counts)

// ── Paper I: 30 days of timed tests ─────────────────────────────────────────
const P1 = [
  ['Series and reading', 'study', tests('R01', 'R02', 'EN01')],
  ['Numbers and hardware', 'study', tests('Q01', 'Q02', 'C01')],
  ['Coding and ethics basics', 'study', tests('R03', 'E01', 'GA-01')],
  ['Percentage and voice', 'study', tests('Q03', 'EN02')],
  ['Operators and software', 'study', tests('R04', 'C02', 'GA-02')],
  ['Ratio, averages and tenses', 'study', tests('Q04', 'Q05', 'EN03', 'E02')],
  ['Week 1 test', 'test', [...tests('W1-S14'), made('test', 'Week-1 mixed timed test (50 questions, 45 minutes)')]],
  ['Analogy and prepositions', 'study', tests('R05', 'EN04')],
  ['Equations and duty', 'study', tests('Q06', 'E03', 'GA-03')],
  ['Blood relations and AI', 'study', tests('R06', 'C03')],
  ['Profit and vocabulary', 'study', tests('Q07', 'EN05')],
  ['Directions and character', 'study', tests('R07', 'E04', 'GA-04')],
  ['Interest, ML and cloze', 'study', tests('Q08', 'C04', 'EN06')],
  ['Week 2 test', 'test', [made('test', 'Week-2 mixed sectional test (60 questions, 55 minutes)')]],
  ['Syllogism and idioms', 'study', tests('R08', 'EN07')],
  ['Time and work, moral growth', 'study', tests('Q09', 'E05', 'GA-05')],
  ['Venn, assertion and data', 'study', tests('R09', 'R10', 'C05')],
  ['Speed and para-jumbles', 'study', tests('Q10', 'EN08', 'GA-06')],
  ['Puzzles and public ethics', 'study', tests('R11', 'R12', 'E06')],
  ['Mensuration, DI, Office and errors', 'study', tests('Q11', 'Q12', 'C06', 'EN09')],
  ['Week 3 test', 'test', [made('test', 'Week-3 mixed sectional test (80 questions, 75 minutes)')]],
  ['Clocks, dice and thinkers', 'study', tests('R13', 'E07')],
  ['Geometry gaps and networking', 'study', tests('Q13', 'C07')],
  ['Speed drill and grammar', 'study', [made('drill', 'Quant + Reasoning mixed speed drill (50 questions, 40 minutes)'), ...tests('EN10', 'EN11')]],
  ['Static GK and English mastery', 'study', tests('GK', 'EN12')],
  ['Mock 1', 'mock', [made('mock', 'Full-length Paper I Mock 1 (100 questions, 2 hours)', 'mock')]],
  ['Weak-area repair', 'repair', [made('drill', 'Re-drill of the three weakest chapters from Mock 1')]],
  ['Mock 2', 'mock', [made('mock', 'Full-length Paper I Mock 2 (100 questions, 2 hours)', 'mock')]],
  ['Formula and grammar sprint', 'repair', [made('drill', 'Formula, grammar and shortcut recall sprint')]],
  ['Mock 3', 'mock', [made('mock', 'Full-length Paper I Mock 3 (100 questions, 2 hours)', 'mock')]],
]

// ── Paper II: 34 days of class segments ─────────────────────────────────────
// Order set by the owner on 18 Dec 2026: Polity, Ancient, Medieval, Modern history,
// Economy, Geography first; then World history, Current affairs and the rest.
// 20 Dec 2026 (owner: "is any topic missing add it too"): every finished video on disk
// is now in the plan — Ancient 13 (was 6), Medieval 9 (was 7), World history 13 (was 11),
// Biology 26 (was 10), Chemistry 23 (was 10), Physics 23 (was 11) — plus Commerce.
// All science videos are made, so science runs as three classes a day from Day 4 to
// Day 27 instead of being packed into the last days. Days 1–3 (the trial) are unchanged.
// Ancient now takes two days, so every later block moves one day; the six core subjects
// end on Day 21. Days 32–34 are mocks. 34 days, ending 23 Jan (owner, 19 Dec 2026).
const SCI_LIST = ['BIO-01', 'BIO-02', 'BIO-03', 'BIO-04', 'BIO-05', 'BIO-06', 'BIO-07', 'BIO-08', 'BIO-09', 'BIO-10', 'BIO-11', 'BIO-12', 'BIO-13', 'BIO-14', 'BIO-15', 'BIO-16', 'BIO-17', 'BIO-18', 'BIO-19', 'BIO-20', 'BIO-21', 'BIO-22', 'BIO-23', 'BIO-24', 'BIO-25', 'BIO-26',
  'CHM-01', 'CHM-02', 'CHM-03', 'CHM-04', 'CHM-05', 'CHM-06', 'CHM-07', 'CHM-08', 'CHM-09', 'CHM-10', 'CHM-11', 'CHM-12', 'CHM-13', 'CHM-14', 'CHM-15', 'CHM-16', 'CHM-17', 'CHM-18', 'CHM-19', 'CHM-20', 'CHM-21', 'CHM-22', 'CHM-23',
  'PHY-01', 'PHY-02', 'PHY-03', 'PHY-04', 'PHY-05', 'PHY-06', 'PHY-07', 'PHY-08', 'PHY-09', 'PHY-10', 'PHY-11', 'PHY-12', 'PHY-13', 'PHY-14', 'PHY-15', 'PHY-16', 'PHY-17', 'PHY-18', 'PHY-19', 'PHY-20', 'PHY-21', 'PHY-22', 'PHY-23']
const SCIENCE = []
for (let i = 0; i < SCI_LIST.length; i += 3) SCIENCE.push(SCI_LIST.slice(i, i + 3))   // 24 groups of three: Days 4–27
SCIENCE.push(['STAT-01', 'STAT-02'], ['STAT-03', 'STAT-04'], ['MATH-01', 'MATH-02', 'MATH-03'])   // Days 28–30
// How many science groups each day carries (day number: groups).
const SCI_ON = Object.fromEntries(Array.from({ length: 27 }, (_, i) => [i + 4, 1]))
const P2_CLASSES = [
  ['Polity: making, Preamble, territory, citizenship', 'study', classes('POL-01', 'POL-02', 'POL-03', 'POL-04')],
  ['Polity: rights, directives, duties, President', 'study', classes('POL-05', 'POL-06', 'POL-07', 'POL-08')],
  ['Polity: Vice President, Prime Minister, ministers, Parliament', 'study', classes('POL-09', 'POL-10', 'POL-11', 'POL-12A')],
  ['Polity: Parliament and the States', 'study', classes('POL-12B', 'POL-13', 'POL-14', 'POL-15')],
  ['Polity: local bodies, courts, bodies', 'study', classes('POL-16', 'POL-17', 'POL-18', 'POL-19')],
  ['Polity: Union Territories, Centre–State, finance, services', 'study', classes('POL-20', 'POL-21', 'POL-22', 'POL-23')],
  ['Polity: elections, emergency, amendments', 'study', [...classes('POL-24', 'POL-25', 'POL-26'), t('drill', 'POL-DRILL'), made('test', 'Polity block test (100 questions)')]],
  ['Ancient history: Stone Age to the Mauryas', 'study', classes('ANC-01', 'ANC-02', 'ANC-03', 'ANC-04', 'ANC-05', 'ANC-06', 'ANC-07')],
  ['Ancient history: after the Mauryas to early medieval', 'study', classes('ANC-08', 'ANC-09', 'ANC-10', 'ANC-11', 'ANC-12', 'ANC-13')],
  ['Medieval history', 'study', [...classes('MV-01', 'MV-02', 'MV-03', 'MV-04', 'MV-05', 'MV-06', 'MV-07', 'MV-08', 'MV-09'), t('drill', 'MED-DRILL')]],
  ['Modern history: Europeans to the drain of wealth', 'study', classes('V01', 'V02', 'V03', 'V04')],
  ['Modern history: uprisings, 1857, Acts, reformers', 'study', classes('V05', 'M09', 'V06', 'V07')],
  ['Modern history: early Congress to Gandhi', 'study', classes('V08', 'V09', 'V10', 'V11')],
  ['Modern history: 1930 to 1947', 'study', [...classes('V12', 'V13'), made('test', 'Modern history block test (80 questions)')]],
  ['Economics: micro, income, money, banking', 'study', classes('ECON-01', 'ECON-02', 'ECON-03', 'ECON-04')],
  ['Economics: budget, tax, planning, agriculture', 'study', classes('ECON-05', 'ECON-06', 'ECON-07', 'ECON-08')],
  ['Economics: external, accounting, systems, industry', 'study', [...classes('ECON-09', 'ECON-10', 'ECON-11', 'ECON-12'), made('test', 'Economics block test (75 questions)')]],
  ['Geography: universe, earth, India, mountains', 'study', classes('GEO-01', 'GEO-02', 'GEO-03', 'GEO-04')],
  ['Geography: plateaus, soils, monsoons, rivers', 'study', classes('GEO-05', 'GEO-06', 'GEO-07', 'GEO-08')],
  ['Geography: world, parks, cities, physical', 'study', classes('GEO-09', 'GEO-10', 'GEO-11', 'GEO-12')],
  ['Geography: landforms, minerals', 'study', [...classes('GEO-13', 'GEO-14'), made('test', 'Geography block test (60 questions)')]],
  ['World history: ancient to revolutions', 'study', classes('WLD-01', 'WLD-02', 'WLD-03', 'WLD-04')],
  ['World history: unifications to Russia', 'study', classes('WLD-05', 'WLD-06', 'WLD-07', 'WLD-08')],
  ['World history: Depression to today', 'study', [...classes('WLD-09', 'WLD-10', 'WLD-11', 'WLD-12', 'WLD-13'), made('test', 'World history block test (50 questions)')]],
  ['Current affairs 1', 'study', classes('CA-01', 'CA-02', 'CA-03', 'CA-04')],
  ['Current affairs 2', 'study', classes('CA-05', 'CA-06', 'CA-07', 'CA-08')],
  ['Schemes, late top-up, Puducherry', 'study', classes('CA-09', 'CA-10', 'CA-11', 'PUD-01')],
  ['India after 1947 and geography theories', 'study', classes('PI-01', 'PI-02', 'GEO-15')],
  ['Environment, macro models and commerce', 'study', classes('ENV-01', 'ENV-02', 'ECON-13', 'COM-01')],
  ['Degree maths', 'study', []],
  ['Revision: science and one-liners', 'repair', [...sci('SCI-REV'), made('drill', 'Rapid one-liner sweep: Polity, Modern history, rivers and dams, environment')]],
  ['Mock 1', 'mock', [made('mock', 'Full-length Paper II Mock 1 (100 questions, 2 hours)', 'mock')]],
  ['Mock 2', 'mock', [made('mock', 'Full-length Paper II Mock 2 (100 questions, 2 hours)', 'mock')]],
  ['Mock 3', 'mock', [made('mock', 'Full-length Paper II Mock 3 (100 questions, 2 hours)', 'mock')]],
]
let sciAt = 0
const P2 = P2_CLASSES.map(([title, kind, tasks], i) => {
  const take = SCIENCE.slice(sciAt, sciAt + (SCI_ON[i + 1] ?? 0)); sciAt += take.length
  return [title, kind, [...tasks, ...sci(...take.flat())]]
})
if (sciAt !== SCIENCE.length) throw new Error(`science slots placed: ${sciAt} of ${SCIENCE.length}`)
// Nothing may be lost or doubled when the order changes.
{ const seen = P2.flatMap(([, , tasks]) => tasks.map((x) => x.code).filter(Boolean)), want = Object.keys(N).filter((c) => /^(POL|V\d|M09|PI|GEO|ENV|ECON|WLD|CA-|PUD|ANC|MV|MED|BIO|CHM|PHY|STAT|MATH|SCI|COM)/.test(c))
  const missing = want.filter((c) => !seen.includes(c)), twice = seen.filter((c, i) => seen.indexOf(c) !== i)
  if (missing.length || twice.length) throw new Error(`Paper II plan — missing: ${missing.join(', ') || 'none'}; twice: ${twice.join(', ') || 'none'}`) }

if (P1.length !== 30 || P2.length !== 34) throw new Error(`day count: ${P1.length}, ${P2.length}`)
const q = (s) => `'${String(s).replace(/'/g, "''")}'`
let sql = `-- 041_tournament_seed.sql
-- GENERATED by scripts/build-tournament-seed.mjs from docs/MASTER-30D-PAPER1-40D-PAPER2-PLAN.md.
-- Re-runnable: replaces the schedule (days and tasks) of both courses. Do not run once
-- students have results, because their results hang off the task rows.
-- Dates, trial length and the closing time are NOT set here: the owner sets them.

INSERT INTO public.tournament_courses (key, title, kind, days) VALUES
  ('p1', 'Paper I Tournament', 'tests', 30),
  ('p2', 'Paper II Tournament', 'segments', 34)
ON CONFLICT (key) DO UPDATE SET title = EXCLUDED.title, kind = EXCLUDED.kind, days = EXCLUDED.days, updated_at = now();

DELETE FROM public.tournament_days WHERE course_key IN ('p1','p2');
`
const days = [], tasks = []
for (const [key, plan] of [['p1', P1], ['p2', P2]]) plan.forEach(([title, kind, list], i) => {
  days.push(`  (${q(key)}, ${i + 1}, ${q(title)}, ${q(kind)})`)
  list.forEach((x, j) => tasks.push(`  (${q(key)}, ${i + 1}, ${j + 1}, ${q(x.kind)}, ${q(x.code)}, ${q(x.title)}, ${q(x.status)}, ${q(x.counts)})`))
})
sql += `INSERT INTO public.tournament_days (course_key, day_no, title, kind) VALUES\n${days.join(',\n')};\n\n`
sql += `INSERT INTO public.tournament_tasks (course_key, day_no, position, kind, code, title, status, counts_as) VALUES\n${tasks.join(',\n')};\n`
fs.writeFileSync('supabase/migrations/041_tournament_seed.sql', sql)
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify({ days: [['p1', P1], ['p2', P2]].flatMap(([k, p]) => p.map(([title, kind], i) => ({ course_key: k, day_no: i + 1, title, kind }))), tasks: [['p1', P1], ['p2', P2]].flatMap(([k, p]) => p.flatMap(([, , list], i) => list.map((x, j) => ({ course_key: k, day_no: i + 1, position: j + 1, kind: x.kind, code: x.code, title: x.title, status: x.status, counts_as: x.counts })))) }))
console.log(`days ${days.length}, tasks ${tasks.length}, to_build ${tasks.filter((x) => x.includes("'to_build'")).length}`)
