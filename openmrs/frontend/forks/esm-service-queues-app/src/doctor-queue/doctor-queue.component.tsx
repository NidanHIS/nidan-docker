import React, { useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import { OverflowMenu } from '@carbon/react';
import {
  ConfigurableLink,
  formatDate,
  navigate,
  openmrsFetch,
  restBaseUrl,
  showSnackbar,
  useConfig,
  useSession,
} from '@openmrs/esm-framework';
import { type ConfigObject } from '../config-schema';
import { useMutateQueueEntries, useQueueEntries } from '../hooks/useQueueEntries';
import { transitionQueueEntry } from '../modals/queue-entry-actions.resource';
import { useServiceQueuesStore } from '../store/store';
import { type QueueEntry } from '../types';
import AddPatientToQueueButton from '../queue-table/components/add-patient-to-queue-button.component';
import { ActionButton, ActionOverflowMenuItem } from '../queue-table/cells/queue-table-action-cell.component';
import {
  formatWait,
  identifierOf,
  minutesWaiting,
  reasonForVisit,
  startOfTodayForServer,
  usePatientAlerts,
  useFinishedToday,
  useVisitTokens,
  useVisitTriage,
  type VisitToken,
  vitalsFromVisit,
  type VitalsSummary,
  doctorQueueListRep,
} from './doctor-queue.resource';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import ViewSwitch from './view-switch.component';
import styles from './doctor-queue.scss';

type Tab = 'waiting' | 'consult' | 'done' | 'long';

const SCOPE_KEY = 'nidan.serviceQueues.scope';

const chartUrl = (patientUuid: string) => `\${openmrsSpaBase}/patient/${patientUuid}/chart/patient-summary`;

/**
 * Start (or resume) a consult: a waiting patient is moved to "In service" with the
 * platform's queue transition (same as Transition → In service), then the chart opens.
 * If the transition fails the chart still opens, with an error message.
 */
function useStartConsult() {
  const { t } = useTranslation();
  const config = useConfig<ConfigObject>();
  const { mutateQueueEntries } = useMutateQueueEntries();
  const [busyUuid, setBusyUuid] = useState<string | null>(null);

  const start = async (entry: QueueEntry) => {
    const waiting = entry.status?.uuid === config.concepts.defaultStatusConceptUuid;
    if (waiting && config.concepts.defaultTransitionStatus) {
      setBusyUuid(entry.uuid);
      try {
        // The list can be a few seconds old. If another user (or another tab) has already
        // started this patient, the entry is ended and the server would refuse with a 500
        // ("Cannot transition a queue entry that has already ended"): say so plainly instead.
        const fresh = await openmrsFetch<{ endedAt?: string | null }>(
          `${restBaseUrl}/queue-entry/${entry.uuid}?v=custom:(uuid,endedAt)`,
        ).catch(() => null);
        if (fresh?.data?.endedAt) {
          mutateQueueEntries();
          showSnackbar({
            kind: 'info',
            isLowContrast: true,
            title: t('alreadyStarted', 'Already started'),
            subtitle: t(
              'alreadyStartedBySomeone',
              '{{name}} was already called in from another screen. Opening the chart.',
              { name: entry.patient?.person?.display ?? entry.patient?.display ?? '' },
            ),
          });
          navigate({ to: chartUrl(entry.patient.uuid) });
          return;
        }
        await transitionQueueEntry({
          queueEntryToTransition: entry.uuid,
          newStatus: config.concepts.defaultTransitionStatus,
        });
        mutateQueueEntries();
      } catch (error) {
        showSnackbar({
          kind: 'error',
          isLowContrast: false,
          title: t('couldNotStartConsult', 'Could not mark the patient as in consult'),
          subtitle: (error as Error)?.message,
        });
      } finally {
        setBusyUuid(null);
      }
    }
    navigate({ to: chartUrl(entry.patient.uuid) });
  };

  return { start, busyUuid };
}

/** When the list last finished loading from the server, re-rendered every 5 s for the label. */
function useLastUpdated(validating: boolean) {
  const [at, setAt] = useState(() => Date.now());
  const [, tick] = useState(0);
  const was = useRef(validating);
  useEffect(() => {
    if (was.current && !validating) {
      setAt(Date.now());
    }
    was.current = validating;
  }, [validating]);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 5000);
    return () => clearInterval(id);
  }, []);
  return at;
}

