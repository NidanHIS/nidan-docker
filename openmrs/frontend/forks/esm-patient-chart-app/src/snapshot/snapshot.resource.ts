import useSWR from "swr";
import { useMemo } from "react";
import {
  fhirBaseUrl,
  formatDate,
  openmrsFetch,
  restBaseUrl,
} from "@openmrs/esm-framework";

/*
 * Data for the doctor snapshot at the top of the patient summary: why the patient is here
 * today, the latest vital signs with abnormal values flagged, the last visit and recent
 * lab results. Pattern from Robert Floyd's "Building in Public" series: orientation first,
 * detail on demand. Only the fields this card shows are requested.
 */

export interface SnapshotConcepts {
  chiefComplaint: Array<string>;
  plan: Array<string>;
  systolic: string;
  diastolic: string;
  pulse: string;
  temperature: string;
  spo2: string;
  respiratoryRate: string;
  weight: string;
  height: string;
}

export interface VisitEncounter {
  uuid: string;
  encounterDatetime: string;
  encounterType?: { display: string };
  encounterProviders?: Array<{ provider?: { display: string } }>;
  diagnoses?: Array<{
    uuid: string;
    display: string;
    certainty?: string;
    rank?: number;
    voided?: boolean;
  }>;
  obs?: Array<{
    uuid: string;
    concept: { uuid: string; display: string };
    value: any;
    obsDatetime: string;
  }>;
}

export interface SnapshotVisit {
  uuid: string;
  startDatetime: string;
  stopDatetime?: string | null;
  visitType?: { display: string };
  location?: { display: string };
  encounters?: Array<VisitEncounter>;
}

const visitRep =
  "custom:(uuid,startDatetime,stopDatetime,visitType:(display),location:(display)," +
  "encounters:(uuid,encounterDatetime,encounterType:(display),encounterProviders:(provider:(display))," +
  "diagnoses:(uuid,display,certainty,rank,voided),obs:(uuid,concept:(uuid,display),value,obsDatetime)))";

/** The patient's recent visits, newest first: the open one (if any) and the one before it. */
export function useRecentVisits(patientUuid: string) {
  const { data, error, isLoading, mutate } = useSWR<{
    data: { results: Array<SnapshotVisit> };
  }>(
    patientUuid
      ? `${restBaseUrl}/visit?patient=${patientUuid}&includeInactive=true&limit=5&v=${visitRep}`
      : null,
    openmrsFetch,
  );
  const visits = useMemo(
    () =>
      [...(data?.data?.results ?? [])].sort(
        (a, b) =>
          new Date(b.startDatetime).getTime() -
          new Date(a.startDatetime).getTime(),
      ),
    [data],
  );
  const active = visits.find((v) => !v.stopDatetime);
  const previous = visits.find((v) => v !== active);
  return { active, previous, isLoading, error, mutate };
}

export function obsText(value: any): string {
  if (value == null) return "";
  if (typeof value === "object")
    return value.display ?? value.name?.display ?? "";
  return String(value);
}

/** Free-text chief complaint / reason for visit recorded in a visit, latest first. */
export function chiefComplaintOf(
  visit: SnapshotVisit | undefined,
  conceptUuids: Array<string>,
) {
  const obs = (visit?.encounters ?? [])
    .flatMap((e) => e.obs ?? [])
    .filter((o) => conceptUuids.includes(o.concept?.uuid))
    .sort(
      (a, b) =>
        new Date(b.obsDatetime).getTime() - new Date(a.obsDatetime).getTime(),
    );
  return obsText(obs[0]?.value);
}

export function diagnosesOf(visit: SnapshotVisit | undefined) {
  const seen = new Set<string>();
  return (visit?.encounters ?? [])
    .flatMap((e) => e.diagnoses ?? [])
    .filter((d) => !d.voided)
    .sort((a, b) => (a.rank ?? 9) - (b.rank ?? 9))
    .filter((d) => (seen.has(d.display) ? false : (seen.add(d.display), true)));
}

