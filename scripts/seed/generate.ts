import {
  CEO_TITLES,
  COUNTRIES,
  DEPARTMENT_WEIGHTS,
  DEPARTMENTS,
  FIRST_NAMES,
  INDUSTRIES,
  LAST_NAMES,
  NAME_ROOTS,
  SENIORITIES,
  SENIORITY_WEIGHTS,
  TITLES,
  type CountryDef,
  type Department,
  type IndustryDef,
  type Seniority,
} from './data.js';

export const COMPANY_COUNT = 100;
export const CONTACT_COUNT = 500;
export const MAX_CONTACTS_PER_COMPANY = 15;
const MIN_AU_AI_COMPANIES = 5;
const NULL_FOUNDED_YEARS = 4;
const MISSING_BOTH = 3;
const MISSING_EMAIL_ONLY = 37; // 40 contacts in total have no email
const MISSING_LINKEDIN_ONLY = 47; // 50 contacts in total have no LinkedIn

export interface SeedCountry {
  code: string;
  name: string;
}

export interface SeedCompany {
  id: string;
  name: string;
  domain: string;
  website: string;
  industry: string;
  employees: number;
  countryCode: string;
  city: string;
  foundedYear: number | null;
  description: string;
  tags: string[];
}

export interface SeedContact {
  id: string;
  companyId: string;
  firstName: string;
  lastName: string;
  title: string;
  department: Department;
  seniority: Seniority;
  city: string;
  countryCode: string;
  email: string | null;
  linkedinUrl: string | null;
}

export interface SeedData {
  countries: SeedCountry[];
  companies: SeedCompany[];
  contacts: SeedContact[];
}

type Rng = () => number;

// Seeded random number generator (mulberry32) that always gives the same numbers for the same seed.
function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Index ${index} out of range`);
  return item;
}

const intBetween = (rng: Rng, min: number, max: number) => min + Math.floor(rng() * (max - min + 1));

const pick = <T>(rng: Rng, items: readonly T[]): T => at(items, Math.floor(rng() * items.length));

function pickWeighted<K extends string>(rng: Rng, weights: Record<K, number>): K {
  const entries = Object.entries(weights) as [K, number][];
  let roll = rng() * entries.reduce((sum, [, w]) => sum + w, 0);
  for (const [key, weight] of entries) {
    roll -= weight;
    if (roll < 0) return key;
  }
  return at(entries, entries.length - 1)[0];
}

function shuffle<T>(rng: Rng, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const swap = at(out, i);
    out[i] = at(out, j);
    out[j] = swap;
  }
  return out;
}

const expand = <T extends { companies: number }>(defs: readonly T[]) =>
  defs.flatMap((d) => Array<T>(d.companies).fill(d));

/** Turns a name into a plain lowercase form that is safe for emails and URLs. */
export function asciiSlug(value: string): string {
  return value
    .replace(/[øØ]/g, 'o')
    .replace(/[æÆ]/g, 'ae')
    .replace(/ß/g, 'ss')
    .replace(/[đĐ]/g, 'd')
    .replace(/[łŁ]/g, 'l')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** Picks an industry and country for each company and makes sure 5 are Australian AI companies. */
function assignSlots(rng: Rng): { industry: IndustryDef; country: CountryDef }[] {
  const industries = shuffle(rng, expand(INDUSTRIES));
  const countries = shuffle(rng, expand(COUNTRIES));
  if (industries.length !== COMPANY_COUNT || countries.length !== COMPANY_COUNT) {
    throw new Error('Industry and country company counts must each sum to 100');
  }
  const slots = industries.map((industry, i) => ({ industry, country: at(countries, i) }));
  const isAi = (slot: (typeof slots)[number]) => slot.industry.name === 'Artificial Intelligence';
  const isAu = (slot: (typeof slots)[number]) => slot.country.code === 'AU';
  let auAi = slots.filter((slot) => isAi(slot) && isAu(slot)).length;
  for (const slot of slots) {
    if (auAi >= MIN_AU_AI_COMPANIES) break;
    if (!isAi(slot) || isAu(slot)) continue;
    const donor = slots.find((other) => !isAi(other) && isAu(other));
    if (!donor) break;
    [slot.country, donor.country] = [donor.country, slot.country];
    auAi++;
  }
  return slots;
}

function buildCompanies(rng: Rng): SeedCompany[] {
  const roots = shuffle(rng, NAME_ROOTS);
  if (roots.length < COMPANY_COUNT) throw new Error('Not enough company name roots');
  const nullFounded = new Set(shuffle(rng, [...Array(COMPANY_COUNT).keys()]).slice(0, NULL_FOUNDED_YEARS));

  return assignSlots(rng).map(({ industry, country }, i) => {
    const name = `${at(roots, i)} ${pick(rng, industry.suffixes)}`;
    const domain = asciiSlug(name) + pick(rng, [...country.tlds, ...(industry.extraTlds ?? [])]);
    const city = pick(rng, country.cities);
    const foundedYear = nullFounded.has(i) ? null : intBetween(rng, industry.foundedFrom, 2023);
    // Team size between 5 and 12,000, skewed towards smaller teams.
    const employees = Math.round(5 * Math.pow(12_000 / 5, rng() ** 1.6));
    const product = pick(rng, industry.products);
    const audience = pick(rng, industry.audiences);
    const story = foundedYear ? `Founded in ${foundedYear}, the team` : 'The team';
    const place = city === country.name ? city : `${city}, ${country.name}`;
    const description = `${name} builds ${product.text} for ${audience.text}. ${story} works out of ${place}.`;
    return {
      id: `cmp_${i + 1}`,
      name,
      domain,
      website: `https://${domain}`,
      industry: industry.name,
      employees,
      countryCode: country.code,
      city,
      foundedYear,
      description,
      tags: [...new Set([...industry.baseTags, ...product.tags, audience.tag])],
    };
  });
}