function updatedLabel(t: any, at: number): string {
  const secs = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (secs < 10) return t('updatedJustNow', 'Updated just now');
  if (secs < 60) return t('updatedSecondsAgo', 'Updated {{n}} s ago', { n: secs });
  return t('updatedMinutesAgo', 'Updated {{n}} min ago', { n: Math.round(secs / 60) });
}

/** Rows drawn at a time, and how many of today's finished patients the Done tab loads. */
const ROW_PAGE = 25;
const DONE_PAGE = 50;

interface DoctorQueueProps {
  onShowClassic: () => void;
}

/**
 * Doctor's queue: greeting, four counts, Waiting / In consult / Done list sorted by
 * priority then wait, and a "Now" card with the selected patient's context.
 */
const DoctorQueue: React.FC<DoctorQueueProps> = ({ onShowClassic }) => {
  const { t } = useTranslation();
  const config = useConfig<ConfigObject>();
  const dq = config.doctorQueue;
  const session = useSession();
  const { selectedQueueLocationUuid, selectedServiceUuid } = useServiceQueuesStore();
  const locationUuid = selectedQueueLocationUuid ?? session?.sessionLocation?.uuid;
  const locationName = session?.sessionLocation?.display;

  const { start: startConsult, busyUuid } = useStartConsult();
  const [tab, setTab] = useState<Tab>('waiting');
  const [filter, setFilter] = useState('');
  const [selectedUuid, setSelectedUuid] = useState<string | null>(null);
  const [everyone, setEveryone] = useState(() => localStorage.getItem(SCOPE_KEY) === 'all');
  const toggleEveryone = () =>
    setEveryone((v) => {
      localStorage.setItem(SCOPE_KEY, v ? 'mine' : 'all');
      return !v;
    });
  const myProviderUuid = session?.currentProvider?.uuid;
  // "Mine" = assigned to me, or not assigned to any real provider yet.
  const isMine = (e: QueueEntry) => {
    const p: any = e.providerWaitingFor;
    return everyone || !myProviderUuid || !p?.uuid || /unknown/i.test(p.display ?? '') || p.uuid === myProviderUuid;
  };

  const waitingStatus = config.concepts.defaultStatusConceptUuid;
  const inServiceStatus = config.concepts.defaultTransitionStatus;
  const finishedStatus = config.concepts.finishedStatusConceptUuid;
  const defaultPriority = config.concepts.defaultPriorityConceptUuid;

  // Scale: each tab asks the server only for its own status, with light rows. (Loading
  // every open entry pulled in all of the day's finished patients too: ~2,500 entries,
  // 50 requests and ~23 MB every 10 s per screen in a large hospital.)
  // 10 s: with several doctors on one queue a stale list lets two people call one patient.
  const listRefresh = { refreshInterval: 10000, revalidateOnFocus: true };
  const waitingQ = useQueueEntries(
    { location: locationUuid, service: selectedServiceUuid, status: waitingStatus, isEnded: false } as any,
    doctorQueueListRep,
    listRefresh,
  );
  const consultQ = useQueueEntries(
    { location: locationUuid, service: selectedServiceUuid, status: inServiceStatus, isEnded: false } as any,
    doctorQueueListRep,
    listRefresh,
  );
  // Done: a server count plus the latest DONE_PAGE only. "Mine" is applied on screen
  // (isMine also counts unassigned / "Unknown Provider" entries, which a server-side
  // provider filter would drop).
  const doneQ = useFinishedToday({
    location: locationUuid,
    service: selectedServiceUuid,
    finishedStatus,
    rep: doctorQueueListRep,
    size: DONE_PAGE,
  });

  const refreshing = waitingQ.isValidating || consultQ.isValidating || doneQ.isValidating;
  const lastUpdated = useLastUpdated(refreshing);
  const { mutateQueueEntries: refreshAll } = useMutateQueueEntries();

  const isUrgent = (e: QueueEntry) => !!e.priority?.uuid && e.priority.uuid !== defaultPriority;
  // First in, first seen: arrival = visit start (same order as the token), then time
  // the entry joined the queue. With doctorQueue.urgentFirst, urgent patients go first.
  const arrival = (e: QueueEntry) => new Date((e.visit as any)?.startDatetime ?? e.startedAt).getTime();
  const byPriorityThenWait = (a: QueueEntry, b: QueueEntry) =>
    (dq.urgentFirst ? (isUrgent(a) ? 0 : 1) - (isUrgent(b) ? 0 : 1) : 0) ||
    arrival(a) - arrival(b) ||
    new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime();

  const waiting = useMemo(
    () => waitingQ.queueEntries.filter((e) => isMine(e)).sort(byPriorityThenWait),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [waitingQ.queueEntries, defaultPriority, everyone, myProviderUuid],
  );
  const inConsult = useMemo(
    () => consultQ.queueEntries.filter((e) => isMine(e)).sort(byPriorityThenWait),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [consultQ.queueEntries, defaultPriority, everyone, myProviderUuid],
  );
  // "Done" = patients moved to the finished status today (the entry may since have been
  // closed). Patients back in the queue are not listed, and each patient is listed once.
  const finished = useMemo(() => {
    const seenAt = (e: QueueEntry) => new Date(e.startedAt).getTime();
    const stillQueued = new Set([...waitingQ.queueEntries, ...consultQ.queueEntries].map((e) => e.patient?.uuid));
    const latest = new Map<string, QueueEntry>();
    for (const e of doneQ.entries) {
      const p = e.patient?.uuid;
      if (!p || stillQueued.has(p) || !isMine(e)) continue;
      const prev = latest.get(p);
      if (!prev || seenAt(e) > seenAt(prev)) latest.set(p, e);
    }
    return [...latest.values()].sort((a, b) => seenAt(b) - seenAt(a));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doneQ.entries, waitingQ.queueEntries, consultQ.queueEntries, everyone, myProviderUuid]);
  // Up to DONE_PAGE finished today: count the list itself (exact, per "mine"). Beyond that
  // the list is only the latest DONE_PAGE, so show the server's count for the day.
  const doneCount = doneQ.total > DONE_PAGE ? doneQ.total : finished.length;

  const longWaits = waiting.filter((e) => minutesWaiting(e) > dq.longWaitMinutes);
  const avgWait = waiting.length
    ? Math.round(waiting.reduce((sum, e) => sum + minutesWaiting(e), 0) / waiting.length)
    : null;

  const rows = useMemo(() => {
    const list = tab === 'waiting' ? waiting : tab === 'consult' ? inConsult : tab === 'done' ? finished : longWaits;
    const f = filter.trim().toLowerCase();
    return f
      ? list.filter((e) => `${e.patient?.display} ${identifierOf(e) ?? ''}`.toLowerCase().includes(f))
      : list;
  }, [tab, filter, waiting, inConsult, finished, longWaits]);

  // Draw ROW_PAGE rows at a time ("Show more"): reason, vitals and token are loaded only
  // for the rows on screen.
  const [shown, setShown] = useState(ROW_PAGE);
  useEffect(() => setShown(ROW_PAGE), [tab, filter]);
  const visibleRows = rows.slice(0, shown);

  // Keep a selected row for the "Now" card; default to the first waiting patient.
  const selectedRaw =
    [...waiting, ...inConsult, ...finished].find((e) => e.uuid === selectedUuid) ?? waiting[0] ?? rows[0];
  useEffect(() => {
    if (
      selectedUuid &&
      ![...waitingQ.queueEntries, ...consultQ.queueEntries, ...doneQ.entries].some((e) => e.uuid === selectedUuid)
    ) {
      setSelectedUuid(null);
    }
  }, [selectedUuid, waitingQ.queueEntries, consultQ.queueEntries, doneQ.entries]);

  const onScreen = selectedRaw ? [...visibleRows, selectedRaw] : visibleRows;
  const triage = useVisitTriage(onScreen.map((e) => e.visit?.uuid));
  const withTriage = (e: QueueEntry): QueueEntry => {
    const enc = e?.visit?.uuid ? triage.get(e.visit.uuid) : undefined;
    return enc ? ({ ...e, visit: { ...(e.visit as any), encounters: enc } } as QueueEntry) : e;
  };
  const selected = selectedRaw ? withTriage(selectedRaw) : selectedRaw;
  const visitTokens = useVisitTokens(locationUuid, onScreen.map((e) => e.visit as any));
  const tokenFor = (e: QueueEntry) => tokenOf(e, config.visitQueueNumberAttributeUuid, visitTokens);

  const vitalsConcepts = {
    systolic: config.concepts.systolicBloodPressureUuid,
    diastolic: config.concepts.diastolicBloodPressureUuid,
    pulse: config.concepts.pulseUuid,
    spo2: config.concepts.oxygenSaturationUuid,
    temp: config.concepts.temperatureUuid,
  };

  const waitClass = (mins: number) =>
    mins > dq.longWaitMinutes ? styles.wCrit : mins > dq.warnWaitMinutes ? styles.wWarn : styles.wOk;

  return (
    <div className={styles.dq}>
      <div className={styles.qhead}>
        <div>
          <h1 className={styles.pt}>{greeting(t, doctorName(session))}</h1>
          <div className={styles.subt}>
            {todayLine()}
            {locationName ? ` · ${locationName}` : ''}
          </div>
        </div>
        <div className={styles.headActions}>
          <ViewSwitch value="doctor" onChange={(v) => v === 'classic' && onShowClassic()} />
          <AddPatientToQueueButton className={classNames(styles.btn, styles.btnP, styles.addBtn)} />
        </div>
      </div>

      <div className={styles.stats}>
        <Stat
          value={waiting.length}
          label={everyone ? t('waitingAll', 'Waiting (everyone)') : t('waitingForMe', 'Waiting for me')}
          on={tab === 'waiting'}
          onClick={() => setTab('waiting')}
        />
        <Stat
          value={longWaits.length}
          label={t('waitingOverHour', 'Waiting > {{n}}', { n: formatWait(dq.longWaitMinutes) })}
          crit={longWaits.length > 0}
          on={tab === 'long'}
          onClick={() => setTab('long')}
        />
        <Stat
          value={doneCount}
          label={t('seenToday', 'Seen today')}
          on={tab === 'done'}
          onClick={() => setTab('done')}
        />
        <Stat value={avgWait ?? '–'} unit={avgWait != null ? 'min' : undefined} label={t('averageWait', 'Average wait')} />
      </div>

      <div className={styles.qgrid}>
        <div className={classNames(styles.card, styles.listCard)}>
          <div className={styles.toolbar}>
            <div className={styles.seg} role="tablist">
              <SegButton on={tab === 'waiting' || tab === 'long'} onClick={() => setTab('waiting')}>
                {t('waiting', 'Waiting')} <span>{waiting.length}</span>
              </SegButton>
              <SegButton on={tab === 'consult'} onClick={() => setTab('consult')}>
                {t('inConsult', 'In consult')} <span>{inConsult.length}</span>
              </SegButton>
              <SegButton on={tab === 'done'} onClick={() => setTab('done')}>
                {t('done', 'Done')} <span>{doneCount}</span>
              </SegButton>
            </div>
            <input
              className={styles.input}
              placeholder={t('filterThisList', 'Filter by name or ID')}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label={t('filterThisList', 'Filter by name or ID')}
            />
            <label className={styles.scope}>
              <input type="checkbox" checked={everyone} onChange={toggleEveryone} />
              {t('allDoctors', 'All doctors')}
            </label>
            <span className={styles.hint}>{dq.urgentFirst
                ? t('sortedByPriority', 'Urgent first, then by arrival')
                : t('sortedByArrival', 'First in, first seen')}</span>
            <button
              type="button"
              className={styles.refresh}
              onClick={() => refreshAll()}
              disabled={refreshing}
              title={t('refreshList', 'Refresh the list now (it also refreshes on its own)')}>
              <span className={classNames(styles.refreshIcon, { [styles.spin]: refreshing })} aria-hidden>
                ⟳
              </span>
              {refreshing ? t('refreshing', 'Refreshing…') : updatedLabel(t, lastUpdated)}
            </button>
          </div>

          {waitingQ.isLoading || consultQ.isLoading ? (
            <p className={styles.empty}>{t('loading', 'Loading…')}</p>
          ) : rows.length === 0 ? (
            <p className={styles.empty}>{emptyText(t, tab, locationName)}</p>
          ) : (
            <table className={styles.tbl}>
              <thead>
                <tr>
                  <th>{t('token', 'Token')}</th>
                  <th>{t('patient', 'Patient')}</th>
                  <th className={styles.hideSm}>{t('reasonForVisit', 'Reason for visit')}</th>
                  <th className={styles.hideSm}>{t('ready', 'Ready')}</th>
                  <th>{tab === 'done' ? t('seenAt', 'Seen') : t('waitTime', 'Waiting')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((raw) => {
                  const e = withTriage(raw);
                  const mins = minutesWaiting(e);
                  const token = tokenFor(e);
                  const reason = reasonForVisit(e, dq.chiefComplaintConceptUuid);
                  const vitals = vitalsFromVisit(e, vitalsConcepts);
                  const isDone = tab === 'done';
                  return (
                    <tr
                      key={e.uuid}
                      className={classNames(styles.row, {
                        [styles.sel]: selected?.uuid === e.uuid,
                        [styles.urgent]: isUrgent(e),
                      })}
                      onClick={() => setSelectedUuid(e.uuid)}>
                      <td>
                        {token && token.label !== '—' ? (
                          <span className={styles.tok} title={token.title}>
                            {token.label}
                          </span>
                        ) : (
                          <span className={styles.faint} title={token?.title ?? t('noQueueNumber', 'No queue number on this visit')}>
                            —
                          </span>
                        )}
                      </td>
                      <td>
                        <div className={styles.pname}>
                          {patientName(e)}
                          {isUrgent(e) && <span className={classNames(styles.chip, styles.crit)}>{e.priority?.display}</span>}
                        </div>
                        <div className={styles.pmeta}>{patientMeta(e)}</div>
                      </td>
                      <td className={classNames(styles.hideSm, styles.reason)}>
                        {reason ?? <span className={styles.faint}>{t('notRecorded', 'Not recorded')}</span>}
                      </td>
                      <td className={styles.hideSm}>
                        {vitals ? (
                          <span className={styles.ready}>
                            <span className={styles.tick}>✓</span> {t('vitals', 'Vitals')}
                          </span>
                        ) : (
                          <span className={classNames(styles.chip, styles.warn)}>{t('noVitals', 'No vitals')}</span>
                        )}
                      </td>
                      <td className={classNames(styles.wait, isDone ? '' : waitClass(mins))}>
                        {isDone
                          ? formatDate(new Date(e.endedAt ?? e.startedAt), { mode: 'wide', day: false, year: false })
                          : formatWait(mins)}
                      </td>
                      <td className={styles.act} onClick={(ev) => ev.stopPropagation()}>
                        <button
                          type="button"
                          className={classNames(styles.btn, isDone ? styles.btnS : styles.btnP, styles.btnSm)}
                          disabled={busyUuid === e.uuid}
                          onClick={() => (isDone ? navigate({ to: chartUrl(e.patient.uuid) }) : startConsult(e))}>
                          {isDone
                            ? t('view', 'View')
                            : e.status?.uuid === waitingStatus
                              ? t('start', 'Start')
                              : t('resume', 'Resume')}
                        </button>
                        {!isDone && <RowMenu entry={e} />}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {rows.length > shown && (
            <button type="button" className={styles.more} onClick={() => setShown((n) => n + ROW_PAGE)}>
              {t('showMore', 'Show {{n}} more', { n: Math.min(ROW_PAGE, rows.length - shown) })}
              <span> · {t('ofTotal', '{{shown}} of {{total}}', { shown, total: rows.length })}</span>
            </button>
          )}
          {tab === 'done' && doneQ.total > DONE_PAGE && (
            <p className={styles.note}>
              {t('latestDoneOnly', 'Showing the latest {{n}} of {{total}} patients seen today.', {
                n: DONE_PAGE,
                total: doneQ.total,
              })}
            </p>
          )}
        </div>

        <NowCard
          entry={selected}
          token={selected && tokenFor(selected)?.label !== '—' ? tokenFor(selected)?.label ?? null : null}
          reason={selected ? reasonForVisit(selected, dq.chiefComplaintConceptUuid) : null}
          vitals={selected ? vitalsFromVisit(selected, vitalsConcepts) : null}
          isWaiting={selected?.status?.uuid === waitingStatus}
          onBegin={startConsult}
          busy={!!selected && busyUuid === selected.uuid}
        />
      </div>
    </div>
  );
};

const Stat: React.FC<{
  value: React.ReactNode;
  label: string;
  unit?: string;
  crit?: boolean;
  on?: boolean;
  onClick?: () => void;
}> = ({ value, label, unit, crit, on, onClick }) => (
  <button type="button" className={classNames(styles.stat, { [styles.on]: on })} onClick={onClick} disabled={!onClick}>
    <div className={classNames(styles.v, { [styles.critText]: crit })}>
      {value}
      {unit && <small> {unit}</small>}
    </div>
    <div className={styles.sk}>{label}</div>
  </button>
);

const SegButton: React.FC<{ on: boolean; onClick: () => void; children: React.ReactNode }> = ({
  on,
  onClick,
  children,
}) => (
  <button type="button" role="tab" aria-selected={on} className={on ? styles.on : ''} onClick={onClick}>
    {children}
  </button>
);

const RowMenu: React.FC<{ entry: QueueEntry }> = ({ entry }) => {
  const { t } = useTranslation();
  return (
    <span className={styles.rowMenu}>
      <ActionButton actionKey="call" queueEntry={entry} />
      <OverflowMenu aria-label={t('actionsMenu', 'Actions menu')} align="left" flipped size="sm">
        {(['move', 'transition', 'edit', 'remove'] as const).map((k) => (
          <ActionOverflowMenuItem key={k} actionKey={k} queueEntry={entry} />
        ))}
      </OverflowMenu>
    </span>
  );
};

const NowCard: React.FC<{
  entry?: QueueEntry;
  token: string | null;
  reason: string | null;
  vitals: VitalsSummary | null;
  isWaiting: boolean;
  onBegin: (entry: QueueEntry) => void;
  busy: boolean;
}> = ({ entry, token, reason, vitals, isWaiting, onBegin, busy }) => {
  const { t } = useTranslation();
  const alerts = usePatientAlerts(entry?.patient?.uuid);

  if (!entry) {
    return (
      <aside className={classNames(styles.card, styles.now)}>
        <div className={styles.bar}>
          <span>{t('now', 'Now')}</span>
        </div>
        <div className={styles.in}>
          <p className={styles.subt}>
            {t('nobodyWaiting', 'No one is waiting. New patients appear here as soon as they join your queue.')}
          </p>
        </div>
      </aside>
    );
  }

  return (
    <aside className={classNames(styles.card, styles.now)}>
      <div className={styles.bar}>
        <span>
          {isWaiting ? t('now', 'Now') : entry.status?.display}
          {token ? ` · ${token}` : ''}
        </span>
        <span className={styles.tnum}>
          {isWaiting ? `${t('waiting', 'waiting').toLowerCase()} ` : ''}
          {formatWait(minutesWaiting(entry))}
        </span>
      </div>
      <div className={styles.in}>
        {!alerts.loaded ? null : alerts.allergies.length ? (
          <span className={classNames(styles.chip, styles.crit)}>⚠ {t('allergy', 'Allergy')}: {alerts.allergies.join(', ')}</span>
        ) : (
          <span className={classNames(styles.chip, styles.warn)}>{t('allergiesNotRecorded', 'Allergies not recorded')}</span>
        )}
        <h3>{patientName(entry)}</h3>
        <div className={styles.pmeta}>{patientMeta(entry)}</div>

        <div className={styles.reasonBox}>
          <span className={styles.label}>{t('reasonForVisit', 'Reason for visit')}</span>
          <div>{reason ?? <span className={styles.faint}>{t('notRecordedAtTriage', 'Not recorded at triage')}</span>}</div>
        </div>

        {vitals ? (
          <div className={styles.vmini}>
            {vitals.bp && <Mini k="BP" v={vitals.bp} />}
            {vitals.pulse && <Mini k="Pulse" v={vitals.pulse} />}
            {vitals.spo2 && <Mini k="SpO₂" v={`${vitals.spo2}%`} />}
            {vitals.temp && <Mini k="Temp" v={vitals.temp} />}
          </div>
        ) : (
          <div className={classNames(styles.chip, styles.warn, styles.block)}>{t('vitalsNotRecorded', 'Vitals not recorded yet')}</div>
        )}

        <span className={styles.label}>{t('activeConditions', 'Active conditions')}</span>
        <div className={styles.items}>
          {alerts.conditions.length ? (
            alerts.conditions.map((c) => (
              <div key={c} className={styles.item}>
                {c}
              </div>
            ))
          ) : (
            <div className={styles.subt}>{t('noneRecorded', 'None recorded')}</div>
          )}
        </div>

        <span className={styles.label}>{t('lastVisit', 'Last visit')}</span>
        <div className={styles.subt}>
          {alerts.lastVisit
            ? `${formatDate(new Date(alerts.lastVisit.startDatetime), { time: false })} · ${alerts.lastVisit.visitType?.display ?? ''}`
            : t('firstVisit', 'First visit')}
        </div>

        <div className={styles.acts}>
          <button
            type="button"
            className={classNames(styles.btn, styles.btnP, styles.btnLg)}
            disabled={busy}
            onClick={() => onBegin(entry)}>
            {isWaiting ? t('beginConsult', 'Begin consult') : t('resumeConsult', 'Resume consult')}
          </button>
          <ConfigurableLink className={classNames(styles.btn, styles.btnS, styles.btnLg)} to={chartUrl(entry.patient.uuid)}>
            {t('viewChart', 'View chart')}
          </ConfigurableLink>
        </div>
      </div>
    </aside>
  );
};

const Mini: React.FC<{ k: string; v: string }> = ({ k, v }) => (
  <div>
    <span className={styles.label}>{k}</span>
    <b>{v}</b>
  </div>
);

/**
 * Token shown for an entry: the visit's own queue number attribute if it has one,
 * otherwise its place in that day's visit start order at this location (see useVisitTokens).
 */
function tokenOf(
  e: QueueEntry,
  attrUuid: string | null,
  visitTokens: Map<string, VisitToken>,
): { label: string; title: string } | null {
  const attrs = (e.visit as any)?.attributes ?? [];
  const a = attrs.find((x: any) =>
    attrUuid ? x?.attributeType?.uuid === attrUuid : /queue number|token/i.test(x?.attributeType?.display ?? ''),
  );
  if (a?.value != null) {
    return { label: String(a.value), title: 'Queue number' };
  }
  const vt = e.visit?.uuid ? visitTokens.get(e.visit.uuid) : undefined;
  if (!vt) {
    const vs = (e.visit as any)?.startDatetime;
    return vs ? { label: '—', title: `Visit started ${new Date(vs).toLocaleDateString()} (no token for older visits)` } : null;
  }
  const started = new Date(vt.startDatetime);
  const today = started.toDateString() === new Date().toDateString();
  const time = started.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return {
    label: String(vt.token),
    title: `Visit #${vt.token} of ${today ? 'today' : started.toLocaleDateString()} · started ${time}`,
  };
}

function patientName(e: QueueEntry) {
  return (e.patient as any)?.person?.display ?? e.patient?.display?.split(' - ').pop();
}

function patientMeta(e: QueueEntry) {
  const p: any = e.patient?.person ?? {};
  return [p.gender, p.age != null ? `${p.age} y` : null, identifierOf(e)].filter(Boolean).join(' · ');
}

function doctorName(session: any): string | null {
  const prov: string | undefined = session?.currentProvider?.display;
  const person: string | undefined = session?.user?.person?.display;
  const name = (prov?.includes(' - ') ? prov.split(' - ').pop() : prov) ?? person;
  if (!name || /super user|admin/i.test(name)) return null;
  return /^dr\.?\s/i.test(name) ? name : `Dr. ${name}`;
}

/** "Fri, 11 Dec 2026 · BS 2083-08-25" (the BS part comes from the site's date formatter, if any). */
function todayLine() {
  const now = new Date();
  const ad = now.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  const bs = formatDate(now, { mode: 'wide', time: false, noToday: true }).match(/BS\s*[\d-]+/)?.[0];
  return bs ? `${ad.replace(',', ',')} · ${bs}` : ad;
}

function greeting(t: any, name: string | null) {
  const h = new Date().getHours();
  const g =
    h < 12 ? t('goodMorning', 'Good morning') : h < 17 ? t('goodAfternoon', 'Good afternoon') : t('goodEvening', 'Good evening');
  return name ? `${g}, ${name}` : g;
}

function emptyText(t: any, tab: Tab, location?: string) {
  const at = location ? ` ${t('at', 'at')} ${location}` : '';
  if (tab === 'consult') return t('noOneInConsult', 'No one is in consultation') + at + '.';
  if (tab === 'done') return t('noOneSeenToday', 'No patients finished yet today') + at + '.';
  if (tab === 'long') return t('noLongWaits', 'No one has been waiting too long.');
  return t('noOneWaiting', 'No one is waiting') + at + '. ' + t('newPatientsAppear', 'New patients appear here automatically.');
}

export default DoctorQueue;
