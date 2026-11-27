// Word lists for the seed data. All companies and people here are made up.

export const SENIORITIES = ['executive', 'vp', 'director', 'manager', 'senior', 'mid', 'junior'] as const;
export type Seniority = (typeof SENIORITIES)[number];

export const SENIORITY_WEIGHTS: Record<Seniority, number> = {
  executive: 4,
  vp: 6,
  director: 10,
  manager: 18,
  senior: 24,
  mid: 26,
  junior: 12,
};

export interface CountryDef {
  code: string;
  name: string;
  /** How many of the 100 companies are based here. */
  companies: number;
  cities: readonly string[];
  tlds: readonly string[];
}

export const COUNTRIES: readonly CountryDef[] = [
  {
    code: 'AU',
    name: 'Australia',
    companies: 35,
    cities: ['Sydney', 'Melbourne', 'Brisbane', 'Perth', 'Adelaide', 'Canberra', 'Hobart', 'Gold Coast'],
    tlds: ['.com.au', '.com.au', '.io'],
  },
  {
    code: 'US',
    name: 'United States',
    companies: 15,
    cities: ['San Francisco', 'New York', 'Austin', 'Seattle', 'Boston', 'Chicago', 'Denver'],
    tlds: ['.com', '.io', '.co'],
  },
  {
    code: 'GB',
    name: 'United Kingdom',
    companies: 10,
    cities: ['London', 'Manchester', 'Edinburgh', 'Bristol', 'Cambridge'],
    tlds: ['.co.uk', '.io'],
  },
  {
    code: 'NZ',
    name: 'New Zealand',
    companies: 8,
    cities: ['Auckland', 'Wellington', 'Christchurch'],
    tlds: ['.co.nz', '.com'],
  },
  {
    code: 'CA',
    name: 'Canada',
    companies: 6,
    cities: ['Toronto', 'Vancouver', 'Montréal', 'Waterloo'],
    tlds: ['.ca', '.com'],
  },
  { code: 'SG', name: 'Singapore', companies: 6, cities: ['Singapore'], tlds: ['.sg', '.com.sg', '.io'] },
  {
    code: 'IN',
    name: 'India',
    companies: 6,
    cities: ['Bengaluru', 'Mumbai', 'Hyderabad', 'Pune'],
    tlds: ['.in', '.co.in', '.com'],
  },
  {
    code: 'DE',
    name: 'Germany',
    companies: 5,
    cities: ['Berlin', 'Munich', 'Hamburg', 'Frankfurt'],
    tlds: ['.de', '.io'],
  },
  { code: 'FR', name: 'France', companies: 5, cities: ['Paris', 'Lyon', 'Toulouse', 'Nantes'], tlds: ['.fr', '.io'] },
  {
    code: 'JP',
    name: 'Japan',
    companies: 4,
    cities: ['Tokyo', 'Osaka', 'Fukuoka', 'Kyoto'],
    tlds: ['.jp', '.co.jp', '.com'],
  },
];

export const DEPARTMENTS = [
  'Engineering',
  'Sales',
  'Marketing',
  'Product',
  'Finance',
  'People',
  'Operations',
  'Data',
  'Security',
  'Customer Success',
] as const;
export type Department = (typeof DEPARTMENTS)[number] | 'Executive';

export const DEPARTMENT_WEIGHTS: Record<(typeof DEPARTMENTS)[number], number> = {
  Engineering: 22,
  Sales: 15,
  Marketing: 9,
  Product: 9,
  Finance: 6,
  People: 6,
  Operations: 8,
  Data: 8,
  Security: 5,
  'Customer Success': 8,
};

