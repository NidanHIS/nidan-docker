import React from 'react';
import { useTranslation } from 'react-i18next';
import { SkeletonText, Tag } from '@carbon/react';
import { useConfig } from '@openmrs/esm-framework';
import type { IpdConfig } from '../../config-schema';
import { usePatientAllergies } from '../patient-ipd/use-ipd-patient';
import { formatWhen } from './kardex-card.component';
import {
  addressText,
  attributeText,
  dayOfStay,
  type BedInfo,
  type InpatientAdmission,
  providerName,
  useIpdPatient,
  visitAttributeText,
} from './ipd-summary.resource';
import styles from './ipd-summary.scss';

interface Props {
  patientUuid: string;
  admission?: InpatientAdmission;
  visit?: InpatientAdmission['visit'];
  bed?: BedInfo | null;
}

const GENDER: Record<string, string> = { M: 'Male', F: 'Female', O: 'Other', U: 'Unknown' };

/**
 * The "who and where" block of the IPD Summary: only what the ward needs about the
 * patient (identity, contacts, blood group, allergies) plus the admission itself.
 * The OPD summary (last visit, queue, chief complaint, etc.) is deliberately not repeated here.
 */
const IpdPatientDetails: React.FC<Props> = ({ patientUuid, admission, visit, bed }) => {
  const { t } = useTranslation();
  const { ipdPatientSummary } = useConfig<IpdConfig>();
  const { patient, isLoading } = useIpdPatient(patientUuid);
  const { allergies, isLoading: allergiesLoading } = usePatientAllergies(patientUuid);

  if (isLoading) return <SkeletonText paragraph lineCount={3} />;

  const person = patient?.person;
  const identifiers = patient?.identifiers ?? [];
  const attr = (name: string) =>
    attributeText(person?.attributes?.find((a) => a.attributeType?.display === name)?.value);

  const admittedAt = admission?.firstAdmissionOrTransferEncounter?.encounterDatetime ?? visit?.startDatetime;
  const day = dayOfStay(admittedAt);
  const attending =
    visitAttributeText(visit, ipdPatientSummary.attendingVisitAttribute) ||
    providerName(admission?.firstAdmissionOrTransferEncounter);
  const ward = admission?.currentInpatientLocation?.display;
  const admittedFrom = admission?.firstAdmissionOrTransferEncounter?.location?.display;

  const activeAllergies = allergies.filter(
    (a) => (a.clinicalStatus?.coding?.[0]?.code ?? 'active') === 'active',
  );

  return (
    <div className={styles.detailsWrap}>
      {/* Admission strip */}
      <section className={styles.admissionStrip} aria-label={t('admission', 'Admission')}>
        <Stat label={t('dayOfStay', 'Day of stay')} value={day ? t('dayN', 'Day {{n}}', { n: day }) : '—'} strong />
        <Stat label={t('ward', 'Ward')} value={ward ?? '—'} />
        <Stat label={t('bed', 'Bed')} value={bed?.bedNumber ?? t('noBed', 'Not assigned')} alert={!bed} />
        <Stat label={t('admitted', 'Admitted')} value={admittedAt ? formatWhen(admittedAt) : '—'} />
        <Stat label={t('attending', 'Attending doctor')} value={attending || t('notRecorded', 'Not recorded')} alert={!attending} />
        {admittedFrom && admittedFrom !== ward && <Stat label={t('admittedVia', 'Admitted via')} value={admittedFrom} />}
      </section>

      {/* Allergies: always visible, never inside an accordion */}
      <section className={styles.allergyBar} aria-label={t('allergies', 'Allergies')}>
        <span className={styles.allergyLabel}>{t('allergies', 'Allergies')}</span>
        {allergiesLoading ? (
          <span>…</span>
        ) : activeAllergies.length ? (
          activeAllergies.map((a) => (
            <Tag key={a.id} type="red" size="sm">
              {a.code?.text ?? a.code?.coding?.[0]?.display}
            </Tag>
          ))
        ) : (
          <Tag type="warm-gray" size="sm">
            {t('allergiesNotRecorded', 'Not recorded: ask and record')}
          </Tag>
        )}
      </section>

      {/* Patient essentials */}
      <section className={styles.essentials} aria-label={t('patientDetails', 'Patient details')}>
        <h5 className={styles.sectionTitle}>{t('patientDetails', 'Patient details')}</h5>
        <dl className={styles.kvWide}>
          <dt>{t('ageSex', 'Age / sex')}</dt>
          <dd>
            {person?.age != null ? `${person.age} ${t('years', 'yrs')}` : '—'} ·{' '}
            {t(GENDER[person?.gender] ?? person?.gender ?? '')}
          </dd>
          {identifiers.map((id) => (
            <React.Fragment key={id.identifierType.display + id.identifier}>
              <dt>{id.identifierType.display}</dt>
              <dd>{id.identifier}</dd>
            </React.Fragment>
          ))}
          {ipdPatientSummary.personAttributes.map((name) => (
            <React.Fragment key={name}>
              <dt>{t(name)}</dt>
              <dd className={attr(name) ? undefined : styles.missing}>{attr(name) || t('notRecorded', 'Not recorded')}</dd>
            </React.Fragment>
          ))}
          <dt>{t('address', 'Address')}</dt>
          <dd className={addressText(person?.preferredAddress) ? undefined : styles.missing}>
            {addressText(person?.preferredAddress) || t('notRecorded', 'Not recorded')}
          </dd>
          {ipdPatientSummary.visitAttributes
            .filter((name) => name !== ipdPatientSummary.attendingVisitAttribute)
            .map((name) => {
              const value = visitAttributeText(visit, name);
              return value ? (
                <React.Fragment key={name}>
                  <dt>{t(name)}</dt>
                  <dd>{value}</dd>
                </React.Fragment>
              ) : null;
            })}
        </dl>
      </section>
    </div>
  );
};

const Stat: React.FC<{ label: string; value: string; strong?: boolean; alert?: boolean }> = ({
  label,
  value,
  strong,
  alert,
}) => (
  <div className={styles.stat}>
    <span className={styles.statLabel}>{label}</span>
    <span className={[styles.statValue, strong ? styles.statStrong : '', alert ? styles.alert : ''].join(' ')}>{value}</span>
  </div>
);

export default IpdPatientDetails;
