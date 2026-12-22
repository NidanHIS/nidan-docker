import React, { Suspense, useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Accordion,
  AccordionItem,
  DataTableSkeleton,
  InlineNotification,
  SkeletonText,
} from '@carbon/react';
import { usePatientChartStore } from '@openmrs/esm-patient-common-lib';
import HospitalBed from '@carbon/icons-react/es/HospitalBed';
import {
  ExtensionSlot,
  launchWorkspace2,
  useConfig,
  usePatient,
  userHasAccess,
  useSession,
  useVisit,
} from '@openmrs/esm-framework';
import Allergies from '../allergies/allergies.component';
import Conditions from '../conditions/conditions.component';
import DrugChart from '../drug-chart/drug-chart.component';
import NursingTasks from '../nursing-tasks/nursing-tasks.component';
import Vitals from '../vitals/vitals.component';
import Diagnosis from '../diagnosis/diagnosis.component';
import Treatments from '../treatments/treatments.component';
import IntakeOutput from '../intake-output/intake-output.component';
import NonMedicationTasks from '../non-medication/non-medication-tasks.component';
import { useDrugChart } from '../drug-chart/use-drug-chart';
import { usePatientBed } from './use-ipd-patient';
import { publishAuditEvent } from '../../utils/audit-event';
import IpdPatientDetails from '../ipd-summary/ipd-patient-details.component';
import KardexCard from '../ipd-summary/kardex-card.component';
import { useIpdAdmission } from '../ipd-summary/ipd-summary.resource';

import type { IpdConfig } from '../../config-schema';
import { componentKeys } from '../../constants';
import { resolveDisplayName } from '../../utils/display';
import styles from './patient-ipd-dashboard.scss';

/**
 * PatientIpdDashboard — per-patient IPD view rendered inside the O3 patient chart.
 *
 * Rendered as an O3 *extension* in `patient-ipd-slot`. Extensions run in a
 * separate React tree with no `<Router>` context, so `useParams()` would
 * always return `{}`. `usePatient()` is called without an argument so it
 * falls back to its internal `getPatientUuidFromUrl()` helper, which reads
 * the UUID from `window.location.pathname` (`/patient/{uuid}/…`).
 */