/** Gives every company at least one contact and more contacts to companies with more employees. */
function allocateContacts(companies: readonly SeedCompany[]): number[] {
  const weight = (c: SeedCompany) => Math.log(c.employees) ** 2;
  const totalWeight = companies.reduce((sum, c) => sum + weight(c), 0);
  const spare = CONTACT_COUNT - companies.length;
  const slots = companies.map((c) => {
    const cap = Math.min(MAX_CONTACTS_PER_COMPANY, c.employees);
    return { employees: c.employees, cap, count: Math.min(cap, 1 + Math.floor((spare * weight(c)) / totalWeight)) };
  });

  // Give leftover contacts to the largest companies first.
  const bySize = [...slots].sort((a, b) => b.employees - a.employees);
  let remaining = CONTACT_COUNT - slots.reduce((sum, s) => sum + s.count, 0);
  while (remaining > 0) {
    const before = remaining;
    for (const slot of bySize) {
      if (remaining === 0) break;
      if (slot.count < slot.cap) {
        slot.count++;
        remaining--;
      }
    }
    if (remaining === before) throw new Error('Cannot fit contacts within per-company caps');
  }
  return slots.map((s) => s.count);
}

function buildContacts(rng: Rng, companies: readonly SeedCompany[]): SeedContact[] {
  const counts = allocateContacts(companies);

  const emails = new Set<string>();
  const linkedins = new Set<string>();
  const contacts: SeedContact[] = [];

  companies.forEach((company, ci) => {
    const country = at(
      COUNTRIES,
      COUNTRIES.findIndex((c) => c.code === company.countryCode),
    );
    const bias = INDUSTRIES.find((d) => d.name === company.industry)?.departmentBias ?? {};
    const departmentWeights = Object.fromEntries(
      DEPARTMENTS.map((d) => [d, DEPARTMENT_WEIGHTS[d] * (bias[d] ?? 1)]),
    ) as Record<(typeof DEPARTMENTS)[number], number>;
    const usedNames = new Set<string>();
    const usedTitles = new Set<string>();

    for (let n = 0; n < at(counts, ci); n++) {
      let firstName: string;
      let lastName: string;
      do {
        firstName = pick(rng, FIRST_NAMES);
        lastName = pick(rng, LAST_NAMES);
      } while (usedNames.has(`${firstName} ${lastName}`));
      usedNames.add(`${firstName} ${lastName}`);

      let department: Department;
      let seniority: Seniority;
      let title: string;
      if (n === 0) {
        department = 'Executive';
        seniority = 'executive';
        title = pick(rng, CEO_TITLES);
      } else {
        const dept = pickWeighted(rng, departmentWeights);
        let level = SENIORITIES.indexOf(pickWeighted(rng, SENIORITY_WEIGHTS));
        // Companies under 50 employees use Head of titles instead of C-level or VP titles.
        if (company.employees < 50) level = Math.max(level, 2);
        // Only one person per top role, so pick a lower level if it is taken.
        while (level < 2 && usedTitles.has(`${dept}:${at(SENIORITIES, level)}`)) level++;
        seniority = at(SENIORITIES, level);
        department = dept;
        title = pick(rng, TITLES[dept][seniority]);
      }
      usedTitles.add(`${department}:${seniority}`);

      // Most people work in the head office and the rest work from another city or abroad.
      const roll = rng();
      const homeCountry =
        roll < 0.04
          ? pick(
              rng,
              COUNTRIES.filter((c) => c.code !== country.code),
            )
          : country;
      const city = roll >= 0.04 && roll < 0.88 ? company.city : pick(rng, homeCountry.cities);

      const local = `${asciiSlug(firstName)}.${asciiSlug(lastName)}`;
      let email = `${local}@${company.domain}`;
      for (let suffix = 2; emails.has(email); suffix++) email = `${local}${suffix}@${company.domain}`;
      emails.add(email);

      let linkedinUrl: string;
      do {
        const hex = Math.floor(rng() * 0x10000)
          .toString(16)
          .padStart(4, '0');
        linkedinUrl = `https://www.linkedin.com/in/${asciiSlug(firstName)}-${asciiSlug(lastName)}-${hex}`;
      } while (linkedins.has(linkedinUrl));
      linkedins.add(linkedinUrl);

      contacts.push({
        id: `cnt_${contacts.length + 1}`,
        companyId: company.id,
        firstName,
        lastName,
        title,
        department,
        seniority,
        city,
        countryCode: homeCountry.code,
        email,
        linkedinUrl,
      });
    }
  });

  // Leave out email or LinkedIn for a fixed number of contacts.
  const order = shuffle(rng, [...contacts.keys()]);
  const gap = (from: number, to: number, field: 'email' | 'linkedinUrl') => {
    for (const i of order.slice(from, to)) at(contacts, i)[field] = null;
  };
  gap(0, MISSING_BOTH + MISSING_EMAIL_ONLY, 'email');
  gap(0, MISSING_BOTH, 'linkedinUrl');
  gap(MISSING_BOTH + MISSING_EMAIL_ONLY, MISSING_BOTH + MISSING_EMAIL_ONLY + MISSING_LINKEDIN_ONLY, 'linkedinUrl');
  return contacts;
}

/** Builds all seed data, the same every time for the same seed. */
export function generateSeedData(seed = 20_260_728): SeedData {
  const rng = mulberry32(seed);
  const companies = buildCompanies(rng);
  const contacts = buildContacts(rng, companies);
  return { countries: COUNTRIES.map(({ code, name }) => ({ code, name })), companies, contacts };
}
