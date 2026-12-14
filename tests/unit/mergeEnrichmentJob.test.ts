import { describe, expect, it } from 'vitest';
import {
  computeQueueBackfillPatch,
  mergeEnrichmentJob,
} from '../../src/domain/mergeEnrichmentJob.js';
import type { EnrichmentQueueRow } from '../../src/persistence/SupabaseEnrichmentQueue.js';
import type { JobDetailPage } from '../../src/ports/IJobDetailScraper.js';
import { buildListingSnapshotHtml } from '../../src/storage/ListingSnapshotHtmlBuilder.js';

const baseRow: EnrichmentQueueRow = {
  researchId: 'jr96107194',
  url: 'https://au.seek.com/job/96107194',
  companyName: 'Probiotec Pharma',
  state: 'Sydney NSW',
  suburbs: 'Kemps Creek',
  salary: '',
  posted: '2026-11-25',
};

const baseDetail: JobDetailPage = {
  jobTitle: 'Fitter - NSW',
  companyName: 'Probiotec Pharma Pty Ltd',
  state: 'Sydney (NSW)',
  suburbs: 'Kemps Creek',
  salary: '$85,000 – $90,000 per year',
  posted: '2026-11-25',
  descriptionHtml: '<p>ABOUT PROBIOTEC</p>',
};

describe('mergeEnrichmentJob', () => {
  it('preserves non-empty Supabase queue fields and falls back to Seek detail for blank salary', () => {
    const merged = mergeEnrichmentJob(baseRow, baseDetail);

    expect(merged).toEqual({
      researchId: 'jr96107194',
      seekUrl: 'https://au.seek.com/job/96107194',
      companyName: 'Probiotec Pharma',
      state: 'Sydney NSW',
      suburbs: 'Kemps Creek',
      salary: '$85,000 – $90,000 per year',
      posted: '2026-11-25',
      jobTitle: 'Fitter - NSW',
      descriptionHtml: '<p>ABOUT PROBIOTEC</p>',
      permanentUrl: '',
    });

    const html = buildListingSnapshotHtml(merged);
    expect(html).toContain('<li><strong>Salary:</strong> $85,000 – $90,000 per year</li>');
    expect(html).not.toContain('<strong>Email:</strong>');
  });

  it('backfills all 5 queue fields from Seek when the queue row has all card fields blank', () => {
    const emptyRow: EnrichmentQueueRow = {
      researchId: 'jr1',
      url: 'https://au.seek.com/job/96107194',
      companyName: '',
      state: '',
      suburbs: '',
      salary: '',
      posted: '',
    };

    expect(mergeEnrichmentJob(emptyRow, baseDetail)).toEqual({
      researchId: 'jr1',
      seekUrl: 'https://au.seek.com/job/96107194',
      companyName: 'Probiotec Pharma Pty Ltd',
      state: 'Sydney (NSW)',
      suburbs: 'Kemps Creek',
      salary: '$85,000 – $90,000 per year',
      posted: '2026-11-25',
      jobTitle: 'Fitter - NSW',
      descriptionHtml: '<p>ABOUT PROBIOTEC</p>',
      permanentUrl: '',
    });
  });
});

describe('computeQueueBackfillPatch', () => {
  it('includes only columns that were blank in Supabase and present on Seek', () => {
    expect(computeQueueBackfillPatch(baseRow, baseDetail)).toEqual({
      salary: '$85,000 – $90,000 per year',
    });
  });

  it('returns all 5 seek_job_enrichment_urls columns when all queue card fields are blank', () => {
    const emptyRow: EnrichmentQueueRow = {
      researchId: 'jr1',
      url: 'https://au.seek.com/job/96107194',
      companyName: '',
      state: '',
      suburbs: '',
      salary: '',
      posted: '',
    };

    expect(computeQueueBackfillPatch(emptyRow, baseDetail)).toEqual({
      company_name: 'Probiotec Pharma Pty Ltd',
      state: 'Sydney (NSW)',
      suburbs: 'Kemps Creek',
      salary: '$85,000 – $90,000 per year',
      posted: '2026-11-25',
    });
  });

  it('returns an empty patch when all queue fields are already populated or Seek has nothing new', () => {
    const populatedRow: EnrichmentQueueRow = { ...baseRow, salary: '$80k' };
    expect(computeQueueBackfillPatch(populatedRow, baseDetail)).toEqual({});

    const emptyDetail: JobDetailPage = {
      jobTitle: 'Fitter - NSW',
      companyName: '',
      state: '',
      suburbs: '',
      salary: '',
      posted: '',
      descriptionHtml: '<p>Body</p>',
    };
    expect(computeQueueBackfillPatch(baseRow, emptyDetail)).toEqual({});
  });
});
