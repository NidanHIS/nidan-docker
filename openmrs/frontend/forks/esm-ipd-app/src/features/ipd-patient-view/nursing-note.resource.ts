import { useMemo } from 'react';
import useSWRImmutable from 'swr/immutable';
import {
  evaluateAsBoolean,
  type FetchResponse,
  openmrsFetch,
  restBaseUrl,
  useConfig,
  useSession,
} from '@openmrs/esm-framework';
import type { IpdConfig, KardexField } from '../../config-schema';
import type { Kardex, KardexEntry, KardexValue } from '../ipd-summary/ipd-summary.resource';

export const YES_UUID = '1065AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

/* ── Form definition: questions and answers come from the published form ── */

interface FormRef {
  uuid: string;
  name: string;
  version?: string;
  published?: boolean;
  retired?: boolean;
}

export interface Question {
  id: string;
  label: string;
  required?: boolean;
  questionInfo?: string;
  hide?: { hideWhenExpression?: string };
  questionOptions: {
    rendering: string;
    concept: string;
    min?: string;
    max?: string;
    answers?: Array<{ concept: string; label: string }>;
  };
}

interface FormSchema {
  pages: Array<{ sections: Array<{ questions: Question[] }> }>;
}

/** The nursing form (config nursingKardex.formName): the newest published version and its questions. */
export function useNursingQuestions() {
  const { nursingKardex } = useConfig<IpdConfig>();
  const name = nursingKardex.formName;
  const {
    data: forms,
    error: formsError,
    isLoading: formsLoading,
  } = useSWRImmutable<FetchResponse<{ results: FormRef[] }>>(
    `${restBaseUrl}/form?q=${encodeURIComponent(name)}&v=custom:(uuid,name,version,published,retired)`,
    openmrsFetch,
  );
  const formUuid = useMemo(() => {
    const exact = (forms?.data?.results ?? []).filter((f) => f.name === name && f.published && !f.retired);
    exact.sort((a, b) => parseFloat(b.version) - parseFloat(a.version));
    return exact[0]?.uuid;
  }, [forms, name]);

  const { data, error, isLoading } = useSWRImmutable<FetchResponse<FormSchema>>(
    formUuid ? `${restBaseUrl}/o3/forms/${formUuid}` : null,
    openmrsFetch,
  );
  const questions = useMemo(
    () => (data?.data?.pages ?? []).flatMap((p) => p.sections.flatMap((s) => s.questions)),
    [data],
  );
  return {
    formUuid,
    formName: name,
    questions,
    isLoading: formsLoading || isLoading,
    error: formsError || error || (!formsLoading && !formUuid ? new Error('form not published') : undefined),
  };
}

/* ── Answers ────────────────────────────────────────────────────────────── */

export type Answer = string | string[];
export type Answers = Record<string, Answer | undefined>;

export const isBlank = (a?: Answer) => a === undefined || (typeof a === 'string' ? !a.trim() : a.length === 0);

/** The form's own hide rules decide whether a question applies. */
export function isHidden(q: Question, questions: Question[], answers: Answers): boolean {
  const expression = q.hide?.hideWhenExpression;
  if (!expression) return false;
  const context: Record<string, unknown> = {
    isEmpty: (v: unknown) => v === null || v === undefined || v === '',
  };
  for (const other of questions) {
    const a = answers[other.id];
    context[other.id] = isBlank(a) ? null : other.questionOptions.rendering === 'number' ? Number(a) : a;
  }
  try {
    return evaluateAsBoolean(expression, context as never);
  } catch {
    return false; // never lose a question because its rule could not be read
  }
}

/** The last recorded answer to a question on this stay, in a form the note can re-use. */
export function lastAnswer(q: Question, kardex: Kardex): { value: Answer; text: string; at: string } | null {
  const v = Object.values(kardex.values).find((k) => k.field.conceptUuid === q.questionOptions.concept);
  if (!v || !v.text) return null;
  const labels = (q.questionOptions.answers ?? []).filter((a) => v.answerUuids.includes(a.concept));
  return {
    value: labels.length ? labels[0].concept : v.text,
    text: labels.length ? labels.map((l) => l.label).join(', ') : v.text,
    at: v.recordedAt,
  };
}

/* ── Saving ─────────────────────────────────────────────────────────────── */

const CLINICIAN_ROLE = '240b26f9-dd88-4172-823d-4a8bfeb7841f';

/**
 * Saves answers as a normal "Nursing Notes" encounter, with the same field paths the
 * form engine writes, so the note can still be opened and edited as that form.
 */
