import { useMemo } from 'react';
import useSWR from 'swr';
import { type FetchResponse, openmrsFetch, restBaseUrl, useConfig } from '@openmrs/esm-framework';
import type { IpdConfig, KardexField } from '../../config-schema';
import { fetchAllPages } from '../../utils/fetch-all-pages';

/* ── Patient essentials ──────────────────────────────────────────────────── */

interface RestPatient {
  uuid: string;
  identifiers: Array<{ identifier: string; preferred: boolean; identifierType: { display: string } }>;
  person: {
    display: string;
    gender: string;
    age: number;
    birthdate: string;
    birthdateEstimated: boolean;
    preferredAddress?: {
      display?: string;
      cityVillage?: string;
      countyDistrict?: string;
      stateProvince?: string;
      address1?: string;
    };
    attributes: Array<{ display: string; value: unknown; attributeType: { display: string } }>;
  };
}

const PATIENT_REP =
  'custom:(uuid,identifiers:(identifier,preferred,identifierType:(display)),' +
  'person:(display,gender,age,birthdate,birthdateEstimated,' +
  'preferredAddress:(display,address1,cityVillage,countyDistrict,stateProvince),' +
  'attributes:(display,value,attributeType:(display))))';

export function useIpdPatient(patientUuid?: string) {
  const { data, isLoading, error } = useSWR<FetchResponse<RestPatient>>(
    patientUuid ? `${restBaseUrl}/patient/${patientUuid}?v=${PATIENT_REP}` : null,
    openmrsFetch,
  );
  return { patient: data?.data, isLoading, error };
}

/** Person attribute value as text (handles coded/location attributes that come back as objects). */
export function attributeText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'object') return (value as { display?: string }).display ?? '';
  return String(value);
}

export function addressText(address?: RestPatient['person']['preferredAddress']): string {
  if (!address) return '';
  const parts = [address.address1, address.cityVillage, address.countyDistrict, address.stateProvince].filter(Boolean);
  return parts.length ? parts.join(', ') : (address.display ?? '');
}

/* ── Admission (emrapi) + active visit ───────────────────────────────────── */

interface EncounterLite {
  uuid: string;
  encounterDatetime: string;
  encounterType?: { display: string };
  location?: { display: string };
  encounterProviders?: Array<{ provider?: { display?: string; person?: { display?: string } } }>;
}

export interface InpatientAdmission {
  visit: {
    uuid: string;
    startDatetime: string;
    visitType?: { display: string };
    attributes?: Array<{ value: unknown; attributeType: { display: string }; voided?: boolean }>;
  };
  currentInpatientLocation?: { uuid: string; display: string };
  firstAdmissionOrTransferEncounter?: EncounterLite;
  latestAdmissionOrTransferEncounter?: EncounterLite;
  encounterAssigningToCurrentInpatientLocation?: EncounterLite;
  patient?: { uuid: string; display?: string; person?: { display?: string; gender?: string; age?: number } };
}

export function useIpdAdmission(patientUuid?: string) {
  const { data, isLoading, error, mutate } = useSWR<FetchResponse<{ results: InpatientAdmission[] }>>(
    patientUuid ? `${restBaseUrl}/emrapi/inpatient/admission?patients=${patientUuid}&v=full` : null,
    openmrsFetch,
  );
  const admission = data?.data?.results?.[0];

  // emrapi does not always include visit attributes; fetch them from the visit itself.
  const visitUuid = admission?.visit?.uuid;
  const { data: visitData } = useSWR<FetchResponse<InpatientAdmission['visit']>>(
    visitUuid
      ? `${restBaseUrl}/visit/${visitUuid}?v=custom:(uuid,startDatetime,visitType:(display),attributes:(value,voided,attributeType:(display)))`
      : null,
    openmrsFetch,
  );

  return { admission, visit: visitData?.data ?? admission?.visit, isLoading, error, mutate };
}

export function visitAttributeText(visit: InpatientAdmission['visit'] | undefined, name: string): string {
  const attr = visit?.attributes?.find((a) => !a.voided && a.attributeType?.display === name);
  return attributeText(attr?.value);
}

