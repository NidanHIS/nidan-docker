import useSWR, { useSWRConfig } from 'swr';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  fhirBaseUrl,
  getGlobalStore,
  openmrsFetch,
  restBaseUrl,
  showSnackbar,
  useSession,
} from '@openmrs/esm-framework';

export interface ConsultQueueEntry {
  uuid: string;
  startedAt: string;
  priority?: { uuid: string; display: string };
  status?: { uuid: string; display: string };
  queue?: { display: string };
  patient: { uuid: string; display: string; person?: { display?: string } };
  visit?: { uuid: string; startDatetime: string };
}

const queueRep =
  'custom:(uuid,startedAt,priority:(uuid,display),status:(uuid,display),queue:(display),patient:(uuid,display,person:(display)),visit:(uuid,startDatetime))';

/** Open queue entries at the session location, split into this patient's entry and who is next. */
export function useConsultQueue(patientUuid: string, waitingStatusUuid: string, defaultPriorityUuid: string) {
  const session = useSession();
  const location = session?.sessionLocation?.uuid;
  // Two small requests, loaded when the chart opens (after Start) and refreshed when the
  // consultation is completed; no background polling:
  //  1. this patient's own open entries here (status chip and finishing the entry);
  //  2. the first page of waiting patients, to pick who is next (oldest come first).
  //     "Next patient" re-reads it on click, so it never opens someone already taken.
  const live = { refreshInterval: 0, revalidateOnFocus: false };
  const base = location ? `${restBaseUrl}/queue-entry?location=${location}&isEnded=false` : null;
  const own = useSWR<{ data: { results: Array<ConsultQueueEntry> } }>(
    base && patientUuid ? `${base}&patient=${patientUuid}&v=${queueRep}` : null,
    openmrsFetch,
    live,
  );
  const firstWaiting = useSWR<{ data: { results: Array<ConsultQueueEntry> } }>(
    base && waitingStatusUuid ? `${base}&status=${waitingStatusUuid}&limit=50&v=${queueRep}` : null,
    openmrsFetch,
    live,
  );
  const mutate = () => Promise.all([own.mutate(), firstWaiting.mutate()]);
  const data = own.data;
  const ownEntries = useMemo(() => own.data?.data?.results ?? [], [own.data]);
  const entries = useMemo(() => {
    const seen = new Set<string>();
    return [...ownEntries, ...(firstWaiting.data?.data?.results ?? [])].filter((e) =>
      e?.uuid && !seen.has(e.uuid) ? (seen.add(e.uuid), true) : false,
    );
  }, [ownEntries, firstWaiting.data]);
  const isUrgent = (e: ConsultQueueEntry) => !!e.priority && e.priority.uuid !== defaultPriorityUuid;
  // Same order as the doctor queue: first in, first seen (visit start, then queue time).
  const waitingOf = (list: Array<ConsultQueueEntry>) =>
    list
      .filter((e) => e.status?.uuid === waitingStatusUuid && e.patient.uuid !== patientUuid)
      .sort(
        (a, b) =>
          new Date(a.visit?.startDatetime ?? a.startedAt).getTime() -
            new Date(b.visit?.startDatetime ?? b.startedAt).getTime() ||
          new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime(),
      );
  const waiting = waitingOf(entries);
  /** Re-read the waiting list and return who is next now. */
  const fetchNext = async () => {
    const fresh = await firstWaiting.mutate();
    return waitingOf(fresh?.data?.results ?? [])[0];
  };
  return {
    mine: ownEntries[0],
    patientEntries: ownEntries,
    loaded: !!data,
    next: waiting[0],
    fetchNext,
    isWaiting: (e?: ConsultQueueEntry) => e?.status?.uuid === waitingStatusUuid,
    isUrgent,
    mutate,
  };
}

/** Allergies, active conditions and active medicines for the banner chips. */
import { isEncounterDiagnosis } from '../items/items.resource';

export function usePatientAlerts(patientUuid: string, drugOrderTypeUuid: string) {
  const allergies = useSWR<any>(
    patientUuid ? `${fhirBaseUrl}/AllergyIntolerance?patient=${patientUuid}&_count=50` : null,
    openmrsFetch,
  );
  const conditions = useSWR<any>(
    patientUuid ? `${fhirBaseUrl}/Condition?patient=${patientUuid}&clinical-status=active&_count=50` : null,
    openmrsFetch,
  );
  const meds = useSWR<any>(
    patientUuid
      ? `${restBaseUrl}/order?patient=${patientUuid}&status=ACTIVE&orderType=${drugOrderTypeUuid}&v=custom:(uuid)`
      : null,
    openmrsFetch,
  );
  const names = (bundle: any): Array<string> =>
    (bundle?.data?.entry ?? []).map(
      (e: any) => e.resource?.code?.text ?? e.resource?.code?.coding?.[0]?.display ?? '—',
    );
  return {
    loaded: !!(allergies.data && conditions.data),
    allergies: names(allergies.data),
    // The server ignores clinical-status here and also returns visit-note diagnoses.
    conditions: names({
      data: {
        entry: (conditions.data?.data?.entry ?? []).filter(
          (e: any) =>
            !isEncounterDiagnosis(e.resource) && e.resource?.clinicalStatus?.coding?.[0]?.code === 'active',
        ),
      },
    }),
    activeMeds: meds.data ? (meds.data.data?.results ?? []).length : null,
  };
}

export function waitLabel(startedAt: string) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(startedAt).getTime()) / 60000));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  if (h >= 48) return `${Math.floor(h / 24)} days`;
  return mins % 60 ? `${h} h ${mins % 60} m` : `${h} h`;
}