export const TITLES: Record<(typeof DEPARTMENTS)[number], Record<Seniority, readonly string[]>> = {
  Engineering: {
    executive: ['Chief Technology Officer'],
    vp: ['VP of Engineering'],
    director: ['Director of Engineering', 'Head of Platform'],
    manager: ['Engineering Manager'],
    senior: ['Senior Software Engineer', 'Senior Backend Engineer', 'Senior Frontend Engineer', 'Staff Engineer'],
    mid: ['Software Engineer', 'Backend Engineer', 'Platform Engineer', 'Mobile Engineer'],
    junior: ['Junior Software Engineer', 'Graduate Software Engineer'],
  },
  Sales: {
    executive: ['Chief Revenue Officer'],
    vp: ['VP of Sales'],
    director: ['Director of Sales', 'Head of Enterprise Sales'],
    manager: ['Sales Manager', 'Regional Sales Manager'],
    senior: ['Senior Account Executive', 'Enterprise Account Executive'],
    mid: ['Account Executive', 'Account Manager'],
    junior: ['Sales Development Representative', 'Business Development Representative'],
  },
  Marketing: {
    executive: ['Chief Marketing Officer'],
    vp: ['VP of Marketing'],
    director: ['Director of Marketing', 'Head of Growth'],
    manager: ['Marketing Manager', 'Product Marketing Manager'],
    senior: ['Senior Content Marketer', 'Senior Growth Marketer'],
    mid: ['Marketing Specialist', 'Content Marketer', 'Brand Designer'],
    junior: ['Marketing Coordinator'],
  },
  Product: {
    executive: ['Chief Product Officer'],
    vp: ['VP of Product'],
    director: ['Director of Product', 'Head of Design'],
    manager: ['Group Product Manager', 'Design Manager'],
    senior: ['Senior Product Manager', 'Senior Product Designer'],
    mid: ['Product Manager', 'Product Designer'],
    junior: ['Associate Product Manager', 'Junior Product Designer'],
  },
  Finance: {
    executive: ['Chief Financial Officer'],
    vp: ['VP of Finance'],
    director: ['Finance Director'],
    manager: ['Finance Manager', 'Financial Controller'],
    senior: ['Senior Financial Analyst'],
    mid: ['Financial Analyst', 'Accountant'],
    junior: ['Accounts Assistant'],
  },
  People: {
    executive: ['Chief People Officer'],
    vp: ['VP of People'],
    director: ['Head of People'],
    manager: ['People & Culture Manager', 'Talent Acquisition Manager'],
    senior: ['Senior Recruiter', 'Senior HR Business Partner'],
    mid: ['HR Business Partner', 'Recruiter'],
    junior: ['People Coordinator'],
  },
  Operations: {
    executive: ['Chief Operating Officer'],
    vp: ['VP of Operations'],
    director: ['Director of Operations'],
    manager: ['Operations Manager', 'Program Manager'],
    senior: ['Senior Operations Analyst'],
    mid: ['Operations Analyst', 'Business Analyst'],
    junior: ['Operations Coordinator'],
  },
  Data: {
    executive: ['Chief Data Officer'],
    vp: ['VP of Data'],
    director: ['Director of Data Science', 'Head of Analytics'],
    manager: ['Data Engineering Manager', 'Analytics Manager'],
    senior: ['Senior Data Scientist', 'Senior Machine Learning Engineer', 'Senior Data Engineer'],
    mid: ['Data Scientist', 'Data Engineer', 'Data Analyst', 'Machine Learning Engineer'],
    junior: ['Junior Data Analyst'],
  },
  Security: {
    executive: ['Chief Information Security Officer'],
    vp: ['VP of Security'],
    director: ['Director of Security'],
    manager: ['Security Operations Manager'],
    senior: ['Senior Security Engineer', 'Senior Penetration Tester'],
    mid: ['Security Engineer', 'Security Analyst'],
    junior: ['Junior Security Analyst'],
  },
  'Customer Success': {
    executive: ['Chief Customer Officer'],
    vp: ['VP of Customer Success'],
    director: ['Director of Customer Success'],
    manager: ['Customer Support Manager', 'Customer Success Team Lead'],
    senior: ['Senior Customer Success Manager', 'Senior Solutions Consultant'],
    mid: ['Customer Success Manager', 'Implementation Specialist'],
    junior: ['Customer Support Specialist'],
  },
};

export const CEO_TITLES = ['Chief Executive Officer', 'Co-founder & CEO', 'Managing Director', 'Founder & CEO'];

interface Product {
  text: string;
  tags: readonly string[];
}
interface Audience {
  text: string;
  tag: string;
}

export interface IndustryDef {
  name: string;
  companies: number;
  foundedFrom: number;
  suffixes: readonly string[];
  baseTags: readonly string[];
  products: readonly Product[];
  audiences: readonly Audience[];
  /** How much more or less common each department is in this industry. */
  departmentBias?: Partial<Record<(typeof DEPARTMENTS)[number], number>>;
  extraTlds?: readonly string[];
}

