import { useCallback, useEffect, useMemo } from 'react';
import useSWR, { mutate as revalidateAll } from 'swr';
import {
  type FetchResponse,
  launchWorkspace2,
  launchWorkspaceGroup2,
  fhirBaseUrl,
  openmrsFetch,
  restBaseUrl,
  useDefineAppContext,
} from '@openmrs/esm-framework';
import { useWardAdmissions } from '../ipd-summary/ipd-summary.resource';
import type { InpatientAdmission } from '../ipd-summary/ipd-summary.resource';

/**
 * Everything the IPD patient page needs to *act* on a patient without leaving it.
 *
 * The page opens the "patient-chart" workspace group itself, with the same group
 * props the patient chart uses (patient, patientUuid, visitContext). That makes the
 * chart's own workspaces work here: vitals, clinical forms (Nursing Notes), visit
 * note, order basket, allergies, and this app's drug chart / tasks / I/O forms.
 *
 * The group props also carry `wardPatient`, so the ward app's discharge and
 * bed transfer/swap workspaces (registered into this group in routes.json) work too.
 */

export const IPD_WORKSPACES = {
  vitals: 'patient-vitals-biometrics-form-workspace',
  forms: 'clinical-forms-workspace',
  visitNote: 'visit-notes-form-workspace',
  orderBasket: 'order-basket',
  allergy: 'patient-allergy-form-workspace',
  condition: 'conditions-form-workspace',
  addMedication: 'add-ipd-medication',
  addTask: 'add-ipd-task',
  taskTemplate: 'select-task-template',
  intakeOutput: 'add-intake-output-form',
  discharge: 'ipd-patient-discharge-workspace',
  transferSwap: 'ipd-patient-transfer-swap-workspace',
} as const;

interface BedLayout {
  bedId: number;
  bedUuid: string;
  bedNumber: string;
  rowNumber?: number;
  columnNumber?: number;
  status?: string;
  bedType?: { uuid: string; name: string; displayName: string };
  patients?: Array<{ uuid: string }>;
}

/**
 * When a form panel closes (e.g. after Save), re-fetch everything on the page so the
 * new vitals, I/O, tasks, orders or bed show at once. Forms come from other apps and
 * only refresh their own data, so we watch the workspace area: it has text while a
 * form is open and none once every form is closed.
 */
/** Re-fetch every SWR key (the page's and the embedded sections'). */
export const refreshPage = () => revalidateAll(() => true);

