import { useCallback, useMemo } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { type SWRInfiniteConfiguration } from 'swr/infinite';
import { openmrsFetch, restBaseUrl, useOpenmrsFetchAll } from '@openmrs/esm-framework';
import { type QueueEntry, type QueueEntrySearchCriteria } from '../types';

const queueEntryBaseUrl = `${restBaseUrl}/queue-entry`;

const repString =
  'custom:(uuid,display,queue,status,patient:(uuid,display,person,identifiers:(uuid,display,identifier,identifierType)),visit:(uuid,display,startDatetime,encounters:(uuid,display,diagnoses,encounterDatetime,encounterType,obs,encounterProviders,voided),attributes:(uuid,display,value,attributeType)),priority,priorityComment,sortWeight,startedAt,endedAt,locationWaitingFor,queueComingFrom,providerWaitingFor,previousQueueEntry)';

export function useMutateQueueEntries() {
  const { mutate, cache } = useSWRConfig();
  const mutateQueueEntries = useCallback(() => {
    const promises: Promise<unknown>[] = [];
    for (const key of cache.keys()) {
      if (key.includes(`${restBaseUrl}/queue-entry`) || key.includes(`${restBaseUrl}/visit-queue-entry`)) {
        promises.push(mutate(key));
      }
    }
    return Promise.all(promises);
  }, [mutate, cache]);

  return useMemo(
    () => ({
      mutateQueueEntries,
    }),
    [mutateQueueEntries],
  );
}

export function useQueueEntries(
  searchCriteria?: QueueEntrySearchCriteria,
  rep: string = repString,
  swrInfiniteConfig?: SWRInfiniteConfiguration,
) {
  const searchParam = new URLSearchParams();
  searchParam.append('v', rep);
  searchParam.append('totalCount', 'true');

  if (searchCriteria) {
    for (let [key, value] of Object.entries(searchCriteria)) {
      if (value != null) {
        searchParam.append(key, value?.toString());
      }
    }
  }

  const { data, ...rest } = useOpenmrsFetchAll<QueueEntry>(
    `${queueEntryBaseUrl}?${searchParam.toString()}`,
    swrInfiniteConfig ? { swrInfiniteConfig } : undefined,
  );

  // Pages are fetched by offset (50 each). When an entry ends between two page fetches the
  // list shifts and the entry at the page boundary arrives twice. Duplicate rows confuse
  // React (same key) and left stray rows on screen, so keep the first copy of each entry.
  const queueEntries = useMemo(() => {
    const seen = new Set<string>();
    return (data ?? []).filter((e) => (e?.uuid && !seen.has(e.uuid) ? (seen.add(e.uuid), true) : false));
  }, [data]);

  return {
    queueEntries,
    ...rest,
  };
}

export function useQueueEntriesMetrics(searchCriteria?: QueueEntrySearchCriteria) {
  const searchParam = new URLSearchParams();
  for (let [key, value] of Object.entries(searchCriteria)) {
    if (value != null) {
      searchParam.append(key, value?.toString());
    }
  }
  const apiUrl = `${restBaseUrl}/queue-entry-metrics?` + searchParam.toString();

  const { data } = useSWR<
    {
      data: {
        count: number;
        averageWaitTime: number;
      };
    },
    Error
  >(apiUrl, openmrsFetch);

  return {
    count: data ? data?.data?.count : 0,
    averageWaitTime: data?.data?.averageWaitTime,
  };
}
