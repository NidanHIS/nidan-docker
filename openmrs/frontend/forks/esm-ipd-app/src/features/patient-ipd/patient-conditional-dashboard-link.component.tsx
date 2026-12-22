import React from 'react';
import { BrowserRouter } from 'react-router-dom';
import { DashboardExtension, usePatient, userHasAccess, useSession } from '@openmrs/esm-framework';
import { usePatientChartStore } from '@openmrs/esm-patient-common-lib';
import { dashboardMeta } from '../../dashboard.meta';
import { usePatientBed } from './use-ipd-patient';


const PatientConditionalDashboardLink: React.FC<{ basePath: string; patientUuid?: string }> = ({
  basePath,
  patientUuid: patientUuidFromProps,
}) => {
  const { patientUuid: patientUuidFromHook } = usePatient();
  const patientUuid = patientUuidFromProps ?? patientUuidFromHook ?? '';
  const { visitContext } = usePatientChartStore(patientUuid);
  const { bed, isLoading: bedLoading } = usePatientBed(patientUuid);
  const session = useSession();

  if (!visitContext || bedLoading) {
    return null;
  }

  if (!bed) {
    return null;
  }


  // userHasAccess also lets superusers / System Developer through (their privilege list is empty).
  const hasIpdAccess = !!session?.user && userHasAccess('IPD Summary', session.user);

  if (!hasIpdAccess) {
    return null;
  }

  return (
    <BrowserRouter>
      <DashboardExtension
        basePath={basePath}
        title={dashboardMeta.title}
        path={dashboardMeta.path}
        icon={dashboardMeta.icon}
      />
    </BrowserRouter>
  );
};

export default PatientConditionalDashboardLink;