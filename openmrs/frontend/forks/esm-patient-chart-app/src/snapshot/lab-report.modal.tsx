import React, { useEffect, useMemo, useRef, useState } from "react";
import classNames from "classnames";
import { useTranslation } from "react-i18next";
import {
  Button,
  InlineLoading,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from "@carbon/react";
import {
  formatDate,
  formatDatetime,
  navigate,
  usePatient,
  useConfig,
} from "@openmrs/esm-framework";
import { type ChartConfig } from "../config-schema";
import {
  dayKey,
  useLabReport,
  type LabReportTest,
} from "./lab-report.resource";
import styles from "./lab-report.scss";

interface Props {
  patientUuid: string;
  closeModal: () => void;
}

const ALL = "all";

/**
 * Lab report popup (NidanEHR), opened from "Results history" on the doctor snapshot. It shows
 * results the way the lab issues them: one block per test, each component with its result,
 * unit and normal range, highs and lows marked. A date picker switches between report days.
 */
const LabReportModal: React.FC<Props> = ({ patientUuid, closeModal }) => {
  const { t } = useTranslation();
  const config = useConfig<ChartConfig>();
  const { patient } = usePatient(patientUuid);
  const { tests, days, isLoading, error } = useLabReport(
    patientUuid,
    config.doctorSnapshot.labReportEncounterTypeUuid || undefined,
    config.doctorSnapshot.labCatalogueConcept || undefined,
  );
  const [day, setDay] = useState<string>();
  useEffect(() => {
    if (!day && days.length) setDay(days[0]);
  }, [day, days]);

  const shown = useMemo(
    () =>
      !day || day === ALL ? tests : tests.filter((x) => dayKey(x.date) === day),
    [tests, day],
  );
  const reportRef = useRef<HTMLDivElement>(null);

  const name = patient
    ? [patient.name?.[0]?.given?.join(" "), patient.name?.[0]?.family]
        .filter(Boolean)
        .join(" ")
    : "";
  const age = patient?.birthDate ? ageOf(patient.birthDate) : undefined;
  const sex = patient?.gender ? genderLabel(t, patient.gender) : "";
  const hospitalNo = patient?.identifier?.[0]?.value;

  const print = () => {
    if (!reportRef.current) return;
    const w = window.open("", "_blank", "width=900,height=1000");
    if (!w) return;
    w.document.write(
      `<!DOCTYPE html><html><head><title>${t("labReport", "Laboratory report")} – ${name}</title><style>${PRINT_CSS}</style></head><body>${reportRef.current.outerHTML}</body></html>`,
    );
    w.document.close();
    w.focus();
    w.print();
  };

  const openResultsPage = () => {
    closeModal();
    navigate({
      to: `\${openmrsSpaBase}/patient/${patientUuid}/chart/results`,
    });
  };

  return (
    <>
      <ModalHeader
        closeModal={closeModal}
        title={t("labResults", "Lab results")}
      />
      <ModalBody className={styles.body}>
        {days.length > 1 && (
          <div
            className={styles.days}
            role="tablist"
            aria-label={t("reportDate", "Report date")}
          >
            {days.map((d) => (
              <button
                key={d}
                type="button"
                role="tab"
                aria-selected={day === d}
                className={classNames(styles.day, day === d && styles.dayOn)}
                onClick={() => setDay(d)}
              >
                {formatDay(d)}
              </button>
            ))}
            <button
              type="button"
              role="tab"
              aria-selected={day === ALL}
              className={classNames(styles.day, day === ALL && styles.dayOn)}
              onClick={() => setDay(ALL)}
            >
              {t("allDates", "All dates")}
            </button>
          </div>
        )}

        {isLoading ? (
          <InlineLoading description={t("loading", "Loading…")} />
        ) : error ? (
          <p className={styles.empty}>
            {t("labReportError", "The lab report could not be loaded.")}
          </p>
        ) : !tests.length ? (
          <p className={styles.empty}>{t("noResults", "No lab results yet")}</p>
        ) : (
          <div ref={reportRef} data-r="report" className={styles.report}>
            <div data-r="head" className={styles.head}>
              <div>
                <div data-r="title" className={styles.title}>
                  {t("labReport", "Laboratory report")}
                </div>
                <div data-r="patient" className={styles.patient}>
                  <strong>{name}</strong>
                  {age != null || sex
                    ? ` · ${[age != null ? t("ageYears", "{{age}} yrs", { age }) : "", sex].filter(Boolean).join(" / ")}`
                    : ""}
                  {hospitalNo ? ` · ${hospitalNo}` : ""}
                </div>
              </div>
              <div data-r="when" className={styles.when}>
                {day && day !== ALL
                  ? formatDay(day)
                  : t("allDates", "All dates")}
              </div>
            </div>

            <table data-r="table" className={styles.table}>
              <thead>
                <tr>
                  <th>{t("test", "Test")}</th>
                  <th>{t("component", "Component")}</th>
                  <th className={styles.num}>{t("result", "Result")}</th>
                  <th>{t("units", "Units")}</th>
                  <th>{t("normalRange", "Normal range")}</th>
                </tr>
              </thead>
              {shown.map((test) => (
                <TestBlock key={test.key} test={test} />
              ))}
            </table>
            <p data-r="legend" className={styles.legend}>
              {t(
                "labReportLegend",
                "H = above normal range · L = below normal range · ranges as set by the laboratory",
              )}
            </p>
          </div>
        )}
      </ModalBody>
      <ModalFooter>
        <Button kind="ghost" onClick={openResultsPage}>
          {t("openResultsPage", "Open results trends")}
        </Button>
        <Button kind="secondary" onClick={closeModal}>
          {t("close", "Close")}
        </Button>
        <Button kind="primary" onClick={print} disabled={!shown.length}>
          {t("print", "Print")}
        </Button>
      </ModalFooter>
    </>
  );
};

const TestBlock: React.FC<{ test: LabReportTest }> = ({ test }) => {
  const { t } = useTranslation();
  return (
    <tbody data-r="test">
      {test.rows.map((r, i) => (
        <tr
          key={r.id}
          data-flag={r.flag ?? undefined}
          className={classNames(r.flag && styles.flagged)}
        >
          {i === 0 && (
            <th
              rowSpan={test.rows.length}
              scope="rowgroup"
              className={styles.testCell}
            >
              <div data-r="testname" className={styles.testName}>
                {test.name}
              </div>
              <div data-r="testmeta" className={styles.testMeta}>
                {formatDateTime(test.date)}
                {test.orderer ? ` · ${test.orderer}` : ""}
                {test.orderNumber ? ` · ${test.orderNumber}` : ""}
              </div>
            </th>
          )}
          <td>{r.name}</td>
          <td className={styles.num}>
            <span className={styles.value}>{r.value}</span>
            {r.flag === "high" && (
              <span
                data-r="flag"
                className={styles.flag}
                title={t("high", "High")}
              >
                {t("highShort", "H")}
              </span>
            )}
            {r.flag === "low" && (
              <span
                data-r="flag"
                className={styles.flag}
                title={t("low", "Low")}
              >
                {t("lowShort", "L")}
              </span>
            )}
            {r.flag === "abnormal" && (
              <span
                data-r="flag"
                className={styles.flag}
                title={t("abnormal", "Abnormal")}
              >
                {t("abnormalShort", "A")}
              </span>
            )}
          </td>
          <td>{r.unit ?? ""}</td>
          <td className={styles.range}>
            {r.range ?? t("notAvailable", "N/A")}
          </td>
        </tr>
      ))}
    </tbody>
  );
};

function genderLabel(t: (k: string, d: string) => string, g: string) {
  switch (g) {
    case "male":
      return t("male", "Male");
    case "female":
      return t("female", "Female");
    case "other":
      return t("other", "Other");
    default:
      return t("unknown", "Unknown");
  }
}

function ageOf(birthDate: string) {
  const b = new Date(birthDate);
  const n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (
    n.getMonth() < b.getMonth() ||
    (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())
  )
    a--;
  return a;
}

function formatDay(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return formatDate(new Date(y, m - 1, d), { time: false });
}

function formatDateTime(d: string) {
  return formatDatetime(new Date(d));
}

/** Plain print styles (the popup's CSS-module class names do not exist in the print window). */
const PRINT_CSS = `
  body { font-family: Inter, 'Segoe UI', system-ui, sans-serif; color: #0f172a; margin: 24px; font-size: 12px; }
  [data-r=head] { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0e7490; padding-bottom: 8px; margin-bottom: 12px; }
  [data-r=title] { font-size: 18px; font-weight: 700; color: #0b5f7a; }
  [data-r=patient] { margin-top: 4px; font-size: 13px; }
  [data-r=when] { font-size: 13px; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 5px 8px; border-bottom: 1px solid #e3e8ef; vertical-align: top; }
  thead th { font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: #64748b; border-bottom: 1px solid #94a3b8; }
  tbody[data-r=test] { break-inside: avoid; }
  tbody[data-r=test] tr:last-child td, tbody[data-r=test] tr:last-child th { border-bottom: 1px solid #94a3b8; }
  [data-r=testname] { font-weight: 700; }
  [data-r=testmeta] { font-size: 10.5px; color: #64748b; font-weight: 400; }
  tr[data-flag] td { font-weight: 700; }
  [data-r=flag] { margin-left: 4px; font-weight: 700; }
  [data-r=legend] { margin-top: 10px; font-size: 10.5px; color: #64748b; }
`;

export default LabReportModal;
