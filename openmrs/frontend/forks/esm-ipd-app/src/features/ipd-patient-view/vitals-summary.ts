import type { VitalSignOrBiometric } from '../vitals/use-vitals';

export interface LatestVital {
  key: keyof VitalSignOrBiometric | 'bp';
  label: string;
  value: string;
  at?: string;
  abnormal: boolean;
}

/** Latest value of each vital, each with its own time (like staging). */
export function latestVitals(rows: VitalSignOrBiometric[]): LatestVital[] {
  const pick = (k: keyof VitalSignOrBiometric) => rows.find((r) => r[k] != null);
  const t = pick('temperature');
  const p = pick('pulse');
  const rr = pick('respiratoryRate');
  const bp = rows.find((r) => r.systolic != null || r.diastolic != null);
  const spo2 = pick('spo2');
  // Temperature may be stored in °C or °F; judge it on whichever scale the number fits.
  const temp = t?.temperature;
  const feverish = temp != null && (temp > 45 ? temp >= 100.4 || temp < 95 : temp >= 38 || temp < 35);
  return [
    { key: 'temperature', label: 'Temp', value: temp != null ? `${temp}°` : '—', at: t?.date, abnormal: feverish },
    {
      key: 'pulse',
      label: 'Pulse',
      value: p?.pulse != null ? `${p.pulse}` : '—',
      at: p?.date,
      abnormal: !!p && (p.pulse > 100 || p.pulse < 50),
    },
    {
      key: 'respiratoryRate',
      label: 'RR',
      value: rr?.respiratoryRate != null ? `${rr.respiratoryRate}` : '—',
      at: rr?.date,
      abnormal: !!rr && (rr.respiratoryRate > 24 || rr.respiratoryRate < 10),
    },
    {
      key: 'bp',
      label: 'BP',
      value: bp ? `${bp.systolic ?? '–'}/${bp.diastolic ?? '–'}` : '—',
      at: bp?.date,
      abnormal: !!bp?.systolic && (bp.systolic >= 160 || bp.systolic < 90),
    },
    {
      key: 'spo2',
      label: 'SpO₂',
      value: spo2?.spo2 != null ? `${spo2.spo2}%` : '—',
      at: spo2?.date,
      abnormal: !!spo2 && spo2.spo2 < 94,
    },
  ];
}