export const INDUSTRIES: readonly IndustryDef[] = [
  {
    name: 'Artificial Intelligence',
    companies: 14,
    foundedFrom: 2010,
    suffixes: ['AI', 'Labs', 'Intelligence', 'Cognition', 'Neural'],
    baseTags: ['ai', 'machine learning'],
    products: [
      { text: 'computer vision models that automate quality inspection', tags: ['computer vision'] },
      { text: 'large language model tooling for document-heavy workflows', tags: ['llm', 'nlp'] },
      { text: 'an MLOps platform for deploying and monitoring models', tags: ['mlops'] },
      { text: 'conversational agents that resolve support tickets', tags: ['nlp', 'generative ai'] },
      { text: 'demand forecasting models', tags: ['predictive analytics'] },
      { text: 'a retrieval and search layer over internal knowledge', tags: ['llm', 'search'] },
    ],
    audiences: [
      { text: 'retailers', tag: 'retail' },
      { text: 'mining operators', tag: 'mining' },
      { text: 'banks and insurers', tag: 'financial services' },
      { text: 'hospitals', tag: 'healthcare' },
      { text: 'manufacturers', tag: 'manufacturing' },
      { text: 'agribusinesses', tag: 'agriculture' },
      { text: 'government agencies', tag: 'government' },
    ],
    departmentBias: { Data: 3, Engineering: 1.3 },
    extraTlds: ['.ai'],
  },
  {
    name: 'Software',
    companies: 12,
    foundedFrom: 1995,
    suffixes: ['Software', 'Systems', 'Cloud', 'Stack', 'Works'],
    baseTags: ['saas', 'b2b'],
    products: [
      { text: 'workflow automation software', tags: ['automation'] },
      { text: 'a developer platform for internal tools', tags: ['developer tools'] },
      { text: 'project and resource planning software', tags: ['productivity'] },
      { text: 'field service management software', tags: ['field service'] },
      { text: 'an API integration platform', tags: ['integrations', 'developer tools'] },
    ],
    audiences: [
      { text: 'mid-market companies', tag: 'mid-market' },
      { text: 'construction firms', tag: 'construction' },
      { text: 'professional services teams', tag: 'professional services' },
      { text: 'engineering teams', tag: 'engineering' },
      { text: 'local councils', tag: 'government' },
    ],
  },
  {
    name: 'Fintech',
    companies: 10,
    foundedFrom: 2005,
    suffixes: ['Pay', 'Ledger', 'Capital', 'Finance', 'Lending'],
    baseTags: ['fintech', 'payments'],
    products: [
      { text: 'a payments API with real-time settlement', tags: ['api', 'real-time payments'] },
      { text: 'accounts payable automation', tags: ['accounts payable', 'automation'] },
      { text: 'small business lending', tags: ['lending'] },
      { text: 'expense management cards', tags: ['spend management'] },
      { text: 'a compliance and KYC platform', tags: ['regtech', 'kyc'] },
    ],
    audiences: [
      { text: 'small businesses', tag: 'smb' },
      { text: 'marketplaces', tag: 'marketplaces' },
      { text: 'finance teams', tag: 'finance' },
      { text: 'credit unions', tag: 'banking' },
    ],
    departmentBias: { Finance: 2, Security: 1.5 },
  },
  {
    name: 'Cybersecurity',
    companies: 9,
    foundedFrom: 2000,
    suffixes: ['Security', 'Shield', 'Defence', 'Guard', 'Cyber'],
    baseTags: ['cybersecurity', 'security'],
    products: [
      { text: 'managed detection and response', tags: ['mdr', 'threat detection'] },
      { text: 'identity and access management', tags: ['identity', 'iam'] },
      { text: 'cloud security posture management', tags: ['cloud security'] },
      { text: 'phishing simulation and security awareness training', tags: ['security awareness'] },
      { text: 'penetration testing services', tags: ['penetration testing'] },
    ],
    audiences: [
      { text: 'regulated enterprises', tag: 'enterprise' },
      { text: 'healthcare providers', tag: 'healthcare' },
      { text: 'critical infrastructure operators', tag: 'critical infrastructure' },
      { text: 'SaaS companies', tag: 'saas' },
    ],
    departmentBias: { Security: 6 },
  },
  {
    name: 'Healthtech',
    companies: 9,
    foundedFrom: 2005,
    suffixes: ['Health', 'Care', 'Clinic', 'Medical', 'Vitals'],
    baseTags: ['healthtech', 'healthcare'],
    products: [
      { text: 'telehealth software', tags: ['telehealth'] },
      { text: 'practice management software', tags: ['practice management'] },
      { text: 'remote patient monitoring', tags: ['remote monitoring', 'wearables'] },
      { text: 'clinical scheduling and rostering', tags: ['scheduling'] },
      { text: 'electronic health records', tags: ['ehr'] },
    ],
    audiences: [
      { text: 'general practices', tag: 'primary care' },
      { text: 'aged care providers', tag: 'aged care' },
      { text: 'allied health clinics', tag: 'allied health' },
      { text: 'hospitals', tag: 'hospitals' },
    ],
  },
  {
    name: 'E-commerce',
    companies: 8,
    foundedFrom: 2000,
    suffixes: ['Commerce', 'Market', 'Shop', 'Cart', 'Goods'],
    baseTags: ['e-commerce', 'retail'],
    products: [
      { text: 'a headless storefront platform', tags: ['headless commerce'] },
      { text: 'subscription billing for online brands', tags: ['subscriptions'] },
      { text: 'returns management', tags: ['returns'] },
      { text: 'a curated online marketplace', tags: ['marketplace'] },
    ],
    audiences: [
      { text: 'direct-to-consumer brands', tag: 'd2c' },
      { text: 'independent fashion labels', tag: 'fashion' },
      { text: 'specialty food producers', tag: 'food and beverage' },
      { text: 'homewares retailers', tag: 'homewares' },
    ],
  },
  {
    name: 'Logistics',
    companies: 7,
    foundedFrom: 1995,
    suffixes: ['Logistics', 'Freight', 'Fleet', 'Transit', 'Supply'],
    baseTags: ['logistics', 'supply chain'],
    products: [
      { text: 'route optimisation software', tags: ['route optimisation'] },
      { text: 'a freight booking and visibility platform', tags: ['freight', 'visibility'] },
      { text: 'warehouse management software', tags: ['warehousing'] },
      { text: 'last-mile delivery orchestration', tags: ['last mile'] },
    ],
    audiences: [
      { text: 'carriers', tag: 'transport' },
      { text: 'wholesale distributors', tag: 'wholesale' },
      { text: 'online retailers', tag: 'e-commerce' },
      { text: 'cold-chain operators', tag: 'cold chain' },
    ],
    departmentBias: { Operations: 3 },
  },
  {
    name: 'Edtech',
    companies: 7,
    foundedFrom: 2005,
    suffixes: ['Learning', 'Academy', 'Edu', 'Classroom', 'Tutor'],
    baseTags: ['edtech', 'education'],
    products: [
      { text: 'a learning management system', tags: ['lms'] },
      { text: 'adaptive maths practice', tags: ['adaptive learning', 'k-12'] },
      { text: 'online tutoring', tags: ['tutoring'] },
      { text: 'workforce upskilling programs', tags: ['corporate training'] },
    ],
    audiences: [
      { text: 'primary schools', tag: 'schools' },
      { text: 'universities', tag: 'higher education' },
      { text: 'vocational training providers', tag: 'vocational' },
      { text: 'enterprise L&D teams', tag: 'enterprise' },
    ],
  },
  {
    name: 'Climate Tech',
    companies: 7,
    foundedFrom: 2010,
    suffixes: ['Energy', 'Carbon', 'Climate', 'Grid', 'Solar'],
    baseTags: ['climate tech', 'sustainability'],
    products: [
      { text: 'carbon accounting software', tags: ['carbon accounting', 'esg'] },
      { text: 'battery storage optimisation', tags: ['energy storage'] },
      { text: 'rooftop solar monitoring', tags: ['solar'] },
      { text: 'EV fleet charging management', tags: ['electric vehicles'] },
    ],
    audiences: [
      { text: 'commercial property owners', tag: 'commercial property' },
      { text: 'energy retailers', tag: 'energy' },
      { text: 'fleet operators', tag: 'fleet' },
      { text: 'manufacturers', tag: 'manufacturing' },
    ],
  },
  {
    name: 'Marketing Tech',
    companies: 6,
    foundedFrom: 2005,
    suffixes: ['Media', 'Signals', 'Reach', 'Insights', 'Growth'],
    baseTags: ['martech', 'marketing'],
    products: [
      { text: 'a customer data platform', tags: ['cdp', 'analytics'] },
      { text: 'email and SMS campaign automation', tags: ['marketing automation'] },
      { text: 'social listening and brand monitoring', tags: ['social media'] },
      { text: 'attribution analytics', tags: ['attribution', 'analytics'] },
    ],
    audiences: [
      { text: 'consumer brands', tag: 'consumer' },
      { text: 'agencies', tag: 'agencies' },
      { text: 'B2B growth teams', tag: 'b2b' },
    ],
    departmentBias: { Marketing: 2.5 },
  },
  {
    name: 'Biotech',
    companies: 6,
    foundedFrom: 1998,
    suffixes: ['Bio', 'Therapeutics', 'Genomics', 'Biosciences'],
    baseTags: ['biotech', 'life sciences'],
    products: [
      { text: 'rapid diagnostic assays', tags: ['diagnostics'] },
      { text: 'genomic sequencing analysis', tags: ['genomics'] },
      { text: 'antibody discovery services', tags: ['drug discovery'] },
      { text: 'lab automation software', tags: ['lab automation'] },
    ],
    audiences: [
      { text: 'pathology labs', tag: 'pathology' },
      { text: 'pharmaceutical companies', tag: 'pharma' },
      { text: 'research institutes', tag: 'research' },
    ],
    departmentBias: { Data: 1.5, Sales: 0.6 },
  },
  {
    name: 'Real Estate Tech',
    companies: 5,
    foundedFrom: 2005,
    suffixes: ['Property', 'Estates', 'Spaces', 'Realty', 'Homes'],
    baseTags: ['proptech', 'real estate'],
    products: [
      { text: 'property management software', tags: ['property management'] },
      { text: 'a rental listings and tenant screening platform', tags: ['rentals'] },
      { text: 'building access and visitor management', tags: ['smart buildings'] },
      { text: 'property valuation data', tags: ['valuations', 'data'] },
    ],
    audiences: [
      { text: 'real estate agencies', tag: 'agencies' },
      { text: 'build-to-rent operators', tag: 'build to rent' },
      { text: 'strata managers', tag: 'strata' },
      { text: 'commercial landlords', tag: 'commercial property' },
    ],
  },
];

