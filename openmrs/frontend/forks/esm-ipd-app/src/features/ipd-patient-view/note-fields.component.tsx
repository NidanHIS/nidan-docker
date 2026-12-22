import React from 'react';
import { useTranslation } from 'react-i18next';
import { Checkmark } from '@carbon/react/icons';
import type { Answer, Question } from './nursing-note.resource';
import styles from './nursing-note.scss';

interface Props {
  question: Question;
  label?: string;
  value?: Answer;
  last?: string | null;
  required?: boolean;
  onChange: (value: Answer | undefined) => void;
}

/** One question of the nursing form, drawn as large buttons (choices, 0–10) or a text box. */
const NoteField: React.FC<Props> = ({ question: q, label, value, last, required, onChange }) => {
  const { t } = useTranslation();
  const { rendering, answers = [], min, max } = q.questionOptions;
  const title = label ?? q.label;
  const isScale = rendering === 'number' && Number(max) <= 10;
  const options = isScale
    ? Array.from({ length: Number(max) - Number(min ?? 0) + 1 }, (_, i) => String(i + Number(min ?? 0))).map((n) => ({
        concept: n,
        label: n,
      }))
    : answers;

  return (
    <div className={styles.field} id={`note-${q.id}`}>
      <div className={styles.fieldHead}>
        <span className={styles.fieldLabel}>
          {title}
          {required ? ' *' : ''}
        </span>
        {last && (
          <span className={styles.last}>
            {t('last', 'Last')}: <b>{last}</b>
          </span>
        )}
      </div>

      {rendering === 'checkbox' ? (
        <div className={styles.checks}>
          {options.map((o) => {
            const list = (value as string[]) ?? [];
            const on = list.includes(o.concept);
            return (
              <label key={o.concept} className={on ? styles.checkOn : undefined}>
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => onChange(on ? list.filter((x) => x !== o.concept) : [...list, o.concept])}
                />
                {o.label}
              </label>
            );
          })}
        </div>
      ) : options.length ? (
        <div className={`${styles.options} ${isScale ? styles.scale : ''}`} role="group" aria-label={title}>
          {options.map((o) => {
            const on = value === o.concept;
            return (
              <button
                key={o.concept}
                type="button"
                aria-pressed={on}
                className={on ? styles.optionOn : styles.option}
                onClick={() => onChange(on ? undefined : o.concept)}
              >
                {on && !isScale && <Checkmark size={16} />}
                {o.label}
              </button>
            );
          })}
        </div>
      ) : rendering === 'textarea' ? (
        <textarea
          className={styles.input}
          rows={3}
          aria-label={title}
          value={(value as string) ?? ''}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          className={styles.input}
          type={rendering === 'number' ? 'number' : 'text'}
          min={min}
          max={max}
          aria-label={title}
          value={(value as string) ?? ''}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {q.questionInfo && <p className={styles.info}>{q.questionInfo}</p>}
    </div>
  );
};

export default NoteField;
