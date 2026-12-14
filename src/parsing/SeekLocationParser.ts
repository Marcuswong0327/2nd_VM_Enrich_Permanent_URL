export type ParsedLocation = {
  suburbs: string;
  state: string;
};

const STATE_SUFFIX = /\b(NSW|VIC|QLD|WA|SA|TAS|ACT|NT)$/i;

/** Normalize metro states identically to VM_Seek_Job_A_List-. */
export function applyMetroState(statePart: string): string {
  const s = (statePart || '').trim();
  if (!s) return '';
  if (/\bNSW\b/i.test(s) || /^New South Wales$/i.test(s)) return 'Sydney (NSW)';
  if (/\bVIC\b/i.test(s) || /^Victoria$/i.test(s)) return 'Melbourne (VIC)';
  if (/\bQLD\b/i.test(s) || /^Queensland$/i.test(s)) return 'Brisbane (QLD)';
  return s;
}

/** SRP: Seek location string → suburb + state labels matching VM_Seek_Job_A_List-. */
export function parseSeekLocation(locationRaw: string | null | undefined): ParsedLocation {
  const location = String(locationRaw || '')
    .replace(/，/g, ',')
    .replace(/\s+/g, ' ')
    .trim();

  if (!location) return { suburbs: '', state: '' };

  const parts = location
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    return {
      suburbs: parts[0],
      state: applyMetroState(parts.slice(1).join(', ')),
    };
  }

  const single = parts[0] || '';
  if (STATE_SUFFIX.test(single)) {
    return { suburbs: '', state: applyMetroState(single) };
  }

  return { suburbs: single, state: '' };
}