export function cliniciansOf(visit: SnapshotVisit | undefined) {
  return [
    ...new Set(
      (visit?.encounters ?? []).flatMap((e) =>
        (e.encounterProviders ?? []).map((p) => p.provider?.display),
      ),
    ),
  ]
    .filter(Boolean)
    .map((name) => String(name).split(" - ").pop());
}

export interface Reading {
  value: number;
  unit?: string;
  date: string;
  /** H / L from the server's reference range, if it sent one. */
  interpretation?: string;
  low?: number;
  high?: number;
}

function toReading(r: any): Reading | null {
  const value = r?.valueQuantity?.value;
  if (typeof value !== "number") return null;
  const range =
    r?.referenceRange?.find((x: any) =>
      x?.type?.coding?.some((c: any) => c.code === "normal"),
    ) ?? r?.referenceRange?.[0];
  return {
    value,
    unit: r?.valueQuantity?.unit,
    date: r?.effectiveDateTime ?? r?.issued,
    interpretation: r?.interpretation?.[0]?.coding?.[0]?.code,
    low: range?.low?.value,
    high: range?.high?.value,
  };
}

/** Latest and previous reading of each vital sign concept, from one FHIR request. */
export function useVitalReadings(
  patientUuid: string,
  concepts: SnapshotConcepts,
) {
  const codes = [
    concepts.systolic,
    concepts.diastolic,
    concepts.pulse,
    concepts.temperature,
    concepts.spo2,
    concepts.respiratoryRate,
    concepts.weight,
    concepts.height,
  ].filter(Boolean);
  const { data, error, isLoading } = useSWR<any>(
    patientUuid
      ? `${fhirBaseUrl}/Observation?subject:Patient=${patientUuid}&code=${codes.join(",")}&_summary=data&_sort=-date&_count=100`
      : null,
    openmrsFetch,
  );
  const byConcept = useMemo(() => {
    const map: Record<string, Array<Reading>> = {};
    for (const e of data?.data?.entry ?? []) {
      const r = e.resource;
      const code = r?.code?.coding?.find((c: any) =>
        codes.includes(c.code),
      )?.code;
      const reading = code && toReading(r);
      if (reading) (map[code] ??= []).push(reading);
    }
    for (const k of Object.keys(map)) {
      map[k].sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
      );
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  return { byConcept, isLoading, error };
}

export interface LabResult {
  id: string;
  name: string;
  value: string;
  unit?: string;
  date: string;
  flag?: "high" | "low" | "abnormal";
  /** The test's value before this one (an earlier result), so the doctor sees the direction. */
  previous?: { value: string; date: string };
}

/** Most recent lab results (numeric or coded), newest first. */
export function useRecentLabResults(patientUuid: string, count = 6) {
  const { data, error, isLoading } = useSWR<any>(
    patientUuid
      ? `${fhirBaseUrl}/Observation?subject:Patient=${patientUuid}&category=laboratory&_sort=-date&_count=200`
      : null,
    openmrsFetch,
  );
  const results = useMemo<Array<LabResult>>(() => {
    const out: Array<LabResult> = [];
    for (const e of data?.data?.entry ?? []) {
      const r = e.resource;
      if (r?.hasMember?.length) continue; // panels: show their members instead
      const q = r?.valueQuantity;
      const value =
        q?.value != null
          ? String(q.value)
          : (r?.valueCodeableConcept?.text ??
            r?.valueCodeableConcept?.coding?.[0]?.display ??
            r?.valueString);
      if (value == null || value === "") continue;
      const code = r?.interpretation?.[0]?.coding?.[0]?.code as
        string | undefined;
      const range = r?.referenceRange?.[0];
      let flag: LabResult["flag"];
      if (code && /^(H|HH|HU)$/.test(code)) flag = "high";
      else if (code && /^(L|LL|LU)$/.test(code)) flag = "low";
      else if (code && /^(A|AA)$/.test(code)) flag = "abnormal";
      else if (
        q?.value != null &&
        range?.high?.value != null &&
        q.value > range.high.value
      )
        flag = "high";
      else if (
        q?.value != null &&
        range?.low?.value != null &&
        q.value < range.low.value
      )
        flag = "low";
      out.push({
        id: r.id,
        name: r?.code?.text ?? r?.code?.coding?.[0]?.display ?? "—",
        value,
        unit: q?.unit,
        date: r?.effectiveDateTime ?? r?.issued,
        flag,
      });
    }
    // One row per test (its latest value), abnormal first so a high WBC is never pushed
    // below six normal indices; within each group, newest first.
    const seen = new Set<string>();
    const latest = out
      .filter((r) => (seen.has(r.name) ? false : (seen.add(r.name), true)))
      .map((r) => {
        // Previous = the newest earlier result of the same test (results arrive newest first).
        const at = new Date(r.date).getTime();
        const prev = out.find(
          (x) => x.name === r.name && new Date(x.date).getTime() < at,
        );
        return prev
          ? { ...r, previous: { value: prev.value, date: prev.date } }
          : r;
      });
    return latest
      .map((r, i) => ({ r, i }))
      .sort((a, b) => Number(!!b.r.flag) - Number(!!a.r.flag) || a.i - b.i)
      .slice(0, count)
      .map(({ r }) => r);
  }, [data, count]);
  return { results, isLoading, error };
}

/*
 * Simple adult reference limits, used only when the server sends no reference range for a
 * vital sign. They decide the amber "check" highlight, not any clinical rule.
 */
export const defaultLimits: Record<string, { low?: number; high?: number }> = {
  systolic: { low: 90, high: 139 },
  diastolic: { low: 60, high: 89 },
  pulse: { low: 60, high: 100 },
  temperature: { low: 35, high: 37.5 },
  spo2: { low: 95 },
  respiratoryRate: { low: 12, high: 20 },
};

export function isFahrenheit(unit?: string) {
  return !!unit && /f/i.test(unit) && !/c/i.test(unit.replace(/deg/i, ""));
}

/** Unit to show: the server's unit when it sends one (e.g. °F for temperature), else the default. */
export function unitLabel(reading: Reading | undefined, fallback: string) {
  const u = reading?.unit?.trim();
  if (!u) return fallback;
  if (/^(deg\s*)?f$|°f|fahrenheit/i.test(u)) return "°F";
  if (/^(deg\s*)?c$|°c|celsius/i.test(u)) return "°C";
  return u;
}

export function flagOf(
  reading: Reading | undefined,
  key: string,
): "high" | "low" | undefined {
  if (!reading) return undefined;
  if (reading.interpretation && /^(H|HH|HU)$/.test(reading.interpretation))
    return "high";
  if (reading.interpretation && /^(L|LL|LU)$/.test(reading.interpretation))
    return "low";
  const limits =
    key === "temperature" && isFahrenheit(reading.unit)
      ? { low: 95, high: 99.5 }
      : defaultLimits[key];
  const low = reading.low ?? limits?.low;
  const high = reading.high ?? limits?.high;
  if (high != null && reading.value > high) return "high";
  if (low != null && reading.value < low) return "low";
  return undefined;
}

/**
 * Date in the system's own format (the framework's formatDate: user's locale, "Today, 09:05 PM"
 * for today, and the configured calendar, e.g. "15-Nov-2026 (BS 2083-07-29)"), so the card reads
 * the same as the rest of the chart and follows the user's language.
 */
export function relDate(d?: string) {
  if (!d) return "";
  return formatDate(new Date(d));
}

/** Free-text plan / clinical note written in a visit (latest wins): "what did we decide last time". */
export function planOf(
  visit: SnapshotVisit | undefined,
  conceptUuids: Array<string>,
) {
  return chiefComplaintOf(visit, conceptUuids);
}

export interface PendingOrder {
  uuid: string;
  display: string;
  orderNumber?: string;
  dateActivated: string;
  urgency?: string;
  fulfillerStatus?: string | null;
  orderType?: { uuid: string; display: string };
}

const orderRep =
  "custom:(uuid,display,orderNumber,dateActivated,urgency,fulfillerStatus,orderType:(uuid,display))";

/**
 * Tests ordered but not yet reported (lab, imaging, procedures…): every active order that is
 * not a drug order and that the lab / radiology has not marked COMPLETED. Oldest first, since
 * the longest-waiting test is the one most likely to be forgotten.
 */
export function usePendingTests(
  patientUuid: string,
  drugOrderTypeUuid: string,
) {
  const { data, error, isLoading } = useSWR<{
    data: { results: Array<PendingOrder> };
  }>(
    patientUuid
      ? `${restBaseUrl}/order?patient=${patientUuid}&status=ACTIVE&v=${orderRep}`
      : null,
    openmrsFetch,
  );
  const items = useMemo(
    () =>
      (data?.data?.results ?? [])
        .filter(
          (o) =>
            o.orderType?.uuid !== drugOrderTypeUuid &&
            !["COMPLETED", "EXCEPTION", "DECLINED"].includes(
              o.fulfillerStatus ?? "",
            ),
        )
        .sort(
          (a, b) =>
            new Date(a.dateActivated).getTime() -
            new Date(b.dateActivated).getTime(),
        ),
    [data, drugOrderTypeUuid],
  );
  return { items, error, isLoading };
}

export interface ImagingConfig {
  impressionConcept: string;
  findingsConcept: string;
  orderTypeUuid: string;
  viewerUrl: string;
}

export interface ImagingReport {
  date: string;
  test?: string;
  /** PACS study id on the order, set once images are uploaded; opens them in the viewer. */
  accessionNumber?: string;
  impression?: string;
  findings?: string;
}

/**
 * The latest radiology report: its impression (the one line a doctor reads) and findings,
 * from the report form's free-text concepts. The report form does not link the order, so the
 * test name comes from the newest completed imaging order made before the report.
 */
export function useLatestImagingReport(
  patientUuid: string,
  cfg: ImagingConfig,
) {
  const concept = cfg.impressionConcept || cfg.findingsConcept;
  const { data, isLoading } = useSWR<any>(
    patientUuid && concept
      ? `${restBaseUrl}/obs?patient=${patientUuid}&concept=${concept}&limit=1&v=custom:(obsDatetime,encounter:(obs:(concept:(uuid),value)))`
      : null,
    openmrsFetch,
  );
  const { data: orders } = useSWR<any>(
    patientUuid && concept && cfg.orderTypeUuid
      ? `${restBaseUrl}/order?patient=${patientUuid}&orderType=${cfg.orderTypeUuid}&v=custom:(display,dateActivated,fulfillerStatus,accessionNumber)`
      : null,
    openmrsFetch,
  );
  const report = useMemo<ImagingReport | undefined>(() => {
    const o = data?.data?.results?.[0];
    if (!o) return undefined;
    const obs = o.encounter?.obs ?? [];
    const text = (uuid: string) =>
      uuid
        ? obsText(obs.find((x: any) => x.concept?.uuid === uuid)?.value)
        : "";
    const reportAt = new Date(o.obsDatetime).getTime();
    const order = (orders?.data?.results ?? [])
      .filter(
        (x: any) =>
          x.fulfillerStatus === "COMPLETED" &&
          new Date(x.dateActivated).getTime() <= reportAt,
      )
      .sort(
        (a: any, b: any) =>
          new Date(b.dateActivated).getTime() -
          new Date(a.dateActivated).getTime(),
      )[0];
    return {
      date: o.obsDatetime,
      test: order?.display,
      accessionNumber: order?.accessionNumber || undefined,
      impression: text(cfg.impressionConcept) || undefined,
      findings: text(cfg.findingsConcept) || undefined,
    };
  }, [data, orders, cfg.impressionConcept, cfg.findingsConcept]);
  return { report, isLoading: !!concept && isLoading };
}
