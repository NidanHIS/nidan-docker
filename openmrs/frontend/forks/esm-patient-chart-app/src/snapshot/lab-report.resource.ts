import useSWR from "swr";
import { useMemo } from "react";
import { fhirBaseUrl, openmrsFetch, restBaseUrl } from "@openmrs/esm-framework";
import { obsText } from "./snapshot.resource";

/*
 * Lab report for the doctor (NidanEHR): every resulted test grouped the way the lab issues it
 * (one block per test order, e.g. CBC with its components), each value with its unit and the
 * normal range the lab uses, so the doctor reads the same reference the printed report carries.
 *
 * Results are grouped by the order the lab linked them to (REST encounters → obs.order). Results
 * that came in without an order link (e.g. an OpenELIS sync into a "Lab Results" encounter) are
 * grouped per encounter under the test they belong to in the lab catalogue (a concept set of
 * departments → tests → components, `doctorSnapshot.labCatalogueConcept`); anything the catalogue
 * does not place falls under the encounter's type. Units, normal ranges and High/Low come from
 * FHIR (one Observation per obs, same id), which also decides which obs are lab results at all.
 */

export interface LabReportRow {
  id: string;
  name: string;
  value: string;
  unit?: string;
  range?: string;
  flag?: "high" | "low" | "abnormal";
}

export interface LabReportTest {
  key: string;
  name: string;
  orderNumber?: string;
  orderer?: string;
  date: string;
  rows: Array<LabReportRow>;
}

interface RestObs {
  uuid: string;
  obsDatetime: string;
  concept: { uuid: string; display: string };
  value: any;
  order?: {
    uuid: string;
    display: string;
    orderNumber?: string;
    dateActivated?: string;
    orderer?: { display: string };
  } | null;
  groupMembers?: Array<RestObs> | null;
}

const encounterRep =
  "custom:(uuid,encounterDatetime,encounterType:(display),obs:(uuid,obsDatetime,concept:(uuid,display),value," +
  "order:(uuid,display,orderNumber,dateActivated,orderer:(display))," +
  "groupMembers:(uuid,obsDatetime,concept:(uuid,display),value)))";

const catalogueRep =
  "custom:(uuid,setMembers:(uuid,display,set,setMembers:(uuid,display,set,setMembers:(uuid))))";

/** component concept uuid → the catalogue tests (name) that list it; a plain test lists itself. */
function useLabCatalogue(catalogueConceptUuid?: string) {
  const { data } = useSWR<any>(
    catalogueConceptUuid
      ? `${restBaseUrl}/concept/${catalogueConceptUuid}?v=${catalogueRep}`
      : null,
    openmrsFetch,
  );
  return useMemo(() => {
    const map = new Map<string, Array<{ uuid: string; name: string }>>();
    const add = (component: string, test: { uuid: string; name: string }) => {
      const list = map.get(component) ?? [];
      if (!list.some((x) => x.uuid === test.uuid)) list.push(test);
      map.set(component, list);
    };
    // The catalogue may list departments (Haematology → CBC → Hb) or tests directly.
    const walkTest = (c: any) => {
      const test = { uuid: c.uuid, name: c.display };
      if (c.set && c.setMembers?.length) {
        for (const m of c.setMembers) add(m.uuid, test);
      } else add(c.uuid, test);
    };
    for (const d of data?.data?.setMembers ?? []) {
      const isDepartment =
        d.set && (d.setMembers ?? []).some((m: any) => m.set);
      if (isDepartment) (d.setMembers ?? []).forEach(walkTest);
      else if (d.set) {
        // A set of plain tests (department) or a panel: treat members as tests.
        for (const m of d.setMembers ?? []) walkTest(m);
      } else walkTest(d);
    }
    return map;
  }, [data]);
}

export function useLabReport(
  patientUuid: string,
  encounterTypeUuid?: string,
  catalogueConceptUuid?: string,
) {
  const catalogue = useLabCatalogue(catalogueConceptUuid);
  const {
    data: enc,
    isLoading: encLoading,
    error,
  } = useSWR<any>(
    patientUuid
      ? `${restBaseUrl}/encounter?patient=${patientUuid}${
          encounterTypeUuid ? `&encounterType=${encounterTypeUuid}` : ""
        }&limit=100&v=${encounterRep}`
      : null,
    openmrsFetch,
  );
  const { data: fhir, isLoading: fhirLoading } = useSWR<any>(
    patientUuid
      ? `${fhirBaseUrl}/Observation?subject:Patient=${patientUuid}&category=laboratory&_count=500`
      : null,
    openmrsFetch,
  );

  const tests = useMemo<Array<LabReportTest>>(() => {
    const byId = new Map<string, any>();
    for (const e of fhir?.data?.entry ?? [])
      byId.set(e.resource?.id, e.resource);

    const row = (o: RestObs): LabReportRow | undefined => {
      const value = obsText(o.value);
      if (value === "") return undefined;
      const f = byId.get(o.uuid);
      return {
        id: o.uuid,
        name: o.concept?.display ?? "—",
        value,
        unit: f?.valueQuantity?.unit,
        range: rangeText(f),
        flag: flagText(f),
      };
    };

    const out: Array<LabReportTest> = [];
    for (const e of enc?.data?.results ?? []) {
      const unlinked: Array<RestObs> = [];
      for (const o of (e.obs ?? []) as Array<RestObs>) {
        if (!o.order) {
          // A lab result with no order link: placed by the catalogue below.
          const isLab =
            byId.has(o.uuid) ||
            (o.groupMembers ?? []).some((m) => byId.has(m.uuid));
          if (isLab) unlinked.push(o);
          continue;
        }
        const rows = o.groupMembers?.length
          ? o.groupMembers.map(row).filter(Boolean)
          : [row(o)].filter(Boolean);
        if (!rows.length) continue;
        out.push({
          key: o.uuid,
          name: o.order.display ?? o.concept?.display,
          orderNumber: o.order.orderNumber,
          orderer: o.order.orderer?.display,
          date: o.obsDatetime ?? e.encounterDatetime,
          // A single-value test (CRP) repeats its own name: leave the component blank.
          rows: o.groupMembers?.length
            ? (rows as Array<LabReportRow>)
            : (rows as Array<LabReportRow>).map((r) => ({ ...r, name: "" })),
        });
      }
      out.push(...groupUnlinked(e, unlinked, row, catalogue));
    }
    return out.sort(
      (a, b) =>
        new Date(b.date).getTime() - new Date(a.date).getTime() ||
        a.name.localeCompare(b.name),
    );
  }, [enc, fhir, catalogue]);

  /** Days that have results, newest first (yyyy-mm-dd, local time). */
  const days = useMemo(
    () => [...new Set(tests.map((x) => dayKey(x.date)))],
    [tests],
  );

  return { tests, days, isLoading: encLoading || fhirLoading, error };
}

