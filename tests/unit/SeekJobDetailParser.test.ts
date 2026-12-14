import { describe, expect, it } from 'vitest';
import { parseSeekJobDetailHtml } from '../../src/parsing/SeekJobDetailParser.js';

const sampleDetail = `
<div data-automation="job-view-container">
  <h1 data-automation="job-detail-title">Global Logistics - Operations Agent</h1>
  <span data-automation="advertiser-name">Expeditors International <svg><title>Verified</title></svg></span>
  <span data-automation="job-detail-location"><a href="/jobs/in-Silverwater">Silverwater, Sydney NSW</a></span>
  <span data-automation="job-detail-salary">$85,000 – $90,000 per year</span>
  <div data-automation="jobAdDetails">
    <p>We take care of our employees, and they take care of our customers!</p>
    <p><strong>Your new role</strong></p>
    <p>Become a member of a global community.</p>
    <p>Apply via hr@expeditors.example.com</p>
  </div>
</div>
<script>
  window.SEEK_REDUX_DATA = ${JSON.stringify({
    jobdetails: {
      result: {
        job: {
          title: 'Global Logistics - Operations Agent',
          advertiser: {
            name: 'Expeditors International',
            registrationDate: { dateTimeUtc: '2014-06-27T06:13:20.000Z' },
          },
          location: { label: 'Silverwater, Sydney NSW' },
          salary: {
            __typename: 'JobSalary',
            currencyLabel: null,
            label: '$85,000 – $90,000 per year',
          },
          listedAt: {
            __typename: 'SeekDateTime',
            label: '18d ago',
            dateTimeUtc: '2026-11-25T02:01:20.243Z',
          },
        },
      },
    },
  })};
</script>
`;

