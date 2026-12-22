import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SkeletonText } from '@carbon/react';
import { Checkmark, Close, WarningAlt } from '@carbon/react/icons';
import { showSnackbar, useConfig } from '@openmrs/esm-framework';
import type { IpdConfig } from '../../config-schema';
import type { Kardex } from '../ipd-summary/ipd-summary.resource';
import { refreshPage } from './ipd-actions';
import {
  type Answer,
  type Answers,
  errorText,
  isBlank,
  isHidden,
  isReportable,
  lastAnswer,
  type Question,
  shiftAnswer,
  shiftAt,
  useNursingQuestions,
  useSaveNursingNote,
  YES_UUID,
} from './nursing-note.resource';
import Modal from './modal.component';
import NoteField from './note-fields.component';
import styles from './nursing-note.scss';

/**
 * The per-shift nursing note as a pop-up. Questions, answers, required marks and hide
 * rules all come from the published "Nursing Notes" form; this file only lays them out:
 *
 *  1. Assess now            always asked, never copied
 *  2. Ask every shift       facts about this shift: shown with the last answer, never copied
 *  3. Confirm last answers  slow-changing facts: "No change" copies them, "Update" edits them
 *  4. Care given            5. Note and plan
 *
 * A question added to the form later shows up under "Other questions", so none is lost.
 */

const ASSESS = ['generalCondition', 'consciousness', 'painScore', 'painSite'];
const EVERY_SHIFT = ['urinaryCatheter', 'urine', 'bowel', 'sleep'];
const DOCTOR = ['doctorInformed', 'doctorInformedReason'];
const CARE = ['interventions', 'evaluation'];
const NOTE = ['nursingProblems', 'nursingNote', 'nursingPlan'];

interface Group {
  key: string;
  title: string;
  ids: string[];
  /** Per-shift follow-up questions: shown with the group but never copied. */
  fresh: string[];
}
const GROUPS: Group[] = [
  { key: 'safety', title: 'Safety', ids: ['fallRisk', 'pressureRisk'], fresh: ['repositioned'] },
  {
    key: 'lines',
    title: 'Lines and oxygen',
    ids: ['ivCannula', 'ivSite', 'drainPresent', 'oxygen'],
    fresh: ['drainOutput'],
  },
  { key: 'needs', title: 'Daily needs', ids: ['diet', 'mobility', 'hygiene'], fresh: [] },
];
type GroupState = 'open' | 'edit' | 'done';

/** "Removed this shift", "No stool this shift": only true for the shift they were written in. */
const isThisShiftOnly = (text: string) => /this shift/i.test(text);

interface Props {
  patientUuid: string;
  patientName?: string;
  visitUuid?: string;
  wardUuid?: string;
  kardex: Kardex;
  onClose: () => void;
  onOpenFullForm: () => void;
}

