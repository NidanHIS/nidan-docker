import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SkeletonText } from '@carbon/react';
import { ArrowUp, Checkmark, WarningAlt } from '@carbon/react/icons';
import { useConfig } from '@openmrs/esm-framework';
import type { IpdConfig, KardexField } from '../../config-schema';
import type { Kardex, KardexEntry, KardexValue } from '../ipd-summary/ipd-summary.resource';
import type { VitalSignOrBiometric } from '../vitals/use-vitals';
import { type LatestVital, latestVitals } from './vitals-summary';
import { conditionConflict, shiftAt } from './nursing-note.resource';
import { when } from './care-today.component';
import styles from './kardex-viewer.scss';

/* ── Model ──────────────────────────────────────────────────────────────── */

const GROUPS: Array<{ id: string; title: string }> = [
  { id: 'status', title: 'Condition' },
  { id: 'safety', title: 'Safety' },
  { id: 'lines', title: 'Lines, tubes & oxygen' },
  { id: 'needs', title: 'Daily needs' },
  { id: 'care', title: 'Nursing care' },
];

/** Free-text answers: full-width blocks, not key/value rows. */
const TEXT_KEYS = ['note', 'plan', 'problems', 'careGiven'];

/** Follow-up answers shown inside another row, or only when there is something to show. */
const ONLY_IF_ANSWERED = ['painSite', 'ivSite', 'drainOutput', 'repositioned', 'reported'];
/** The handover card shows these, so the Kardex does not repeat them. */
const IN_HANDOVER = ['note', 'plan'];

const RECENT = 6;

type View = 'latest' | 'changed' | 'shift' | 'notes';
type Sev = 'crit' | 'warn' | 'ok' | 'none';
type Change = 'worse' | 'better' | 'changed' | null;
const RANK: Record<Sev, number> = { none: 0, ok: 1, warn: 2, crit: 3 };

/** Red = a configured risk (or pain at the alert score), amber = pain from 4, green = answered and fine. */
function sev(v?: KardexValue): Sev {
  if (!v) return 'none';
  if (v.isAlert) return 'crit';
  if (v.field.key === 'pain' && Number(v.text) >= 4) return 'warn';
  return 'ok';
}

/** "17:20" today, "20 Dec 09:10" otherwise. */
function tick(iso: string) {
  const d = new Date(iso);
  const hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  return d.toDateString() === new Date().toDateString()
    ? hm
    : `${d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })} ${hm}`;
}

/** How the newest answer to a field compares with the answer before it. */
function changeOf(entries: KardexEntry[], key: string): Change {
  const answered = entries.map((e) => e.values[key]).filter(Boolean) as KardexValue[];
  if (answered.length < 2) return null;
  const [prev, cur] = answered.slice(-2);
  if (prev.text === cur.text) return null;
  if (key === 'pain') {
    const diff = Number(cur.text) - Number(prev.text);
    return diff > 0 ? 'worse' : diff < 0 ? 'better' : null;
  }
  const d = RANK[sev(cur)] - RANK[sev(prev)];
  return d > 0 ? 'worse' : d < 0 ? 'better' : 'changed';
}

/** The answer before the newest one, when it was different. */
function previousText(entries: KardexEntry[], key: string): string | undefined {
  const answered = entries.map((e) => e.values[key]).filter(Boolean) as KardexValue[];
  if (answered.length < 2) return undefined;
  const [prev, cur] = answered.slice(-2);
  return prev.text !== cur.text ? prev.text : undefined;
}

/* ── Viewer ─────────────────────────────────────────────────────────────── */

interface Props {
  kardex: Kardex;
  isLoading: boolean;
  error?: unknown;
  vitals: VitalSignOrBiometric[];
  onWriteNote: () => void;
}