describe('parseSeekJobDetailHtml', () => {
  it('extracts all 6 core fields and full job description HTML without contactEmail', () => {
    const detail = parseSeekJobDetailHtml(sampleDetail);
    expect(detail.jobTitle).toBe('Global Logistics - Operations Agent');
    expect(detail.companyName).toBe('Expeditors International');
    expect(detail.state).toBe('Sydney (NSW)');
    expect(detail.suburbs).toBe('Silverwater');
    expect(detail.salary).toBe('$85,000 – $90,000 per year');
    expect(detail.posted).toBe('2026-11-25');
    expect(detail.descriptionHtml).toContain('We take care of our employees');
    expect(detail.descriptionHtml).toContain('Your new role');
    expect('contactEmail' in detail).toBe(false);
  });

  it('returns empty strings when core fields and ad body are missing', () => {
    const detail = parseSeekJobDetailHtml('<html><body><h1>Empty</h1></body></html>');
    expect(detail).toEqual({
      jobTitle: 'Empty',
      companyName: '',
      state: '',
      suburbs: '',
      salary: '',
      posted: '',
      descriptionHtml: '',
    });
  });

  it.each([
    ['data-testid="job-detail-salary"', '<span data-testid="job-detail-salary">$95k + super</span>', '$95k + super'],
    ['data-automation="jobSalary"', '<span data-automation="jobSalary">$45 - $50 p.h.</span>', '$45 - $50 p.h.'],
    ['data-testid="job-salary"', '<span data-testid="job-salary">$110,000 package</span>', '$110,000 package'],
  ])('extracts salary from fallback selector %s', (_label, snippet, expected) => {
    const html = `<html><body><h1>Fitter</h1>${snippet}<div data-automation="jobAdDetails"><p>Desc</p></div></body></html>`;
    expect(parseSeekJobDetailHtml(html).salary).toBe(expected);
  });

  it('falls back to embedded SEEK_REDUX_DATA for all 6 core fields and description when DOM nodes are absent', () => {
    const html = `<html><body>
      <script>
        window.SEEK_REDUX_DATA = ${JSON.stringify({
          jobdetails: {
            result: {
              job: {
                title: 'Fitter - NSW',
                advertiser: {
                  name: 'Probiotec Pharma Pty Ltd',
                  registrationDate: { dateTimeUtc: '2014-06-27T06:13:20.000Z' },
                },
                location: { label: 'Kemps Creek, Sydney NSW' },
                salary: {
                  __typename: 'JobSalary',
                  currencyLabel: null,
                  label: '$85,000 – $90,000 per year',
                },
                listedAt: {
                  __typename: 'SeekDateTime',
                  label: '18d ago',
                  dateTimeUtc: '2026-11-25T02:01:20.243Z',
                },
                content: '<p>Full description from embedded state.</p>',
              },
              gfjInfo: {
                location: { suburb: 'Kemps Creek', state: 'New South Wales' },
              },
            },
          },
        })};
      </script>
    </body></html>`;

    expect(parseSeekJobDetailHtml(html)).toEqual({
      jobTitle: 'Fitter - NSW',
      companyName: 'Probiotec Pharma Pty Ltd',
      state: 'Sydney (NSW)',
      suburbs: 'Kemps Creek',
      salary: '$85,000 – $90,000 per year',
      posted: '2026-11-25',
      descriptionHtml: '<p>Full description from embedded state.</p>',
    });
  });

  it('does not confuse advertiser registrationDate.dateTimeUtc with listedAt.dateTimeUtc', () => {
    const html = `<html><body>
      <h1>Fitter - NSW</h1>
      <div data-automation="jobAdDetails"><p>Desc</p></div>
      <script>
        window.SEEK_APOLLO_DATA = {"Advertiser:1":{"registrationDate":{"dateTimeUtc":"2014-06-27T06:13:20.000Z"}},"Job:1":{"listedAt":{"__typename":"SeekDateTime","dateTimeUtc":"2026-11-25T02:01:20.243Z"}}};
      </script>
    </body></html>`;

    expect(parseSeekJobDetailHtml(html).posted).toBe('2026-11-25');
  });

  it('falls back to SK_DL and Apollo JobSalary fragments when SEEK_REDUX_DATA is missing', () => {
    const html = `<html><body>
      <div data-automation="jobAdDetails"><p>Role details</p></div>
      <script>
        window.SK_DL = {"jobTitle":"Electrician","companyName":"Spark Co","jobSalary":"$100,000 - $110,000","jobLocation":"Brisbane QLD","jobArea":"CBD & Inner Suburbs"};
        window.SEEK_APOLLO_DATA = {"Job:1":{"listedAt":{"dateTimeUtc":"2026-12-01T10:00:00.000Z"}}};
      </script>
    </body></html>`;

    const detail = parseSeekJobDetailHtml(html);
    expect(detail.jobTitle).toBe('Electrician');
    expect(detail.companyName).toBe('Spark Co');
    expect(detail.state).toBe('Brisbane (QLD)');
    expect(detail.suburbs).toBe('CBD & Inner Suburbs');
    expect(detail.salary).toBe('$100,000 - $110,000');
    expect(detail.posted).toBe('2026-12-01');
  });

  it('extracts salary from raw Apollo JobSalary fragment when no DOM salary or SK_DL exists', () => {
    const html = `<html><body>
      <h1>Plant Mechanic</h1>
      <div data-automation="jobAdDetails"><p>Role details</p></div>
      <script>
        window.SEEK_APOLLO_DATA = {"Job:96107194":{"salary":{"__typename":"JobSalary","currencyLabel":null,"label":"$85,000 – $90,000 per year"}}};
      </script>
    </body></html>`;

    expect(parseSeekJobDetailHtml(html).salary).toBe('$85,000 – $90,000 per year');
  });

  it('normalizes metro states and handles single-part locations without comma', () => {
    const html = `<html><body>
      <h1 data-automation="job-detail-title">Site Supervisor</h1>
      <span data-automation="job-detail-location">Melbourne VIC</span>
      <div data-automation="jobAdDetails"><p>Body</p></div>
    </body></html>`;

    const detail = parseSeekJobDetailHtml(html);
    expect(detail.state).toBe('Melbourne (VIC)');
    expect(detail.suburbs).toBe('');
  });

  it('resolves relative Posted text to YYYY-MM-DD when no ISO timestamp exists', () => {
    const html = `<html><body>
      <h1>Fitter</h1>
      <span>Posted 18d ago</span>
      <div data-automation="jobAdDetails"><p>Body</p></div>
    </body></html>`;

    const detail = parseSeekJobDetailHtml(html, new Date('2026-12-13T00:00:00Z'));
    expect(detail.posted).toBe('2026-11-25');
  });

  it('falls back to JobPosting JSON-LD when jobAdDetails and embedded state are absent', () => {
    const detail = parseSeekJobDetailHtml(`<html><head>
      <script type="application/ld+json">${JSON.stringify({
        '@context': 'http://schema.org',
        '@type': 'JobPosting',
        title: 'Global Logistics - Operations Agent',
        datePosted: '2026-11-20T05:00:00Z',
        hiringOrganization: { '@type': 'Organization', name: 'Expeditors International' },
        jobLocation: {
          '@type': 'Place',
          address: {
            '@type': 'PostalAddress',
            addressLocality: 'Kemps Creek',
            addressRegion: 'NSW',
          },
        },
        baseSalary: {
          '@type': 'MonetaryAmount',
          currency: 'AUD',
          value: {
            '@type': 'QuantitativeValue',
            minValue: 85000,
            maxValue: 90000,
            unitText: 'YEAR',
          },
        },
        description: '<p>We take care of our employees, and they take care of our customers!</p>',
      })}</script>
    </head><body><h1>Global Logistics - Operations Agent</h1></body></html>`);

    expect(detail).toEqual({
      jobTitle: 'Global Logistics - Operations Agent',
      companyName: 'Expeditors International',
      state: 'Sydney (NSW)',
      suburbs: 'Kemps Creek',
      salary: '$85,000 – $90,000 per year',
      posted: '2026-11-20',
      descriptionHtml: '<p>We take care of our employees, and they take care of our customers!</p>',
    });
  });
});
