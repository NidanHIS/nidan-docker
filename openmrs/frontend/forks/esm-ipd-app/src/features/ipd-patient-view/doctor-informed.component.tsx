import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { showSnackbar, useConfig } from '@openmrs/esm-framework';
import type { IpdConfig } from '../../config-schema';
import { when } from './care-today.component';
import { refreshPage } from './ipd-actions';
import {
  type Concern,
  errorText,
  shiftAnswer,
  shiftAt,
  useNursingQuestions,
  useSaveNursingNote,
  YES_UUID,
} from './nursing-note.resource';
import Modal from './modal.component';
import styles from './nursing-note.scss';

interface Props {
  patientUuid: string;
  visitUuid?: string;
  wardUuid?: string;
  concerns: Concern[];
  onClose: () => void;
}

/** Records who was told about a worsening patient. It is a record only: nothing is sent. */
const DoctorInformedDialog: React.FC<Props> = ({ patientUuid, visitUuid, wardUuid, concerns, onClose }) => {
  const { t } = useTranslation();
  const { shiftDetails } = useConfig<IpdConfig>();
  const { questions } = useNursingQuestions();
  const save = useSaveNursingNote(patientUuid, visitUuid, wardUuid);
  const [doctor, setDoctor] = useState('');
  const [advice, setAdvice] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const onSave = async () => {
    setSaving(true);
    setError('');
    try {
      await save({
        shift: shiftAnswer(questions, shiftAt(shiftDetails)?.name),
        doctorInformed: YES_UUID,
        doctorInformedReason: [
          `Spoke to ${doctor.trim()}`,
          `Reported ${concerns.map((c) => `${c.label}: ${c.text}`).join('; ')}`,
          advice.trim() ? `Advice: ${advice.trim()}` : '',
        ]
          .filter(Boolean)
          .join('. '),
      });
      showSnackbar({
        kind: 'success',
        title: t('doctorInformedSaved', 'Recorded: doctor informed'),
        isLowContrast: true,
      });
      onClose();
      setTimeout(refreshPage, 300);
    } catch (e) {
      setError(errorText(e));
      setSaving(false);
    }
  };

  return (
    <Modal
      className={styles.modal}
      label={t('recordDoctorInformed', 'Record that the doctor was informed')}
      onDismiss={() => !saving && !doctor && !advice && onClose()}
    >
      <h3>{t('recordDoctorInformed', 'Record that the doctor was informed')}</h3>
      <p className={styles.sub}>
        {t('doctorInformedHow', 'Save this after you have spoken to the doctor. This does not send a message.')}
      </p>
      <ul className={styles.facts}>
        {concerns.map((c) => (
          <li key={c.key}>
            <b>{c.label}:</b> {c.text}
            {c.was ? `, ${t('was', 'was {{v}}', { v: c.was })}` : ''}. {when(c.since)}
          </li>
        ))}
      </ul>
      <label>
        {t('whichDoctor', 'Which doctor did you speak to? *')}
        <input className={styles.input} autoFocus value={doctor} onChange={(e) => setDoctor(e.target.value)} />
      </label>
      <label>
        {t('whatAdvice', 'What did they advise?')}
        <textarea className={styles.input} rows={2} value={advice} onChange={(e) => setAdvice(e.target.value)} />
      </label>
      {error && (
        <div className={styles.problem} role="alert">
          {t('notSaved', 'Not saved')}: {error}
        </div>
      )}
      <div className={styles.modalActions}>
        <button type="button" className={styles.secondary} disabled={saving} onClick={onClose}>
          {t('cancel', 'Cancel')}
        </button>
        <button
          type="button"
          className={styles.primary}
          disabled={!doctor.trim() || saving || !questions.length}
          onClick={onSave}
        >
          {saving ? t('saving', 'Saving…') : t('saveAsInformed', 'Save as informed now')}
        </button>
      </div>
    </Modal>
  );
};

export default DoctorInformedDialog;