/** Nursing Kardex: the latest answers, only what changed, a grid by shift, and every note. */
const KardexViewer: React.FC<Props> = ({ kardex, isLoading, error, vitals, onWriteNote }) => {
  const { t } = useTranslation();
  const { nursingKardex } = useConfig<IpdConfig>();
  const [view, setView] = useState<View>('latest');
  const [field, setField] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const fields = nursingKardex.fields;
  const entries = kardex.entries;
  const shown = showAll ? entries : entries.slice(-RECENT);

  const changes = useMemo(() => {
    const out: Record<string, Change> = {};
    for (const f of fields) out[f.key] = changeOf(entries, f.key);
    return out;
  }, [entries, fields]);
  const nChanged = fields
    .filter((f) => !TEXT_KEYS.includes(f.key) && !ONLY_IF_ANSWERED.includes(f.key))
    .filter((f) => changes[f.key]).length;

  const pickField = (key: string) => setField((k) => (k === key ? null : key));
  const pickNote = (uuid: string) => setNote((n) => (n === uuid ? null : uuid));
  const fieldDef = field ? fields.find((f) => f.key === field) : undefined;
  const noteEntry = note ? entries.find((e) => e.uuid === note) : undefined;

  return (
    <section className={styles.viewer} aria-label={t('nursingKardex', 'Nursing Kardex')}>
      <header className={`${styles.head} ${styles.titleRow}`}>
        <h4 className={styles.title}>{t('kardex', 'Kardex')}</h4>
        <span className={styles.sub}>
          {kardex.lastRecordedAt
            ? `${tick(kardex.lastRecordedAt)}${kardex.lastRecordedBy ? `, ${kardex.lastRecordedBy}` : ''}`
            : t('kardexFrom', 'from the "{{form}}" form', { form: nursingKardex.formName })}
        </span>
        {kardex.isStale && entries.length > 0 && (
          <span className={`${styles.chip} ${styles.warn}`}>
            {t('noNoteFor', 'No note for {{h}}+ h', { h: nursingKardex.staleAfterHours })}
          </span>
        )}
        <div className={styles.segments} role="tablist">
          {(
            [
              ['latest', t('latest', 'Latest')],
              ['changed', `${t('changed', 'Changed')} ${nChanged}`],
              ['shift', t('byShift', 'By shift')],
              ['notes', `${t('pastNotes', 'Past notes')} ${entries.length}`],
            ] as Array<[View, string]>
          ).map(([v, label]) => (
            <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}>
              {label}
            </button>
          ))}
        </div>
      </header>

      {isLoading ? (
        <div className={styles.pad}>
          <SkeletonText paragraph lineCount={5} />
        </div>
      ) : error ? (
        <p className={`${styles.empty} ${styles.pad}`}>{t('kardexLoadError', 'Could not load the Kardex')}</p>
      ) : entries.length === 0 && view !== 'shift' ? (
        <div className={styles.emptyState}>
          <p>{t('noNursingNotes', 'No nursing note on this admission yet. The Kardex fills from the nursing note.')}</p>
          <button className={`${styles.btn} ${styles.btnP}`} onClick={onWriteNote}>
            {t('writeFirstNote', 'Write the first nursing note')}
          </button>
        </div>
      ) : (
        <>
          {fieldDef && (
            <div className={styles.pad}>
              <FieldHistory
                field={fieldDef}
                entries={entries}
                selectedNote={note}
                onPickNote={pickNote}
                onClose={() => setField(null)}
              />
            </div>
          )}

          {(view === 'latest' || view === 'changed') && (
            <LatestView
              fields={fields}
              kardex={kardex}
              changes={changes}
              onlyChanged={view === 'changed'}
              selectedField={field}
              onPickField={pickField}
            />
          )}

          {view === 'shift' && (
            <ShiftView
              fields={fields}
              entries={entries}
              vitals={vitals}
              showAll={showAll}
              selectedNote={note}
              selectedField={field}
              onPickNote={pickNote}
              onPickField={pickField}
              onToggleAll={() => setShowAll((s) => !s)}
            />
          )}
          {view === 'shift' && noteEntry && (
            <div className={styles.pad}>
              <NoteDetail fields={fields} entry={noteEntry} onClose={() => setNote(null)} />
            </div>
          )}

          {view === 'notes' && (
            <div className={styles.pad}>
              <HistoryView fields={fields} entries={[...shown].reverse()} selectedNote={note} onPickNote={pickNote} />
              {entries.length > RECENT && (
                <button className={`${styles.btn} ${styles.btnLink}`} onClick={() => setShowAll((s) => !s)}>
                  {showAll
                    ? t('showRecent', 'Show last {{n}} notes', { n: RECENT })
                    : t('showAllNotes', 'Show all {{n}} notes', { n: entries.length })}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
};

/* ── Pieces ─────────────────────────────────────────────────────────────── */

const ValueChip: React.FC<{ value?: KardexValue }> = ({ value }) => {
  if (!value) return <span className={styles.missing}>—</span>;
  return <span className={`${styles.vchip} ${styles[`v_${sev(value)}`]}`}>{value.text}</span>;
};

/* Latest answers (or only the changed ones), in two columns */

const COLUMNS = [
  ['status', 'lines'],
  ['safety', 'needs', 'care'],
];

const LatestView: React.FC<{
  fields: KardexField[];
  kardex: Kardex;
  changes: Record<string, Change>;
  onlyChanged: boolean;
  selectedField: string | null;
  onPickField: (key: string) => void;
}> = ({ fields, kardex, changes, onlyChanged, selectedField, onPickField }) => {
  const { t } = useTranslation();
  const { values, entries, lastRecordedAt } = kardex;
  const conflict = conditionConflict(values);
  const rowsOf = (group: string) =>
    fields.filter(
      (f) =>
        f.group === group &&
        f.key !== 'shift' &&
        !IN_HANDOVER.includes(f.key) &&
        !['painSite', 'ivSite'].includes(f.key) &&
        (values[f.key] || !ONLY_IF_ANSWERED.includes(f.key)) &&
        (!onlyChanged || changes[f.key]),
    );
  if (onlyChanged && !GROUPS.some((g) => rowsOf(g.id).length)) {
    return (
      <p className={`${styles.empty} ${styles.pad}`}>{t('nothingChanged', 'Nothing changed since the note before.')}</p>
    );
  }

  const row = (f: KardexField) => {
    const v = values[f.key];
    const change = changes[f.key];
    const was = previousText(entries, f.key);
    const detail = f.key === 'pain' ? values.painSite : f.key === 'iv' ? values.ivSite : undefined;
    const text = v ? (f.key === 'pain' ? `${v.text}/10` : v.text) : '';
    const level = sev(v);
    return (
      <button
        key={f.key}
        className={`${styles.row} ${selectedField === f.key ? styles.rowOn : ''}`}
        onClick={() => onPickField(f.key)}
        title={t('showHistoryOf', 'Show the history of {{f}}', { f: f.label })}
      >
        <span className={styles.rowLabel}>{f.key === 'pain' ? t('pain', 'Pain') : t(`kardex_${f.key}`, f.label)}</span>
        <span className={styles.rowValue}>
          {v ? (
            <span className={level === 'crit' || level === 'warn' ? styles[`v_${level}`] : styles.plain}>
              {(level === 'crit' || level === 'warn') && <WarningAlt size={14} />}
              {text}
              {detail && Number(values.pain?.text) !== 0 ? `, ${detail.text}` : ''}
            </span>
          ) : (
            <span className={styles.missing}>{t('notRecorded', 'Not recorded')}</span>
          )}
          {was && (
            <span className={`${styles.was} ${change === 'better' ? styles.wasBetter : ''}`}>
              {change === 'worse' ? <ArrowUp size={14} /> : change === 'better' ? <Checkmark size={14} /> : null}
              {change === 'worse'
                ? t('worseWas', 'Worse, was {{v}}', { v: was })
                : change === 'better'
                  ? t('betterWas', 'Better, was {{v}}', { v: was })
                  : t('was', 'was {{v}}', { v: was })}
            </span>
          )}
          {v && lastRecordedAt && v.recordedAt < lastRecordedAt && (
            <span className={styles.asOf}>{tick(v.recordedAt)}</span>
          )}
          {f.key === 'condition' && conflict && (
            <span className={styles.conflict}>
              <WarningAlt size={14} />
              {t('kardexConflict', 'Check: {{c}}, but consciousness is not Alert', { c: v.text })}
            </span>
          )}
        </span>
      </button>
    );
  };

  return (
    <div className={styles.columns}>
      {COLUMNS.map((groupIds) => (
        <div key={groupIds[0]}>
          {groupIds.map((id) => {
            const rows = rowsOf(id);
            const group = GROUPS.find((g) => g.id === id);
            return rows.length ? (
              <React.Fragment key={id}>
                <h5 className={styles.groupTitle}>{t(`kardexGroup_${id}`, group.title)}</h5>
                {rows.map(row)}
              </React.Fragment>
            ) : null;
          })}
        </div>
      ))}
    </div>
  );
};

/* One question across the stay */

const FieldHistory: React.FC<{
  field: KardexField;
  entries: KardexEntry[];
  selectedNote: string | null;
  onPickNote: (uuid: string) => void;
  onClose: () => void;
}> = ({ field, entries, selectedNote, onPickNote, onClose }) => {
  const { t } = useTranslation();
  const answered = entries.filter((e) => e.values[field.key]);
  return (
    <div className={styles.drill}>
      <div className={styles.drillHead}>
        <span>
          {t(`kardex_${field.key}`, field.label)}
          <span className={styles.sub}>
            {' · '}
            {t('answeredIn', 'answered in {{n}} of {{m}} notes', { n: answered.length, m: entries.length })}
          </span>
        </span>
        <button className={`${styles.btn} ${styles.btnLink}`} onClick={onClose}>
          {t('close', 'Close')}
        </button>
      </div>
      {field.key === 'pain' && <PainChart entries={entries} selectedNote={selectedNote} onPickNote={onPickNote} />}
      {answered.length === 0 ? (
        <p className={styles.empty}>{t('neverRecorded', 'Not recorded in any note yet.')}</p>
      ) : (
        <ol className={styles.steps}>
          {answered.map((e, i) => {
            const v = e.values[field.key];
            const prev = answered[i - 1]?.values[field.key];
            return (
              <li key={e.uuid} className={`${styles.stepItem} ${styles[`s_${sev(v)}`]}`}>
                <span className={styles.stepDot} />
                <span className={styles.stepTime}>{tick(e.at)}</span>
                <ValueChip value={v} />
                {prev && prev.text !== v.text && (
                  <span className={styles.from}>{t('was', 'was {{v}}', { v: prev.text })}</span>
                )}
                {e.by && <span className={styles.stepBy}>{e.by}</span>}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
};

/* By shift: vitals and nursing notes side by side, oldest to newest */

const VITAL_UNITS: Record<string, string> = { pulse: ' /min', respiratoryRate: ' /min', bp: ' mmHg' };
const VITAL_NAMES: Record<string, string> = {
  temperature: 'Temperature',
  pulse: 'Pulse',
  respiratoryRate: 'Respiration',
  bp: 'Blood pressure',
  spo2: 'SpO₂',
};

interface Column {
  id: string;
  at: string;
  by?: string;
  shift: string;
  note?: KardexEntry;
  vital?: LatestVital[];
}

const ShiftView: React.FC<{
  fields: KardexField[];
  entries: KardexEntry[];
  vitals: VitalSignOrBiometric[];
  showAll: boolean;
  selectedNote: string | null;
  selectedField: string | null;
  onPickNote: (uuid: string) => void;
  onPickField: (key: string) => void;
  onToggleAll: () => void;
}> = ({ fields, entries, vitals, showAll, selectedNote, selectedField, onPickNote, onPickField, onToggleAll }) => {
  const { t } = useTranslation();
  const { shiftDetails } = useConfig<IpdConfig>();
  const all = useMemo<Column[]>(() => {
    const nameAt = (at: string) => shiftAt(shiftDetails, new Date(at))?.name ?? '';
    return [
      ...entries.map((e) => ({
        id: e.uuid,
        at: e.at,
        by: e.by,
        shift: e.values.shift?.text.replace(/ shift$/i, '') || nameAt(e.at),
        note: e,
      })),
      ...vitals.map((v) => ({ id: `v-${v.date}`, at: v.date, shift: nameAt(v.date), vital: latestVitals([v]) })),
    ].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  }, [entries, vitals, shiftDetails]);
  const columns = showAll ? all : all.slice(-RECENT);

  if (!all.length) {
    return (
      <p className={`${styles.empty} ${styles.pad}`}>{t('nothingCharted', 'Nothing charted on this stay yet.')}</p>
    );
  }
  const vitalKeys = columns.some((c) => c.vital) ? Object.keys(VITAL_NAMES) : [];
  const groups = GROUPS.map((g) => ({
    ...g,
    rows: fields.filter(
      (f) =>
        f.group === g.id &&
        f.key !== 'shift' &&
        !TEXT_KEYS.includes(f.key) &&
        columns.some((c) => c.note?.values[f.key]),
    ),
  })).filter((g) => g.rows.length);

  return (
    <>
      {entries.some((e) => e.values.pain) && (
        <div className={styles.painBlock}>
          <div className={styles.panelHead}>
            {t('pain', 'Pain')} <span className={styles.sub}>{t('painScaleHint', '0 no pain, 10 worst')}</span>
          </div>
          <PainChart entries={entries.slice(-12)} selectedNote={selectedNote} onPickNote={onPickNote} />
        </div>
      )}
      <div className={styles.gridScroll}>
        <table className={styles.grid}>
          <thead>
            <tr>
              <th>{t('observation', 'Observation')}</th>
              {columns.map((c) => (
                <th key={c.id} className={selectedNote === c.id ? styles.colOn : undefined}>
                  {c.note ? (
                    <button onClick={() => onPickNote(c.id)} title={t('openThisNote', 'Open this note')}>
                      <b>{c.shift}</b> {tick(c.at)}
                      <small>
                        {t('note', 'Note')}
                        {c.by ? `, ${c.by}` : ''}
                      </small>
                    </button>
                  ) : (
                    <span>
                      <b>{c.shift}</b> {tick(c.at)}
                      <small>{t('vitals', 'Vitals')}</small>
                    </span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {vitalKeys.length > 0 && <GroupRow title={t('vitals', 'Vitals')} span={columns.length + 1} />}
            {vitalKeys.map((key) => (
              <tr key={key}>
                <th scope="row">{t(`vital_${key}`, VITAL_NAMES[key])}</th>
                {columns.map((c) => {
                  const v = c.vital?.find((x) => x.key === key);
                  const has = v && v.value !== '—';
                  return (
                    <td key={c.id} className={!has ? styles.none : v.abnormal ? styles.g_warn : undefined}>
                      {has ? `${v.value}${VITAL_UNITS[key] ?? ''}` : '–'}
                    </td>
                  );
                })}
              </tr>
            ))}
            {groups.map((g) => (
              <React.Fragment key={g.id}>
                <GroupRow title={t(`kardexGroup_${g.id}`, g.title)} span={columns.length + 1} />
                {g.rows.map((f) => (
                  <tr key={f.key} className={selectedField === f.key ? styles.gridRowOn : undefined}>
                    <th scope="row">
                      <button onClick={() => onPickField(f.key)}>{t(`kardex_${f.key}`, f.label)}</button>
                    </th>
                    {columns.map((c) => {
                      const v = c.note?.values[f.key];
                      const level = sev(v);
                      return (
                        <td
                          key={c.id}
                          className={
                            !v ? styles.none : level === 'crit' || level === 'warn' ? styles[`g_${level}`] : undefined
                          }
                        >
                          {v?.text ?? '–'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className={styles.foot}>
        {t('dashMeans', 'A dash means not charted. Select a row or a note to open it.')}
        {all.length > RECENT && (
          <button className={`${styles.btn} ${styles.btnLink}`} onClick={onToggleAll}>
            {showAll
              ? t('showLatestN', 'Show latest {{n}}', { n: RECENT })
              : t('showAllN', 'Show all {{n}}', { n: all.length })}
          </button>
        )}
      </p>
    </>
  );
};

const GroupRow: React.FC<{ title: string; span: number }> = ({ title, span }) => (
  <tr className={styles.gridGroup}>
    <th colSpan={span}>{title}</th>
  </tr>
);

const PainChart: React.FC<{
  entries: KardexEntry[];
  selectedNote: string | null;
  onPickNote: (uuid: string) => void;
}> = ({ entries, selectedNote, onPickNote }) => {
  const { t } = useTranslation();
  const { painAlertFrom } = useConfig<IpdConfig>().nursingKardex;
  const [hover, setHover] = useState<number | null>(null);
  const points = entries
    .filter((e) => e.values.pain)
    .map((e) => ({ e, n: Number(e.values.pain.text) }))
    .filter((p) => Number.isFinite(p.n));

  if (points.length === 0) {
    return <p className={styles.empty}>{t('noPainScores', 'No pain scores recorded on this stay yet.')}</p>;
  }

  const W = 900;
  const H = 200;
  const L = 34;
  const R = 16;
  const T = 18;
  const B = 28;
  const x = (i: number) => (points.length <= 1 ? L + (W - L - R) / 2 : L + (i * (W - L - R)) / (points.length - 1));
  const y = (n: number) => T + ((10 - n) * (H - T - B)) / 10;
  const level = (n: number) => (n >= painAlertFrom ? 'crit' : n >= 4 ? 'warn' : 'ok');
  const area =
    points.length > 1
      ? `M${x(0)},${y(0)} ` +
        points.map((p, i) => `L${x(i)},${y(p.n)}`).join(' ') +
        ` L${x(points.length - 1)},${y(0)} Z`
      : '';
  const hp = hover !== null ? points[hover] : null;

  return (
    <div className={styles.chartWrap}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={styles.chart}
        role="img"
        aria-label={t('painTrend', 'Pain score (0–10)')}
      >
        <defs>
          <linearGradient id="kxPainFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#0e7490" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#0e7490" stopOpacity="0" />
          </linearGradient>
        </defs>
        <rect x={L} width={W - L - R} y={y(10)} height={y(painAlertFrom - 1) - y(10)} className={styles.bCrit} />
        <rect
          x={L}
          width={W - L - R}
          y={y(painAlertFrom - 1)}
          height={y(3) - y(painAlertFrom - 1)}
          className={styles.bWarn}
        />
        <rect x={L} width={W - L - R} y={y(3)} height={y(0) - y(3)} className={styles.bOk} />
        {[0, 3, painAlertFrom - 1, 10].map((n) => (
          <g key={n}>
            <line x1={L} x2={W - R} y1={y(n)} y2={y(n)} className={styles.gridLine} />
            <text x={L - 8} y={y(n) + 4} textAnchor="end" className={styles.axis}>
              {n}
            </text>
          </g>
        ))}
        {area && <path d={area} fill="url(#kxPainFill)" />}
        {points.length > 1 && (
          <polyline points={points.map((p, i) => `${x(i)},${y(p.n)}`).join(' ')} className={styles.line} />
        )}
        {points.map((p, i) => {
          const on = selectedNote === p.e.uuid;
          return (
            <g
              key={p.e.uuid}
              className={styles.pt}
              onClick={() => onPickNote(p.e.uuid)}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
            >
              <circle cx={x(i)} cy={y(p.n)} r={14} fill="transparent" />
              {on && <circle cx={x(i)} cy={y(p.n)} r={11} className={styles.ptRing} />}
              <circle cx={x(i)} cy={y(p.n)} r={on || hover === i ? 7 : 5.5} className={styles[`pt_${level(p.n)}`]} />
              <text x={x(i)} y={y(p.n) - 13} textAnchor="middle" className={styles.ptLabel}>
                {p.n}
              </text>
              {(points.length <= 8 || i % Math.ceil(points.length / 8) === 0 || i === points.length - 1) && (
                <text
                  x={i && i === points.length - 1 ? W - R : x(i)}
                  y={H - 8}
                  textAnchor={i && i === points.length - 1 ? 'end' : 'middle'}
                  className={styles.axis}
                >
                  {tick(p.e.at)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hp && (
        <div className={styles.tooltip} style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(hp.n) / H) * 100}%` }}>
          <b className={styles[level(hp.n)]}>{t('painN', 'Pain {{n}}', { n: hp.n })}</b>
          <span>{when(hp.e.at)}</span>
          {hp.e.by && <span>{hp.e.by}</span>}
          {hp.e.values.painSite && <span>{hp.e.values.painSite.text}</span>}
        </div>
      )}
    </div>
  );
};

/* History */

const HistoryView: React.FC<{
  fields: KardexField[];
  entries: KardexEntry[];
  selectedNote: string | null;
  onPickNote: (uuid: string) => void;
}> = ({ fields, entries, selectedNote, onPickNote }) => {
  const { t } = useTranslation();
  const cols = ['shift', 'condition', 'consciousness', 'pain'];
  const label = (k: string) => t(`kardex_${k}`, fields.find((f) => f.key === k)?.label ?? k);
  return (
    <div className={styles.gridScroll}>
      <table className={styles.history}>
        <thead>
          <tr>
            <th />
            <th>{t('when', 'When')}</th>
            <th>{t('by', 'By')}</th>
            {cols.map((k) => (
              <th key={k}>{label(k)}</th>
            ))}
            <th>{label('note')}</th>
            <th>{label('plan')}</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => {
            const open = selectedNote === e.uuid;
            const worst = Object.values(e.values).reduce<Sev>((w, v) => (RANK[sev(v)] > RANK[w] ? sev(v) : w), 'none');
            return (
              <React.Fragment key={e.uuid}>
                <tr className={`${styles.hRow} ${open ? styles.hRowOn : ''}`} onClick={() => onPickNote(e.uuid)}>
                  <td className={styles.hMark}>
                    <span className={`${styles.hDot} ${styles[`d_${worst}`]}`} />
                    <span className={styles.caret}>{open ? '▾' : '▸'}</span>
                  </td>
                  <td className={styles.nowrap}>{when(e.at)}</td>
                  <td className={styles.nowrap}>{e.by ?? '—'}</td>
                  {cols.map((k) => (
                    <td key={k}>
                      <ValueChip value={e.values[k]} />
                    </td>
                  ))}
                  <td className={styles.longText}>{e.values.note?.text ?? '—'}</td>
                  <td className={styles.longText}>{e.values.plan?.text ?? '—'}</td>
                </tr>
                {open && (
                  <tr className={styles.hDetail}>
                    <td colSpan={cols.length + 5}>
                      <NoteDetail fields={fields} entry={e} embedded />
                    </td>
                  </tr>
                )}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

/* One whole note */

const NoteDetail: React.FC<{ fields: KardexField[]; entry: KardexEntry; embedded?: boolean; onClose?: () => void }> = ({
  fields,
  entry,
  embedded,
  onClose,
}) => {
  const { t } = useTranslation();
  return (
    <div className={embedded ? styles.noteEmbedded : styles.drill}>
      {!embedded && (
        <div className={styles.drillHead}>
          <span>
            {t('noteOf', 'Nursing note of {{when}}', { when: when(entry.at) })}
            {entry.by && <span className={styles.sub}> · {entry.by}</span>}
          </span>
          {onClose && (
            <button className={`${styles.btn} ${styles.btnLink}`} onClick={onClose}>
              {t('close', 'Close')}
            </button>
          )}
        </div>
      )}
      <div className={styles.noteGrid}>
        {GROUPS.map((g) => {
          const rows = fields.filter((f) => f.group === g.id && entry.values[f.key] && !TEXT_KEYS.includes(f.key));
          if (!rows.length) return null;
          return (
            <div key={g.id}>
              <div className={styles.groupHead}>{t(`kardexGroup_${g.id}`, g.title)}</div>
              {rows.map((f) => (
                <div key={f.key} className={styles.noteRow}>
                  <span className={styles.rowLabel}>{t(`kardex_${f.key}`, f.label)}</span>
                  <ValueChip value={entry.values[f.key]} />
                </div>
              ))}
            </div>
          );
        })}
      </div>
      {TEXT_KEYS.some((k) => entry.values[k]) && (
        <div className={styles.texts}>
          {TEXT_KEYS.map((k) =>
            entry.values[k] ? (
              <div key={k} className={`${styles.textBlock} ${styles[`tb_${k}`] ?? ''}`}>
                <div className={styles.textLabel}>{t(`kardex_${k}`, fields.find((f) => f.key === k)?.label ?? k)}</div>
                <p>{entry.values[k].text}</p>
              </div>
            ) : null,
          )}
        </div>
      )}
    </div>
  );
};

export default KardexViewer;
