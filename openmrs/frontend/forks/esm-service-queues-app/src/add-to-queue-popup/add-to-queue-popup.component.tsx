import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import useSWR from 'swr';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import { InlineLoading } from '@carbon/react';
import { ConfigurableLink, launchWorkspace2, openmrsFetch, restBaseUrl, useVisit } from '@openmrs/esm-framework';
import { AddPatientToQueueContextProvider } from '../create-queue-entry/add-patient-to-queue-context';
import ExistingVisitForm from '../create-queue-entry/existing-visit-form/existing-visit-form.component';
import { serviceQueuesPatientSearchWorkspace } from '../constants';
import styles from './add-to-queue-popup.scss';

interface SearchPatient {
  uuid: string;
  display: string;
  person: { display?: string; gender?: string; age?: number };
}

interface Props {
  serviceUuid?: string;
  onClose: () => void;
}

/**
 * "Add patient to queue" as a popup: search → pick a patient → the existing queue form
 * (same fields and save logic as the side-panel workspace). Clicking outside or Esc closes it.
 * A patient without an active visit continues in the standard start-visit workspace.
 */
const AddToQueuePopup: React.FC<Props> = ({ serviceUuid, onClose }) => {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<SearchPatient | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return createPortal(
    <div
      className={styles.backdrop}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}>
      <div className={styles.dialog} role="dialog" aria-modal="true" aria-label={t('addPatientToQueue', 'Add patient to queue')}>
        <div className={styles.head}>
          <h2>{t('addPatientToQueue', 'Add patient to queue')}</h2>
          <button type="button" className={styles.close} onClick={onClose} aria-label={t('close', 'Close')}>
            ×
          </button>
        </div>
        {selected ? (
          <SelectedPatient
            patient={selected}
            serviceUuid={serviceUuid}
            onBack={() => setSelected(null)}
            onClose={onClose}
          />
        ) : (
          <PatientSearch onSelect={setSelected} />
        )}
      </div>
    </div>,
    document.body,
  );
};

const searchRep = 'custom:(uuid,display,person:(display,gender,age))';

const PatientSearch: React.FC<{ onSelect: (p: SearchPatient) => void }> = ({ onSelect }) => {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(id);
  }, [q]);

  const { data, isLoading, error } = useSWR<{ data: { results: Array<SearchPatient> } }>(
    debounced.length >= 2
      ? `${restBaseUrl}/patient?q=${encodeURIComponent(debounced)}&v=${searchRep}&limit=15`
      : null,
    openmrsFetch,
  );
  const results = data?.data?.results ?? [];

  return (
    <div className={styles.body}>
      <input
        ref={inputRef}
        className={styles.search}
        placeholder={t('searchPatientNameOrId', 'Search by patient name or ID')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        aria-label={t('searchPatient', 'Search patient')}
      />
      <div className={styles.results}>
        {debounced.length < 2 ? (
          <p className={styles.hint}>{t('typeTwoLetters', 'Type at least 2 letters of the name, or the patient ID.')}</p>
        ) : isLoading ? (
          <InlineLoading description={t('searching', 'Searching…')} />
        ) : error ? (
          <p className={styles.err}>{t('searchFailed', 'Search failed. Please try again.')}</p>
        ) : results.length === 0 ? (
          <p className={styles.hint}>{t('noPatientsFound', 'No patients found for "{{q}}".', { q: debounced })}</p>
        ) : (
          results.map((p) => (
            <button key={p.uuid} type="button" className={styles.result} onClick={() => onSelect(p)}>
              <span className={styles.avatar}>{initials(nameOf(p))}</span>
              <span>
                <span className={styles.name}>{nameOf(p)}</span>
                <span className={styles.meta}>{metaOf(p)}</span>
              </span>
              <span className={styles.chev}>›</span>
            </button>
          ))
        )}
      </div>
      <div className={styles.foot}>
        <ConfigurableLink to="${openmrsSpaBase}/patient-registration" className={styles.link}>
          + {t('registerNewPatient', 'Register a new patient')}
        </ConfigurableLink>
      </div>
    </div>
  );
};

const SelectedPatient: React.FC<{
  patient: SearchPatient;
  serviceUuid?: string;
  onBack: () => void;
  onClose: () => void;
}> = ({ patient, serviceUuid, onBack, onClose }) => {
  const { t } = useTranslation();
  const { activeVisit, isLoading, error } = useVisit(patient.uuid);

  const startVisit = () => {
    onClose();
    launchWorkspace2(
      serviceQueuesPatientSearchWorkspace,
      { selectedPatientUuid: patient.uuid, currentServiceQueueUuid: serviceUuid },
      { startVisitWorkspaceName: 'queue-patient-search-start-visit-workspace' },
    );
  };

  return (
    <div className={styles.body}>
      <div className={styles.picked}>
        <span className={styles.avatar}>{initials(nameOf(patient))}</span>
        <span>
          <span className={styles.name}>{nameOf(patient)}</span>
          <span className={styles.meta}>{metaOf(patient)}</span>
        </span>
        <button type="button" className={styles.link} onClick={onBack}>
          ← {t('changePatient', 'Change patient')}
        </button>
      </div>
      <div className={styles.form}>
        {isLoading ? (
          <InlineLoading description={t('loading', 'Loading…')} />
        ) : error ? (
          <p className={styles.err}>{t('errorFetchingVisit', 'Error fetching patient visit')}</p>
        ) : activeVisit ? (
          <AddPatientToQueueContextProvider value={{ currentServiceQueueUuid: serviceUuid }}>
            <ExistingVisitForm visit={activeVisit} closeWorkspace={() => (onClose(), Promise.resolve(true))} />
          </AddPatientToQueueContextProvider>
        ) : (
          <div className={styles.noVisit}>
            <p>{t('visitRequiredToCreateQueueEntry', 'A visit is required to add this patient to the queue')}</p>
            <button type="button" className={classNames(styles.btn, styles.btnP)} onClick={startVisit}>
              {t('startVisit', 'Start visit')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

function nameOf(p: SearchPatient) {
  return p.person?.display ?? p.display.split(' - ').pop();
}
function metaOf(p: SearchPatient) {
  const id = p.display.includes(' - ') ? p.display.split(' - ')[0] : null;
  return [p.person?.gender, p.person?.age != null ? `${p.person.age} y` : null, id].filter(Boolean).join(' · ');
}
function initials(name = '') {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join('');
}

export default AddToQueuePopup;
