import { useMemo } from 'react';
import useSWR from 'swr';
import { fhirBaseUrl, openmrsFetch, restBaseUrl } from '@openmrs/esm-framework';
import { type QueueEntry } from '../types';

/**
 * Queue entry fields the doctor queue (and its row menu modals) actually read. The stock
 * representation embeds every encounter of the visit with full obs, providers and
 * diagnoses: about 6x the payload (IPD: 1 MB vs 0.3 MB per 50 entries).
 */
export const doctorQueueRep =
  'custom:(uuid,display,queue:(uuid,display,location:(uuid,display)),status:(uuid,display),priority:(uuid,display),' +
  'priorityComment,sortWeight,startedAt,endedAt,providerWaitingFor:(uuid,display),locationWaitingFor:(uuid,display),' +
  'queueComingFrom:(uuid,display),previousQueueEntry:(uuid,startedAt),' +
  'patient:(uuid,display,person:(uuid,display,gender,age,birthdate),identifiers:(uuid,identifier,identifierType:(uuid,display))),' +
  'visit:(uuid,display,startDatetime,attributes:(uuid,display,value,attributeType:(uuid,display)),' +
  'encounters:(uuid,voided,encounterDatetime,obs:(uuid,display,obsDatetime,concept:(uuid),value))))';

/**
 * Row representation for the lists: as doctorQueueRep but without the visit's encounters
 * (~2.8 KB a row instead of ~9 KB). Reason for visit and vitals are loaded separately, only
 * for the rows on screen (useVisitTriage), so a 300-patient waiting list stays light.
 */
export const doctorQueueListRep =
  'custom:(uuid,display,queue:(uuid,display,location:(uuid,display)),status:(uuid,display),priority:(uuid,display),' +
  'priorityComment,sortWeight,startedAt,endedAt,providerWaitingFor:(uuid,display),locationWaitingFor:(uuid,display),' +
  'queueComingFrom:(uuid,display),previousQueueEntry:(uuid,startedAt),' +
  'patient:(uuid,display,person:(uuid,display,gender,age,birthdate),identifiers:(uuid,identifier,identifierType:(uuid,display))),' +
  'visit:(uuid,display,startDatetime,attributes:(uuid,display,value,attributeType:(uuid,display))))';

/** Minutes since the entry started (or until it ended). */
export function minutesWaiting(entry: QueueEntry) {
  const end = entry.endedAt ? new Date(entry.endedAt).getTime() : Date.now();
  return Math.max(0, Math.round((end - new Date(entry.startedAt).getTime()) / 60000));
}

export function formatWait(mins: number) {
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  if (h >= 48) return `${Math.floor(h / 24)} days`;
  const m = mins % 60;
  if (m === 0) return h === 1 ? '1 hour' : `${h} hours`;
  return `${h} h ${m} m`;
}

/** Start of today (local time) in the format the queue-entry search expects: "yyyy-MM-dd HH:mm:ss" (UTC). */
/**
 * Local midnight as the server expects it: "yyyy-MM-dd HH:mm:ss" in UTC (the server JVM
 * runs on UTC and rejects ISO strings with a zone marker).
 */
export function startOfTodayForServer() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

type Obs = { uuid: string; display: string; concept?: { uuid: string }; value?: unknown; obsDatetime?: string };

function allObs(entry: QueueEntry): Array<Obs> {
  const encounters = ((entry.visit as any)?.encounters ?? []).filter((e: any) => !e.voided);
  return encounters.flatMap((e: any) => (e.obs ?? []) as Array<Obs>);
}

function obsText(o: Obs) {
  if (o.value != null) return typeof o.value === 'object' ? ((o.value as any).display ?? '') : String(o.value);
  const i = o.display?.indexOf(':') ?? -1;
  return i >= 0 ? o.display.slice(i + 1).trim() : o.display;
}

/** Chief complaint recorded in the current visit, if any. */
export function reasonForVisit(entry: QueueEntry, conceptUuid: string) {
  const o = allObs(entry).find((x) => x.concept?.uuid === conceptUuid);
  return o ? obsText(o) : null;
}

export interface VitalsSummary {
  bp?: string;
  pulse?: string;
  spo2?: string;
  temp?: string;
}

