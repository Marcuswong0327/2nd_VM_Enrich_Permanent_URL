import { applyMetroState, parseSeekLocation } from './SeekLocationParser.js';

export type SeekEmbeddedJobData = {
  jobTitle: string;
  companyName: string;
  state: string;
  suburbs: string;
  salary: string;
  posted: string;
  descriptionHtml: string;
};

const ISO_DATE_RE = /^(\d{4}-\d{2}-\d{2})/;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asTrimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function extractIsoDate(value: string): string {
  const match = value.trim().match(ISO_DATE_RE);
  return match ? match[1] : '';
}

function decodeJsonStringLiteral(raw: string): string {
  try {
    return String(JSON.parse(`"${raw}"`)).trim();
  } catch {
    return raw.trim();
  }
}

/**
 * Extract a JSON object assigned to `window.<varName> = {...}` using balanced brace scanning.
 */
function extractWindowJsonObject(html: string, varName: string): Record<string, unknown> | null {
  const assignRe = new RegExp(`window\\.${varName}\\s*=\\s*\\{`);
  const match = assignRe.exec(html);
  if (!match) return null;

  const start = match.index + match[0].length - 1;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return asRecord(JSON.parse(html.slice(start, i + 1)));
        } catch {
          return null;
        }
      }
    }
  }

  return null;
}

function extractSalaryFragment(html: string): string {
  const typedSalary = html.match(
    /"salary"\s*:\s*\{[^{}]*"label"\s*:\s*"((?:[^"\\]|\\.)+)"/
  );
  if (typedSalary?.[1]) return decodeJsonStringLiteral(typedSalary[1]);

  const flatSalary = html.match(/"jobSalary"\s*:\s*"((?:[^"\\]|\\.)+)"/);
  if (flatSalary?.[1]) return decodeJsonStringLiteral(flatSalary[1]);

  return '';
}

function extractListedAtDateFragment(html: string): string {
  const listedAt = html.match(
    /"listedAt"\s*:\s*\{[^{}]*"dateTimeUtc"\s*:\s*"(\d{4}-\d{2}-\d{2})T/
  );
  return listedAt?.[1] ?? '';
}

/** SRP: Seek embedded script state (SEEK_REDUX_DATA, SK_DL, Apollo fragments) → fallback fields. */
export function parseSeekEmbeddedState(html: string): SeekEmbeddedJobData {
  const redux = extractWindowJsonObject(html, 'SEEK_REDUX_DATA');
  const jobdetails = asRecord(redux?.jobdetails);
  const result = asRecord(jobdetails?.result);
  const job = asRecord(result?.job);
  const gfjInfo = asRecord(result?.gfjInfo);
  const gfjLocation = asRecord(gfjInfo?.location);
  const skdl = extractWindowJsonObject(html, 'SK_DL');

  const jobTitle = asTrimmedString(job?.title) || asTrimmedString(skdl?.jobTitle);
  const companyName =
    asTrimmedString(asRecord(job?.advertiser)?.name) || asTrimmedString(skdl?.companyName);

  const locationLabel = asTrimmedString(asRecord(job?.location)?.label);
  const gfjSuburb = asTrimmedString(gfjLocation?.suburb);
  const gfjState = applyMetroState(asTrimmedString(gfjLocation?.state));
  const skLocation = asTrimmedString(skdl?.jobLocation);
  const skArea = asTrimmedString(skdl?.jobArea);

  let state = '';
  let suburbs = '';
  if (locationLabel) {
    const parsed = parseSeekLocation(locationLabel);
    state = parsed.state;
    suburbs = parsed.suburbs || gfjSuburb;
  } else if (gfjState || gfjSuburb) {
    state = gfjState;
    suburbs = gfjSuburb;
  } else if (skLocation || skArea) {
    const parsed = parseSeekLocation(skLocation);
    state = parsed.state || applyMetroState(skLocation);
    suburbs = parsed.suburbs || skArea;
  }

  const salary =
    asTrimmedString(asRecord(job?.salary)?.label) ||
    asTrimmedString(skdl?.jobSalary) ||
    extractSalaryFragment(html);

  const posted =
    extractIsoDate(asTrimmedString(asRecord(job?.listedAt)?.dateTimeUtc)) ||
    extractListedAtDateFragment(html);

  const descriptionHtml = asTrimmedString(job?.content);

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
