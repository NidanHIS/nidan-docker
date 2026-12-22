import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { SkeletonText } from '@carbon/react';
import { useConfig } from '@openmrs/esm-framework';
import type { IpdConfig } from '../../config-schema';
import {
  addressText,
  attributeText,
  dayOfStay,
  type BedInfo,
  type InpatientAdmission,
  providerName,
  visitAttributeText,
} from '../ipd-summary/ipd-summary.resource';
import { when } from './care-today.component';
import styles from './ipd-patient-view.scss';

type Patient = ReturnType<typeof import('../ipd-summary/ipd-summary.resource').useIpdPatient>['patient'];

/* ── 2. Patient Information ─────────────────────────────────────────────── */

export function usePatientInfoRows(
  patient: Patient,
  visit?: InpatientAdmission['visit'],
  admission?: InpatientAdmission,
) {
  const { ipdPatientSummary } = useConfig<IpdConfig>();
  return useMemo(() => {
    const person = patient?.person;
    const attr = (name: string) =>
      attributeText(person?.attributes?.find((a) => a.attributeType?.display === name)?.value);
    const attending =
      visitAttributeText(visit, ipdPatientSummary.attendingVisitAttribute) ||
      providerName(admission?.firstAdmissionOrTransferEncounter);
    const required = [
      ...ipdPatientSummary.personAttributes.map((name) => ({ label: name, value: attr(name) })),
      { label: 'Address', value: addressText(person?.preferredAddress) },
      { label: 'Attending doctor', value: attending },
    ];
    const filled = required.filter((r) => !!r.value).length;
    return { required, filled, total: required.length, attending };
  }, [patient, visit, admission, ipdPatientSummary]);
}

