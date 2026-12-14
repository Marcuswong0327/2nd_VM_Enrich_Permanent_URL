import type { EnrichmentQueueRow } from '../persistence/SupabaseEnrichmentQueue.js';
import type { JobDetailPage } from '../ports/IJobDetailScraper.js';
import type { EnrichmentJob } from './EnrichmentJob.js';

export type QueueBackfillPatch = Partial<{
  company_name: string;
  state: string;
  suburbs: string;
  salary: string;
  posted: string;
}>;

/**
 * SRP: combine a Supabase queue row with a scraped Seek detail page.
 * Non-empty queue fields take precedence; blank queue fields fall back to Seek.
 */
export function mergeEnrichmentJob(
  row: EnrichmentQueueRow,
  detail: JobDetailPage
): EnrichmentJob {
  return {
    researchId: row.researchId,
    seekUrl: row.url,
    companyName: row.companyName || detail.companyName,
    state: row.state || detail.state,
    suburbs: row.suburbs || detail.suburbs,
    salary: row.salary || detail.salary,
    posted: row.posted || detail.posted,
    jobTitle: detail.jobTitle,
    descriptionHtml: detail.descriptionHtml,
    permanentUrl: '',
  };
}

/**
 * SRP: compute the minimal Supabase PATCH for seek_job_enrichment_urls.
 * Includes only columns that were blank in the queue row and recovered from Seek.
 */
export function computeQueueBackfillPatch(
  row: EnrichmentQueueRow,
  detail: JobDetailPage
): QueueBackfillPatch {
  const patch: QueueBackfillPatch = {};

  if (!row.companyName && detail.companyName) patch.company_name = detail.companyName;
  if (!row.state && detail.state) patch.state = detail.state;
  if (!row.suburbs && detail.suburbs) patch.suburbs = detail.suburbs;
  if (!row.salary && detail.salary) patch.salary = detail.salary;
  if (!row.posted && detail.posted) patch.posted = detail.posted;

  return patch;
}
