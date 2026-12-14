export type JobDetailPage = {
  jobTitle: string;
  companyName: string;
  state: string;
  suburbs: string;
  salary: string;
  posted: string;
  descriptionHtml: string;
};

/** DIP: the enricher depends on this, not Playwright. May be called concurrently. */
export interface IJobDetailScraper {
  scrapeDetail(url: string): Promise<JobDetailPage>;
  close(): Promise<void>;
}
