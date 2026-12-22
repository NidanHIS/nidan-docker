import { Type } from '@openmrs/esm-framework';

export const esmPatientChartSchema = {
  defaultFacilityUrl: {
    _type: Type.String,
    _default: '',
    _description: 'Custom URL to load default facility if it is not in the session',
  },
  disableChangingVisitLocation: {
    _type: Type.Boolean,
    _description: 'Whether the visit location field in the Start Visit form should be view-only.',
    _default: false,
  },
  disableEmptyTabs: {
    _type: Type.Boolean,
    _default: false,
    _description: 'Disable notes/tests/medications/encounters tabs when empty',
  },
  encounterEditableDuration: {
    _type: Type.Number,
    _default: 0,
    _description:
      'The number of minutes an encounter is editable after it is created. -1 means the encounter is deletable forever & 0 means never.',
  },
  encounterEditableDurationOverridePrivileges: {
    _type: Type.Array,
    _elements: {
      _type: Type.String,
    },
    _default: ['Edit Encounters'],
    _description:
      'The privileges that allow users to edit encounters even after the editable duration (set by `encounterEditableDuration`) has expired. Any privilege in the list is sufficient to edit the encounter.',
  },
  encounterDeletableDuration: {
    _type: Type.Number,
    _default: 0,
    _description:
      'The number of minutes an encounter is deletable after it is created. -1 means the encounter is deletable forever & 0 means never.',
  },
  encounterDeleteableDurationOverridePrivileges: {
    _type: Type.Array,
    _elements: {
      _type: Type.String,
    },
    _default: ['Delete Encounters'],
    _description:
      'The privileges that allow users to delete encounters even after the deleteable duration (set by `encounterDeleteableDuration`) has expired. Any privilege in the list is sufficient to delete the encounter.',
  },
  freeTextFieldConceptUuid: {
    _type: Type.ConceptUuid,
    _default: '5622AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  },
  consultationEncounterTypeUUid: {
    _type: Type.ConceptUuid,
    _default: 'dd528487-82a5-4082-9c72-ed246bd49591',
  },
  logo: {
    alt: {
      _type: Type.String,
      _default: 'Logo',
      _description: 'Alt text, shown on hover',
    },
    name: {
      _type: Type.String,
      _default: '',
      _description: 'The organization name displayed when image is absent',
    },
    src: {
      _type: Type.String,
      _default: '',
      _description: 'A path or URL to an image. Defaults to the OpenMRS SVG sprite.',
    },
  },
  notesConceptUuids: {
    _type: Type.Array,
    _elements: {
      _type: Type.ConceptUuid,
    },
    _default: ['162169AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'],
  },
  obsConceptUuidsToHide: {
    _type: Type.Array,
    _elements: {
      _type: Type.ConceptUuid,
    },
    _description:
      'An array of concept UUIDs. If an observation has a concept UUID that matches any of the ones in this array, it will be hidden from the observations list in the Encounters summary table.',
    _default: [],
  },
  offlineVisitTypeUuid: {
    _type: Type.UUID,
    _description: 'The UUID of the visit type to be used for the automatically created offline visits.',
    _default: 'a22733fa-3501-4020-a520-da024eeff088',
  },
  restrictByVisitLocationTag: {
    _type: Type.Boolean,
    _description:
      'On the start visit form, whether to restrict the visit location to locations with the Visit Location tag',
    _default: false,
  },
  showAllEncountersTab: {
    _type: Type.Boolean,
    _description: 'Shows the All Encounters Tab of Patient Visits section in Patient Chart',
    _default: true,
  },
  showRecommendedVisitTypeTab: {
    _type: Type.Boolean,
    _description: 'Whether start visit form should display recommended visit type tab. Requires `visitTypeResourceUrl`',
    _default: false,
  },
  showServiceQueueFields: {
    _type: Type.Boolean,
    _description: 'Whether start visit form should display service queue fields`',
    _default: false,
  },
  showUpcomingAppointments: {
    _type: Type.Boolean,
    _description: 'Whether start visit form should display upcoming appointments',
    _default: false,
  },
  visitAttributeTypes: {
    _type: Type.Array,
    _elements: {
      _type: Type.Object,
      uuid: {
        _type: Type.UUID,
        _description: 'UUID of the visit attribute type',
      },
      required: {
        _type: Type.Boolean,
        _description: 'Whether the attribute type field is required or not',
        _default: false,
      },
      displayInThePatientBanner: {
        _type: Type.Boolean,
        _description: "Whether we should show this visit attribute's value in the patient banner",
        _default: true,
      },
    },
    _description: 'List of visit attribute types shown when filling the visit form',
    _default: [
      {
        uuid: '57ea0cbb-064f-4d09-8cf4-e8228700491c',
        required: false,
        displayInThePatientBanner: true,
      },
      {
        uuid: 'aac48226-d143-4274-80e0-264db4e368ee',
        required: false,
        displayInThePatientBanner: true,
      },
      {
        uuid: 'e965fdc6-42c1-4167-9dfe-0b3865a6d2e6',
        required: false,
        displayInThePatientBanner: true,
      }
    ],
  },
  visitDiagnosisConceptUuid: {
    _type: Type.ConceptUuid,
    _default: '159947AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  },
  visitTypeResourceUrl: {
    _type: Type.String,
    _default: '/etl-latest/etl/patient/',
    _description: 'Custom URL to load resources required for showing recommended visit types',
  },
  trueConceptUuid: {
    _type: Type.ConceptUuid,
    _description: 'Default concept uuid for true in forms',
    _default: '1065AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  },
  falseConceptUuid: {
    _type: Type.ConceptUuid,
    _description: 'Default concept uuid for false in forms',
    _default: '1066AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  },
  otherConceptUuid: {
    _type: Type.ConceptUuid,
    _description: 'Default concept uuid for other in forms',
    _default: '5622AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  },
  tileDefinitions: {
    _type: Type.Array,
    _default: [
      {
        title: 'Weight and Height',
        columns: [
          {
            title: 'Weight',
            concept: '5089AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
            encounterType: '67a71486-1a54-468f-ac3e-7091a9a79584',
            hasSummary: true,
          },
          {
            title: 'Height',
            concept: '5090AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
            encounterType: '67a71486-1a54-468f-ac3e-7091a9a79584',
            hasSummary: true,
          },
        ],
      },
    ],
    _description: 'Definitions for clinical summary tiles with their concepts and encounter types',
  },
  requireActiveVisitForEncounterTile: {
    _type: Type.Boolean,
    _description: 'Whether to require an active visit for the encounter tile',
    _default: true,
  },
  itemsOverview: {
    showMedicines: {
      _type: Type.Boolean,
      _default: true,
      _description:
        'Show the active medicines list in the allergies/problems panel on the summary. Turn off when the doctor snapshot already lists current medicines, so they are not shown twice.',
    },
  },
  drugOrderTypeUUID: {
    _type: Type.UUID,
    _description: "UUID for the 'Drug' order type to fetch medications",
    _default: '131168f4-15f5-102d-96e4-000c29c2a5d7',
  },
  deathDateConceptUuid: {
    _type: Type.ConceptUuid,
    _description: 'Concept UUID for the pronounced death date and time',
    _default: 'ebe93dec-73a0-4703-abec-e05164896fe3',
  },
  causeOfDeathConceptUuid: {
    _type: Type.ConceptUuid,
    _description: 'Concept UUID for the primary cause of death',
    _default: '0249a235-db19-46c7-abda-7bbd61563821',
  },
  doctorSnapshot: {
    labResultCount: {
      _type: Type.Number,
      _default: 6,
      _description: 'How many recent lab results the doctor snapshot lists.',
    },
    labCatalogueConcept: {
      _type: Type.String,
      _default: '',
      _description:
        'Concept set of the lab test catalogue (departments → tests → components). Lets the lab report put results that arrived without an order (e.g. from OpenELIS) under the right test. Empty: such results are listed under their encounter type.',
    },
    labReportEncounterTypeUuid: {
      _type: Type.String,
      _default: '',
      _description:
        'Encounter type the lab saves results in. Empty: the lab report looks at all of the patient\'s encounters for results linked to an order.',
    },
    concepts: {
      chiefComplaint: {
        _type: Type.Array,
        _elements: { _type: Type.ConceptUuid },
        _default: ['160531AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'],
        _description: 'Free-text concepts shown as the reason for today\'s visit (latest wins).',
      },
      plan: {
        _type: Type.Array,
        _elements: { _type: Type.ConceptUuid },
        _default: ['162169AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'],
        _description: 'Free-text concepts shown as the plan / note from the last visit (latest wins).',
      },
      systolic: { _type: Type.ConceptUuid, _default: '5085AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' },
      diastolic: { _type: Type.ConceptUuid, _default: '5086AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' },
      pulse: { _type: Type.ConceptUuid, _default: '5087AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' },
      temperature: { _type: Type.ConceptUuid, _default: '5088AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' },
      spo2: { _type: Type.ConceptUuid, _default: '5092AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' },
      respiratoryRate: { _type: Type.ConceptUuid, _default: '5242AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' },
      weight: { _type: Type.ConceptUuid, _default: '5089AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' },
      height: { _type: Type.ConceptUuid, _default: '5090AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' },
    },
    imaging: {
      impressionConcept: {
        _type: Type.String,
        _default: '',
        _description: 'Free-text concept of the radiology report\'s impression. Empty: the Imaging panel says no reports.',
      },
      findingsConcept: {
        _type: Type.String,
        _default: '',
        _description: 'Free-text concept of the radiology report\'s findings (shown folded).',
      },
      orderTypeUuid: {
        _type: Type.String,
        _default: 'c19c8e82-8b8d-4b4e-b1ff-3f09890b2db3',
        _description: 'Imaging order type, used to name the test a report belongs to.',
      },
      viewerUrl: {
        _type: Type.String,
        _default: '/ohif/viewer',
        _description:
          'Image viewer (OHIF) the eye button opens, with ?StudyInstanceUIDs=<order accession number>. Same setting as ohifViewerUrl of the imaging orders app.',
      },
    },
  },
  consult: {
    enabled: {
      _type: Type.Boolean,
      _default: true,
      _description:
        'Consultation layout (NidanEHR): pinned banner with alert chips, labelled action dock and a bottom bar with queue and next-patient actions.',
    },
    workspacesAsPopup: {
      _type: Type.Boolean,
      _default: true,
      _description:
        'Show workspace forms (note, prescribe, lab, vitals, order basket, …) as a centred popup instead of a side panel. Screens narrower than 900px keep the side panel.',
    },
    actions: {
      _type: Type.Array,
      _elements: {
        _type: Type.Object,
        label: { _type: Type.String },
        workspace: { _type: Type.String },
        primary: { _type: Type.Boolean, _default: false },
        orderTypeUuid: { _type: Type.String, _default: '' },
      },
      _default: [
        // Diagnosis note first (the main action), then the doctor's flow:
        // measure → history & exam → investigate → treat.
        // The order basket stays reachable from the side rail, so it has no dock button.
        { label: 'Diagnosis note', workspace: 'visit-notes-form-workspace', primary: true },
        { label: 'Vitals', workspace: 'patient-vitals-biometrics-form-workspace' },
        { label: 'Forms', workspace: 'clinical-forms-workspace' },
        { label: 'Lab', workspace: 'add-lab-order', orderTypeUuid: '52a447d3-a64a-11e3-9aeb-50e549534c5e' },
        { label: 'Imaging', workspace: 'add-imaging-order-workspace', orderTypeUuid: 'c19c8e82-8b8d-4b4e-b1ff-3f09890b2db3' },
        { label: 'Prescribe', workspace: 'add-drug-order' },
        { label: 'Procedure', workspace: 'add-procedures-order', orderTypeUuid: '4237a01f-29c5-4167-9d8e-96d6e590aa33' },
      ],
      _description:
        'Dock buttons, left to right. "workspace" is a workspace name; "orderTypeUuid" is passed to order workspaces that need it (lab, imaging, procedure). All of them need an active visit.',
    },
    waitingStatusConceptUuid: {
      _type: Type.ConceptUuid,
      _default: '51ae5e4d-b72b-4912-bf31-a17efb690aeb',
      _description: 'Queue status that means "waiting" (used for Next patient).',
    },
    defaultPriorityConceptUuid: {
      _type: Type.ConceptUuid,
      _default: 'f4620bfa-3625-4883-bd3f-84c2cce14470',
      _description: 'Normal queue priority; any other priority is shown as urgent and called first.',
    },
    queuePath: {
      _type: Type.String,
      _default: '${openmrsSpaBase}/home/service-queues',
      _description: 'Where "My queue" goes.',
    },
    disposition: {
      formUuid: {
        _type: Type.String,
        _default: '55fcfbee-6510-3abb-b2da-dbd0d5353b2e',
        _description: 'Form opened by the "Disposition note" button in the bottom bar. Empty hides the button.',
      },
      label: {
        _type: Type.String,
        _default: 'Disposition note',
        _description: 'Text of the bottom-bar button.',
      },
      questionConceptUuid: {
        _type: Type.ConceptUuid,
        _default: '294f862d-bfcf-4a17-b267-ecb6adb9f7ca',
        _description: 'The form\'s "Disposition type" question.',
      },
      completeAnswerConceptUuids: {
        _type: Type.Array,
        _elements: { _type: Type.ConceptUuid },
        _default: ['636a7148-76f8-4316-ad3d-8913189a4b7d', '4ef88846-6eaa-4092-a64d-66faf9447d0a'],
        _description:
          'Disposition answers that finish the consultation ("Consultation complete with / without follow up"). When one is saved in this visit, the patient\'s queue entry is ended, so they move from "In consult" to "Done".',
      },
    },
  },
  menuPosition: {
  _type: Type.String,
  _default: 'side',
  _description: 'Controls whether the patient chart navigation is displayed in the side menu or top menu',
},
};

export interface ChartConfig {
  defaultFacilityUrl: string;
  disableChangingVisitLocation: boolean;
  disableEmptyTabs: boolean;
  encounterEditableDuration: number;
  encounterEditableDurationOverridePrivileges: Array<string>;
  encounterDeleteableDuration: number;
  encounterDeleteableDurationOverridePrivileges: Array<string>;
  freeTextFieldConceptUuid: string;
  consultationEncounterTypeUUid: string;
  logo: {
    alt: string;
    name: string;
    src: string;
  };
  notesConceptUuids: string[];
  offlineVisitTypeUuid: string;
  restrictByVisitLocationTag: boolean;
  showAllEncountersTab: boolean;
  showRecommendedVisitTypeTab: boolean;
  showServiceQueueFields: boolean; // used by extension from esm-service-queues-app
  showUpcomingAppointments: boolean; // used by extension from esm-appointments-app
  visitTypeResourceUrl: string;
  visitAttributeTypes: Array<{
    displayInThePatientBanner: boolean;
    required: boolean;
    showWhenExpression?: string;
    uuid: string;
  }>;
  visitDiagnosisConceptUuid: string;
  requireActiveVisitForEncounterTile: boolean;
  trueConceptUuid: string;
  falseConceptUuid: string;
  tileDefinitions: Array<{
    title: string;
    columns: Array<{
      title: string;
      concept: string;
      encounterType: string;
      hasSummary?: boolean;
    }>;
  }>;
  otherConceptUuid: string;
  itemsOverview: { showMedicines: boolean };
  drugOrderTypeUUID: string;
  deathDateConceptUuid: string;
  causeOfDeathConceptUuid: string;
  menuPosition: 'side' | 'top';
  doctorSnapshot: {
    labResultCount: number;
    labReportEncounterTypeUuid: string;
    labCatalogueConcept: string;
    concepts: {
      chiefComplaint: Array<string>;
      plan: Array<string>;
      systolic: string;
      diastolic: string;
      pulse: string;
      temperature: string;
      spo2: string;
      respiratoryRate: string;
      weight: string;
      height: string;
    };
    imaging: {
      impressionConcept: string;
      findingsConcept: string;
      orderTypeUuid: string;
      viewerUrl: string;
    };
  };
  consult: {
    enabled: boolean;
    workspacesAsPopup: boolean;
    actions: Array<ConsultAction>;
    waitingStatusConceptUuid: string;
    defaultPriorityConceptUuid: string;
    queuePath: string;
    disposition: {
      formUuid: string;
      label: string;
      questionConceptUuid: string;
      completeAnswerConceptUuids: Array<string>;
    };
  };
}

export interface ConsultAction {
  label: string;
  workspace: string;
  primary?: boolean;
  orderTypeUuid?: string;
}
