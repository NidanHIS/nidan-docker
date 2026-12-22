import React, { useCallback } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import { ConfigurableLink, launchWorkspace2, navigate, showSnackbar, useConfig } from '@openmrs/esm-framework';
import { useStartVisitIfNeeded } from '@openmrs/esm-patient-common-lib';
import { type ChartConfig, type ConsultAction } from '../config-schema';
import {
  chartUrl,
  nameOf,
  useConsultQueue,
  useEndQueueOnCompleteDisposition,
  useRefreshChartOnWorkspaceClose,
  usePatientAlerts,
  waitLabel,
} from './consult.resource';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import styles from './consult.scss';

interface Props {
  patientUuid: string;
}

function useRunAction(patientUuid: string) {
  const startVisitIfNeeded = useStartVisitIfNeeded(patientUuid);
  return useCallback(
    (a: ConsultAction) =>
      startVisitIfNeeded().then((ok) => {
        if (ok) launchWorkspace2(a.workspace, a.orderTypeUuid ? { orderTypeUuid: a.orderTypeUuid } : {});
      }),
    [startVisitIfNeeded],
  );
}

/**
 * Consultation strip under the patient banner (ux-review/preview.html, screen ②):
 * alert chips (allergies, active conditions, active medicines, queue status) and
 * the labelled action dock. It sits inside the pinned chart header.
 */
export const ConsultBar: React.FC<Props> = ({ patientUuid }) => {
  const { t } = useTranslation();
  const config = useConfig<ChartConfig>();
  const c = config.consult;
  const alerts = usePatientAlerts(patientUuid, config.drugOrderTypeUUID);
  const queue = useConsultQueue(patientUuid, c.waitingStatusConceptUuid, c.defaultPriorityConceptUuid);
  const run = useRunAction(patientUuid);
  const mine = queue.mine;

  return (
    <>
      <div className={classNames(styles.consultBar, styles.chips)} aria-label={t('patientAlerts', 'Patient alerts')}>
        {!alerts.loaded ? (
          <span className={styles.chip}>{t('loadingAlerts', 'Loading alerts…')}</span>
        ) : (
          <>
            {alerts.allergies.length > 0 ? (
              <span className={classNames(styles.chip, styles.crit)}>
                ⚠ {t('allergyColon', 'Allergy:')} {alerts.allergies.join(', ')}
              </span>
            ) : (
              <span className={classNames(styles.chip, styles.warn)}>
                {t('allergiesNotRecorded', 'Allergies not recorded')}
              </span>
            )}
            {alerts.conditions.slice(0, 3).map((name) => (
              <span key={name} className={styles.chip}>
                {name}
              </span>
            ))}
            {alerts.conditions.length > 3 && (
              <span className={styles.chip}>
                {t('moreConditions', '+{{n}} conditions', { n: alerts.conditions.length - 3 })}
              </span>
            )}
          </>
        )}
        {alerts.activeMeds != null && (
          <span className={styles.chip}>
            {alerts.activeMeds === 1
              ? t('activeMedicineOne', '1 active medicine')
              : t('activeMedicinesCount', '{{n}} active medicines', { n: alerts.activeMeds })}
          </span>
        )}
        {mine && (
          <span className={classNames(styles.chip, queue.isWaiting(mine) ? styles.warn : styles.info)}>
            <i className={styles.dot} />
            {mine.status?.display} · {waitLabel(mine.startedAt)}
          </span>
        )}
      </div>

      <div className={classNames(styles.consultBar, styles.dock)} role="toolbar" aria-label={t('consultationActions', 'Consultation actions')}>
        {c.actions.map((a) => (
          <button
            key={a.workspace + a.label}
            type="button"
            className={classNames(styles.btn, a.primary ? styles.btnP : styles.btnDock)}
            onClick={() => run(a)}
          >
            {t(a.label, a.label)}
          </button>
        ))}
      </div>
    </>
  );
};

/** Bottom bar: back to the queue, write note, disposition, next patient. */
export const ConsultFooter: React.FC<Props> = ({ patientUuid }) => {
  const { t } = useTranslation();
  const config = useConfig<ChartConfig>();
  const c = config.consult;
  const queue = useConsultQueue(patientUuid, c.waitingStatusConceptUuid, c.defaultPriorityConceptUuid);
  const run = useRunAction(patientUuid);
  const note = c.actions.find((a) => a.primary) ?? c.actions[0];
  const d = c.disposition;
  const startVisitIfNeeded = useStartVisitIfNeeded(patientUuid);
  useRefreshChartOnWorkspaceClose(patientUuid);
  useEndQueueOnCompleteDisposition(patientUuid, queue.patientEntries, d?.questionConceptUuid, d?.completeAnswerConceptUuids, () =>
    queue.mutate(),
  );
  const goNext = async () => {
    const n = await queue.fetchNext().catch(() => undefined);
    if (n) {
      navigate({ to: chartUrl(n.patient.uuid) });
    } else {
      showSnackbar({ kind: 'info', title: t('noOneWaiting', 'No one is waiting'), isLowContrast: true });
    }
  };
  const openDisposition = () =>
    startVisitIfNeeded().then((ok) => {
      if (ok) {
        launchWorkspace2('patient-form-entry-workspace', {
          workspaceTitle: t('dispositionNote', 'Disposition note'),
          form: { uuid: d.formUuid, display: 'Disposition Note', name: 'Disposition Note' },
          encounterUuid: '',
          additionalProps: { mode: 'enter', openClinicalFormsWorkspaceOnFormClose: false },
        });
      }
    });

  return (
    <footer className={styles.footer}>
      <div className={styles.footActs}>
        <ConfigurableLink className={classNames(styles.btn, styles.btnS)} to={c.queuePath}>
          ← {t('myQueue', 'My queue')}
        </ConfigurableLink>
        {note && (
          <button type="button" className={classNames(styles.btn, styles.btnP, styles.btnLg)} onClick={() => run(note)}>
            {t(note.label, note.label)}
          </button>
        )}
        {d?.formUuid && (
          <button type="button" className={classNames(styles.btn, styles.btnS, styles.btnLg)} onClick={openDisposition}>
            {t(d.label, d.label)}
          </button>
        )}
        <button type="button" className={classNames(styles.btn, styles.btnS, styles.btnLg)} onClick={goNext}>
          {t('nextPatient', 'Next patient')} →
        </button>
      </div>
    </footer>
  );
};