export function useSaveNursingNote(patientUuid: string, visitUuid?: string, wardUuid?: string) {
  const { nursingKardex } = useConfig<IpdConfig>();
  const { formUuid, questions } = useNursingQuestions();
  const session = useSession();
  return async (answers: Answers) => {
    const provider = session?.currentProvider?.uuid;
    if (!provider) throw new Error('Your user account is not linked to a provider, so it cannot sign a nursing note.');
    if (!formUuid || !visitUuid) throw new Error('The nursing form or the active visit is not available.');
    const obs = questions
      .filter((q) => !isBlank(answers[q.id]) && !isHidden(q, questions, answers))
      .flatMap((q) => {
        const a = answers[q.id];
        return (Array.isArray(a) ? a : [a]).map((value) => ({
          concept: q.questionOptions.concept,
          value: q.questionOptions.rendering === 'number' ? Number(value) : value.trim(),
          formFieldNamespace: 'rfe-forms',
          formFieldPath: `rfe-forms-${q.id}`,
        }));
      });
    return openmrsFetch(`${restBaseUrl}/encounter`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: {
        patient: patientUuid,
        visit: visitUuid,
        location: session?.sessionLocation?.uuid ?? wardUuid,
        encounterType: nursingKardex.encounterTypeUuid,
        form: formUuid,
        encounterProviders: [{ provider, encounterRole: CLINICIAN_ROLE }],
        obs,
      },
    });
  };
}

export const errorText = (e: unknown) =>
  (e as { responseBody?: { error?: { message?: string } } })?.responseBody?.error?.message ??
  (e as Error)?.message ??
  String(e);

/* ── Shifts ─────────────────────────────────────────────────────────────── */

const SHIFT_NAMES: Record<string, string> = { '1': 'Morning', '2': 'Evening', '3': 'Night' };

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
};

/** The shift a moment falls in, from config.shiftDetails (a shift may run past midnight). */
export function shiftAt(shiftDetails: IpdConfig['shiftDetails'], at = new Date()) {
  const mins = at.getHours() * 60 + at.getMinutes();
  for (const [no, s] of Object.entries(shiftDetails ?? {})) {
    const a = toMin(s.shiftStartTime);
    const b = toMin(s.shiftEndTime);
    if (a <= b ? mins >= a && mins < b : mins >= a || mins < b) {
      return { no, name: SHIFT_NAMES[no] ?? `Shift ${no}`, start: s.shiftStartTime, end: s.shiftEndTime };
    }
  }
  return null;
}

/** The form's shift answer ("Morning shift") that matches a shift name. */
export function shiftAnswer(questions: Question[], shiftName?: string) {
  const q = questions.find((x) => x.id === 'shift');
  return q?.questionOptions.answers?.find((a) => shiftName && a.label.startsWith(shiftName))?.concept;
}

/* ── What needs a doctor ────────────────────────────────────────────────── */

/** Answers that must be reported when they are a configured risk. */
const REPORT_KEYS = ['consciousness', 'condition', 'pain', 'evaluation'];

/** Whether an unsaved answer is a risk that has to be reported to a doctor. */
export function isReportable(field: KardexField | undefined, answer: Answer | undefined, painAlertFrom: number) {
  if (!field || isBlank(answer) || !REPORT_KEYS.includes(field.key)) return false;
  return field.key === 'pain' ? Number(answer) >= painAlertFrom : field.alertValues.includes(answer as string);
}

export interface Concern {
  key: string;
  label: string;
  text: string;
  was?: string;
  since: string;
}

/**
 * Risks recorded on this stay that no later (or same) note says a doctor was told about.
 * A risk counts from the note where the answer last changed, so getting worse again re-opens it.
 */
export function openConcerns(entries: KardexEntry[]): Concern[] {
  const informedAt = entries
    .filter((e) => e.values.doctorInformed?.answerUuids.includes(YES_UUID))
    .map((e) => new Date(e.at).getTime());
  const out: Concern[] = [];
  for (const key of REPORT_KEYS) {
    const answered = entries.map((e) => e.values[key]).filter(Boolean) as KardexValue[];
    let i = answered.length - 1;
    if (i < 0 || !answered[i].isAlert) continue;
    const current = answered[i];
    while (i > 0 && answered[i - 1].text === current.text) i--;
    const since = answered[i].recordedAt;
    if (informedAt.some((at) => at >= new Date(since).getTime())) continue;
    out.push({ key, label: current.field.label, text: current.text, was: answered[i - 1]?.text, since });
  }
  return out;
}

/** "Stable" or "Improving" recorded while consciousness is not Alert: worth another look. */
export const conditionConflict = (values: Kardex['values']) =>
  !!values.condition && !values.condition.isAlert && !!values.consciousness?.isAlert;
