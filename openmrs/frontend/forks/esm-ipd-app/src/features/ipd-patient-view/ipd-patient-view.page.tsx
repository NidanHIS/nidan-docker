import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import useSWR from 'swr';
import { BrowserRouter, Route, Routes, useParams, useSearchParams } from 'react-router-dom';
import { InlineNotification, MenuButton, MenuItem, MenuItemDivider, SkeletonText } from '@carbon/react';
import { ArrowLeft, ChevronLeft, ChevronRight, UserMultiple } from '@carbon/react/icons';
import { type FetchResponse, formatDate, navigate, openmrsFetch, restBaseUrl, useConfig } from '@openmrs/esm-framework';
import type { IpdConfig } from '../../config-schema';
import { usePatientAllergies, useNursingTasks } from '../patient-ipd/use-ipd-patient';
import { usePatientTreatments } from '../treatments/use-patient-treatments';
import { useIntakeOutput } from '../intake-output/use-intake-output';
import { useIpdVitals } from '../vitals/use-vitals';
import {
  dayOfStay,
  useBedsByPatient,
  useIpdAdmission,
  useIpdPatient,
  useKardex,
} from '../ipd-summary/ipd-summary.resource';
import type { NursingTask } from '../../types';
import { isOverdue, usePendingOrders, when } from './care-today.component';
import DoctorInformedDialog from './doctor-informed.component';
import NursingNoteDialog from './nursing-note-dialog.component';
import { openConcerns, shiftAt } from './nursing-note.resource';
import { TodayTab } from './today-tab.component';
import { type CheckItem, DischargeTab, PatientInfoTab, StayTab, usePatientInfoRows } from './ipd-view-tabs.component';
import { IPD_WORKSPACES, refreshPage, useIpdActions } from './ipd-actions';
import DrugChart from '../drug-chart/drug-chart.component';
import { useDrugChart } from '../drug-chart/use-drug-chart';
import NursingTasks from '../nursing-tasks/nursing-tasks.component';
import IntakeOutput from '../intake-output/intake-output.component';
import Treatments from '../treatments/treatments.component';
import Vitals from '../vitals/vitals.component';
import WardPatientList, { useWardList } from './ward-patient-list.component';
import skin from './ipd-skin.scss';
import styles from './ipd-patient-view.scss';

/** In-page panels opened from the action dock (staging's side rail). */
type Panel = 'medicines' | 'tasks' | 'io' | 'vitals' | null;

const PRESCRIPTIONS_ANCHOR = 'ipd-prescriptions';

/** Open the merged Medicines panel at the prescriptions list (where doses are scheduled). */
const scrollToPrescriptions = () =>
  setTimeout(
    () => document.getElementById(PRESCRIPTIONS_ANCHOR)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    50,
  );

const spaBase = () => window.getOpenmrsSpaBase().replace(/\/$/, '');

const patientUrl = (uuid: string, from?: string | null) =>
  `${spaBase()}/ipd-patient/${uuid}${from ? `?from=${encodeURIComponent(from)}` : ''}`;

/** Re-render every minute, so the clock, the shift and what is overdue stay right. */
function useMinute() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function useBackToWardUrl(currentWardUuid?: string) {
  const [params] = useSearchParams();
  return useMemo(() => {
    const from = params.get('from');
    if (from && from.startsWith(`${spaBase()}/home/ward`)) return { url: from, from };
    return { url: `${spaBase()}/home/ward${currentWardUuid ? `/${currentWardUuid}` : ''}`, from: null };
  }, [params, currentWardUuid]);
}

/** Whether a discharge note/summary form has been filled on this visit. */
function useDischargeNote(patientUuid?: string, visitUuid?: string) {
  const { data } = useSWR<
    FetchResponse<{ results: Array<{ uuid: string; encounterDatetime: string; form?: { name?: string } }> }>
  >(
    patientUuid && visitUuid
      ? `${restBaseUrl}/encounter?patient=${patientUuid}&visit=${visitUuid}&v=custom:(uuid,encounterDatetime,form:(name))`
      : null,
    openmrsFetch,
  );
  return (data?.data?.results ?? []).find((e) => /discharge/i.test(e.form?.name ?? ''));
}

