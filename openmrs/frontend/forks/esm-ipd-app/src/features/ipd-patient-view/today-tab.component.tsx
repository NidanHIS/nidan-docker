import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { SkeletonText } from '@carbon/react';
import { WarningAlt } from '@carbon/react/icons';
import { useConfig } from '@openmrs/esm-framework';
import type { IpdConfig } from '../../config-schema';
import type { MedicationSchedule, NursingTask } from '../../types';
import type { Kardex } from '../ipd-summary/ipd-summary.resource';
import type { IntakeOutputRecord } from '../intake-output/use-intake-output';
import type { IPDDrugOrder } from '../treatments/use-patient-treatments';
import type { VitalSignOrBiometric } from '../vitals/use-vitals';
import { Card, ioTotals, isOverdue, LabsCard, type RestOrder, when } from './care-today.component';
import KardexViewer from './kardex-viewer.component';
import { type Concern, conditionConflict } from './nursing-note.resource';
import { latestVitals } from './vitals-summary';
import styles from './ipd-patient-view.scss';

/** "17:20" today, "20 Dec 09:10" otherwise. */
const shortWhen = (iso: string) => {
  const d = new Date(iso);
  const hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  return d.toDateString() === new Date().toDateString()
    ? hm
    : `${d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })} ${hm}`;
};

const HOUR = 3_600_000;
const MAX_DOSES = 6;

interface Dose {
  orderUuid: string;
  uuid: string;
  name: string;
  detail: string;
  at: string;
}

/** Doses still to give: late (last 24 h) and coming (next 12 h). PRN and stopped medicines are left out. */
export function openDoses(schedules: MedicationSchedule[], meds: IPDDrugOrder[], now = Date.now()) {
  const regular = new Set(meds.filter((m) => !m.asNeeded).map((m) => m.orderUuid));
  const doses: Dose[] = schedules
    .filter((s) => regular.has(s.uuid))
    .flatMap((s) =>
      s.slots
        .filter((x) => x.status === 'SCHEDULED')
        .map((x) => ({
          uuid: x.uuid,
          orderUuid: s.uuid,
          name: s.drug.display,
          detail: [`${s.dose ?? ''} ${s.doseUnits?.display ?? ''}`.trim(), s.route?.display].filter(Boolean).join(', '),
          at: x.scheduledDate,
        })),
    )
    .sort((a, b) => a.at.localeCompare(b.at));
  const age = (d: Dose) => now - new Date(d.at).getTime();
  return {
    late: doses.filter((d) => age(d) > 0 && age(d) <= 24 * HOUR),
    coming: doses.filter((d) => age(d) <= 0 && age(d) > -12 * HOUR),
  };
}

interface Need {
  key: string;
  urgent?: boolean;
  title: string;
  detail: string;
  action: string;
  run: () => void;
}

interface TodayProps {
  patientUuid: string;
  admittedAt?: string;
  ready: boolean;
  kardex: Kardex;
  kardexLoading: boolean;
  kardexError?: unknown;
  concerns: Concern[];
  vitals: VitalSignOrBiometric[];
  vitalsLoading: boolean;
  vitalsDue: boolean;
  meds: IPDDrugOrder[];
  schedules: MedicationSchedule[];
  orders: RestOrder[];
  ordersLoading: boolean;
  tasks: NursingTask[];
  tasksLoading: boolean;
  io: IntakeOutputRecord[];
  ioLoading: boolean;
  onAct: (key: string) => void;
  onRecordTask: (task: NursingTask) => void;
  onWriteNote: () => void;
  onDoctorInformed: () => void;
}