const PatientIpdDashboard: React.FC = () => {
  const { t } = useTranslation();

  const config = useConfig<IpdConfig>();
  const {
    patient,
    patientUuid: patientUuidFromHook,
    isLoading: patientLoading,
  } = usePatient();
  const patientUuid = patientUuidFromHook ?? '';
  const { activeVisit, currentVisit, isLoading: visitLoading } = useVisit(patientUuid);
  const { visitContext } = usePatientChartStore(patientUuid);
  const { bed, isLoading: bedLoading } = usePatientBed(patientUuid);
  const session = useSession();


  const visitUuid = activeVisit?.uuid;

  // userHasAccess also lets superusers / System Developer through (their privilege list is empty).
  const hasIpdAccess = !!session?.user && userHasAccess('IPD Summary', session.user);
  const { admission, visit: admissionVisit } = useIpdAdmission(patientUuid);

  const { schedules: medicationSchedules, isLoading: medsLoading, mutate: mutateMeds } =
    useDrugChart(patientUuid, visitUuid);

  const handleAddMedication = useCallback(() => {
    launchWorkspace2('add-ipd-medication', {});
    publishAuditEvent('OPENED_ADD_MEDICATION', patientUuid, visitUuid);
  }, [patientUuid, visitUuid]);

  // Publish ward-level audit on mount
  React.useEffect(() => {
    if (patientUuid && visitUuid) {
      publishAuditEvent('VIEWED_PATIENT_IPD_DASHBOARD', patientUuid, visitUuid);
    }
  }, [patientUuid, visitUuid]);

  if (patientLoading || visitLoading || bedLoading) {

    return (
      <div className={styles.skeleton}>
        <SkeletonText heading paragraph lineCount={4} />
      </div>
    );
  }

  if (!hasIpdAccess || !bed) {
    return null;
  }


  if (!patient) {
    return (
      <InlineNotification
        kind="error"
        title={t('patientNotFound', 'Patient not found')}
        subtitle={t('patientNotFoundMsg', 'Could not load patient data for UUID: {{uuid}}', {
          uuid: patientUuid,
        })}
      />
    );
  }

  if (!visitUuid) {
    return (
      <InlineNotification
        kind="warning"
        title={t('noActiveVisit', 'No active visit')}
        subtitle={t('noActiveVisitMsg', 'This patient has no active inpatient visit.')}
      />
    );
  }

  const sections = config.ipdDashboardSections
    .slice()
    .sort((a, b) => a.displayOrder - b.displayOrder);

  return (
    <main className={styles.ipdPage}>
      {/* ── Page header ─────────────────────────────────────────────── */}
      <header className={styles.pageHeader}>
        <HospitalBed size={20} className={styles.pageHeaderIcon} />
        <h4 className={styles.pageHeaderTitle}>{t('ipdSummary', 'IPD Summary')}</h4>
      </header>

      {/* ── Bed assignment banner (IPD-05) ─────────────────────────── */}
      {/* <section className={styles.bannerSection}>
        <ExtensionSlot
          name="patient-ipd-banner-slot"
          state={{ patientUuid, visitUuid }}
        />
      </section> */}

      {/* ── IPD patient details: only what the ward needs (not the OPD summary) ── */}
      <IpdPatientDetails patientUuid={patientUuid} admission={admission} visit={admissionVisit} bed={bed as any} />

      {/* ── Nursing Kardex: latest state from the Nursing Notes form ── */}
      <KardexCard patientUuid={patientUuid} visitUuid={admission?.visit?.uuid ?? visitUuid} />

      {/* ── Configurable section accordion ─────────────────────────── */}
      <section className={styles.sectionsContainer}>
        <Accordion>
          {sections.map((sec) => {
            switch (sec.componentKey) {
              case componentKeys.ALLERGIES:
                return (
                  <AccordionItem key={sec.componentKey} title={t('allergies', resolveDisplayName(sec.title))} open>
                    {/* IPD-03 */}
                    <Allergies patientUuid={patientUuid ?? ''} />
                  </AccordionItem>
                );

              case componentKeys.CONDITIONS:
                return (
                  <AccordionItem key={sec.componentKey} title={t('conditions', resolveDisplayName(sec.title))} open>
                    <Conditions patientUuid={patientUuid ?? ''} />
                  </AccordionItem>
                );

              case componentKeys.VITALS:
                return (
                  <AccordionItem key={sec.componentKey} title={t('vitals', resolveDisplayName(sec.title))} open>
                    {/* IPD-04 */}
                    <Vitals patientUuid={patientUuid ?? ''} visitUuid={visitUuid} />
                  </AccordionItem>
                );

              case componentKeys.DIAGNOSIS:
                return (
                  <AccordionItem key={sec.componentKey} title={t('diagnosis', resolveDisplayName(sec.title))} open>
                    {/* DG */}
                    <Diagnosis patientUuid={patientUuid ?? ''} />
                  </AccordionItem>
                );

              case componentKeys.TREATMENTS:
              case 'TR':
                return (
                  <AccordionItem key={sec.componentKey} title={t('treatments', resolveDisplayName(sec.title))} open>
                    <Treatments patientUuid={patientUuid ?? ''} visitUuid={visitUuid} />
                  </AccordionItem>
                );

              case componentKeys.NURSING_TASKS:
                return config.showNursingTasks ? (
                  <AccordionItem key={sec.componentKey} title={t('nursingTasks', resolveDisplayName(sec.title))} open>
                    {/* IPD-02 */}
                    <NursingTasks patientUuid={patientUuid ?? ''} visitUuid={visitUuid} />
                  </AccordionItem>
                ) : null;

              case componentKeys.DRUG_CHART:
                return config.showMedicationChart ? (
                  <AccordionItem key={sec.componentKey} title={t('drugChart', resolveDisplayName(sec.title))} open>
                    {/* IPD-01 */}
                    <Suspense fallback={<DataTableSkeleton columnCount={26} rowCount={4} />}>
                      <DrugChart
                        schedules={medicationSchedules}
                        patientUuid={patientUuid ?? ''}
                        visitUuid={visitUuid}
                        isLoading={medsLoading}
                        onAddMedication={handleAddMedication}
                        mutateTaskList={mutateMeds}
                      />
                    </Suspense>
                  </AccordionItem>
                ) : null;

              case componentKeys.INTAKE_OUTPUT:
                return config.showIntakeOutput ? (
                  <AccordionItem key={sec.componentKey} title={t('intakeOutput', resolveDisplayName(sec.title))} open>
                    <IntakeOutput patientUuid={patientUuid ?? ''} visitUuid={visitUuid} />
                  </AccordionItem>
                ) : null;

              case componentKeys.NON_MEDICATION_TASKS:
                return config.showNonMedicationTasks ? (
                  <AccordionItem
                    key={sec.componentKey}
                    title={t('nonMedicationTasks', resolveDisplayName(sec.title))}
                    open
                  >
                    <NonMedicationTasks patientUuid={patientUuid ?? ''} />
                  </AccordionItem>
                ) : null;

              default:
                /**
                 * Unknown keys (DG, TR, IO, etc.) are delegated to ExtensionSlots
                 * so other installed ESMs can contribute sections without modifying
                 * this module.
                 */
                {
                  if (!sec.componentKey) {
                    console.warn('Missing componentKey in section config:', sec);
                    return null;
                  }

                  return (
                    <AccordionItem
                      key={sec.componentKey}
                      title={t(sec.componentKey, resolveDisplayName(sec.title))}
                      open
                    >
                      <ExtensionSlot
                        name={`ipd-${sec.componentKey.toLowerCase()}-slot`}
                        state={{ patientUuid, visitUuid, config: sec.config }}
                      />
                    </AccordionItem>
                  );
                }
            }
          })}
        </Accordion>
      </section>
    </main>
  );
};

export default PatientIpdDashboard;