// First words for company names, each used once, like Ironbark in Ironbark AI.
// prettier-ignore
export const NAME_ROOTS = [
  'Ironbark', 'Bluegum', 'Saltbush', 'Wattlebird', 'Tidewell', 'Larkspur', 'Northpine', 'Emberline', 'Copperleaf',
  'Stillwater', 'Brightcove', 'Kestrelfield', 'Quillon', 'Marrow', 'Hollowell', 'Fernhollow', 'Silverreed',
  'Driftwood', 'Basalt', 'Granitebay', 'Lumenfold', 'Corvane', 'Paperbark', 'Riverbend', 'Southerly', 'Tallowood',
  'Harbourline', 'Coralmint', 'Velloway', 'Arcturine', 'Moonrock', 'Sundial', 'Ochre', 'Banksia', 'Galahwing',
  'Mistral', 'Pinecrest', 'Westwind', 'Oakhaven', 'Thornbury', 'Cobaltine', 'Juniper Row', 'Waratah', 'Kurrajong',
  'Glasswing', 'Starling', 'Cinderpeak', 'Brambleway', 'Ashgrove', 'Highmoor', 'Saltmarsh', 'Lyrebird', 'Quartzline',
  'Redgum', 'Seabright', 'Windmere', 'Umberly', 'Kelpwater', 'Foxglove', 'Lanternfish', 'Mallee', 'Rosella',
  'Greywater', 'Trellisan', 'Heronfield', 'Wildfennel', 'Palisade', 'Coastal Ridge', 'Ambervale', 'Orchardly',
  'Bellbird', 'Duneview', 'Tamarind', 'Cloudberry', 'Fieldnote', 'Brindle', 'Summitry', 'Sablewood', 'Inkwell',
  'Cassowary', 'Lowtide', 'Pebblestone', 'Halfmoon', 'Mangrove', 'Yarrowby', 'Cedarline', 'Nimbusly', 'Gullwing',
  'Kowhai', 'Totara', 'Matariki', 'Kauri Point', 'Maplecroft', 'Birchway', 'Lindenhall', 'Sakuraba', 'Hinoki',
  'Kintsu', 'Edelweiss', 'Rhinegold', 'Lavandou', 'Mistralis', 'Merlion Bay', 'Lotusgate', 'Monsoonly', 'Saffronline',
  'Tealbrook', 'Wrenhaven', 'Gildwood', 'Opaline',
];