const IpdPatientView: React.FC<{ onShowList?: () => void }> = ({ onShowList }) => {
  const { t } = useTranslation();
  const { patientUuid } = useParams();
  const { shiftDetails, vitalsDueAfterHours } = useConfig<IpdConfig>();
  const now = useMinute();
  const [step, setStep] = useState(0);
  const [panel, setPanel] = useState<Panel>(null);
  const [writing, setWriting] = useState(false);
  const [informing, setInforming] = useState(false);

  const { patient, isLoading: patientLoading } = useIpdPatient(patientUuid);
  const { admission, visit, isLoading: admissionLoading, mutate: mutateAdmission } = useIpdAdmission(patientUuid);
  const actions = useIpdActions(patientUuid, admission, mutateAdmission);
  const { schedules, isLoading: chartLoading, mutate: mutateChart } = useDrugChart(patientUuid, visit?.uuid);
  const bed = useBedsByPatient(patientUuid);
  const { allergies: fhirAllergies, isLoading: allergiesLoading } = usePatientAllergies(patientUuid);
  const { kardex, isLoading: kardexLoading, error: kardexError } = useKardex(patientUuid, visit?.uuid);
  const { vitals, isLoading: vitalsLoading } = useIpdVitals(patientUuid);
  const { treatmentsResponse, isLoading: medsLoading } = usePatientTreatments(visit?.uuid);
  const { orders, isLoading: ordersLoading } = usePendingOrders(patientUuid);
  const { tasks, isLoading: tasksLoading } = useNursingTasks(patientUuid);
  const { records: io, isLoading: ioLoading } = useIntakeOutput(patientUuid);
  const dischargeNote = useDischargeNote(patientUuid, visit?.uuid);
  const infoRows = usePatientInfoRows(patient, visit, admission);

  const ward = admission?.currentInpatientLocation;
  const { url: backUrl, from } = useBackToWardUrl(ward?.uuid);
  const { rows: wardList } = useWardList(ward?.uuid);

  const goTo = (to: string) => navigate({ to });
  const openChart = (path = 'ipd-summary') => goTo(`${spaBase()}/patient/${patientUuid}/chart/${path}`);

  /** Every action stays on this page: forms open in the side workspace. */
  const act = (key: string) => {
    switch (key) {
      case 'vitals':
        return actions.open(IPD_WORKSPACES.vitals);
      case 'forms':
        return actions.open(IPD_WORKSPACES.forms);
      case 'note':
        return setWriting(true);
      case 'drugChart':
        return setPanel('medicines');
      case 'vitalsChart':
        return setPanel('vitals');
      case 'visitNote':
        return actions.open(IPD_WORKSPACES.visitNote);
      case 'order':
        return actions.open(IPD_WORKSPACES.orderBasket);
      case 'allergy':
        return actions.open(IPD_WORKSPACES.allergy);
      case 'medication':
        // A drug is added to the chart from its prescription row (Medicines panel).
        setPanel('medicines');
        return scrollToPrescriptions();
      case 'task':
        return actions.open(IPD_WORKSPACES.addTask, { mutateTaskList: refreshPage });
      case 'io':
        return actions.open(IPD_WORKSPACES.intakeOutput, { patientUuid, visitUuid: visit?.uuid });
      case 'transfer':
        return actions.open(IPD_WORKSPACES.transferSwap);
      case 'discharge':
        return actions.open(IPD_WORKSPACES.discharge);
      case 'print':
        return window.print();
      default:
        return openChart(key);
    }
  };
  const recordTask = (task: NursingTask) =>
    actions.open('record-ipd-task', {
      tasks: [
        {
          uuid: task.uuid,
          name: task.name,
          status: task.status,
          isMedication: false,
          scheduledTime: task.executionPeriod?.start,
        },
      ],
      mutateTaskList: refreshPage,
    });
  const showStep = (i: number) => {
    setPanel(null);
    setStep(i);
  };

  // Previous / next patient in the ward, in the order of the list on the left
  const index = wardList.findIndex((r) => r.uuid === patientUuid);
  const openNeighbour = (delta: number) => {
    const next = wardList[(index + delta + wardList.length) % wardList.length];
    if (!next) return;
    goTo(patientUrl(next.uuid, from));
  };

  /* ── Derived status ───────────────────────────────────────────────────── */
  const admittedAt = admission?.firstAdmissionOrTransferEncounter?.encounterDatetime ?? visit?.startDatetime;
  const day = dayOfStay(admittedAt);
  const activeMeds = (treatmentsResponse?.ipdDrugOrders ?? []).filter((m) => !m.dateStopped);
  const overdueTasks = tasks.filter(isOverdue).length;
  const lastVitalAt = vitals[0]?.date;
  const vitalsStale = !lastVitalAt || Date.now() - new Date(lastVitalAt).getTime() > vitalsDueAfterHours * 3_600_000;
  const allergyNames = fhirAllergies
    .filter((a) => (a.clinicalStatus?.coding?.[0]?.code ?? 'active') === 'active')
    .map((a) => a.code?.text ?? a.code?.coding?.[0]?.display ?? '')
    .filter(Boolean);
  const shift = shiftAt(shiftDetails, now);
  const concerns = openConcerns(kardex.entries);

  const checks: CheckItem[] = [
    {
      label: t('patientInformation', 'Patient Information'),
      detail: t('requiredFilled', '{{filled}} of {{total}} required filled', {
        filled: infoRows.filled,
        total: infoRows.total,
      }),
      ok: infoRows.filled === infoRows.total,
    },
    {
      label: t('dischargeNoteWritten', 'Discharge note written'),
      detail: dischargeNote ? when(dischargeNote.encounterDatetime) : t('notWritten', 'not written'),
      ok: !!dischargeNote,
    },
    {
      label: t('noOverdueTasks', 'No overdue nursing tasks'),
      detail: overdueTasks ? t('nOverdue', '{{n}} overdue', { n: overdueTasks }) : undefined,
      ok: overdueTasks === 0,
    },
    {
      label: t('noPendingOrdersCheck', 'No pending orders'),
      detail: orders.length ? t('nPending', '{{n}} pending', { n: orders.length }) : undefined,
      ok: orders.length === 0,
    },
    {
      label: t('vitalsLastNh', 'Vitals in the last {{n}} hours', { n: vitalsDueAfterHours }),
      detail: lastVitalAt ? t('lastSet', 'last set {{when}}', { when: when(lastVitalAt) }) : t('none', 'none'),
      ok: !vitalsStale,
    },
    {
      label: t('kardexUpToDate', 'Nursing Kardex up to date'),
      detail: kardex.lastRecordedAt ? when(kardex.lastRecordedAt) : t('noNotes', 'no nursing note'),
      ok: !!kardex.lastRecordedAt && !kardex.isStale,
    },
  ];
  const openChecks = checks.filter((c) => !c.ok).length;

  const tabs: Array<{ title: string; mark?: string }> = [
    { title: t('today', 'Today') },
    {
      title: t('patientInformation', 'Patient information'),
      mark:
        infoRows.filled < infoRows.total ? t('nMissing', '{{n}} missing', { n: infoRows.total - infoRows.filled }) : '',
    },
    { title: t('stay', 'Stay') },
    { title: t('discharge', 'Discharge') },
  ];

  /* ── Render ───────────────────────────────────────────────────────────── */
  const name = patient?.person?.display ?? '';
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase())
    .join('');
  const hospitalNo =
    patient?.identifiers?.find((i) => i.preferred)?.identifier ?? patient?.identifiers?.[0]?.identifier;

  if (!admissionLoading && !admission) {
    return (
      <div className={styles.page}>
        <div className={styles.body}>
          <InlineNotification
            kind="warning"
            lowContrast
            hideCloseButton
            title={t('notAdmitted', 'Not currently admitted')}
            subtitle={t('notAdmittedMsg', 'This patient has no active inpatient admission.')}
          />
          <button className={`${styles.btn} ${styles.btnS}`} onClick={() => goTo(backUrl)}>
            <ArrowLeft size={16} /> {t('backToWard', 'Back to ward')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page} onClickCapture={actions.ensureGroup}>
      <div className={styles.pinned}>
        <header className={styles.header}>
          <div className={styles.avatar} aria-hidden>
            {initials || '—'}
          </div>
          <div className={styles.identity}>
            <div className={styles.nameRow}>
              <h3 className={styles.name}>{patientLoading ? '…' : name}</h3>
              {admission && (
                <span className={styles.bedWard}>
                  {/* undefined = not known (loading or failed): say nothing rather than "No bed" */}
                  {bed !== undefined && (
                    <b>{bed?.bedNumber ? t('bedN', 'Bed {{n}}', { n: bed.bedNumber }) : t('noBed', 'No bed')}</b>
                  )}
                  {ward?.display && <span>{ward.display}</span>}
                </span>
              )}
              {allergiesLoading ? null : allergyNames.length ? (
                <span className={`${styles.chip} ${styles.crit}`}>
                  {t('allergic', 'Allergy')}: {allergyNames.join(', ')}
                </span>
              ) : (
                <span className={`${styles.chip} ${styles.warn}`}>
                  {t('allergiesNotRecordedShort', 'Allergies not recorded')}
                  <button className={styles.chipBtn} disabled={!actions.ready} onClick={() => act('allergy')}>
                    {t('add', 'Add')}
                  </button>
                </span>
              )}
            </div>
            <div className={styles.idLine}>
              {[
                patient?.person?.age != null ? `${patient.person.age} y` : '',
                patient?.person?.gender,
                hospitalNo,
                day ? t('dayN', 'Day {{n}}', { n: day }) : '',
              ]
                .filter(Boolean)
                .join(' · ')}
              {!patientLoading && (
                <>
                  {' · '}
                  {infoRows.attending || (
                    <b className={styles.idWarn}>{t('noAttending', 'Attending doctor not recorded')}</b>
                  )}
                </>
              )}
            </div>
          </div>
          <nav className={styles.actions} aria-label={t('ipdActions', 'IPD actions')}>
            <button className={`${styles.btn} ${styles.btnP}`} disabled={!actions.ready} onClick={() => act('vitals')}>
              {t('recordVitals', 'Record vitals')}
            </button>
            <button className={`${styles.btn} ${styles.btnS}`} disabled={!actions.ready} onClick={() => act('note')}>
              {t('writeNote', 'Write note')}
            </button>
            <button
              className={`${styles.btn} ${panel === 'medicines' ? styles.btnOn : styles.btnS}`}
              onClick={() => setPanel(panel === 'medicines' ? null : 'medicines')}
            >
              {t('medicines', 'Medicines')}
              {activeMeds.length > 0 && <span className={styles.btnCount}>{activeMeds.length}</span>}
            </button>
            <button className={`${styles.btn} ${styles.btnS}`} disabled={!actions.ready} onClick={() => act('order')}>
              {t('order', 'Order')}
            </button>
            <MenuButton
              className={styles.more}
              kind="tertiary"
              size="md"
              menuAlignment="bottom-end"
              label={t('more', 'More')}
              disabled={!actions.ready}
            >
              <MenuItem label={t('addIo', 'Add intake or output')} onClick={() => act('io')} />
              <MenuItem label={t('addTask', 'Add task')} onClick={() => act('task')} />
              <MenuItem label={t('doctorNote', 'Doctor note')} onClick={() => act('visitNote')} />
              <MenuItem label={t('otherForms', 'Other forms')} onClick={() => act('forms')} />
              <MenuItem label={t('scheduleDosesItem', 'Schedule doses')} onClick={() => act('medication')} />
              <MenuItemDivider />
              <MenuItem label={t('vitalsChart', 'Vitals chart')} onClick={() => setPanel('vitals')} />
              <MenuItem label={t('ioChart', 'Intake and output chart')} onClick={() => setPanel('io')} />
              <MenuItem label={t('nursingTasks', 'Nursing tasks')} onClick={() => setPanel('tasks')} />
              <MenuItemDivider />
              <MenuItem label={t('changeBed', 'Change bed')} onClick={() => act('transfer')} />
              <MenuItem label={t('print', 'Print')} onClick={() => setTimeout(() => act('print'), 200)} />
              <MenuItem label={t('openFullChart', 'Open full chart')} onClick={() => openChart()} />
            </MenuButton>
          </nav>
        </header>

        <div className={styles.tabs}>
          {onShowList && (
            <button className={styles.showList} onClick={onShowList}>
              <UserMultiple size={16} /> {t('patients', 'Patients')}
              {wardList.length > 0 && <span className={styles.listCount}>{wardList.length}</span>}
            </button>
          )}
          <div role="tablist">
            {tabs.map((s, i) => (
              <button key={s.title} role="tab" aria-selected={!panel && step === i} onClick={() => showStep(i)}>
                {s.title}
                {s.mark && <span className={`${styles.chip} ${styles.warn}`}>{s.mark}</span>}
              </button>
            ))}
          </div>
          <span className={styles.clock}>
            {formatDate(now, { mode: 'standard', time: false, noToday: true })}
            {shift && (
              <>
                {' · '}
                <b>{t('shiftNamed', '{{name}} shift', { name: shift.name })}</b>
              </>
            )}{' '}
            {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}
          </span>
        </div>
      </div>

      <div className={styles.workArea}>
        <div className={styles.scrollArea}>
          <div className={styles.body}>
            {admissionLoading || !admission ? (
              <SkeletonText paragraph lineCount={6} />
            ) : panel ? (
              <div className={`${styles.card} ${styles.panelCard} ${skin.panel}`}>
                <button className={`${styles.btn} ${styles.btnLink} ${styles.backLink}`} onClick={() => setPanel(null)}>
                  <ArrowLeft size={16} /> {t('backTo', 'Back to {{tab}}', { tab: tabs[step].title })}
                </button>
                {panel === 'medicines' && (
                  <>
                    <section className={styles.panelSection}>
                      <div className={styles.panelSectionHead}>
                        <span className={styles.panelSectionTitle}>{t('drugChart', 'Drug chart')}</span>
                        <span className={styles.cardHeadSub}>
                          {t('drugChartSub', 'Scheduled doses this shift: give, hold or mark missed')}
                        </span>
                        <button
                          className={`${styles.btn} ${styles.btnLink} ${styles.cardHeadRight}`}
                          onClick={scrollToPrescriptions}
                        >
                          {t('scheduleDoses', '+ Schedule doses')}
                        </button>
                      </div>
                      <DrugChart
                        schedules={schedules}
                        patientUuid={patientUuid}
                        visitUuid={visit?.uuid}
                        isLoading={chartLoading}
                        onAddMedication={scrollToPrescriptions}
                        mutateTaskList={mutateChart}
                      />
                    </section>
                    <section id={PRESCRIPTIONS_ANCHOR} className={styles.panelSection}>
                      <div className={styles.panelSectionHead}>
                        <span className={styles.panelSectionTitle}>
                          {t('prescribedMedicines', 'Prescribed medicines')}
                        </span>
                        <span className={styles.cardHeadSub}>
                          {t('prescribedSub', 'Use "Add to Drug Chart" on a medicine to schedule its doses')}
                        </span>
                        <button
                          className={`${styles.btn} ${styles.btnLink} ${styles.cardHeadRight}`}
                          disabled={!actions.ready}
                          onClick={() => act('order')}
                        >
                          {t('prescribe', '+ Prescribe')}
                        </button>
                      </div>
                      <Treatments patientUuid={patientUuid} visitUuid={visit?.uuid} />
                    </section>
                  </>
                )}
                {panel === 'tasks' && <NursingTasks patientUuid={patientUuid} visitUuid={visit?.uuid} />}
                {panel === 'io' && <IntakeOutput patientUuid={patientUuid} visitUuid={visit?.uuid} />}
                {panel === 'vitals' && <Vitals patientUuid={patientUuid} visitUuid={visit?.uuid} />}
              </div>
            ) : step === 0 ? (
              <TodayTab
                patientUuid={patientUuid}
                admittedAt={admittedAt}
                ready={actions.ready}
                kardex={kardex}
                kardexLoading={kardexLoading}
                kardexError={kardexError}
                concerns={concerns}
                vitals={vitals}
                vitalsLoading={vitalsLoading}
                vitalsDue={vitalsStale}
                meds={activeMeds}
                schedules={schedules}
                orders={orders}
                ordersLoading={ordersLoading}
                tasks={tasks}
                tasksLoading={tasksLoading}
                io={io}
                ioLoading={ioLoading}
                onAct={act}
                onRecordTask={recordTask}
                onWriteNote={() => setWriting(true)}
                onDoctorInformed={() => setInforming(true)}
              />
            ) : step === 1 ? (
              <PatientInfoTab
                patient={patient}
                visit={visit}
                rows={infoRows}
                allergies={allergyNames}
                allergiesLoading={allergiesLoading}
                onChart={act}
                onEditDetails={() => goTo(`${spaBase()}/patient/${patientUuid}/edit`)}
              />
            ) : step === 2 ? (
              <StayTab admission={admission as any} bed={bed} attending={infoRows.attending} onChart={act} />
            ) : (
              <DischargeTab checks={checks} onChart={act} />
            )}
          </div>
        </div>

        <footer className={styles.footer}>
          <button className={`${styles.btn} ${styles.btnS}`} onClick={() => goTo(backUrl)}>
            <ArrowLeft size={16} />
            {ward?.display
              ? t('backToWardName', 'Back to {{ward}}', { ward: ward.display })
              : t('backToWard', 'Back to ward')}
          </button>
          {wardList.length > 1 && index >= 0 && (
            <div className={styles.footActs}>
              <button className={`${styles.btn} ${styles.btnS}`} onClick={() => openNeighbour(-1)}>
                <ChevronLeft size={16} /> {t('previous', 'Previous')}
              </button>
              <span className={styles.footSum}>
                {t('nOfM', '{{n}} of {{m}}', { n: index + 1, m: wardList.length })}
              </span>
              <button className={`${styles.btn} ${styles.btnP}`} onClick={() => openNeighbour(1)}>
                {t('nextPatient', 'Next patient')} <ChevronRight size={16} />
              </button>
            </div>
          )}
        </footer>
        {writing && (
          <NursingNoteDialog
            patientUuid={patientUuid}
            patientName={name}
            visitUuid={visit?.uuid}
            wardUuid={ward?.uuid}
            kardex={kardex}
            onClose={() => setWriting(false)}
            onOpenFullForm={() => {
              setWriting(false);
              act('forms');
            }}
          />
        )}
      </div>
      {informing && (
        <DoctorInformedDialog
          patientUuid={patientUuid}
          visitUuid={visit?.uuid}
          wardUuid={ward?.uuid}
          concerns={concerns}
          onClose={() => setInforming(false)}
        />
      )}
    </div>
  );
};

