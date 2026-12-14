import * as cheerio from 'cheerio';
import { parseSeekEmbeddedState } from './SeekEmbeddedStateParser.js';
import { applyMetroState, parseSeekLocation } from './SeekLocationParser.js';

export type ParsedJobDetail = {
  jobTitle: string;
  companyName: string;
  state: string;
  suburbs: string;
  salary: string;
  posted: string;
  descriptionHtml: string;
};

const TITLE_SELECTORS = [
  '[data-automation="job-detail-title"]',
  '[data-testid="job-detail-title"]',
  '[data-automation="jobTitle"]',
  'h1',
];

const COMPANY_SELECTORS = [
  '[data-automation="advertiser-name"]',
  '[data-testid="advertiser-name"]',
  '[data-automation="jobCompany"] a',
  '[data-automation="jobCompany"]',
  '[data-testid="job-company"]',
];

const LOCATION_SELECTORS = [
  '[data-automation="job-detail-location"]',
  '[data-testid="job-detail-location"]',
  '[data-automation="jobLocation"]',
  '[data-testid="job-card-location"]',
];

const SALARY_SELECTORS = [
  '[data-automation="job-detail-salary"]',
  '[data-testid="job-detail-salary"]',
  '[data-automation="jobSalary"]',
  '[data-testid="job-salary"]',
];

const DESCRIPTION_SELECTORS = [
  '[data-automation="job-view-container"] [data-automation="jobAdDetails"]',
  '[data-automation="jobAdDetails"]',
  '[data-automation="job-detail-description"]',
  '[data-testid="job-ad-details"]',
  '[data-automation="jobDescription"]',
  '[data-automation="job-detail-description-html"]',
  '[data-automation="job-content"]',
  '.job-description',
];

const ISO_DATE_RE = /^(\d{4}-\d{2}-\d{2})/;
const RELATIVE_POSTED_RE = /\b(?:Posted\s+)?(\d+)\+?\s*(d|h|mo)\s+ago\b/i;

type JsonLdJobPosting = {
  title: string;
  companyName: string;
  state: string;
  suburbs: string;
  salary: string;
  datePosted: string;
  description: string;
};

const EMPTY_JSON_LD: JsonLdJobPosting = {
  title: '',
  companyName: '',
  state: '',
  suburbs: '',
  salary: '',
  datePosted: '',
  description: '',
};

function firstSelectorText(
  $: cheerio.CheerioAPI,
  selectors: string[],
  stripSvg = false
): string {
  for (const selector of selectors) {
    const el = $(selector).first();
    if (!el.length) continue;
    const node = stripSvg ? el.clone().find('svg').remove().end() : el;
    const text = node.text().replace(/\s+/g, ' ').trim();
    if (text) return text;
  }
  return '';
}

function formatNumber(value: number): string {
  return value.toLocaleString('en-AU');
}

function formatUnitText(unitText: unknown): string {
  const unit = typeof unitText === 'string' ? unitText.trim().toUpperCase() : '';
  if (unit === 'YEAR' || unit === 'ANNUAL') return ' per year';
  if (unit === 'HOUR') return ' per hour';
  if (unit === 'DAY') return ' per day';
  if (unit === 'WEEK') return ' per week';
  if (unit === 'MONTH') return ' per month';
  return '';
}

function extractJsonLdSalary(baseSalary: unknown): string {
  if (typeof baseSalary === 'string') return baseSalary.trim();
  if (!baseSalary || typeof baseSalary !== 'object') return '';
  const obj = baseSalary as Record<string, unknown>;
  const val = (obj.value && typeof obj.value === 'object'
    ? (obj.value as Record<string, unknown>)
    : obj) as Record<string, unknown>;

  const min = typeof val.minValue === 'number' ? val.minValue : null;
  const max = typeof val.maxValue === 'number' ? val.maxValue : null;
  const single = typeof val.value === 'number' ? val.value : null;
  const suffix = formatUnitText(val.unitText);

  if (min != null && max != null) {
    return `$${formatNumber(min)} – $${formatNumber(max)}${suffix}`;
  }
  if (single != null) {
    return `$${formatNumber(single)}${suffix}`;
  }
  if (min != null) {
    return `$${formatNumber(min)}${suffix}`;
  }
  return '';
}

function extractJsonLdLocation(jobLocation: unknown): { suburbs: string; state: string } {
  const item = Array.isArray(jobLocation) ? jobLocation[0] : jobLocation;
  if (!item || typeof item !== 'object') return { suburbs: '', state: '' };
  const address = (item as Record<string, unknown>).address;
  if (!address || typeof address !== 'object') return { suburbs: '', state: '' };
  const addr = address as Record<string, unknown>;
  const suburbs = typeof addr.addressLocality === 'string' ? addr.addressLocality.trim() : '';
  const rawState = typeof addr.addressRegion === 'string' ? addr.addressRegion.trim() : '';
  return { suburbs, state: applyMetroState(rawState) };
}

