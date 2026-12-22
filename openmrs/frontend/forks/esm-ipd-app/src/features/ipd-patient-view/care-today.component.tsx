import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import useSWR from 'swr';
import { SkeletonText } from '@carbon/react';
import { type FetchResponse, fhirBaseUrl, formatDatetime, openmrsFetch, restBaseUrl } from '@openmrs/esm-framework';
import type { NursingTask } from '../../types';
import type { IntakeOutputRecord } from '../intake-output/use-intake-output';
import styles from './ipd-patient-view.scss';

/** Shared data hooks and cards for the Today page. */

const MAX_ROWS = 5;
export const when = (iso?: string | number) => (iso ? formatDatetime(new Date(iso), { mode: 'standard' }) : '');

/* ── Pending (non-drug) orders ─────────────────────────────────────────── */

export interface RestOrder {
  uuid: string;
  display: string;
  orderType?: { display: string };
  dateActivated?: string;
  urgency?: string;
  fulfillerStatus?: string | null;
  type?: string;
}

const ORDER_REP = 'custom:(uuid,display,orderType:(display),dateActivated,urgency,fulfillerStatus)';

export function usePendingOrders(patientUuid?: string) {
  const { data, isLoading } = useSWR<FetchResponse<{ results: RestOrder[] }>>(
    patientUuid ? `${restBaseUrl}/order?patient=${patientUuid}&status=ACTIVE&v=${ORDER_REP}` : null,
    openmrsFetch,
    { refreshInterval: 60_000 },
  );
  const orders = useMemo(
    () =>
      (data?.data?.results ?? [])
        .filter((o) => o.type !== 'drugorder' && o.orderType?.display !== 'Bed Order')
        .filter((o) => o.fulfillerStatus !== 'COMPLETED')
        .sort((a, b) => (b.dateActivated ?? '').localeCompare(a.dateActivated ?? '')),
    [data],
  );
  return { orders, isLoading };
}

/* ── Lab results since admission ───────────────────────────────────────── */

interface FhirObs {
  id: string;
  code?: { text?: string; coding?: Array<{ display?: string }> };
  effectiveDateTime?: string;
  issued?: string;
  valueQuantity?: { value: number; unit?: string };
  valueString?: string;
  valueCodeableConcept?: { text?: string; coding?: Array<{ display?: string }> };
  interpretation?: Array<{ coding?: Array<{ code?: string }> }>;
}

export function useRecentLabs(patientUuid?: string, sinceIso?: string) {
  const since = sinceIso ? `&date=ge${sinceIso.slice(0, 10)}` : '';
  const { data, isLoading } = useSWR<FetchResponse<{ entry?: Array<{ resource: FhirObs }> }>>(
    patientUuid
      ? `${fhirBaseUrl}/Observation?subject:Patient=${patientUuid}&category=laboratory&_sort=-date&_count=${MAX_ROWS}${since}`
      : null,
    openmrsFetch,
    { refreshInterval: 60_000 },
  );
  return { labs: (data?.data?.entry ?? []).map((e) => e.resource), isLoading };
}

function labValue(o: FhirObs) {
  if (o.valueQuantity) return `${o.valueQuantity.value}${o.valueQuantity.unit ? ` ${o.valueQuantity.unit}` : ''}`;
  return o.valueString ?? o.valueCodeableConcept?.text ?? o.valueCodeableConcept?.coding?.[0]?.display ?? '—';
}

const isAbnormal = (o: FhirObs) => {
  const code = o.interpretation?.[0]?.coding?.[0]?.code;
  return !!code && code !== 'N';
};

export function ioTotals(records: IntakeOutputRecord[], hours = 24) {
  const cutoff = Date.now() - hours * 3_600_000;
  const recent = records.filter((r) => new Date(r.dateTime).getTime() >= cutoff);
  const intake = recent.reduce((s, r) => s + r.totalInput, 0);
  const output = recent.reduce((s, r) => s + r.totalOutput, 0);
  return { entries: recent.length, intake, output, balance: intake - output };
}

export const isOverdue = (task: NursingTask) =>
  !!task.executionPeriod?.start && new Date(task.executionPeriod.start).getTime() < Date.now();

/* ── Component ─────────────────────────────────────────────────────────── */

/** Lab results since admission; hidden until there is one. */
export const LabsCard: React.FC<{ patientUuid: string; admittedAt?: string }> = ({ patientUuid, admittedAt }) => {
  const { t } = useTranslation();
  const { labs, isLoading } = useRecentLabs(patientUuid, admittedAt);
  if (isLoading || !labs.length) return null;
  return (
    <Card title={t('labResults', 'Lab results')} count={labs.length} loading={false} empty="">
      {labs.map((o) => (
        <li key={o.id}>
          <span className={styles.itemMain}>
            {o.code?.text ?? o.code?.coding?.[0]?.display}
            <span className={isAbnormal(o) ? styles.abnormal : styles.value}>{labValue(o)}</span>
          </span>
          <span className={styles.itemSub}>{when(o.effectiveDateTime ?? o.issued)}</span>
        </li>
      ))}
    </Card>
  );
};

export const Card: React.FC<{
  title: string;
  sub?: string;
  count: number;
  loading: boolean;
  empty: string;
  countSuffix?: string;
  children: React.ReactNode;
}> = ({ title, sub, count, loading, empty, countSuffix = '', children }) => (
  <div className={styles.card}>
    <div className={styles.cardHead}>
      {title}
      {sub && <span className={styles.cardHeadSub}>{sub}</span>}
      {!loading && count > 0 && (
        <span className={`${styles.count} ${styles.cardHeadRight}`}>{`${count}${countSuffix}`}</span>
      )}
    </div>
    <div className={styles.cardBody}>
      {loading ? (
        <SkeletonText lineCount={2} />
      ) : count === 0 ? (
        <p className={styles.empty}>{empty}</p>
      ) : (
        <ul className={styles.list}>{children}</ul>
      )}
    </div>
  </div>
);