export function providerName(encounter?: EncounterLite): string {
  const p = encounter?.encounterProviders?.[0]?.provider;
  return p?.person?.display ?? p?.display ?? '';
}

/** Whole days since admission, counting the admission day as Day 1. */
export function dayOfStay(admittedAt?: string): number | null {
  if (!admittedAt) return null;
  const start = new Date(admittedAt);
  start.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.floor((today.getTime() - start.getTime()) / 86_400_000) + 1;
}

/* ── Nursing Kardex ──────────────────────────────────────────────────────── */

interface RestObs {
  uuid: string;
  obsDatetime: string;
  concept: { uuid: string };
  value: unknown;
  groupMembers?: RestObs[] | null;
}

interface NursingEncounter {
  uuid: string;
  encounterDatetime: string;
  form?: { name?: string };
  visit?: { uuid: string };
  obs: RestObs[];
  encounterProviders?: Array<{ provider?: { display?: string; person?: { display?: string } } }>;
}

export interface KardexValue {
  field: KardexField;
  /** Display text (multi-select answers are joined with ", ") */
  text: string;
  /** Answer concept uuids, for alert matching */
  answerUuids: string[];
  isAlert: boolean;
  recordedAt: string;
}

/** One saved nursing note: the answers it gave, for trends and history. */
export interface KardexEntry {
  uuid: string;
  at: string;
  by?: string;
  values: Record<string, KardexValue>;
}

export interface Kardex {
  values: Record<string, KardexValue>;
  /** Every nursing note of this visit, oldest first */
  entries: KardexEntry[];
  lastRecordedAt?: string;
  lastRecordedBy?: string;
  entriesThisVisit: number;
  isStale: boolean;
}

const NURSING_REP =
  'custom:(uuid,encounterDatetime,form:(name),visit:(uuid),' +
  'obs:(uuid,obsDatetime,concept:(uuid),value,groupMembers:(uuid,obsDatetime,concept:(uuid),value)),' +
  'encounterProviders:(provider:(display,person:(display))))';

function valueParts(value: unknown): { text: string; uuid?: string } {
  if (value == null) return { text: '' };
  if (typeof value === 'object') {
    const v = value as { uuid?: string; display?: string; name?: { display?: string } };
    return { text: v.name?.display ?? v.display ?? '', uuid: v.uuid };
  }
  return { text: String(value) };
}

/**
 * Builds the Kardex from the patient's "Nursing Notes" encounters in this visit.
 * Each row shows the most recent answer to its question, even if the latest
 * note skipped it, so the Kardex always reflects the newest known state.
 */
