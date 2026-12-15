import useSWR from 'swr';
import { fhirBaseUrl, openmrsFetch, restBaseUrl } from '@openmrs/esm-framework';

/*
 * Data for the itemized patient summary (Robert Floyd's "itemized experience":
 * every list entry is an item that opens one consistent detail card).
 *
 * The SWR keys below are the exact keys the stock allergies, conditions and
 * medications apps use, so when their forms, delete dialogs or the order basket
 * save something, this card refreshes too.
 */

export interface AllergyItem {
  id: string;
  display: string;
  clinicalStatus?: string;
  criticality?: string;
  category?: string;
  recordedDate?: string;
  recordedBy?: string;
  recorderType?: string;
  note?: string;
  reactionToSubstance?: string;
  reactionManifestations: Array<string>;
  reactionSeverity?: string;
  lastUpdated?: string;
}

export interface ConditionItem {
  id: string;
  display: string;
  clinicalStatus: string;
  conceptId?: string;
  onsetDateTime?: string;
  abatementDateTime?: string;
  recordedDate?: string;
}

/** Same shape the stock medications app reads (its order representation). */
export interface MedicationOrder {
  uuid: string;
  orderNumber: string;
  action: string;
  dosingType: string;
  dateActivated: string;
  autoExpireDate?: string;
  dateStopped?: string;
  encounter: { uuid: string; display: string; visit?: any };
  orderer?: { uuid: string; display: string; person?: { display: string } };
  orderReasonNonCoded?: string;
  drug: { uuid: string; display: string; strength?: string; dosageForm?: { display: string; uuid: string }; concept?: any };
  dose?: number;
  doseUnits?: { uuid: string; display: string };
  frequency?: { uuid: string; display: string };
  route?: { uuid: string; display: string };
  asNeeded?: boolean;
  asNeededCondition?: string;
  quantity?: number;
  quantityUnits?: { uuid: string; display: string };
  numRefills?: number;
  dosingInstructions?: string;
  duration?: number;
  durationUnits?: { uuid: string; display: string };
}

const medRep =
  'custom:(uuid,dosingType,orderNumber,accessionNumber,patient:ref,action,careSetting:ref,previousOrder:ref,dateActivated,scheduledDate,dateStopped,autoExpireDate,orderType:ref,encounter:(uuid,display,visit),orderer:(uuid,display,person:(display)),orderReason,orderReasonNonCoded,orderType,urgency,instructions,commentToFulfiller,fulfillerStatus,drug:(uuid,display,strength,dosageForm:(display,uuid),concept),dose,doseUnits:ref,frequency:ref,asNeeded,asNeededCondition,quantity,quantityUnits:ref,numRefills,dosingInstructions,duration,durationUnits:ref,route:ref,brandName,dispenseAsWritten,concept)';

function mapAllergy(r: any): AllergyItem {
  const reaction = r?.reaction?.[0];
  return {
    id: r?.id,
    display: r?.code?.text ?? r?.code?.coding?.[0]?.display ?? '—',
    clinicalStatus: r?.clinicalStatus?.coding?.[0]?.display,
    criticality: r?.criticality,
    category: r?.category?.[0],
    recordedDate: r?.recordedDate,
    recordedBy: r?.recorder?.display,
    recorderType: r?.recorder?.type,
    note: r?.note?.[0]?.text,
    reactionToSubstance: reaction?.substance?.text,
    reactionManifestations: (reaction?.manifestation ?? []).map((m: any) => m?.text).filter(Boolean),
    reactionSeverity: reaction?.severity,
    lastUpdated: r?.meta?.lastUpdated,
  };
}

function mapCondition(r: any): ConditionItem {
  const status: string = r?.clinicalStatus?.coding?.[0]?.code ?? '';
  return {
    id: r?.id,
    display: r?.code?.coding?.[0]?.display ?? r?.code?.text ?? '—',
    clinicalStatus: status ? status.charAt(0).toUpperCase() + status.slice(1).toLowerCase() : '',
    conceptId: r?.code?.coding?.[0]?.code,
    onsetDateTime: r?.onsetDateTime,
    abatementDateTime: r?.abatementDateTime,
    recordedDate: r?.recordedDate,
  };
}

export function useAllergyItems(patientUuid: string) {
  const { data, error, isLoading, mutate } = useSWR<any>(
    patientUuid ? `${fhirBaseUrl}/AllergyIntolerance?patient=${patientUuid}` : null,
    openmrsFetch,
  );
  const items: Array<AllergyItem> = (data?.data?.entry ?? []).map((e: any) => mapAllergy(e.resource));
  return { items, error, isLoading, mutate };
}