// prettier-ignore
export const FIRST_NAMES = [
  'Olivia', 'Liam', 'Charlotte', 'Noah', 'Amelia', 'Jack', 'Isla', 'William', 'Mia', 'Oliver', 'Grace', 'Lachlan',
  'Chloé', 'José', 'Zoë', 'Søren', 'Mateo', 'Aarav', 'Priya', 'Ananya', 'Rohan', 'Wei', 'Mei', 'Hiroshi', 'Yuki',
  'Sakura', 'Haruto', 'Minh', 'Linh', 'Thảo', 'Emma', 'Lucas', 'Léa', 'Hugo', 'Élodie', 'Amélie', 'Lukas', 'Jürgen',
  'Anja', 'Björn', 'Ingrid', 'Freya', 'Siobhán', 'Seán', 'Niamh', 'Aoife', 'Tāne', 'Aroha', 'Mere', 'Kai', 'Ethan',
  'Ava', 'Sophia', 'Isabella', 'James', 'Benjamin', 'Daniel', 'Fatima', 'Omar', 'Layla', 'Yusuf', 'Aisha', 'Kwame',
  'Ama', 'Chidi', 'Ngozi', 'Raúl', 'Lucía', 'Sofía', 'Martín', 'Camila', 'Diego', 'Nikolai', 'Katarzyna', 'Zofia',
  'Mateusz', 'Ji-woo', 'Min-jun', 'Seo-yeon', 'Arjun', 'Kavya', 'Sanjay', 'Deepika', 'Hannah', 'Marcus', 'Ruby',
  'Harper', 'Elijah', 'Maya', 'Tom', 'Georgia', 'Sam', 'Bridget', 'Declan', 'Imogen', 'Hamish',
];