export function useKardex(patientUuid?: string, visitUuid?: string) {
  const { nursingKardex } = useConfig<IpdConfig>();
  const url =
    patientUuid && visitUuid
      ? `${restBaseUrl}/encounter?patient=${patientUuid}&visit=${visitUuid}` +
        `&encounterType=${nursingKardex.encounterTypeUuid}&order=desc&limit=50&v=${NURSING_REP}`
      : null;
  // Re-check every 15 s while the page is visible (SWR pauses when the tab is hidden), so a
  // nursing note saved from the forms panel appears without reloading the chart.
  const { data, isLoading, error, mutate } = useSWR<FetchResponse<{ results: NursingEncounter[] }>>(url, openmrsFetch, {
    refreshInterval: 15_000,
  });

  const kardex = useMemo<Kardex>(() => {
    const encounters = (data?.data?.results ?? [])
      .filter((e) => !nursingKardex.formName || e.form?.name === nursingKardex.formName)
      .filter((e) => !visitUuid || !e.visit || e.visit.uuid === visitUuid)
      .sort((a, b) => new Date(b.encounterDatetime).getTime() - new Date(a.encounterDatetime).getTime());

    const byConcept = new Map(nursingKardex.fields.map((f) => [f.conceptUuid, f]));
    const values: Record<string, KardexValue> = {};
    const entries: KardexEntry[] = [];

    for (const enc of encounters) {
      // Flatten one level of obs groups, then collect answers per concept for this encounter.
      const flat = enc.obs.flatMap((o) => (o.groupMembers?.length ? o.groupMembers : [o]));
      const perConcept = new Map<string, RestObs[]>();
      for (const o of flat) {
        if (!byConcept.has(o.concept.uuid)) continue;
        perConcept.set(o.concept.uuid, [...(perConcept.get(o.concept.uuid) ?? []), o]);
      }
      const encValues: Record<string, KardexValue> = {};
      for (const [conceptUuid, obs] of perConcept) {
        const field = byConcept.get(conceptUuid)!;
        const parts = obs.map((o) => valueParts(o.value));
        const answerUuids = parts.map((p) => p.uuid).filter(Boolean) as string[];
        encValues[field.key] = {
          field,
          text: parts
            .map((p) => p.text)
            .filter(Boolean)
            .join(', '),
          answerUuids,
          isAlert: answerUuids.some((u) => field.alertValues?.includes(u)) || isPainAlert(field, parts[0]?.text, nursingKardex.painAlertFrom),
          recordedAt: enc.encounterDatetime,
        };
        // Current state: the newest answer wins (encounters are newest first).
        if (!values[field.key]) values[field.key] = encValues[field.key];
      }
      const p = enc.encounterProviders?.[0]?.provider;
      entries.push({
        uuid: enc.uuid,
        at: enc.encounterDatetime,
        by: p?.person?.display ?? p?.display,
        values: encValues,
      });
    }
    entries.reverse();

    // A "doctor informed" record alone is not an assessment: it must not make the Kardex look current.
    const assessed = entries.filter((e) => e.values.condition || e.values.consciousness || e.values.note);
    const latestUuid = assessed[assessed.length - 1]?.uuid;
    const latest = encounters.find((e) => e.uuid === latestUuid);
    const lastRecordedAt = latest?.encounterDatetime;
    const provider = latest?.encounterProviders?.[0]?.provider;
    const ageHours = lastRecordedAt ? (Date.now() - new Date(lastRecordedAt).getTime()) / 3_600_000 : Infinity;

    return {
      values,
      entries,
      lastRecordedAt,
      lastRecordedBy: provider?.person?.display ?? provider?.display,
      entriesThisVisit: encounters.length,
      isStale: ageHours > nursingKardex.staleAfterHours,
    };
  }, [data, nursingKardex, visitUuid]);

  return { kardex, isLoading, error, mutate };
}

function isPainAlert(field: KardexField, text: string | undefined, from: number) {
  return field.key === 'pain' && Number(text) >= from;
}

/* ── Ward: everyone admitted to a location ───────────────────────────────── */

const NO_ADMISSIONS: InpatientAdmission[] = [];

export function useWardAdmissions(locationUuid?: string) {
  const { data, isLoading, error, mutate } = useSWR<InpatientAdmission[]>(
    locationUuid ? `${restBaseUrl}/emrapi/inpatient/admission?currentInpatientLocation=${locationUuid}&v=full` : null,
    fetchAllPages,
  );
  return { admissions: data ?? NO_ADMISSIONS, isLoading, error, mutate };
}

export function useAdmissionLocations() {
  const { data, isLoading } = useSWR<FetchResponse<{ results: Array<{ uuid: string; display: string }> }>>(
    `${restBaseUrl}/location?tag=Admission%20Location&v=custom:(uuid,display)`,
    openmrsFetch,
  );
  return { locations: data?.data?.results ?? [], isLoading };
}

export interface BedInfo {
  bedNumber?: string;
  bedType?: { name?: string; displayName?: string };
  physicalLocation?: { display?: string };
}

/** The patient's bed: undefined until it is known (still loading, or the request failed), null for no bed. */
export function useBedsByPatient(patientUuid?: string): BedInfo | null | undefined {
  const { data } = useSWR<FetchResponse<{ results: BedInfo[] }>>(
    patientUuid ? `${restBaseUrl}/beds?patientUuid=${patientUuid}` : null,
    openmrsFetch,
  );
  return data ? data.data?.results?.[0] ?? null : undefined;
}
