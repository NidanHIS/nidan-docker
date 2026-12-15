import React, { useCallback, useState } from 'react';
import { Tabs, TabList, Tab, TabPanels, TabPanel } from '@carbon/react';
import { useTranslation } from 'react-i18next';
import { useConfig } from '@openmrs/esm-framework';
import PatientQueueHeader from './patient-queue-header/patient-queue-header.component';
import ClinicMetrics from './metrics/metrics-container.component';
import DefaultQueueTable from './queue-table/default-queue-table.component';
import AdmittedPatientsTable from './admitted-patients/admitted-patients-table.component';
import DoctorQueue from './doctor-queue/doctor-queue.component';
import ViewSwitch from './doctor-queue/view-switch.component';
import { type ConfigObject } from './config-schema';
import styles from './home.scss';

const VIEW_KEY = 'nidan.serviceQueues.view';

const Home: React.FC = () => {
  const { t } = useTranslation();
  const config = useConfig<ConfigObject>();
  const [view, setView] = useState<'doctor' | 'classic'>(() =>
    localStorage.getItem(VIEW_KEY) === 'classic' ? 'classic' : 'doctor',
  );
  const choose = useCallback((v: 'doctor' | 'classic') => {
    localStorage.setItem(VIEW_KEY, v);
    setView(v);
  }, []);

  if (config.doctorQueue?.enabled && view === 'doctor') {
    return <DoctorQueue onShowClassic={() => choose('classic')} />;
  }

  return (
    <div className={styles.homeContainer}>
      {config.doctorQueue?.enabled && (
        <div className={styles.viewSwitch}>
          <ViewSwitch value="classic" onChange={choose} />
        </div>
      )}
      <PatientQueueHeader showFilters />
      <ClinicMetrics />
      <Tabs defaultSelectedIndex={2}>
        <TabList className={styles.tabList} aria-label={t('patientQueueTabs', 'Patient Queue Tabs')}>
          <Tab>{t('activePatients', 'Active patients')}</Tab>
          <Tab>{t('todaysPatients', "Today's patients")}</Tab>
          <Tab>{t('myPatients', 'My patients')}</Tab>
          <Tab>{t('admittedPatients', 'Admitted patients')}</Tab>
        </TabList>
        <TabPanels>
          <TabPanel className={styles.tabPanel}>
            <DefaultQueueTable filterType="active" />
          </TabPanel>
          <TabPanel className={styles.tabPanel}>
            <DefaultQueueTable filterType="today" />
          </TabPanel>
          <TabPanel className={styles.tabPanel}>
            <DefaultQueueTable filterType="my-patients" />
          </TabPanel>
          <TabPanel className={styles.tabPanel}>
            <AdmittedPatientsTable />
          </TabPanel>
        </TabPanels>
      </Tabs>
    </div>
  );
};

export default Home;
