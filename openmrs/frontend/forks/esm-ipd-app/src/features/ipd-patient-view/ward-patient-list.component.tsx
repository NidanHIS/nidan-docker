import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import useSWR from 'swr';
import { SkeletonText } from '@carbon/react';
import { ChevronLeft, Search } from '@carbon/react/icons';
import { fhirBaseUrl, useConfig } from '@openmrs/esm-framework';
import type { IpdConfig } from '../../config-schema';
import { fetchAllPages } from '../../utils/fetch-all-pages';
import {
  dayOfStay,
  type InpatientAdmission,
  useAdmissionLocations,
  useWardAdmissions,
} from '../ipd-summary/ipd-summary.resource';
import { useWardBed } from './ipd-actions';
import styles from './ward-patient-list.scss';

export interface WardRow {
  uuid: string;
  name: string;
  identifier: string;
  ageSex: string;
  bed: string;
  day?: number;
}

const toRow = (a: InpatientAdmission, bed: string): WardRow => {
  const [identifier, ...rest] = (a.patient?.display ?? '').split(' - ');
  const person = a.patient?.person;
  return {
    uuid: a.patient?.uuid,
    name: person?.display ?? rest.join(' - '),
    identifier: rest.length ? identifier : '',
    ageSex: [person?.age != null ? `${person.age} y` : '', person?.gender].filter(Boolean).join(' · '),
    bed,
    day: dayOfStay(a.firstAdmissionOrTransferEncounter?.encounterDatetime ?? a.visit?.startDatetime) || undefined,
  };
};

/** Everyone admitted to a ward, in bed order; patients without a bed come last. */
export function useWardList(wardUuid?: string) {
  const { admissions, isLoading, error } = useWardAdmissions(wardUuid);
  const { admissionLocation } = useWardBed(wardUuid);
  const rows = useMemo(() => {
    const beds = new Map(
      (admissionLocation?.bedLayouts ?? []).flatMap((b) =>
        (b.patients ?? []).map((p) => [p.uuid, b.bedNumber] as [string, string]),
      ),
    );
    return admissions
      .filter((a) => a.patient?.uuid)
      .map((a) => toRow(a, beds.get(a.patient.uuid) ?? ''))
      .sort(
        (a, b) =>
          Number(!a.bed) - Number(!b.bed) ||
          a.bed.localeCompare(b.bed, undefined, { numeric: true }) ||
          a.name.localeCompare(b.name),
      );
  }, [admissions, admissionLocation]);
  return { rows, isLoading, error };
}

const HOUR = 3_600_000;

/** Patients per request, so a big ward's ids still fit in a URL. */
const CHUNK = 50;

interface VitalObs {
  subject?: { reference?: string };
  effectiveDateTime?: string;
}

/** Patients with no pulse or blood pressure recorded inside the vitals window (asked for the whole ward at once). */
function useVitalsDue(rows: WardRow[]) {
  const { concepts, vitalsDueAfterHours } = useConfig<IpdConfig>();
  const ids = rows.map((r) => r.uuid).join(',');
  // Fixed per set of patients, so the request stays the same between renders; `cutoff` below moves with time.
  const since = useMemo(
    () => (ids ? new Date(Date.now() - vitalsDueAfterHours * HOUR).toISOString() : ''),
    [ids, vitalsDueAfterHours],
  );
  const { data } = useSWR<VitalObs[]>(
    ids ? ['ipd-ward-vitals', ids, since] : null,
    async () => {
      const all = ids.split(',');
      const chunks = Array.from({ length: Math.ceil(all.length / CHUNK) }, (_, i) =>
        all.slice(i * CHUNK, (i + 1) * CHUNK),
      );
      const found = await Promise.all(
        chunks.map((c) =>
          fetchAllPages<VitalObs>(
            `${fhirBaseUrl}/Observation?subject:Patient=${c.join(',')}&code=${concepts.pulseUuid},${concepts.systolicBloodPressureUuid}&date=ge${since}&_sort=-date&_count=100`,
          ),
        ),
      );
      return found.flat();
    },
    { refreshInterval: 60_000 },
  );
  if (!data) return new Set<string>(); // not known yet: do not flag anyone
  const cutoff = Date.now() - vitalsDueAfterHours * HOUR;
  const done = new Set(
    data
      .filter((e) => new Date(e.effectiveDateTime).getTime() >= cutoff)
      .map((e) => e.subject?.reference?.replace('Patient/', '')),
  );
  return new Set(rows.filter((r) => !done.has(r.uuid)).map((r) => r.uuid));
}

