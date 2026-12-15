import React, { useCallback, useState } from 'react';
import { Button } from '@carbon/react';
import { AddIcon } from '@openmrs/esm-framework';
import { useTranslation } from 'react-i18next';
import { useServiceQueuesStore } from '../../store/store';
import AddToQueuePopup from '../../add-to-queue-popup/add-to-queue-popup.component';

/**
 * Opens "Add patient to queue" as a popup (search → queue form). `className` lets the
 * doctor queue render it as its own styled button instead of the Carbon one.
 */
const AddPatientToQueueButton: React.FC<{ className?: string }> = ({ className }) => {
  const { t } = useTranslation();
  const { selectedServiceUuid } = useServiceQueuesStore();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const label = t('addPatientToQueue', 'Add patient to queue');

  return (
    <>
      {className ? (
        <button type="button" className={className} onClick={() => setOpen(true)}>
          <AddIcon size={16} />
          {label}
        </button>
      ) : (
        <Button
          kind="secondary"
          renderIcon={(props) => <AddIcon size={16} {...props} />}
          size="sm"
          onClick={() => setOpen(true)}>
          {label}
        </Button>
      )}
      {open && <AddToQueuePopup serviceUuid={selectedServiceUuid} onClose={close} />}
    </>
  );
};

export default AddPatientToQueueButton;