/** Latest vitals recorded in the current visit. */
export function vitalsFromVisit(
  entry: QueueEntry,
  c: { systolic: string; diastolic: string; pulse: string; spo2: string; temp: string },
): VitalsSummary | null {
  const obs = allObs(entry);
  const val = (uuid: string) => {
    const o = obs.find((x) => x.concept?.uuid === uuid);
    return o ? obsText(o) : undefined;
  };
  const v: VitalsSummary = {
    bp: val(c.systolic) && val(c.diastolic) ? `${val(c.systolic)}/${val(c.diastolic)}` : undefined,
    pulse: val(c.pulse),
    spo2: val(c.spo2),
    temp: val(c.temp),
  };
  return Object.values(v).some(Boolean) ? v : null;
}

export function identifierOf(entry: QueueEntry) {
  const ids = (entry.patient as any)?.identifiers ?? [];
  return ids[0]?.identifier ?? null;
}

/** Allergies and active conditions for the "Now" card. */
export function usePatientAlerts(patientUuid?: string) {
  const allergies = useSWR<any>(
    patientUuid ? `${fhirBaseUrl}/AllergyIntolerance?patient=${patientUuid}&_count=20` : null,
    openmrsFetch,
  );
  const conditions = useSWR<any>(
    patientUuid ? `${fhirBaseUrl}/Condition?patient=${patientUuid}&clinical-status=active&_count=20` : null,
    openmrsFetch,
  );
  const visits = useSWR<any>(
    patientUuid
      ? `${restBaseUrl}/visit?patient=${patientUuid}&limit=2&v=custom:(uuid,startDatetime,visitType:(display),location:(display))`
      : null,
    openmrsFetch,
  );
  const names = (b: any) =>
    (b?.data?.entry ?? []).map((e: any) => e.resource?.code?.text ?? e.resource?.code?.coding?.[0]?.display ?? '');
  const list = visits.data?.data?.results ?? [];
  return {
    loaded: !!(allergies.data && conditions.data),
    allergies: names(allergies.data) as Array<string>,
    conditions: names(conditions.data) as Array<string>,
    lastVisit: list.length > 1 ? list[1] : null,
  };
}

