import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button, InlineNotification, SkeletonText, Tag } from '@carbon/react';
import { Edit } from '@carbon/react/icons';
import { formatDatetime, launchWorkspace2, useConfig } from '@openmrs/esm-framework';
import type { IpdConfig } from '../../config-schema';
import { type Kardex, useKardex } from './ipd-summary.resource';
import styles from './ipd-summary.scss';

const GROUPS: Array<{ id: string; title: string }> = [
  { id: 'status', title: 'Condition' },
  { id: 'safety', title: 'Safety' },
  { id: 'lines', title: 'Lines, tubes & oxygen' },
  { id: 'needs', title: 'Daily needs' },
  { id: 'care', title: 'Nursing care & plan' },
];

export function formatWhen(iso?: string) {
  if (!iso) return '';
  // formatDatetime already adds the BS date when the Nepali calendar is configured.
  return formatDatetime(new Date(iso));
}

interface KardexCardProps {
  patientUuid: string;
  visitUuid?: string;
  /** Compact = ward print view: key rows only, no buttons */
  compact?: boolean;
  /** Outside the patient chart there is no forms panel; the page passes its own action. */
  onWriteNote?: () => void;
}

const COMPACT_KEYS = ['condition', 'consciousness', 'pain', 'fallRisk', 'pressureRisk', 'iv', 'catheter', 'drain', 'oxygen', 'diet', 'mobility', 'problems', 'plan'];

const KardexCard: React.FC<KardexCardProps> = ({ patientUuid, visitUuid, compact = false, onWriteNote }) => {
  const { t } = useTranslation();
  const { nursingKardex } = useConfig<IpdConfig>();
  const { kardex, isLoading, error } = useKardex(patientUuid, visitUuid);

  // In the chart: opens the Clinical forms panel; the nurse picks the nursing form there.
  const openNursingForm = onWriteNote ?? (() => launchWorkspace2('clinical-forms-workspace', {}));

  if (isLoading) return <SkeletonText paragraph lineCount={4} />;
  if (error) {
    return (
      <InlineNotification
        kind="error"
        lowContrast
        hideCloseButton
        title={t('kardexLoadError', 'Could not load the Kardex')}
        subtitle={error.message}
      />
    );
  }

  return (
    <section className={compact ? styles.kardexCompact : styles.kardex} aria-label={t('nursingKardex', 'Nursing Kardex')}>
      {!compact && (
        <div className={styles.kardexHeader}>
          <div>
            <h5 className={styles.sectionTitle}>{t('nursingKardex', 'Nursing Kardex')}</h5>
            <KardexStamp kardex={kardex} />
          </div>
          <Button kind="tertiary" size="sm" renderIcon={Edit} onClick={openNursingForm}>
            {t('writeNursingNote', 'Write nursing note')}
          </Button>
        </div>
      )}
      {compact && <KardexStamp kardex={kardex} />}

      {kardex.entriesThisVisit === 0 ? (
        <p className={styles.empty}>
          {t('noNursingNotes', 'No nursing note on this admission yet. The Kardex fills from the "{{form}}" form.', {
            form: nursingKardex.formName,
          })}
        </p>
      ) : (
        <div className={compact ? styles.kardexGridCompact : styles.kardexGrid}>
          {GROUPS.map((group) => {
            const fields = nursingKardex.fields.filter(
              (f) => f.group === group.id && (!compact || COMPACT_KEYS.includes(f.key)),
            );
            if (!fields.length) return null;
            return (
              <div key={group.id} className={styles.kardexGroup}>
                <h6 className={styles.groupTitle}>{t(`kardexGroup_${group.id}`, group.title)}</h6>
                <dl className={styles.kv}>
                  {fields.map((f) => {
                    const v = kardex.values[f.key];
                    return (
                      <React.Fragment key={f.key}>
                        <dt>{t(`kardex_${f.key}`, f.label)}</dt>
                        <dd className={v?.isAlert ? styles.alert : v ? undefined : styles.missing}>
                          {v?.text || '—'}
                        </dd>
                      </React.Fragment>
                    );
                  })}
                </dl>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

const KardexStamp: React.FC<{ kardex: Kardex }> = ({ kardex }) => {
  const { t } = useTranslation();
  if (!kardex.lastRecordedAt) return null;
  return (
    <p className={styles.stamp}>
      {t('lastUpdated', 'Last updated {{when}}', { when: formatWhen(kardex.lastRecordedAt) })}
      {kardex.lastRecordedBy ? ` · ${kardex.lastRecordedBy}` : ''}
      {kardex.isStale && (
        <Tag type="red" size="sm" className={styles.staleTag}>
          {t('kardexOutOfDate', 'Out of date')}
        </Tag>
      )}
    </p>
  );
};

export default KardexCard;
