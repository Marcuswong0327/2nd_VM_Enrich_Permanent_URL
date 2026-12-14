import { describe, expect, it } from 'vitest';
import { SupabaseEnrichmentQueue } from '../../src/persistence/SupabaseEnrichmentQueue.js';

type CapturedRequest = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
};

function fakeSupabase(responses: Array<{ status?: number; body?: unknown }>) {
  const requests: CapturedRequest[] = [];

  const fetchImpl = (async (input: string, init: RequestInit = {}) => {
    requests.push({
      url: input,
      method: String(init.method ?? 'GET'),
      headers: (init.headers ?? {}) as Record<string, string>,
      body: init.body != null ? String(init.body) : null,
    });
    const reply = responses[requests.length - 1] ?? { status: 200, body: [] };
    return new Response(reply.status === 204 ? null : JSON.stringify(reply.body ?? []), {
      status: reply.status ?? 200,
    });
  }) as unknown as typeof fetch;

  return { requests, fetchImpl };
}

function queue(fetchImpl: typeof fetch) {
  return new SupabaseEnrichmentQueue({
    config: { url: 'https://abcd1234.supabase.co', serviceRoleKey: 'service-key' },
    fetchImpl,
  });
}

describe('SupabaseEnrichmentQueue', () => {
  it('reads url, research_id, company_name, and card fields where is_active is true', async () => {
    const { requests, fetchImpl } = fakeSupabase([
      {
        body: [
          {
            url: 'https://au.seek.com/job/123',
            research_id: 'jr1',
            company_name: 'Huon',
            state: 'Sydney (NSW)',
            suburbs: 'Silverwater',
            salary: '$90k',
            posted: '2026-08-12',
          },
          {
            url: 'https://au.seek.com/job/456',
            research_id: 'jr2',
            company_name: '  ',
            state: '  ',
            suburbs: null,
            salary: '',
            posted: null,
          },
        ],
      },
    ]);

    const rows = await queue(fetchImpl).fetchActiveRows();

    expect(rows).toEqual([
      {
        url: 'https://au.seek.com/job/123',
        researchId: 'jr1',
        companyName: 'Huon',
        state: 'Sydney (NSW)',
        suburbs: 'Silverwater',
        salary: '$90k',
        posted: '2026-08-12',
      },
      {
        url: 'https://au.seek.com/job/456',
        researchId: 'jr2',
        companyName: '',
        state: '',
        suburbs: '',
        salary: '',
        posted: '',
      },
    ]);
    expect(requests[0].url).toBe(
      'https://abcd1234.supabase.co/rest/v1/seek_job_enrichment_urls' +
        '?select=url,research_id,company_name,state,suburbs,salary,posted&is_active=eq.true&order=research_id.asc'
    );
    expect(requests[0].method).toBe('GET');
    expect(requests[0].headers.apikey).toBe('service-key');
    expect(requests[0].headers.Authorization).toBe('Bearer service-key');
    expect(requests[0].headers.Range).toBe('0-999');
  });

  it('drops rows that have no url or research id', async () => {
    const { fetchImpl } = fakeSupabase([
      {
        body: [
          { url: 'https://au.seek.com/job/1', research_id: 'jr1', company_name: 'A' },
          { url: '', research_id: 'jr2', company_name: 'B' },
          { url: 'https://au.seek.com/job/3', research_id: '', company_name: 'C' },
        ],
      },
    ]);

    const rows = await queue(fetchImpl).fetchActiveRows();
    expect(rows).toEqual([
      {
        url: 'https://au.seek.com/job/1',
        researchId: 'jr1',
        companyName: 'A',
        state: '',
        suburbs: '',
        salary: '',
        posted: '',
      },
    ]);
  });

  it('throws when the queue read fails', async () => {
    const { fetchImpl } = fakeSupabase([{ status: 500, body: { message: 'boom' } }]);
    await expect(queue(fetchImpl).fetchActiveRows()).rejects.toThrow(
      /Supabase enrichment queue read failed \(500\)/
    );
  });

  it('PATCHes newly backfilled core fields onto seek_job_enrichment_urls by research_id', async () => {
    const { requests, fetchImpl } = fakeSupabase([{ status: 204 }]);

    await queue(fetchImpl).backfillRow('jr/96107194', {
      salary: '$85,000 – $90,000 per year',
      posted: '2026-11-25',
    });

    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe('PATCH');
    expect(requests[0].url).toBe(
      'https://abcd1234.supabase.co/rest/v1/seek_job_enrichment_urls?research_id=eq.jr%2F96107194'
    );
    expect(requests[0].headers['Content-Type']).toBe('application/json');
    expect(requests[0].headers.Prefer).toBe('return=minimal');
    expect(requests[0].headers.apikey).toBe('service-key');
    expect(requests[0].headers.Authorization).toBe('Bearer service-key');
    expect(JSON.parse(requests[0].body ?? '')).toEqual({
      salary: '$85,000 – $90,000 per year',
      posted: '2026-11-25',
    });
  });

  it('skips HTTP PATCH when the backfill patch is empty', async () => {
    const { requests, fetchImpl } = fakeSupabase([]);
    await queue(fetchImpl).backfillRow('jr1', {});
    expect(requests).toHaveLength(0);
  });

  it('throws when the backfill PATCH fails', async () => {
    const { fetchImpl } = fakeSupabase([{ status: 500, body: { message: 'db down' } }]);
    await expect(
      queue(fetchImpl).backfillRow('jr1', { salary: '$90k' })
    ).rejects.toThrow(/Supabase enrichment queue backfill failed \(500\)/);
  });
});