/**
 * Results of one encounter that carry no order: a group obs is its own test; single values go
 * to the catalogue test that lists the most of this encounter's values (so Hb lands in CBC when
 * the CBC came in, not in a stand-alone Hb test); the rest go under the encounter's type.
 */
function groupUnlinked(
  e: any,
  obs: Array<RestObs>,
  row: (o: RestObs) => LabReportRow | undefined,
  catalogue: Map<string, Array<{ uuid: string; name: string }>>,
): Array<LabReportTest> {
  const out: Array<LabReportTest> = [];
  const singles: Array<RestObs> = [];
  for (const o of obs) {
    if (o.groupMembers?.length) {
      const rows = o.groupMembers
        .map(row)
        .filter(Boolean) as Array<LabReportRow>;
      if (rows.length)
        out.push({
          key: o.uuid,
          name: o.concept?.display,
          date: o.obsDatetime ?? e.encounterDatetime,
          rows,
        });
    } else singles.push(o);
  }
  const score = new Map<string, number>();
  for (const o of singles)
    for (const t of catalogue.get(o.concept?.uuid) ?? [])
      score.set(t.uuid, (score.get(t.uuid) ?? 0) + 1);

  const blocks = new Map<string, { name: string; obs: Array<RestObs> }>();
  for (const o of singles) {
    const best = (catalogue.get(o.concept?.uuid) ?? []).reduce<
      { uuid: string; name: string } | undefined
    >(
      (a, t) =>
        !a || (score.get(t.uuid) ?? 0) > (score.get(a.uuid) ?? 0) ? t : a,
      undefined,
    );
    const key = best?.uuid ?? "_other";
    const name = best?.name ?? e.encounterType?.display ?? "—";
    const b = blocks.get(key) ?? { name, obs: [] };
    b.obs.push(o);
    blocks.set(key, b);
  }
  for (const [key, b] of blocks) {
    const rows = b.obs.map(row).filter(Boolean) as Array<LabReportRow>;
    if (!rows.length) continue;
    // A test that is its own single value (CRP) repeats its name: leave the component blank.
    const selfNamed = rows.length === 1 && b.obs[0].concept?.uuid === key;
    out.push({
      key: `${e.uuid}:${key}`,
      name: b.name,
      date: b.obs[0].obsDatetime ?? e.encounterDatetime,
      rows: selfNamed ? rows.map((r) => ({ ...r, name: "" })) : rows,
    });
  }
  return out;
}

export function dayKey(d: string) {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(
    x.getDate(),
  ).padStart(2, "0")}`;
}

function rangeText(f: any): string | undefined {
  const ranges: Array<any> = f?.referenceRange ?? [];
  const normal =
    ranges.find((r) => r?.type?.coding?.[0]?.code === "normal") ??
    ranges.find((r) => !r?.type);
  if (!normal) return undefined;
  const lo = normal.low?.value;
  const hi = normal.high?.value;
  const unit = f?.valueQuantity?.unit ? ` ${f.valueQuantity.unit}` : "";
  if (lo != null && hi != null) return `${lo} – ${hi}${unit}`;
  if (hi != null) return `≤ ${hi}${unit}`;
  if (lo != null) return `≥ ${lo}${unit}`;
  return normal.text;
}

function flagText(f: any): LabReportRow["flag"] {
  const code = f?.interpretation?.[0]?.coding?.[0]?.code as string | undefined;
  if (code && /^(H|HH|HU)$/.test(code)) return "high";
  if (code && /^(L|LL|LU)$/.test(code)) return "low";
  if (code && /^(A|AA)$/.test(code)) return "abnormal";
  const v = f?.valueQuantity?.value;
  const normal = (f?.referenceRange ?? []).find(
    (r: any) => r?.type?.coding?.[0]?.code === "normal",
  );
  if (v != null && normal?.high?.value != null && v > normal.high.value)
    return "high";
  if (v != null && normal?.low?.value != null && v < normal.low.value)
    return "low";
  return undefined;
}
