import React from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import styles from './view-switch.scss';

export type QueueView = 'doctor' | 'classic';

/** Same switch on both screens: the doctor queue (new) and the classic Service queues tables. */
const ViewSwitch: React.FC<{ value: QueueView; onChange: (v: QueueView) => void }> = ({ value, onChange }) => {
  const { t } = useTranslation();
  const opts: Array<[QueueView, string]> = [
    ['doctor', t('doctorView', 'Doctor view')],
    ['classic', t('classicView', 'Classic view')],
  ];
  return (
    <div className={styles.switch} role="radiogroup" aria-label={t('queueView', 'Queue view')}>
      {opts.map(([v, label]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          className={classNames({ [styles.on]: value === v })}
          onClick={() => value !== v && onChange(v)}
        >
          {label}
        </button>
      ))}
    </div>
  );
};

export default ViewSwitch;