const LIST_HIDDEN = 'nidan-ipd-list-hidden';
const WIDE = '(min-width: 75rem)';
const isWide = () => window.matchMedia(WIDE).matches;

/** The ward's patients on the left, the open patient on the right. */
const IpdWorkbench: React.FC = () => {
  const { patientUuid } = useParams();
  const [params] = useSearchParams();
  const { admission } = useIpdAdmission(patientUuid);
  const [listOpen, setListOpen] = useState(() => isWide() && !localStorage.getItem(LIST_HIDDEN));

  // Follow the screen: the list sits beside the patient when wide, and opens on request when narrow.
  useEffect(() => {
    const query = window.matchMedia(WIDE);
    const follow = () => setListOpen(query.matches && !localStorage.getItem(LIST_HIDDEN));
    query.addEventListener('change', follow);
    return () => query.removeEventListener('change', follow);
  }, []);

  // Keep the ward while the next patient loads, so the list does not flash.
  const [wardUuid, setWardUuid] = useState<string>();
  const loadedWard = admission?.currentInpatientLocation?.uuid;
  useEffect(() => {
    if (loadedWard) setWardUuid(loadedWard);
  }, [loadedWard]);

  useEffect(() => {
    document.body.classList.add(skin.skin);
    return () => document.body.classList.remove(skin.skin);
  }, []);

  const showList = (show: boolean) => {
    setListOpen(show);
    if (isWide()) {
      if (show) localStorage.removeItem(LIST_HIDDEN);
      else localStorage.setItem(LIST_HIDDEN, '1');
    }
  };
  const open = (uuid: string) => {
    if (!isWide()) setListOpen(false);
    navigate({ to: patientUrl(uuid, params.get('from')) });
  };

  return (
    <div className={styles.shell}>
      {listOpen && (
        <WardPatientList patientUuid={patientUuid} wardUuid={wardUuid} onOpen={open} onHide={() => showList(false)} />
      )}
      {/* key: a new patient starts from a clean page, with no open note, panel or tab carried over */}
      <IpdPatientView key={patientUuid} onShowList={listOpen ? undefined : () => showList(true)} />
    </div>
  );
};

/** Page mounted at /ipd-patient/:patientUuid (optionally ?from=<ward url>). */
const IpdPatientViewPage: React.FC = () => (
  <BrowserRouter basename={`${spaBase()}/ipd-patient`}>
    <Routes>
      <Route path="/:patientUuid" element={<IpdWorkbench />} />
    </Routes>
  </BrowserRouter>
);

export default IpdPatientViewPage;