interface Props {
  patientUuid: string;
  wardUuid?: string;
  onOpen: (patientUuid: string) => void;
  onHide: () => void;
}

/** The ward's patients, kept beside the open patient. */
const WardPatientList: React.FC<Props> = ({ patientUuid, wardUuid, onOpen, onHide }) => {
  const { t } = useTranslation();
  const [picked, setPicked] = useState<string>();
  const [search, setSearch] = useState('');
  const { locations } = useAdmissionLocations();
  const ward = picked ?? wardUuid;
  const { rows, isLoading, error } = useWardList(ward);
  const due = useVitalsDue(rows);

  // Opening a patient of another ward makes that the current ward again.
  useEffect(() => setPicked(undefined), [wardUuid]);

  const q = search.trim().toLowerCase();
  const shown = q ? rows.filter((r) => `${r.name} ${r.identifier} ${r.bed}`.toLowerCase().includes(q)) : rows;

  return (
    <aside className={styles.list} aria-label={t('wardPatients', 'Ward patients')}>
      <div className={styles.head}>
        <div className={styles.titleRow}>
          <h3>
            {t('patients', 'Patients')} {!isLoading && <span>{rows.length}</span>}
          </h3>
          <button type="button" onClick={onHide} aria-label={t('hidePatientList', 'Hide patient list')}>
            <ChevronLeft size={20} />
          </button>
        </div>
        {locations.length > 0 && (
          <select aria-label={t('ward', 'Ward')} value={ward ?? ''} onChange={(e) => setPicked(e.target.value)}>
            {!ward && <option value="">{t('chooseWard', 'Choose a ward')}</option>}
            {locations.map((l) => (
              <option key={l.uuid} value={l.uuid}>
                {l.display}
              </option>
            ))}
          </select>
        )}
        <label className={styles.search}>
          <Search size={16} />
          <input
            type="search"
            placeholder={t('searchNameBed', 'Name, ID or bed')}
            aria-label={t('searchNameBed', 'Name, ID or bed')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>

      <ul>
        {isLoading ? (
          <li className={styles.note}>
            <SkeletonText paragraph lineCount={6} />
          </li>
        ) : error ? (
          <li className={styles.note}>{t('listError', 'The patient list could not be loaded.')}</li>
        ) : !shown.length ? (
          <li className={styles.note}>
            {q ? t('noMatch', 'No patient matches this search.') : t('emptyWard', 'No patients in this ward.')}
          </li>
        ) : (
          shown.map((r) => {
            const on = r.uuid === patientUuid;
            return (
              <li key={r.uuid}>
                <button
                  type="button"
                  className={on ? styles.on : undefined}
                  aria-current={on ? 'page' : undefined}
                  onClick={() => !on && onOpen(r.uuid)}
                >
                  <span className={styles.bed}>
                    <small>{t('bed', 'Bed')}</small>
                    {r.bed || '–'}
                  </span>
                  <span className={styles.who}>
                    <b title={r.name}>{r.name}</b>
                    <span>
                      {[r.ageSex, r.day ? t('dayN', 'Day {{n}}', { n: r.day }) : ''].filter(Boolean).join(' · ')}
                    </span>
                    {due.has(r.uuid) && <em>{t('vitalsDue', 'Vitals due')}</em>}
                  </span>
                </button>
              </li>
            );
          })
        )}
      </ul>
    </aside>
  );
};

export default WardPatientList;
