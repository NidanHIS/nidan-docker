import { Type } from '@openmrs/esm-framework';
import type { DashboardSection } from './types';

/**
 * Module config schema — all values are overridable via the O3 Implementer Tools.
 *
 * UUIDs here are OpenMRS defaults; implementers MUST override them with their
 * site-specific values via the implementer tools or config JSON.
 */
export const configSchema = {
  concepts: {
    systolicBloodPressureUuid: {
      _type: Type.ConceptUuid,
      _default: '5085AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    },
    diastolicBloodPressureUuid: {
      _type: Type.ConceptUuid,
      _default: '5086AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    },
    pulseUuid: {
      _type: Type.ConceptUuid,
      _default: '5087AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    },
    temperatureUuid: {
      _type: Type.ConceptUuid,
      _default: '5088AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    },
    oxygenSaturationUuid: {
      _type: Type.ConceptUuid,
      _default: '5092AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    },
    respiratoryRateUuid: {
      _type: Type.ConceptUuid,
      _default: '5242AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    },
    heightUuid: {
      _type: Type.ConceptUuid,
      _default: '5090AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    },
    weightUuid: {
      _type: Type.ConceptUuid,
      _default: '5089AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    },
    midUpperArmCircumferenceUuid: {
      _type: Type.ConceptUuid,
      _default: '1343AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    },
    vitalSignsConceptSetUuid: {
      _type: Type.ConceptUuid,
      _default: '1114AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    },
    nursingTaskTypesConceptSetUuid: {
      _type: Type.ConceptUuid,
      _default: 'c2144f97-efa1-49c0-b9f2-2b3e8bf974a9',
    },
    defaultNursingTaskTypeUuid: {
      _type: Type.ConceptUuid,
      _default: 'ada92e1a-81e5-4607-a003-3bed8356549e',
    },
  },

  /** Location tag UUID that identifies "admission" locations (wards) */
  admissionLocationTagUuid: {
    _type: Type.UUID,
    _description: 'UUID of the "Admission Location" location tag',
    _default: '7d0f0b44-dc7a-11e8-9f8b-f2801f1b9fd1',
  },

  /** Encounter type UUID for bed-assignment (ADT) events */
  admissionEncounterTypeUuid: {
    _type: Type.UUID,
    _description: 'UUID of the Admission encounter type',
    _default: 'e22e39fd-7db2-45e7-80f1-60fa0d5a4378',
  },

  /** Encounter type UUID for IPD visit note/discharge */
  dischargeEncounterTypeUuid: {
    _type: Type.UUID,
    _description: 'UUID of the Discharge encounter type',
    _default: '181820aa-88c9-479b-9077-af92f5364329',
  },

  /** Visit type UUID for IPD visits */
  ipdVisitTypeUuid: {
    _type: Type.UUID,
    _description: 'UUID of the IPD visit type',
    _default: '7b0f5697-27e3-40c4-8bae-f4049abfb4ed',
  },

  /** Whether to show medication drug chart in the IPD patient dashboard */
  showMedicationChart: {
    _type: Type.Boolean,
    _description: 'Show the medication drug chart section in the IPD patient dashboard',
    _default: true,
  },

  /** Whether to show nursing tasks section */
  showNursingTasks: {
    _type: Type.Boolean,
    _description: 'Show the nursing tasks section in the IPD patient dashboard',
    _default: true,
  },

  /** Whether to show intake-output section */
  showIntakeOutput: {
    _type: Type.Boolean,
    _description: 'Show the intake-output section in the IPD patient dashboard',
    _default: true,
  },

  /** Whether to show non-medication tasks section */
  showNonMedicationTasks: {
    _type: Type.Boolean,
    _description: 'Show the non-medication tasks section in the IPD patient dashboard',
    _default: false,
  },

  /** Ordered list of sections to display in the patient IPD dashboard */
  ipdDashboardSections: {
    _type: Type.Array,
    _description: 'Ordered list of dashboard sections. Each entry is {componentKey, title, displayOrder}.',
    _elements: {
      _type: Type.Object,
      componentKey: {
        _type: Type.String,
        _description: 'One of AL, VT, CO, DG, TR, NT, DC, IO',
      },
      title: {
        _type: Type.String,
      },
      displayOrder: {
        _type: Type.Number,
      },
    },
    _default: [
      { componentKey: 'AL', title: 'Allergies', displayOrder: 1 },
      { componentKey: 'VT', title: 'Vitals', displayOrder: 2 },
      { componentKey: 'DG', title: 'Diagnosis', displayOrder: 3 },
      { componentKey: 'CO', title: 'Conditions', displayOrder: 4 },
      { componentKey: 'TR', title: 'Treatments', displayOrder: 5 },
      { componentKey: 'NT', title: 'Nursing Tasks', displayOrder: 6 },
      { componentKey: 'DC', title: 'Drug Chart', displayOrder: 7 },
      { componentKey: 'IO', title: 'Intake Output', displayOrder: 8 },
      { componentKey: 'NMT', title: 'Non-Medication Tasks', displayOrder: 9 },
    ] satisfies DashboardSection[],
  },

  /** Minimum characters required for ward patient search */
  patientSearchMinChars: {
    _type: Type.Number,
    _description: 'Minimum characters to trigger patient search within a ward',
    _default: 3,
  },

  /** Late window in minutes for nursing tasks before a note is required */
  nursingTaskLateWindowMinutes: {
    _type: Type.Number,
    _description: 'Number of minutes after scheduled time before a note is mandatory for administration.',
    _default: 60,
  },

  /** Configuration for the drug chart slider/workspace */
  drugChartSlider: {
    _type: Type.Object,
    _description: 'Configuration for the drug chart administration workspace',
    timeInMinutesToDisableSlotPostScheduledTime: {
      _type: Type.Number,
      _description: 'Number of minutes after a scheduled slot is considered "missed".',
      _default: 60,
    },
  },

  /** UUID of the Intake/Output form */
  intakeOutputFormUuid: {
    _type: Type.UUID,
    _description: 'UUID of the Intake/Output form',
    _default: 'de010f04-2eb5-3a9c-afec-587868f3c2fa',
  },

  /**
   * Whether to display dates in Bikram Sambat (BS) calendar alongside Gregorian.
   * When enabled, shift header dates and task tile times are formatted as
   * "10 Ashadh, 1:00 PM" instead of the default Gregorian string.
   */
  useBsCalendar: {
    _type: Type.Boolean,
    _description: 'Display dates in Bikram Sambat (BS/Nepali) calendar format in nursing tasks',
    _default: true,
  },

  /**
   * Shift time definitions keyed by shift number.
   * Each entry defines the start and end time (HH:mm, 24-hour) for that shift.
   * Shift 2 can span midnight (e.g. 19:00 → 08:00 next day).
   */
  shiftDetails: {
    _type: Type.Object,
    _description: 'Shift time windows keyed by shift number (1-based)',
    _default: {
      '1': { shiftStartTime: '06:00', shiftEndTime: '13:00' },
      '2': { shiftStartTime: '13:00', shiftEndTime: '17:00' },
      '3': { shiftStartTime: '17:00', shiftEndTime: '06:00' }
    },
  },

  /** Nursing Kardex: built from the latest "Nursing Notes" entries of the current visit. */
  nursingKardex: {
    formName: {
      _type: Type.String,
      _description: 'Name of the nursing assessment form whose latest answers fill the Kardex',
      _default: 'Nursing Notes',
    },
    encounterTypeUuid: {
      _type: Type.UUID,
      _description: 'Encounter type of the nursing form (Inpatient Note)',
      _default: 'a1f5c3d2-4b6e-4e8a-9f2d-1b3e8e4a2d7f',
    },
    staleAfterHours: {
      _type: Type.Number,
      _description: 'Kardex entries older than this are flagged as out of date',
      _default: 12,
    },
    painAlertFrom: {
      _type: Type.Number,
      _description: 'Pain score from which pain counts as a risk to report. Set by the clinical lead.',
      _default: 7,
    },
    fields: {
      _type: Type.Array,
      _description: 'Kardex rows: one concept each, grouped under a heading, in display order',
      _elements: {
        _type: Type.Object,
        key: { _type: Type.String },
        label: { _type: Type.String },
        group: { _type: Type.String },
        conceptUuid: { _type: Type.ConceptUuid },
        alertValues: {
          _type: Type.Array,
          _description: 'Answer concept UUIDs that should be highlighted as a risk',
          _elements: { _type: Type.ConceptUuid },
        },
      },
      _default: [
        { key: 'shift', label: 'Shift', group: 'status', conceptUuid: 'b71afa4f-210a-5806-bc73-323f23873d94', alertValues: [] },
        { key: 'condition', label: 'General condition', group: 'status', conceptUuid: '4a0f5bcc-0fc0-57d9-8f5b-1096e6cfd8ba', alertValues: ['b6e74763-8e9e-5fee-b5c1-2f47d07f3de8', 'f2433e60-0371-51e5-8604-3ff2f24673d9'] },
        { key: 'consciousness', label: 'Consciousness', group: 'status', conceptUuid: 'fb746854-4a5f-5be2-a9db-e20be6aaf98b', alertValues: ['c4587b33-49a1-5f73-9086-aa945f499f69', '6fc41c39-2e5a-5a45-8483-d84e295e7ae1', '99717cf6-a1c1-5e0c-9371-61ffe68af0b0', '88a7f468-8208-57c2-ac8b-80091ef636fb'] },
        { key: 'pain', label: 'Pain (0–10)', group: 'status', conceptUuid: '22fe76b2-f3a6-529d-a3f6-a13c1c05ff76', alertValues: [] },
        { key: 'painSite', label: 'Pain site', group: 'status', conceptUuid: 'ffa79148-f05b-5b4c-9850-6a90a2ab9faa', alertValues: [] },
        { key: 'fallRisk', label: 'Fall risk', group: 'safety', conceptUuid: '73132d9a-4b47-5b8c-8a5b-e657ae939a0e', alertValues: ['12e1b6fb-4d84-5739-9727-c500b10cd387', '37721145-fed6-5a0d-ba94-5c5d6f1dba48'] },
        { key: 'pressureRisk', label: 'Pressure sore', group: 'safety', conceptUuid: 'f02ded4a-5835-5405-ac69-be6225b1d3c5', alertValues: ['1b3a17fe-88a6-59e9-bbd3-4897698febca', '225f598e-66cb-5da0-8cf3-60bdf71e235c'] },
        { key: 'repositioned', label: 'Turned 2-hourly', group: 'safety', conceptUuid: '0213724a-0519-5d4e-93a4-04625abb782d', alertValues: ['1066AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'] },
        { key: 'iv', label: 'IV cannula', group: 'lines', conceptUuid: '91f609ad-0ac9-551c-9bbf-93c71fd77c9f', alertValues: ['aeaf2747-59ba-55f7-bc96-ab7a42d047e3'] },
        { key: 'ivSite', label: 'IV site / date', group: 'lines', conceptUuid: '62e77040-7bdc-52a8-8f2e-e91fa0d00836', alertValues: [] },
        { key: 'catheter', label: 'Urinary catheter', group: 'lines', conceptUuid: 'b0466d16-de88-553a-bfb2-c9086f29d77f', alertValues: [] },
        { key: 'drain', label: 'Drain', group: 'lines', conceptUuid: 'f7d53357-2a13-458a-b6cf-e532b45f0e16', alertValues: [] },
        { key: 'drainOutput', label: 'Drain output (ml)', group: 'lines', conceptUuid: '280c0703-7bc0-49c5-bd20-2b0e767f15ff', alertValues: [] },
        { key: 'oxygen', label: 'Oxygen', group: 'lines', conceptUuid: 'd6ece25e-95ff-5c90-a9b2-a66e1d3709ec', alertValues: ['7a31d0e2-0501-59b3-bdde-5e303965807c', '3601ac3e-a551-5810-a0bd-ee6547ceb7e7'] },
        { key: 'diet', label: 'Diet', group: 'needs', conceptUuid: '1c290b6f-d870-5d35-8566-143a7ca2e70d', alertValues: ['4dbc7dfb-764b-5423-971a-49d82cbdec08'] },
        { key: 'urine', label: 'Urine', group: 'needs', conceptUuid: '9f02d2bc-f279-5327-8ec9-15819f7510ad', alertValues: ['c8baaa74-3b67-573f-b735-b1c03b746b28'] },
        { key: 'bowel', label: 'Bowel', group: 'needs', conceptUuid: '86574d44-1d22-5a01-bc8f-2fc324d664de', alertValues: [] },
        { key: 'mobility', label: 'Mobility', group: 'needs', conceptUuid: '4188d727-c46d-5c43-854f-31dd0e4938b0', alertValues: ['994693d0-e981-5e17-9249-1ff6f08bcb3a'] },
        { key: 'hygiene', label: 'Hygiene', group: 'needs', conceptUuid: 'f5ce55e7-2005-5416-8c20-e96fea58ff8d', alertValues: [] },
        { key: 'sleep', label: 'Sleep', group: 'needs', conceptUuid: '7ab27200-41a8-5cb8-9ad6-a616e389b3b4', alertValues: [] },
        { key: 'problems', label: 'Nursing problems', group: 'care', conceptUuid: 'be41bf63-ecd8-5cfd-a213-f8e403838fd7', alertValues: [] },
        { key: 'careGiven', label: 'Care given', group: 'care', conceptUuid: 'b1fd4739-e686-586c-b10b-e8a2fdb59819', alertValues: [] },
        { key: 'evaluation', label: 'Response to care', group: 'care', conceptUuid: 'c7d1b333-db7e-5f97-8881-1282d6dabb04', alertValues: ['95c28e6c-2430-4661-98c9-9c73185af43e'] },
        { key: 'doctorInformed', label: 'Doctor informed', group: 'care', conceptUuid: '3bdcf4b4-0e06-58c0-aa9c-5ff0f5e808a8', alertValues: [] },
        { key: 'reported', label: 'Reported to doctor', group: 'care', conceptUuid: 'd5cf77ca-7885-5ba8-8742-20916c83d3d5', alertValues: [] },
        { key: 'note', label: 'Nursing note', group: 'care', conceptUuid: '5a14a91c-4e7c-48f5-a768-6fd229f67c59', alertValues: [] },
        { key: 'plan', label: 'Plan for next shift', group: 'care', conceptUuid: '19103447-af98-46da-8968-2bb2bea70a37', alertValues: [] },
      ],
    },
  },

  /** Hours after which the last vitals are flagged on the IPD patient page. */
  vitalsDueAfterHours: {
    _type: Type.Number,
    _description: 'The IPD page asks for vitals when none were recorded for this many hours',
    _default: 12,
  },

  /** IPD patient summary: which patient and visit details are "required" for an inpatient. */
  ipdPatientSummary: {
    personAttributes: {
      _type: Type.Array,
      _description: 'Person attribute type names to show, in order',
      _elements: { _type: Type.String },
      _default: ['Blood group', 'Telephone Number', 'Emergency Contact', "Mother's Name"],
    },
    visitAttributes: {
      _type: Type.Array,
      _description: 'Visit attribute type names to show, in order',
      _elements: { _type: Type.String },
      _default: ['Assigned Doctor', 'Patient Type', 'Payment Method', 'Insurance Scheme', 'Insurance Policy Number'],
    },
    attendingVisitAttribute: {
      _type: Type.String,
      _description: 'Visit attribute holding the attending doctor (falls back to the admission encounter provider)',
      _default: 'Assigned Doctor',
    },
  },
};

export type KardexField = {
  key: string;
  label: string;
  group: 'status' | 'safety' | 'lines' | 'needs' | 'care' | string;
  conceptUuid: string;
  alertValues: string[];
};

export type IpdConfig = {
  concepts: {
    systolicBloodPressureUuid: string;
    diastolicBloodPressureUuid: string;
    pulseUuid: string;
    temperatureUuid: string;
    oxygenSaturationUuid: string;
    respiratoryRateUuid: string;
    heightUuid: string;
    weightUuid: string;
    midUpperArmCircumferenceUuid: string;
    vitalSignsConceptSetUuid: string;
    nursingTaskTypesConceptSetUuid: string;
    defaultNursingTaskTypeUuid: string;
  };
  admissionLocationTagUuid: string;
  admissionEncounterTypeUuid: string;
  dischargeEncounterTypeUuid: string;
  ipdVisitTypeUuid: string;
  showMedicationChart: boolean;
  showNursingTasks: boolean;
  showIntakeOutput: boolean;
  showNonMedicationTasks: boolean;
  ipdDashboardSections: DashboardSection[];
  patientSearchMinChars: number;
  nursingTaskLateWindowMinutes: number;
  drugChartSlider: {
    timeInMinutesToDisableSlotPostScheduledTime: number;
  };
  intakeOutputFormUuid: string;
  useBsCalendar: boolean;
  shiftDetails: Record<string, { shiftStartTime: string; shiftEndTime: string }>;
  nursingKardex: {
    formName: string;
    encounterTypeUuid: string;
    staleAfterHours: number;
    painAlertFrom: number;
    fields: KardexField[];
  };
  vitalsDueAfterHours: number;
  ipdPatientSummary: {
    personAttributes: string[];
    visitAttributes: string[];
    attendingVisitAttribute: string;
  };
};