export interface VisitToken {
  token: number;
  startDatetime: string;
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Token numbers from visit start order: every (non-voided) visit started at this location
 * on a given day is numbered 1, 2, 3… by its start date and time; numbering restarts each
 * day. Only visits started today or yesterday get a number. Display only, nothing is saved.
 *
 * Scale: a visit's number is the count of visits at this location from the start of its day
 * up to its own start time: one tiny count query (limit=1) per visit on screen. A number
 * never changes once given, so it is fetched once and cached for the session. (This used to
 * load every visit of the last two days every 30 s: 50 requests at 2,500 visits a day.)
 * Returns visit uuid → token.
 */
const tokenCache = new Map<string, VisitToken>();

export function useVisitTokens(
  locationUuid: string | undefined,
  visits: Array<{ uuid?: string; startDatetime?: string } | undefined>,
) {
  const now = new Date();
  const oldestNumbered = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const wanted = Array.from(
    new Map(
      visits
        .filter((v): v is { uuid: string; startDatetime: string } => !!v?.uuid && !!v?.startDatetime)
        .filter((v) => new Date(v.startDatetime) >= oldestNumbered)
        .map((v) => [v.uuid, v]),
    ).values(),
  ).sort((a, b) => a.uuid.localeCompare(b.uuid));
  const missing = wanted.filter((v) => !tokenCache.has(`${locationUuid}|${v.uuid}`));

  const { data } = useSWR(
    locationUuid && missing.length ? ['nidan-visit-tokens', locationUuid, ...missing.map((v) => v.uuid)] : null,
    async () => {
      await Promise.all(
        missing.map(async (v) => {
          const started = new Date(v.startDatetime);
          const dayStart = new Date(started.getFullYear(), started.getMonth(), started.getDate());
          const res = await openmrsFetch<{ totalCount?: number }>(
            `${restBaseUrl}/visit?location=${locationUuid}&includeInactive=true&totalCount=true&limit=1` +
              `&fromStartDate=${encodeURIComponent(dayStart.toISOString())}` +
              `&toStartDate=${encodeURIComponent(started.toISOString())}&v=custom:(uuid)`,
          );
          const n = res.data?.totalCount;
          if (typeof n === 'number' && n > 0) {
            tokenCache.set(`${locationUuid}|${v.uuid}`, { token: n, startDatetime: v.startDatetime });
          }
        }),
      );
      return Date.now();
    },
    { revalidateOnFocus: false, revalidateIfStale: false, dedupingInterval: 60000 },
  );

  const key = wanted.map((v) => v.uuid).join(',');
  return useMemo(() => {
    const map = new Map<string, VisitToken>();
    for (const v of wanted) {
      const t = tokenCache.get(`${locationUuid}|${v.uuid}`);
      if (t) map.set(v.uuid, t);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, data, locationUuid]);
}

/**
 * Reason-for-visit and vitals come from the visit's encounters. Load them only for the rows
 * on screen (≤ 25 at a time) instead of embedding every visit in every list row. Each visit
 * is fetched at most once a minute; results are shared across tabs and refreshes.
 */
const triageCache = new Map<string, { at: number; encounters: Array<any> }>();
const TRIAGE_TTL = 60000;

export function useVisitTriage(visitUuids: Array<string | undefined>) {
  const uuids = Array.from(new Set(visitUuids.filter(Boolean) as Array<string>)).sort();
  const { data } = useSWR(
    uuids.length ? ['nidan-visit-triage', ...uuids] : null,
    async () => {
      const stale = uuids.filter((u) => {
        const c = triageCache.get(u);
        return !c || Date.now() - c.at > TRIAGE_TTL;
      });
      await Promise.all(
        stale.map(async (u) => {
          const res = await openmrsFetch<{ encounters?: Array<any> }>(
            `${restBaseUrl}/visit/${u}?v=custom:(uuid,encounters:(uuid,voided,encounterDatetime,obs:(uuid,display,obsDatetime,concept:(uuid),value)))`,
          ).catch(() => null);
          if (res?.data) {
            triageCache.set(u, { at: Date.now(), encounters: res.data.encounters ?? [] });
          }
        }),
      );
      return Date.now();
    },
    { refreshInterval: TRIAGE_TTL, revalidateOnFocus: false, keepPreviousData: true },
  );
  return useMemo(() => {
    const map = new Map<string, Array<any>>();
    for (const u of uuids) {
      const c = triageCache.get(u);
      if (c) map.set(u, c.encounters);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uuids.join(','), data]);
}

/**
 * Patients finished today: the server count of today's "finished" entries plus only the
 * latest `size` of them (results come oldest first, so the newest are on the last page).
 * Two small requests whatever the day's volume, instead of loading every finished entry.
 */
export function useFinishedToday(opts: {
  location?: string;
  service?: string;
  finishedStatus?: string;
  provider?: string;
  rep: string;
  size?: number;
  refreshInterval?: number;
}) {
  const { location, service, finishedStatus, provider, rep, size = 50, refreshInterval = 15000 } = opts;
  const params = new URLSearchParams();
  if (location) params.set('location', location);
  if (service) params.set('service', service);
  if (finishedStatus) params.set('status', finishedStatus);
  if (provider) params.set('providerWaitingFor', provider);
  params.set('startedOnOrAfter', startOfTodayForServer());
  params.set('totalCount', 'true');
  const base = `${restBaseUrl}/queue-entry?${params.toString()}`;
  const count = useSWR<{ data: { totalCount?: number } }>(
    location && finishedStatus ? `${base}&limit=1&v=custom:(uuid)` : null,
    openmrsFetch,
    { refreshInterval, revalidateOnFocus: true },
  );
  const total = count.data?.data?.totalCount;
  const startIndex = typeof total === 'number' ? Math.max(0, total - size) : null;
  const page = useSWR<{ data: { results: Array<QueueEntry> } }>(
    typeof total === 'number' && total > 0 ? `${base}&limit=${size}&startIndex=${startIndex}&v=${rep}` : null,
    openmrsFetch,
    { refreshInterval, revalidateOnFocus: true, keepPreviousData: true },
  );
  return {
    total: total ?? 0,
    entries: total === 0 ? [] : page.data?.data?.results ?? [],
    isLoading: count.isLoading,
    isValidating: count.isValidating || page.isValidating,
  };
}