export function useRefreshWhenFormsClose() {
  useEffect(() => {
    const container = document.querySelector('#omrs-workspaces-container');
    if (!container) return;
    let wasOpen = false;
    const check = () => {
      const open = ((container as HTMLElement).innerText ?? '').trim().length > 0;
      if (wasOpen && !open) {
        // Give the server a moment to commit, then revalidate every SWR key on the page.
        setTimeout(refreshPage, 400);
      }
      wasOpen = open;
    };
    const observer = new MutationObserver(check);
    observer.observe(container, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, []);
}

/** The bed in the shape the ward app uses (`Bed`), found from the ward's bed layout. */
export function useWardBed(wardUuid?: string, patientUuid?: string) {
  const { data, mutate, isLoading, error } = useSWR<FetchResponse<{ bedLayouts: BedLayout[] }>>(
    wardUuid ? `${restBaseUrl}/admissionLocation/${wardUuid}?v=full` : null,
    openmrsFetch,
  );
  const bed = useMemo(() => {
    const l = data?.data?.bedLayouts?.find((b) => b.patients?.some((p) => p.uuid === patientUuid));
    return l
      ? {
          id: l.bedId,
          uuid: l.bedUuid,
          bedNumber: l.bedNumber,
          bedType: l.bedType,
          row: l.rowNumber,
          column: l.columnNumber,
          status: l.status,
        }
      : null;
  }, [data, patientUuid]);
  return { bed, mutate, admissionLocation: data?.data, isLoading, error };
}

/**
 * The ward app's bed swap / transfer forms read the ward from two app contexts that
 * only the ward page defines. Define them here too, from the same endpoints.
 */
function useWardContexts(
  ward: { uuid: string; display: string } | undefined,
  wardBeds: ReturnType<typeof useWardBed>,
  mutateAll: () => void,
) {
  const { admissions, isLoading: admLoading, mutate: mutateAdm } = useWardAdmissions(ward?.uuid);

  const location = useMemo(
    () => (ward ? { uuid: ward.uuid, display: ward.display, name: ward.display } : null),
    [ward],
  );
  const setLocation = useDefineAppContext('ward-location-context', {
    location,
    viewMode: 'card',
    selectedBedType: 'all',
  });

  const details = useMemo(() => {
    if (!ward) return undefined;
    const byPatient = new Map(admissions.map((a) => [a.patient?.uuid, a]));
    const bedLayouts = wardBeds.admissionLocation?.bedLayouts ?? [];
    const withBed = new Map(
      bedLayouts.flatMap((b) => (b.patients ?? []).map((p) => [p.uuid, b] as [string, BedLayout])),
    );
    const mutate = () => {
      wardBeds.mutate();
      mutateAdm();
      mutateAll();
    };
    return {
      admissionLocationResponse: {
        admissionLocation: wardBeds.admissionLocation,
        isLoading: wardBeds.isLoading,
        error: wardBeds.error,
        mutate: wardBeds.mutate,
      },
      inpatientAdmissionResponse: {
        inpatientAdmissions: admissions,
        isLoading: admLoading,
        mutate: mutateAdm,
        hasMore: false,
        loadMore: () => {},
      },
      inpatientRequestResponse: { inpatientRequests: [], isLoading: false, mutate: () => {} },
      bedLayouts,
      wardAdmittedPatientsWithBed: withBed,
      wardUnassignedPatientsList: admissions.filter((a) => !withBed.has(a.patient?.uuid)),
      inpatientAdmissionsByPatientUuid: byPatient,
      allWardPatientUuids: new Set(admissions.map((a) => a.patient?.uuid)),
      isLoading: wardBeds.isLoading || admLoading,
      mutate,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ward?.uuid, wardBeds.admissionLocation, wardBeds.isLoading, admissions, admLoading]);

  const setView = useDefineAppContext('ward-view-context', { wardPatientGroupDetails: details });

  /**
   * Another instance of these contexts can remove ours when it unmounts, and the bed
   * form is blank without them. Put them back before opening a form.
   */
  return useCallback(() => {
    setLocation(() => ({ location, viewMode: 'card', selectedBedType: 'all' }));
    setView(() => ({ wardPatientGroupDetails: details }));
  }, [setLocation, setView, location, details]);
}

export function useIpdActions(
  patientUuid: string | undefined,
  admission: InpatientAdmission | undefined,
  mutateAdmission: () => void,
) {
  // Not the framework's usePatient(): it re-reads the uuid from a /patient/<uuid> URL on
  // every route change, which this /ipd-patient/<uuid> page does not have.
  const { data: fhirData } = useSWR<FetchResponse<{ id: string; birthDate?: string }>>(
    patientUuid ? `${fhirBaseUrl}/Patient/${patientUuid}` : null,
    openmrsFetch,
  );
  const fhirPatient = fhirData?.data;
  const visit = admission?.visit;
  const ward = admission?.currentInpatientLocation;
  const wardBeds = useWardBed(ward?.uuid, patientUuid);
  const { bed, mutate: mutateBed } = wardBeds;

  const mutateVisitContext = useCallback(() => {
    mutateAdmission();
    mutateBed();
  }, [mutateAdmission, mutateBed]);

  const restoreWardContexts = useWardContexts(ward, wardBeds, mutateVisitContext);
  useRefreshWhenFormsClose();

  const groupProps = useMemo(() => {
    if (!fhirPatient || !admission || !visit) return null;
    return {
      patient: fhirPatient,
      patientUuid,
      visitContext: visit,
      mutateVisitContext,
      wardPatient: {
        patient: admission.patient,
        visit,
        bed,
        inpatientAdmission: admission,
        inpatientRequest: (admission as any).currentInpatientRequest ?? null,
      },
      relatedTransferPatients: [],
    };
    // Re-create only when the patient, visit or bed really changes, so the group
    // is not re-opened (which would prompt about open forms) on every refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fhirPatient?.id, admission?.visit?.uuid, bed?.uuid, patientUuid]);

  // Open the chart group for this patient as soon as we have the data.
  useEffect(() => {
    if (groupProps) {
      launchWorkspaceGroup2('patient-chart', groupProps);
    }
  }, [groupProps]);

  /**
   * Some ward/chart forms close the whole workspace group when they finish (e.g. a bed
   * swap). Re-open it (no-op if already open) before any click on this page, so the
   * drug chart / tasks / I-O buttons, which launch without group props, always land in
   * a group that knows the patient. Runs synchronously when no group is open.
   */
  const ensureGroup = useCallback(() => {
    if (groupProps) launchWorkspaceGroup2('patient-chart', groupProps);
  }, [groupProps]);

  const open = useCallback(
    (workspace: string, workspaceProps: object = {}) => {
      if (!groupProps) return Promise.resolve(false);
      restoreWardContexts();
      return launchWorkspace2(workspace, workspaceProps, null, groupProps);
    },
    [groupProps, restoreWardContexts],
  );

  return { ready: !!groupProps, open, ensureGroup, bed, visitUuid: visit?.uuid };
}