const NursingNoteDialog: React.FC<Props> = ({
  patientUuid,
  patientName,
  visitUuid,
  wardUuid,
  kardex,
  onClose,
  onOpenFullForm,
}) => {
  const { t } = useTranslation();
  const { shiftDetails, nursingKardex } = useConfig<IpdConfig>();
  const { questions, isLoading, error, formName } = useNursingQuestions();
  const save = useSaveNursingNote(patientUuid, visitUuid, wardUuid);

  const [answers, setAnswers] = useState<Answers>({});
  const [groups, setGroups] = useState<Record<string, GroupState>>({});
  const [doctorName, setDoctorName] = useState('');
  const [advice, setAdvice] = useState('');
  const [pickShift, setPickShift] = useState(false);
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const bodyRef = useRef<HTMLDivElement>(null);

  // The shift is set from the clock; the nurse can change it.
  const defaultShift = useMemo(() => shiftAnswer(questions, shiftAt(shiftDetails)?.name), [questions, shiftDetails]);
  const all: Answers = useMemo(() => ({ shift: defaultShift, ...answers }), [answers, defaultShift]);

  const byId = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);
  const last = useMemo(() => new Map(questions.map((q) => [q.id, lastAnswer(q, kardex)])), [questions, kardex]);
  const visible = (id: string) => byId.has(id) && !isHidden(byId.get(id), questions, all);
  const set = (id: string, value?: Answer) => {
    setSaveError('');
    setAnswers((a) => ({ ...a, [id]: value }));
  };
  const answerLabel = (id: string) => {
    const a = all[id];
    if (isBlank(a)) return '';
    return byId.get(id)?.questionOptions.answers?.find((o) => o.concept === a)?.label ?? String(a);
  };

  const dirty = Object.values(answers).some((a) => !isBlank(a)) || !!doctorName || !!advice;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const close = () => {
    // Once sent, the note cannot be taken back: do not offer to discard it.
    if (saving) return;
    if (dirty) setAsking(true);
    else onClose();
  };

  /* ── Rules ────────────────────────────────────────────────────────────── */
  const fieldOf = (q: Question) => nursingKardex.fields.find((f) => f.conceptUuid === q.questionOptions.concept);
  const reasons = questions
    .filter((q) => isReportable(fieldOf(q), all[q.id], nursingKardex.painAlertFrom))
    .map((q) => `${fieldOf(q).label}: ${answerLabel(q.id)}`);
  const doctorNeeded = reasons.length > 0;
  const told = all.doctorInformed === YES_UUID;
  const consciousnessRisk = byId.has('consciousness')
    ? isReportable(fieldOf(byId.get('consciousness')), all.consciousness, nursingKardex.painAlertFrom)
    : false;
  const conditionRisk = byId.has('generalCondition')
    ? isReportable(fieldOf(byId.get('generalCondition')), all.generalCondition, nursingKardex.painAlertFrom)
    : false;
  const conflict = consciousnessRisk && !isBlank(all.generalCondition) && !conditionRisk;

  const missing = [
    ...questions.filter((q) => q.required && visible(q.id) && isBlank(all[q.id])).map((q) => q.id),
    ...(doctorNeeded && isBlank(all.doctorInformed) ? ['doctorInformed'] : []),
    ...(told && !doctorName.trim() ? ['doctorName'] : []),
  ];
  const shownGroups = GROUPS.filter((g) => g.ids.some((id) => byId.has(id)));
  const editing = shownGroups.filter((g) => groups[g.key] === 'edit');
  const unconfirmed = shownGroups.filter((g) => (groups[g.key] ?? 'open') === 'open');
  const next = missing[0] ?? (editing[0] ? `group-${editing[0].key}` : undefined);
  const canSave = !missing.length && !editing.length && !saving;

  const goTo = (id: string) => {
    if (id === 'shift') setPickShift(true);
    const el = bodyRef.current?.querySelector<HTMLElement>(`#note-${id}`);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el?.querySelector<HTMLElement>('button, input, textarea')?.focus({ preventScroll: true });
  };

  /* ── Groups ───────────────────────────────────────────────────────────── */
  const copyLast = (g: Group, state: GroupState) => {
    const copied: Answers = {};
    let blocked = false;
    for (const id of g.ids) {
      const l = last.get(id);
      if (!l) continue;
      if (isThisShiftOnly(l.text)) blocked = true;
      else copied[id] = l.value;
    }
    setAnswers((a) => ({ ...a, ...copied }));
    // Something only true for the last shift must be asked again before the group is done.
    setGroups((s) => ({ ...s, [g.key]: blocked ? 'edit' : state }));
  };

  const onSave = async () => {
    setSaving(true);
    setSaveError('');
    const reason = told
      ? [
          `Spoke to ${doctorName.trim()}`,
          reasons.length ? `Reported ${reasons.join('; ')}` : '',
          advice.trim() ? `Advice: ${advice.trim()}` : '',
        ]
          .filter(Boolean)
          .join('. ')
      : undefined;
    try {
      await save({ ...all, doctorInformedReason: reason });
      showSnackbar({ kind: 'success', title: t('nursingNoteSaved', 'Nursing note saved'), isLowContrast: true });
      onClose();
      setTimeout(refreshPage, 300);
    } catch (e) {
      setSaveError(errorText(e));
      setSaving(false);
    }
  };

  /* ── Render ───────────────────────────────────────────────────────────── */
  const field = (id: string, label?: string) =>
    visible(id) ? (
      <NoteField
        key={id}
        question={byId.get(id)}
        label={label}
        value={all[id]}
        last={last.get(id)?.text}
        required={byId.get(id).required}
        onChange={(v) => set(id, v)}
      />
    ) : null;

  const placed = new Set([
    'shift',
    ...ASSESS,
    ...EVERY_SHIFT,
    ...DOCTOR,
    ...CARE,
    ...NOTE,
    ...GROUPS.flatMap((g) => [...g.ids, ...g.fresh]),
  ]);
  const others = questions.filter((q) => !placed.has(q.id));

  return (
    <Modal className={styles.note} label={t('nursingNote', 'Nursing note')} onDismiss={close}>
      <header className={styles.head}>
        <div>
          <h3>{t('nursingNote', 'Nursing note')}</h3>
          <p>
            {patientName ? `${patientName} · ` : ''}
            {answerLabel('shift') || t('shiftNotSet', 'Shift not set')} ·{' '}
            <button type="button" className={styles.link} onClick={() => setPickShift((s) => !s)}>
              {pickShift ? t('done', 'Done') : t('change', 'Change')}
            </button>
          </p>
        </div>
        <button type="button" className={styles.close} onClick={close} aria-label={t('close', 'Close')}>
          <Close size={20} />
        </button>
      </header>

      <div className={styles.body} ref={bodyRef}>
        {isLoading ? (
          <SkeletonText paragraph lineCount={8} />
        ) : error || !questions.length ? (
          <div className={styles.problem}>
            {t(
              'nursingFormMissing',
              'The "{{form}}" form could not be loaded. Ask an admin to check it is published.',
              {
                form: formName,
              },
            )}
          </div>
        ) : !visitUuid ? (
          <div className={styles.problem}>
            {t('noActiveVisit', 'No active visit: start or admit the patient first.')}
          </div>
        ) : (
          <>
            {pickShift && field('shift')}

            <h4>1. {t('assessNow', 'Assess now')}</h4>
            {field('generalCondition')}
            {conflict && (
              <p className={styles.check}>
                <WarningAlt size={16} />
                {t('conflictCheck', 'Check: {{c}}, but consciousness is {{a}}', {
                  c: answerLabel('generalCondition').toLowerCase(),
                  a: answerLabel('consciousness').toLowerCase(),
                })}
              </p>
            )}
            {field('consciousness')}
            {field('painScore', t('painScale', 'Pain, 0 to 10'))}
            {field('painSite')}

            {byId.has('doctorInformed') && (
              <div className={doctorNeeded ? styles.doctorNeeded : styles.doctor} id="note-doctorInformed">
                <div className={styles.doctorRow}>
                  <div>
                    <span className={styles.fieldLabel}>
                      {t('doctorInformedQ', 'Doctor informed?')}
                      {doctorNeeded ? ' *' : ''}
                    </span>
                    <p>
                      {doctorNeeded
                        ? t('requiredBecause', 'Required because of {{r}}', { r: reasons.join('; ') })
                        : t('onlyIfWorse', 'Only needed when something is worse.')}
                    </p>
                  </div>
                  <div className={styles.options}>
                    {[...(byId.get('doctorInformed').questionOptions.answers ?? [])].reverse().map((o) => {
                      const on = all.doctorInformed === o.concept;
                      return (
                        <button
                          key={o.concept}
                          type="button"
                          aria-pressed={on}
                          className={on ? styles.optionOn : styles.option}
                          onClick={() => set('doctorInformed', on ? undefined : o.concept)}
                        >
                          {on && <Checkmark size={16} />}
                          {o.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {told && (
                  <div className={styles.two} id="note-doctorName">
                    <input
                      className={styles.input}
                      placeholder={t('whichDoctor', 'Which doctor did you speak to? *')}
                      aria-label={t('whichDoctor', 'Which doctor did you speak to? *')}
                      value={doctorName}
                      onChange={(e) => setDoctorName(e.target.value)}
                    />
                    <input
                      className={styles.input}
                      placeholder={t('whatAdvice', 'What did they advise?')}
                      aria-label={t('whatAdvice', 'What did they advise?')}
                      value={advice}
                      onChange={(e) => setAdvice(e.target.value)}
                    />
                  </div>
                )}
              </div>
            )}

            <h4>2. {t('askEveryShift', 'Ask every shift')}</h4>
            <p className={styles.sub}>{t('neverCopied', 'These are never copied from the last note.')}</p>
            <div className={styles.every}>{EVERY_SHIFT.map((id) => field(id))}</div>

            <h4>3. {t('confirmLast', 'Confirm last answers')}</h4>
            <p className={styles.sub}>
              {t(
                'confirmLastSub',
                'Check each one against the patient now. A group you leave is saved as not recorded.',
              )}
            </p>
            {shownGroups.map((g) => {
              const state = groups[g.key] ?? 'open';
              const known = g.ids.filter((id) => byId.has(id) && last.get(id));
              const shown = g.ids.filter((id) => (state === 'done' ? visible(id) && answerLabel(id) : last.get(id)));
              return (
                <div key={g.key} id={`note-group-${g.key}`} className={`${styles.group} ${styles[state]}`}>
                  <div className={styles.groupHead}>
                    <div>
                      <span className={styles.fieldLabel}>
                        {t(`noteGroup_${g.key}`, g.title)}
                        {state === 'done' && (
                          <span className={styles.confirmed}>
                            <Checkmark size={16} /> {t('confirmed', 'Confirmed')}
                          </span>
                        )}
                      </span>
                      {state === 'edit' ? (
                        <p>{t('changeWhatDiffers', 'Change what is different, then confirm.')}</p>
                      ) : (
                        <p className={styles.summary}>
                          {shown.length
                            ? shown.map((id) => (
                                <span key={id}>
                                  {byId.get(id)?.label} <b>{state === 'done' ? answerLabel(id) : last.get(id).text}</b>
                                </span>
                              ))
                            : t('notRecordedYet', 'Not recorded on this stay yet')}
                        </p>
                      )}
                    </div>
                    <div className={styles.groupActions}>
                      {state === 'edit' ? (
                        <button
                          type="button"
                          className={styles.primary}
                          onClick={() => setGroups((s) => ({ ...s, [g.key]: 'done' }))}
                        >
                          {t('confirm', 'Confirm')}
                        </button>
                      ) : (
                        <>
                          {state === 'open' && known.length > 0 && (
                            <button type="button" className={styles.secondary} onClick={() => copyLast(g, 'done')}>
                              {t('noChange', 'No change')}
                            </button>
                          )}
                          <button
                            type="button"
                            className={styles.secondary}
                            onClick={() =>
                              state === 'done' ? setGroups((s) => ({ ...s, [g.key]: 'edit' })) : copyLast(g, 'edit')
                            }
                          >
                            {known.length ? t('update', 'Update') : t('answer', 'Answer')}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  {state === 'edit' && g.ids.map((id) => field(id))}
                  {state !== 'open' && g.fresh.map((id) => field(id))}
                </div>
              );
            })}

            <h4>4. {t('careGivenTitle', 'Care given')}</h4>
            {CARE.map((id) => field(id))}

            <h4>5. {t('noteAndPlan', 'Note and plan')}</h4>
            {NOTE.map((id) => field(id))}

            {others.length > 0 && (
              <>
                <h4>{t('otherQuestions', 'Other questions')}</h4>
                {others.map((q) => field(q.id))}
              </>
            )}
          </>
        )}
      </div>

      {saveError && (
        <div className={styles.problem} role="alert">
          {t('notSaved', 'Not saved')}: {saveError}
        </div>
      )}
      <footer className={styles.foot}>
        {asking ? (
          <>
            <b>{t('discardNote', 'Discard this note?')}</b>
            <span className={styles.spring} />
            <button type="button" className={styles.secondary} onClick={() => setAsking(false)}>
              {t('keepWriting', 'Keep writing')}
            </button>
            <button type="button" className={styles.danger} onClick={onClose}>
              {t('discard', 'Discard')}
            </button>
          </>
        ) : (
          <>
            <button type="button" className={styles.quiet} disabled={saving} onClick={close}>
              {t('cancel', 'Cancel')}
            </button>
            {!dirty && (
              <button type="button" className={styles.link} onClick={onOpenFullForm}>
                {t('openFullForm', 'Open as full form')}
              </button>
            )}
            <div className={styles.status} aria-live="polite">
              {next ? (
                <>
                  <b>
                    {[
                      missing.length ? t('nRequiredLeft', '{{n}} required left', { n: missing.length }) : '',
                      editing.length ? t('nToConfirm', '{{n}} group to confirm', { n: editing.length }) : '',
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </b>
                  <button type="button" className={styles.link} onClick={() => goTo(next)}>
                    {t('goToNext', 'Go to next')}
                  </button>
                </>
              ) : (
                <>
                  <b>{t('readyToSave', 'Ready to save')}</b>
                  {unconfirmed.length > 0 && (
                    <span>
                      {t('savedAsNotRecorded', '{{g}}: will be saved as not recorded', {
                        g: unconfirmed.map((g) => g.title).join(', '),
                      })}
                    </span>
                  )}
                </>
              )}
            </div>
            <button type="button" className={styles.primary} disabled={!canSave} onClick={onSave}>
              {saving ? t('saving', 'Saving…') : t('saveNote', 'Save note')}
            </button>
          </>
        )}
      </footer>
    </Modal>
  );
};

export default NursingNoteDialog;