export const PatientInfoTab: React.FC<{
  patient: Patient;
  visit?: InpatientAdmission['visit'];
  rows: ReturnType<typeof usePatientInfoRows>;
  allergies: string[];
  allergiesLoading: boolean;
  onChart: (path: string) => void;
  onEditDetails: () => void;
}> = ({ patient, visit, rows, allergies, allergiesLoading, onChart, onEditDetails }) => {
  const { t } = useTranslation();
  const { ipdPatientSummary } = useConfig<IpdConfig>();
  const person = patient?.person;
  const visitRows = ipdPatientSummary.visitAttributes
    .filter((name) => name !== ipdPatientSummary.attendingVisitAttribute)
    .map((name) => ({ label: name, value: visitAttributeText(visit, name) }))
    .filter((r) => r.value);

  return (
    <>
      <div className={styles.tabHead}>
        <h4 className={styles.tabTitle}>{t('patientInformation', 'Patient Information')}</h4>
        <span className={styles.tabSub}>
          {t('requiredFilled', '{{filled}} of {{total}} required filled', { filled: rows.filled, total: rows.total })}
        </span>
        <div className={styles.tabActions}>
          <button className={`${styles.btn} ${styles.btnS}`} onClick={() => onChart('allergy')}>
            {t('recordAllergies', 'Record allergies')}
          </button>
          <button className={`${styles.btn} ${styles.btnP}`} onClick={onEditDetails}>
            {t('editPatientDetails', 'Edit patient details')}
          </button>
        </div>
      </div>

      <div className={styles.grid2}>
        <div className={styles.card}>
          <div className={styles.cardHead}>
            {t('whatTheWardNeeds', 'What the ward needs')}
            <span className={styles.cardHeadSub}>
              {t('fromRegistration', 'Name, ID and age come from registration.')}
            </span>
          </div>
          <div className={styles.cardBody}>
            <dl className={styles.kv}>
              {rows.required.map((r) => (
                <React.Fragment key={r.label}>
                  <dt>{t(r.label)}</dt>
                  <dd className={r.value ? undefined : styles.missing}>
                    {r.value || t('notRecorded', 'Not recorded')}
                  </dd>
                </React.Fragment>
              ))}
            </dl>
          </div>
        </div>

        <div className={styles.stack}>
          <div className={styles.card}>
            <div className={styles.cardHead}>{t('identity', 'Identity')}</div>
            <div className={styles.cardBody}>
              <dl className={styles.kv}>
                <dt>{t('ageSex', 'Age / sex')}</dt>
                <dd>
                  {person?.age != null ? `${person.age} ${t('years', 'yrs')}` : '—'} · {person?.gender}
                </dd>
                {patient?.identifiers?.map((id) => (
                  <React.Fragment key={id.identifierType.display + id.identifier}>
                    <dt>{id.identifierType.display}</dt>
                    <dd>{id.identifier}</dd>
                  </React.Fragment>
                ))}
                {visitRows.map((r) => (
                  <React.Fragment key={r.label}>
                    <dt>{t(r.label)}</dt>
                    <dd>{r.value}</dd>
                  </React.Fragment>
                ))}
              </dl>
            </div>
          </div>
          <div className={styles.card}>
            <div className={styles.cardHead}>{t('allergies', 'Allergies')}</div>
            <div className={styles.cardBody}>
              {allergiesLoading ? (
                <SkeletonText lineCount={1} />
              ) : allergies.length ? (
                <ul className={styles.list}>
                  {allergies.map((a) => (
                    <li key={a}>
                      <span className={styles.abnormal}>{a}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.empty}>{t('allergiesNotRecorded', 'Not recorded: ask and record')}</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
};

/* ── 3. Stay Information ────────────────────────────────────────────────── */

export const StayTab: React.FC<{
  admission: InpatientAdmission & {
    admissionAndTransferEncounters?: InpatientAdmission['firstAdmissionOrTransferEncounter'][];
  };
  bed?: BedInfo | null;
  attending?: string;
  onChart: (path: string) => void;
}> = ({ admission, bed, attending, onChart }) => {
  const { t } = useTranslation();
  const admittedAt = admission.firstAdmissionOrTransferEncounter?.encounterDatetime ?? admission.visit?.startDatetime;
  const day = dayOfStay(admittedAt);
  const moves = [...(admission.admissionAndTransferEncounters ?? [])].sort(
    (a, b) => new Date(a.encounterDatetime).getTime() - new Date(b.encounterDatetime).getTime(),
  );

  return (
    <>
      <div className={styles.tabHead}>
        <h4 className={styles.tabTitle}>{t('stayInformation', 'Stay Information')}</h4>
        <span className={styles.tabSub}>
          {t('admittedOn', 'Admitted {{when}}', { when: when(admittedAt) })} · {t('dayN', 'Day {{n}}', { n: day })}
        </span>
        <div className={styles.tabActions}>
          <button className={`${styles.btn} ${styles.btnS}`} onClick={() => onChart('transfer')}>
            {t('transferSwapBed', 'Move or swap bed')}
          </button>
        </div>
      </div>

      <div className={styles.grid2}>
        <div className={styles.card}>
          <div className={styles.cardHead}>
            {t('staysAndMoves', 'Stays and moves')}
            <span className={styles.cardHeadSub}>{t('nWards', '{{n}} ward(s)', { n: moves.length || 1 })}</span>
          </div>
          {moves.length === 0 ? (
            <div className={styles.cardBody}>
              <p className={styles.empty}>{t('noMoves', 'No admission or transfer recorded.')}</p>
            </div>
          ) : (
            <div className={styles.moves}>
              {moves.map((m, i) => {
                const next = moves[i + 1];
                const current = i === moves.length - 1;
                return (
                  <div key={m.uuid} className={`${styles.move} ${current ? styles.current : ''}`}>
                    <div className={styles.moveType}>
                      {m.encounterType?.display}
                      {current ? ` · ${t('current', 'current')}` : ''}
                    </div>
                    <div className={styles.moveWard}>{m.location?.display}</div>
                    <div className={styles.itemSub}>
                      {when(m.encounterDatetime)} → {next ? when(next.encounterDatetime) : t('now', 'now')}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className={styles.card}>
          <div className={styles.cardHead}>{t('now', 'Now')}</div>
          <div className={styles.cardBody}>
            <dl className={styles.kv}>
              <dt>{t('ward', 'Ward')}</dt>
              <dd>{admission.currentInpatientLocation?.display ?? '—'}</dd>
              <dt>{t('bed', 'Bed')}</dt>
              <dd className={bed ? undefined : styles.missing}>
                {bed
                  ? [bed.bedNumber, bed.bedType?.displayName ?? bed.bedType?.name].filter(Boolean).join(', ')
                  : t('noBed', 'Not assigned')}
              </dd>
              <dt>{t('attending', 'Attending')}</dt>
              <dd className={attending ? undefined : styles.missing}>
                {attending || t('notRecorded', 'Not recorded')}
              </dd>
              <dt>{t('visitType', 'Visit type')}</dt>
              <dd>{admission.visit?.visitType?.display ?? '—'}</dd>
            </dl>
          </div>
        </div>
      </div>
    </>
  );
};

/* ── 4. Discharge (readiness, view-only) ────────────────────────────────── */

export interface CheckItem {
  label: string;
  detail?: string;
  ok: boolean;
}

export const DischargeTab: React.FC<{ checks: CheckItem[]; onChart: (path: string) => void }> = ({
  checks,
  onChart,
}) => {
  const { t } = useTranslation();
  const open = checks.filter((c) => !c.ok).length;
  return (
    <>
      <div className={styles.tabHead}>
        <h4 className={styles.tabTitle}>{t('discharge', 'Discharge')}</h4>
        <span className={styles.tabSub}>
          {t('dischargeHow2', 'Two steps: write the discharge summary, then discharge the patient.')}
        </span>
        <div className={styles.tabActions}>
          <button className={`${styles.btn} ${styles.btnS}`} onClick={() => onChart('forms')}>
            {t('writeDischargeSummary', 'Write discharge summary')}
          </button>
          <button className={`${styles.btn} ${styles.btnP}`} onClick={() => onChart('discharge')}>
            {t('dischargePatient', 'Discharge patient')}
          </button>
        </div>
      </div>

      <div className={`${styles.banner} ${open ? styles.warn : styles.ok}`}>
        {open
          ? t('notReadyN', 'Not ready yet: {{n}} item(s) to finish before discharge.', { n: open })
          : t('readyToDischarge', 'Everything on the checklist is done.')}
      </div>

      <div className={styles.card}>
        <div className={styles.cardHead}>{t('readyToDischargeQ', 'Ready to discharge?')}</div>
        <div className={styles.cardBody}>
          <ul className={styles.checklist}>
            {checks.map((c) => (
              <li key={c.label}>
                <span className={`${styles.checkIcon} ${c.ok ? '' : styles.no}`}>{c.ok ? '✓' : '!'}</span>
                <span>
                  <span className={styles.checkTitle}>{c.label}</span>
                  {c.detail && <span className={styles.itemSub}> · {c.detail}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
};