export const TodayTab: React.FC<TodayProps> = ({
  patientUuid,
  admittedAt,
  ready,
  kardex,
  kardexLoading,
  kardexError,
  concerns,
  vitals,
  vitalsLoading,
  vitalsDue,
  meds,
  schedules,
  orders,
  ordersLoading,
  tasks,
  tasksLoading,
  io,
  ioLoading,
  onAct,
  onRecordTask,
  onWriteNote,
  onDoctorInformed,
}) => {
  const { t } = useTranslation();
  const { nursingKardex } = useConfig<IpdConfig>();
  const tiles = useMemo(() => latestVitals(vitals), [vitals]);
  const stayVitals = useMemo(
    () => vitals.filter((v) => !admittedAt || new Date(v.date) >= new Date(admittedAt)),
    [vitals, admittedAt],
  );
  const doses = openDoses(schedules, meds);
  const totals = useMemo(() => ioTotals(io), [io]);
  const { values, entries } = kardex;

  /* ── What needs you now ───────────────────────────────────────────────── */
  const needs: Need[] = [];
  if (concerns.length) {
    needs.push({
      key: 'doctor',
      urgent: true,
      title: t('informDoctor', 'Inform the duty doctor'),
      detail: concerns
        .map(
          (c) =>
            `${c.label}: ${c.text}${c.was ? ` (${t('was', 'was {{v}}', { v: c.was })})` : ''}, ${shortWhen(c.since)}`,
        )
        .join('; '),
      action: t('recordInformed', 'Record as informed'),
      run: onDoctorInformed,
    });
  }
  // One row per medicine, listing every late dose.
  for (const orderUuid of new Set(doses.late.map((d) => d.orderUuid))) {
    const late = doses.late.filter((d) => d.orderUuid === orderUuid);
    needs.push({
      key: orderUuid,
      title: late[0].name,
      detail: `${late[0].detail}. ${t('dosesNotRecorded', 'Not recorded as given: {{at}}', {
        at: late.map((d) => shortWhen(d.at)).join(', '),
      })}`,
      action: t('openDrugChart', 'Open drug chart'),
      run: () => onAct('drugChart'),
    });
  }
  if (!vitalsLoading && vitalsDue) {
    needs.push({
      key: 'vitals',
      title: t('recordVitals', 'Record vitals'),
      detail: vitals[0]
        ? t('lastTaken', 'Last taken {{at}}', { at: shortWhen(vitals[0].date) })
        : t('noVitals', 'No vitals recorded on this stay.'),
      action: t('record', 'Record'),
      run: () => onAct('vitals'),
    });
  }
  for (const task of tasks.filter(isOverdue)) {
    needs.push({
      key: task.uuid,
      title: task.name,
      detail: t('taskDueAt', 'Task was due {{at}}', { at: shortWhen(task.executionPeriod.start) }),
      action: t('record', 'Record'),
      run: () => onRecordTask(task),
    });
  }
  const reassess = conditionConflict(values);
  if (reassess) {
    needs.push({
      key: 'reassess',
      title: t('reassess', 'Reassess general condition'),
      detail: t('reassessWhy', 'Recorded as {{c}}, but consciousness is {{a}}', {
        c: values.condition.text,
        a: values.consciousness.text,
      }),
      action: t('writeNote', 'Write note'),
      run: onWriteNote,
    });
  }
  if (!reassess && !kardexLoading && !kardexError && (kardex.isStale || !entries.length)) {
    needs.push({
      key: 'note',
      title: t('writeNursingNote', 'Write the nursing note'),
      detail: entries.length
        ? t('noNoteFor', 'No note for {{h}}+ h', { h: nursingKardex.staleAfterHours })
        : t('noNoteYet', 'No note on this stay yet'),
      action: t('writeNote', 'Write note'),
      run: onWriteNote,
    });
  }
  const loading = vitalsLoading || tasksLoading || kardexLoading;

  /* ── Handover ─────────────────────────────────────────────────────────── */
  const note = values.note;
  const plan = values.plan;
  // A worsening score beside "settled" in the text is easy to miss, so put the numbers next to it.
  const pain = entries
    .map((e) => e.values.pain)
    .filter(Boolean)
    .slice(-2);
  const painChange = pain.length === 2 && pain[0].text !== pain[1].text ? `${pain[0].text} → ${pain[1].text}` : '';
  const upcomingTasks = tasks.filter((x) => !isOverdue(x));

  return (
    <div className={styles.today}>
      <div className={styles.main}>
        <section className={styles.card} aria-label={t('needsYouNow', 'What needs you now')}>
          <div className={styles.cardHead}>
            {t('needsYouNow', 'What needs you now')}
            {needs.length > 0 && <span className={styles.count}>{needs.length}</span>}
          </div>
          {loading ? (
            <div className={styles.cardBody}>
              <SkeletonText lineCount={2} />
            </div>
          ) : needs.length === 0 ? (
            <div className={styles.cardBody}>
              <p className={styles.empty}>{t('nothingDue', 'Nothing is due or overdue.')}</p>
            </div>
          ) : (
            <ul className={styles.needs}>
              {needs.map((n) => (
                <li key={n.key} className={n.urgent ? styles.urgent : undefined}>
                  <div>
                    <b>
                      {n.urgent && <WarningAlt size={16} />}
                      {n.title}
                    </b>
                    <span>{n.detail}</span>
                  </div>
                  <button className={`${styles.btn} ${styles.btnS}`} disabled={!ready} onClick={n.run}>
                    {n.action}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={styles.card} aria-label={t('vitals', 'Vitals')}>
          <div className={styles.cardHead}>
            {t('vitals', 'Vitals')}
            <button
              className={`${styles.btn} ${styles.btnLink} ${styles.cardHeadRight}`}
              onClick={() => onAct('vitalsChart')}
            >
              {t('vitalsChart', 'Vitals chart')}
            </button>
          </div>
          {vitalsLoading ? (
            <div className={styles.cardBody}>
              <SkeletonText lineCount={2} />
            </div>
          ) : vitals.length === 0 ? (
            <div className={styles.cardBody}>
              <p className={styles.empty}>{t('noVitals', 'No vitals recorded on this stay.')}</p>
            </div>
          ) : (
            <div className={styles.vitalStrip}>
              {tiles.map((v) => (
                <div key={v.key} className={v.abnormal ? styles.vitalAbn : undefined}>
                  <span>{v.label}</span>
                  <b>
                    {v.abnormal && <WarningAlt size={16} aria-label={t('outOfRange', 'Out of range')} />}
                    {v.value}
                  </b>
                  <small>{v.at ? shortWhen(v.at) : t('notTaken', 'Not taken')}</small>
                </div>
              ))}
            </div>
          )}
        </section>

        <KardexViewer
          kardex={kardex}
          isLoading={kardexLoading}
          error={kardexError}
          vitals={stayVitals}
          onWriteNote={onWriteNote}
        />
      </div>

      <aside className={styles.rail}>
        <section className={styles.card} aria-label={t('handover', 'Handover')}>
          <div className={styles.cardHead}>{t('handover', 'Handover')}</div>
          <div className={styles.cardBody}>
            {note || plan ? (
              <>
                {[note, plan].filter(Boolean).map((v) => (
                  <React.Fragment key={v.field.key}>
                    <div className={styles.handoverLabel}>
                      {v === note ? t('nursingNote', 'Nursing note') : t('planNextShift', 'Plan for next shift')} ·{' '}
                      {shortWhen(v.recordedAt)}
                    </div>
                    <p className={styles.handoverText}>{v.text}</p>
                  </React.Fragment>
                ))}
                {painChange && (
                  <p className={styles.painChange}>
                    {t('painScore', 'Pain score')} <b>{painChange}</b>
                  </p>
                )}
              </>
            ) : (
              <p className={styles.empty}>{t('noHandover', 'No handover written on this stay yet.')}</p>
            )}
          </div>
        </section>

        <Card
          title={t('later', 'Later')}
          sub={t('next12h', 'next 12 h')}
          count={doses.coming.length + upcomingTasks.length}
          loading={tasksLoading}
          empty={t('nothingLater', 'No doses or tasks scheduled.')}
        >
          {doses.coming.slice(0, MAX_DOSES).map((d) => (
            <li key={d.uuid}>
              <span className={styles.itemMain}>
                {d.name}
                <span className={styles.value}>{shortWhen(d.at)}</span>
              </span>
              <span className={styles.itemSub}>{d.detail}</span>
            </li>
          ))}
          {upcomingTasks.slice(0, MAX_DOSES).map((x) => (
            <li key={x.uuid}>
              <span className={styles.itemMain}>
                {x.name}
                <span className={styles.value}>{x.executionPeriod?.start && shortWhen(x.executionPeriod.start)}</span>
              </span>
              <span className={styles.itemSub}>{t('task', 'Task')}</span>
            </li>
          ))}
        </Card>

        <Card
          title={t('pendingOrders', 'Pending orders')}
          count={orders.length}
          loading={ordersLoading}
          empty={t('noPendingOrders', 'No pending orders')}
        >
          {orders.map((o) => (
            <li key={o.uuid}>
              <span className={styles.itemMain}>
                {o.display}
                {o.urgency === 'STAT' && <span className={styles.stat}>STAT</span>}
              </span>
              <span className={styles.itemSub}>
                {[o.orderType?.display, when(o.dateActivated), o.fulfillerStatus?.replace(/_/g, ' ').toLowerCase()]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </li>
          ))}
        </Card>

        <LabsCard patientUuid={patientUuid} admittedAt={admittedAt} />

        <section className={styles.card} aria-label={t('intakeAndOutput', 'Intake and output')}>
          <div className={styles.cardHead}>
            {t('intakeAndOutput', 'Intake and output')}
            <span className={styles.cardHeadSub}>{t('last24h', 'last 24 h')}</span>
            <button
              className={`${styles.btn} ${styles.btnLink} ${styles.cardHeadRight}`}
              disabled={!ready}
              onClick={() => onAct('io')}
            >
              {t('add', 'Add')}
            </button>
          </div>
          <div className={styles.cardBody}>
            {ioLoading ? (
              <SkeletonText lineCount={2} />
            ) : totals.entries === 0 ? (
              <p className={styles.empty}>{t('noIoRecorded', 'Nothing recorded in the last 24 hours')}</p>
            ) : (
              <dl className={styles.ioGrid}>
                <dt>{t('intake', 'Intake')}</dt>
                <dd>{totals.intake} ml</dd>
                <dt>{t('output', 'Output')}</dt>
                <dd>{totals.output} ml</dd>
                <dt>{t('balance', 'Balance')}</dt>
                <dd>
                  {totals.balance > 0 ? '+' : ''}
                  {totals.balance} ml
                </dd>
              </dl>
            )}
          </div>
        </section>
      </aside>
    </div>
  );
};