export function nameOf(e: ConsultQueueEntry) {
  return e.patient.person?.display ?? e.patient.display.split(' - ').pop();
}

export function chartUrl(patientUuid: string) {
  return `\${openmrsSpaBase}/patient/${patientUuid}/chart/patient-summary`;
}

/**
 * Ends this patient's open queue entries at this location once a disposition that completes
 * the consultation ("Consultation complete with / without follow up") is saved in the
 * entry's visit, so the doctor queue moves them from "In consult" to "Done".
 *
 * An entry is ended only if the completing obs was created (server time) after the entry
 * started: a patient queued again after the consult keeps the new entry. Each location has
 * one queue, so every entry passed in is the doctor's queue. Runs when the chart loads the
 * entries and whenever a workspace window (e.g. the Disposition note popup) closes.
 */
export function useEndQueueOnCompleteDisposition(
  patientUuid: string,
  entries: Array<ConsultQueueEntry>,
  questionConceptUuid: string,
  completeAnswers: Array<string>,
  onEnded: () => void,
) {
  const [checkTick, setCheckTick] = useState(0);
  const inFlight = useRef(false);
  const pending = useRef(false);
  const entryKey = entries.map((e) => e.uuid).join(',');

  useEffect(() => {
    const store = getGlobalStore<any>('workspace2');
    const names = (st: any) =>
      new Set<string>(
        (st?.openedWindows ?? []).flatMap((w: any) => (w?.openedWorkspaces ?? []).map((x: any) => x?.workspaceName)),
      );
    let before = names(store.getState());
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = store.subscribe((state) => {
      const now = names(state);
      if ([...before].some((n) => !now.has(n))) {
        // A workspace closed (maybe replaced by another): look once the save has landed.
        clearTimeout(timer);
        timer = setTimeout(() => setCheckTick((n) => n + 1), 800);
      }
      before = now;
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!entryKey || !questionConceptUuid || !completeAnswers?.length) {
      return;
    }
    if (inFlight.current) {
      pending.current = true; // run again when the current check finishes
      return;
    }
    let cancelled = false;
    inFlight.current = true;
    (async () => {
      try {
        const res = await openmrsFetch<{ results: Array<any> }>(
          `${restBaseUrl}/obs?patient=${patientUuid}&concept=${questionConceptUuid}&limit=20` +
            `&v=custom:(uuid,value:(uuid),auditInfo:(dateCreated),encounter:(visit:(uuid)))`,
        );
        const completes = (res.data?.results ?? []).filter((o) => completeAnswers.includes(o?.value?.uuid));
        const toEnd = entries.filter((e) =>
          completes.some(
            (o) =>
              e.visit?.uuid &&
              o?.encounter?.visit?.uuid === e.visit.uuid &&
              new Date(o?.auditInfo?.dateCreated).getTime() >= new Date(e.startedAt).getTime(),
          ),
        );
        if (!toEnd.length || cancelled) {
          return;
        }
        // The entries list can be stale: the post-submit queue transition (nidan-core-app)
        // may already have ended these entries a moment ago. Re-read each one and only end
        // those still open; ending an ended entry is refused by the server (400).
        const fresh = await Promise.all(
          toEnd.map((e) =>
            openmrsFetch<{ endedAt?: string | null }>(`${restBaseUrl}/queue-entry/${e.uuid}?v=custom:(uuid,endedAt)`)
              .then((r) => ({ e, open: !r.data?.endedAt }))
              .catch(() => ({ e, open: false })),
          ),
        );
        const stillOpen = fresh.filter((f) => f.open).map((f) => f.e);
        if (cancelled) {
          return;
        }
        if (!stillOpen.length) {
          onEnded(); // already finished elsewhere: just refresh
          return;
        }
        const endedAt = new Date().toISOString();
        await Promise.all(
          stillOpen.map((e) =>
            openmrsFetch(`${restBaseUrl}/queue-entry/${e.uuid}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: { endedAt },
            }),
          ),
        );
        showSnackbar({
          kind: 'success',
          title: 'Consultation complete',
          subtitle: `${nameOf(stillOpen[0])} moved to Done in the queue.`,
        });
        onEnded();
      } catch (e) {
        showSnackbar({
          kind: 'error',
          title: 'Could not finish the queue entry',
          subtitle: String((e as any)?.message ?? e),
        });
      } finally {
        inFlight.current = false;
        if (pending.current) {
          pending.current = false;
          setCheckTick((n) => n + 1);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryKey, checkTick]);
}

/**
 * Some summary widgets (e.g. Observations) do not reload after a form is saved in a
 * workspace. When a workspace window closes, revalidate this patient's encounter, visit and
 * obs requests so the page shows what was just saved.
 */
export function useRefreshChartOnWorkspaceClose(patientUuid: string) {
  const { mutate, cache } = useSWRConfig();
  useEffect(() => {
    const store = getGlobalStore<any>('workspace2');
    const count = (st: any) =>
      (st?.openedWindows ?? []).reduce((n: number, w: any) => n + (w?.openedWorkspaces?.length ?? 0), 0);
    let before = count(store.getState());
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = store.subscribe((state) => {
      const now = count(state);
      if (now < before) {
        clearTimeout(timer);
        timer = setTimeout(
          () => {
            // Walk the cache keys directly: a filter-function mutate skips the
            // infinite-list keys ("$inf$…") that useOpenmrsFetchAll widgets use.
            for (const key of cache.keys()) {
              if (key.includes(patientUuid) && /\/(encounter|visit|obs)\b|Encounter|Observation/.test(key)) {
                mutate(key);
              }
            }
          },
          600,
        );
      }
      before = now;
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [mutate, cache, patientUuid]);
}