function findJobPostingJsonLd(data: unknown): JsonLdJobPosting | null {
  if (!data) return null;
  if (Array.isArray(data)) {
    for (const item of data) {
      const found = findJobPostingJsonLd(item);
      if (found) return found;
    }
    return null;
  }
  if (typeof data !== 'object') return null;
  const obj = data as Record<string, unknown>;
  if (obj['@graph']) return findJobPostingJsonLd(obj['@graph']);
  const type = obj['@type'];
  const isJob =
    type === 'JobPosting' || (Array.isArray(type) && type.includes('JobPosting'));
  if (!isJob) return null;

  const org = obj.hiringOrganization as Record<string, unknown> | undefined;
  const { suburbs, state } = extractJsonLdLocation(obj.jobLocation);

  return {
    title: typeof obj.title === 'string' ? obj.title.trim() : '',
    companyName: typeof org?.name === 'string' ? org.name.trim() : '',
    state,
    suburbs,
    salary: extractJsonLdSalary(obj.baseSalary),
    datePosted: typeof obj.datePosted === 'string' ? obj.datePosted.trim() : '',
    description: typeof obj.description === 'string' ? obj.description.trim() : '',
  };
}

function parseJsonLd($: cheerio.CheerioAPI): JsonLdJobPosting {
  let found: JsonLdJobPosting | null = null;
  $('script[type="application/ld+json"]').each((_, el) => {
    if (found) return;
    try {
      found = findJobPostingJsonLd(JSON.parse($(el).text()));
    } catch {
      // ignore invalid JSON-LD
    }
  });
  return found ?? EMPTY_JSON_LD;
}

function extractIsoDate(value: string): string {
  const match = value.trim().match(ISO_DATE_RE);
  return match ? match[1] : '';
}

function resolveRelativeIsoDate(text: string, now: Date): string {
  const match = text.match(RELATIVE_POSTED_RE);
  if (!match) return '';
  const num = Number.parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  const d = new Date(now.getTime());
  if (unit === 'd') d.setUTCDate(d.getUTCDate() - num);
  else if (unit === 'h') d.setUTCHours(d.getUTCHours() - num);
  else if (unit === 'mo') d.setUTCMonth(d.getUTCMonth() - num);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

function extractPostedIsoDate(
  $: cheerio.CheerioAPI,
  embeddedPosted: string,
  jsonLdDate: string,
  now: Date
): string {
  if (embeddedPosted) return embeddedPosted;

  const jsonLdIso = extractIsoDate(jsonLdDate);
  if (jsonLdIso) return jsonLdIso;

  const timeDatetime = $('time[datetime]').first().attr('datetime') || '';
  const timeIso = extractIsoDate(timeDatetime);
  if (timeIso) return timeIso;

  const domDateText = firstSelectorText($, [
    '[data-automation="jobListingDate"]',
    '[data-testid="job-card-date"]',
    'time[datetime]',
  ]);
  if (domDateText) {
    const resolved = resolveRelativeIsoDate(domDateText, now);
    if (resolved) return resolved;
  }

  const bodyText = $('body').text().replace(/\s+/g, ' ');
  return resolveRelativeIsoDate(bodyText, now);
}

/** SRP: Seek job-detail HTML → 6 core fields + descriptionHtml. No Playwright. */
export function parseSeekJobDetailHtml(html: string, now: Date = new Date()): ParsedJobDetail {
  const $ = cheerio.load(html);
  const embedded = parseSeekEmbeddedState(html);
  const jsonLd = parseJsonLd($);

  let descriptionHtml = '';
  for (const selector of DESCRIPTION_SELECTORS) {
    const el = $(selector).first();
    if (!el.length) continue;
    const text = el.text().replace(/\s+/g, ' ').trim();
    if (!text) continue;
    descriptionHtml = (el.html() || '').trim();
    if (descriptionHtml) break;
  }

  if (!descriptionHtml) {
    descriptionHtml = embedded.descriptionHtml || jsonLd.description;
  }

  const jobTitle =
    firstSelectorText($, TITLE_SELECTORS) || embedded.jobTitle || jsonLd.title;
  const companyName =
    firstSelectorText($, COMPANY_SELECTORS, true) ||
    embedded.companyName ||
    jsonLd.companyName;

  const domLocation = parseSeekLocation(firstSelectorText($, LOCATION_SELECTORS));
  const state = domLocation.state || embedded.state || jsonLd.state;
  const suburbs = domLocation.suburbs || embedded.suburbs || jsonLd.suburbs;

  const salary =
    firstSelectorText($, SALARY_SELECTORS) || embedded.salary || jsonLd.salary;

  const posted = extractPostedIsoDate($, embedded.posted, jsonLd.datePosted, now);

  return {
    jobTitle,
    companyName,
    state,
    suburbs,
    salary,
    posted,
    descriptionHtml,
  };
}
