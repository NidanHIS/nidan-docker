import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@carbon/react';
import { Launch } from '@carbon/react/icons';
import { closeWorkspaceGroup2, navigate } from '@openmrs/esm-framework';
import styles from './ipd-patient-view.scss';

/**
 * Shown in the ward's patient panel (ward-patient-workspace-header-slot).
 * Opens the full-page IPD patient view and remembers which ward page to return to.
 */
const OpenIpdViewButton: React.FC<{ patientUuid?: string }> = ({ patientUuid }) => {
  const { t } = useTranslation();
  if (!patientUuid) return null;

  const open = async () => {
    const from = window.location.pathname;
    // Close the ward panel first; it asks before discarding unsaved input and returns false if the user stays.
    const closed = await closeWorkspaceGroup2();
    if (closed === false) return;
    const base = window.getOpenmrsSpaBase().replace(/\/$/, '');
    navigate({
      to: `${base}/ipd-patient/${patientUuid}?from=${encodeURIComponent(from)}`,
    });
  };

  return (
    <div className={styles.wardButtonWrap}>
      <Button kind="primary" size="sm" renderIcon={Launch} onClick={open}>
        {t('openIpdView', 'Open IPD view')}
      </Button>
    </div>
  );
};

export default OpenIpdViewButton;
