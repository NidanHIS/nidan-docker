import { type FetchResponse, openmrsFetch } from '@openmrs/esm-framework';

interface Page<T> {
  /** REST */
  results?: T[];
  links?: Array<{ rel: string; uri: string }>;
  /** FHIR */
  entry?: Array<{ resource: T }>;
  link?: Array<{ relation: string; url: string }>;
}

/** Stops a server that keeps answering "next" from being asked forever. */
const MAX_PAGES = 50;

/**
 * Every row of a REST list or FHIR search. The server caps a page (REST 50 by default, FHIR
 * 100 whatever _count asks for), so one request silently misses the rest.
 *
 * Used with plain useSWR rather than the framework's fetch-all hooks: those are built on
 * useSWRInfinite, which refreshPage() (a mutate over all keys) skips.
 */
export async function fetchAllPages<T>(firstUrl: string): Promise<T[]> {
  const rows: T[] = [];
  let url: string | undefined = firstUrl;
  for (let page = 0; url && page < MAX_PAGES; page++) {
    const { data }: FetchResponse<Page<T>> = await openmrsFetch<Page<T>>(url);
    rows.push(...(data?.results ?? (data?.entry ?? []).map((e) => e.resource)));
    const next = data?.links?.find((l) => l.rel === 'next')?.uri ?? data?.link?.find((l) => l.relation === 'next')?.url;
    // The link has the server's own idea of its host, which can differ behind a proxy.
    url = next?.includes('/ws/') ? next.slice(next.indexOf('/ws/')) : undefined;
  }
  return rows;
}