// prettier-ignore
export const LAST_NAMES = [
  'Smith', 'Nguyễn', 'Trần', 'Lê', "O'Brien", "O'Connor", "D'Souza", 'Ōtani', 'Satō', 'Tanaka', 'Watanabe',
  'Søndergaard', 'Müller', 'Schröder', 'Weiß', 'Fischer', 'Dubois', 'Lefèvre', 'Moreau', 'García', 'Martínez',
  'Rodríguez', 'Peña', 'Núñez', 'Patel', 'Sharma', 'Iyer', 'Reddy', 'Singh', 'Kumar', 'Chen', 'Wang', 'Li', 'Zhang',
  'Liu', 'Kim', 'Park', 'Choi', 'Lee', 'Wilson', 'Taylor', 'Brown', 'Jones', 'Williams', 'Anderson', 'Thompson',
  'White', 'Harris', 'Martin', 'Walker', 'Robinson', 'Clarke', 'Mitchell', 'Campbell', 'Kelly', 'Murphy', 'Ryan',
  'Byrne', 'MacLeod', 'McKenzie', 'Ngata', 'Te Rangi', 'Parata', 'Kowalski', 'Nowak', 'Wiśniewski', 'Novák', 'Dvořák',
  'Petrović', 'Jovanović', 'Okafor', 'Mensah', 'Adeyemi', 'Haddad', 'Khalil', 'Al-Sayed', 'Cohen', 'Levi', 'Rossi',
  'Bianchi', 'Esposito', 'Lindqvist', 'Johansson', 'Nilsson', 'Hansen', 'Jensen', 'Andersen', 'Bergström',
  'van der Berg', 'de Vries', 'Jansen', 'Silva', 'Santos', 'Oliveira', 'Costa', 'Fernandes',
];