export function isEncounterDiagnosis(resource: any) {
  return (resource?.category ?? []).some((c: any) =>
    (c?.coding ?? []).some((code: any) => code?.code === 'encounter-diagnosis'),
  );
}

export function useConditionItems(patientUuid: string) {
  const { data, error, isLoading, mutate } = useSWR<any>(
    patientUuid ? `${fhirBaseUrl}/Condition?patient=${patientUuid}&_count=100` : null,
    openmrsFetch,
  );
  // FHIR also returns visit-note diagnoses as Conditions (category "encounter-diagnosis");
  // the problem list shows only problem-list items.
  const all: Array<ConditionItem> = (data?.data?.entry ?? [])
    .filter((e: any) => !isEncounterDiagnosis(e.resource))
    .map((e: any) => mapCondition(e.resource));
  // Active first, then most recently started.
  const items = all.sort(
    (a, b) =>
      Number(b.clinicalStatus === 'Active') - Number(a.clinicalStatus === 'Active') ||
      new Date(b.onsetDateTime ?? 0).getTime() - new Date(a.onsetDateTime ?? 0).getTime(),
  );
  return { items, error, isLoading, mutate };
}

export function useActiveMedications(patientUuid: string, drugOrderTypeUuid: string) {
  const { data, error, isLoading, mutate } = useSWR<{ data: { results: Array<MedicationOrder> } }>(
    patientUuid
      ? `${restBaseUrl}/order?patient=${patientUuid}&status=ACTIVE&orderType=${drugOrderTypeUuid}&v=${medRep}`
      : null,
    openmrsFetch,
  );
  const items = [...(data?.data?.results ?? [])].sort(
    (a, b) => new Date(b.dateActivated).getTime() - new Date(a.dateActivated).getTime(),
  );
  return { items, error, isLoading, mutate };
}

/**
 * Order basket item for an existing drug order, built the same way as the
 * stock medications app (buildMedicationOrder), so the order basket, the drug
 * order form and the post step treat it exactly like one made there.
 */
export function buildMedicationOrder(order: MedicationOrder, action: 'REVISE' | 'RENEW' | 'DISCONTINUE') {
  const freeText = order.dosingType === 'org.openmrs.FreeTextDosingInstructions';
  return {
    uuid: order.uuid,
    display: order.drug.display,
    previousOrder: order.uuid,
    action,
    drug: order.drug,
    dosage: order.dose ?? null,
    unit: order.doseUnits ? { value: order.doseUnits.display, valueCoded: order.doseUnits.uuid } : null,
    frequency: order.frequency
      ? { valueCoded: order.frequency.uuid, value: order.frequency.display, frequencyPerDay: null }
      : null,
    route: order.route ? { valueCoded: order.route.uuid, value: order.route.display } : null,
    commonMedicationName: order.drug.display,
    isFreeTextDosage: freeText,
    freeTextDosage: freeText ? order.dosingInstructions : '',
    patientInstructions: !freeText ? order.dosingInstructions : '',
    asNeeded: order.asNeeded,
    asNeededCondition: order.asNeededCondition ?? null,
    startDate: action === 'DISCONTINUE' ? order.dateActivated : new Date(),
    duration: order.duration,
    durationUnit: order.durationUnits
      ? { valueCoded: order.durationUnits.uuid, value: order.durationUnits.display }
      : null,
    pillsDispensed: order.quantity,
    numRefills: order.numRefills,
    indication: order.orderReasonNonCoded,
    quantityUnits: order.quantityUnits
      ? { value: order.quantityUnits.display, valueCoded: order.quantityUnits.uuid }
      : null,
    encounterUuid: order.encounter?.uuid,
    previousOrderDateActivated: action === 'REVISE' ? order.dateActivated : undefined,
    visit: order.encounter?.visit,
  };
}

/** "1 tab · twice daily · oral" style one-liner. */
export function doseLine(o: MedicationOrder) {
  if (o.dosingType === 'org.openmrs.FreeTextDosingInstructions') return o.dosingInstructions ?? '';
  const dose = [o.dose, o.doseUnits?.display].filter((x) => x != null && x !== '').join(' ');
  return [dose, o.frequency?.display, o.route?.display, o.asNeeded ? 'as needed' : null].filter(Boolean).join(' · ');
}

export function fmtDate(d?: string) {
  if (!d) return '';
  const date = new Date(d);
  if (isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).replace(/ /g, '-');
}
