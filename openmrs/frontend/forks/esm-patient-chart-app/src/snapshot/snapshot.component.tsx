import React, { useEffect } from "react";
import classNames from "classnames";
import { useTranslation } from "react-i18next";
import { useSWRConfig } from "swr";
import {
  ConfigurableLink,
  getGlobalStore,
  launchWorkspace2,
  showModal,
  useConfig,
  ViewIcon,
} from "@openmrs/esm-framework";
import { useStartVisitIfNeeded } from "@openmrs/esm-patient-common-lib";
import { type ChartConfig } from "../config-schema";
import { useActiveMedications } from "../items/items.resource";
import {
  type Reading,
  chiefComplaintOf,
  cliniciansOf,
  diagnosesOf,
  flagOf,
  planOf,
  unitLabel,
  useLatestImagingReport,
  usePendingTests,
  relDate,
  useRecentLabResults,
  useRecentVisits,
  useVitalReadings,
} from "./snapshot.resource";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import styles from "./snapshot.scss";

interface Props {
  patientUuid: string;
}

/**
 * Doctor snapshot (NidanEHR): the first thing on the patient summary. It answers
 * "who is this, why are they here today, and is anything off?" before the doctor
 * opens the note: reason for visit, latest vitals with out-of-range values marked,
 * allergies and active problems, the last visit and recent lab results, plus the
 * next step as one obvious button. Lists below (problems, medicines…) hold the detail.
 */
const Snapshot: React.FC<Props> = ({ patientUuid }) => {
  const { t } = useTranslation();
  const config = useConfig<ChartConfig>();
  const c = config.doctorSnapshot.concepts;

  const visits = useRecentVisits(patientUuid);
  const vitals = useVitalReadings(patientUuid, c);
  const labs = useRecentLabResults(
    patientUuid,
    config.doctorSnapshot.labResultCount,
  );
  const meds = useActiveMedications(patientUuid, config.drugOrderTypeUUID);
  const pending = usePendingTests(patientUuid, config.drugOrderTypeUUID);
  const imaging = useLatestImagingReport(
    patientUuid,
    config.doctorSnapshot.imaging,
  );
  const startVisitIfNeeded = useStartVisitIfNeeded(patientUuid);
  const chartLink = (path: string) =>
    `\${openmrsSpaBase}/patient/${patientUuid}/chart/${path}`;

  useRefreshOnWorkspaceClose(patientUuid);

  const active = visits.active;
  const complaint = chiefComplaintOf(active, c.chiefComplaint);
  const latest = (uuid: string): Reading | undefined =>
    vitals.byConcept[uuid]?.[0];
  const prev = (uuid: string): Reading | undefined =>
    vitals.byConcept[uuid]?.[1];

  const sys = latest(c.systolic);
  const dia = latest(c.diastolic);
  const weight = latest(c.weight);
  const height = latest(c.height);
  const bmi =
    weight && height && height.value > 0
      ? Math.round((weight.value / (height.value / 100) ** 2) * 10) / 10
      : undefined;

  const vitalDates = [
    sys,
    dia,
    latest(c.pulse),
    latest(c.temperature),
    latest(c.spo2),
    latest(c.respiratoryRate),
  ]
    .filter(Boolean)
    .map((r) => new Date(r.date).getTime());
  const lastVitalsAt = vitalDates.length
    ? new Date(Math.max(...vitalDates)).toISOString()
    : undefined;
  const vitalsThisVisit =
    !!active &&
    !!lastVitalsAt &&
    new Date(lastVitalsAt).getTime() >=
      new Date(active.startDatetime).getTime();

  const todayDx = diagnosesOf(active);

  const recordVitals = () =>
    startVisitIfNeeded().then(
      (ok) =>
        ok && launchWorkspace2("patient-vitals-biometrics-form-workspace"),
    );
  const writeNote = () =>
    startVisitIfNeeded().then(
      (ok) => ok && launchWorkspace2("visit-notes-form-workspace"),
    );
  const nextIsVitals = !!active && !vitalsThisVisit;

  const lastVisit = visits.previous;
  const lastDx = diagnosesOf(lastVisit);
  const lastComplaint = chiefComplaintOf(lastVisit, c.chiefComplaint);
  const lastPlan = planOf(lastVisit, c.plan);

  const openLabReport = () => {
    const dispose = showModal("nidan-lab-report-modal", {
      patientUuid,
      closeModal: () => dispose(),
      size: "lg",
    });
  };

  return (
    <section
      className={styles.snapshot}
      aria-label={t("doctorSnapshot", "Patient snapshot")}
    >
      {/* 1. Why are they here today */}
      <header className={styles.today}>
        <div className={styles.todayMain}>
          <div className={styles.eyebrow}>
            {visits.isLoading ? (
              <>{t("loading", "Loading…")}</>
            ) : active ? (
              <>
                <span className={styles.liveDot} aria-hidden />
                {new Date(active.startDatetime).toDateString() ===
                new Date().toDateString()
                  ? t("todayVisit", "Today")
                  : t("openVisit", "Open visit")}{" "}
                · {active.visitType?.display ?? t("visit", "Visit")} ·{" "}
                {t("startedAt", "started {{time}}", {
                  time: relDate(active.startDatetime),
                })}
                {active.location?.display
                  ? ` · ${active.location.display}`
                  : ""}
              </>
            ) : (
              <>{t("noOpenVisit", "No open visit")}</>
            )}
          </div>
          <h3
            className={classNames(
              styles.complaint,
              !complaint && styles.complaintEmpty,
            )}
          >
            {visits.isLoading
              ? "\u00a0"
              : complaint
                ? `“${complaint}”`
                : active
                  ? t("noChiefComplaint", "Chief complaint not recorded yet")
                  : t(
                      "startVisitToSee",
                      "Start a visit to record why the patient is here",
                    )}
          </h3>
          {/* Today's working diagnosis. Allergies, problems and medicines are in the banner
              above every chart page, so the card does not repeat them. */}
          {active && (
            <div className={styles.chips}>
              <span className={styles.dxLabel}>
                {t("diagnosisToday", "Diagnosis")}
              </span>
              {todayDx.length ? (
                todayDx.slice(0, 4).map((d) => (
                  <span
                    key={d.uuid}
                    className={classNames(
                      styles.chip,
                      d.rank === 1 && styles.chipPrimary,
                    )}
                    title={d.display}
                  >
                    {withoutCode(d.display)}
                    {d.certainty && d.certainty !== "CONFIRMED" && (
                      <span className={styles.chipTag}>
                        {t("provisional", "Provisional")}
                      </span>
                    )}
                  </span>
                ))
              ) : (
                <span className={classNames(styles.chip, styles.chipMuted)}>
                  {t("noDiagnosisYet", "Not recorded yet")}
                </span>
              )}
            </div>
          )}
        </div>
        <div className={styles.actions}>
          <button
            type="button"
            className={classNames(
              styles.btn,
              nextIsVitals ? styles.btnPrimary : styles.btnGhost,
            )}
            onClick={recordVitals}
          >
            {t("recordVitals", "Record vitals")}
          </button>
          <button
            type="button"
            className={classNames(
              styles.btn,
              nextIsVitals ? styles.btnGhost : styles.btnPrimary,
            )}
            onClick={writeNote}
          >
            {t("writeNote", "Write note")}
          </button>
        </div>
      </header>

      {/* 2. Is anything off: latest vitals */}
      <div className={styles.vitals}>
        <div className={styles.vitalsHead}>
          <h4 className={styles.sectionTitle}>
            {t("vitalSigns", "Vital signs")}
          </h4>
          <span
            className={classNames(
              styles.when,
              active && !vitalsThisVisit && lastVitalsAt && styles.whenWarn,
            )}
          >
            {vitals.isLoading
              ? t("loading", "Loading…")
              : !lastVitalsAt
                ? t("noVitals", "Never recorded")
                : active && !vitalsThisVisit
                  ? t(
                      "notThisVisit",
                      "Not yet recorded this visit · last {{when}}",
                      { when: relDate(lastVitalsAt) },
                    )
                  : relDate(lastVitalsAt)}
          </span>
          <HistoryLink
            to={chartLink("vitals-and-biometrics")}
            label={t("vitalsHistory", "Vitals history")}
          />
        </div>
        <div className={styles.tiles}>
          <Tile
            label={t("bp", "BP")}
            unit="mmHg"
            value={
              sys && dia
                ? `${fmt(sys.value)}/${fmt(dia.value)}`
                : sys
                  ? fmt(sys.value)
                  : undefined
            }
            flag={flagOf(sys, "systolic") ?? flagOf(dia, "diastolic")}
            trend={trend(sys, prev(c.systolic))}
          />
          <VitalTile
            label={t("pulse", "Pulse")}
            unit="bpm"
            r={latest(c.pulse)}
            p={prev(c.pulse)}
            k="pulse"
          />
          <VitalTile
            label={t("temp", "Temp")}
            unit="°C"
            r={latest(c.temperature)}
            p={prev(c.temperature)}
            k="temperature"
          />
          <VitalTile
            label={t("spo2", "SpO₂")}
            unit="%"
            r={latest(c.spo2)}
            p={prev(c.spo2)}
            k="spo2"
          />
          <VitalTile
            label={t("rr", "Resp. rate")}
            unit="/min"
            r={latest(c.respiratoryRate)}
            p={prev(c.respiratoryRate)}
            k="respiratoryRate"
          />
          <Tile
            label={t("weight", "Weight")}
            unit="kg"
            value={weight ? fmt(weight.value) : undefined}
            sub={bmi ? t("bmiValue", "BMI {{bmi}}", { bmi }) : undefined}
            trend={trend(weight, prev(c.weight))}
          />
        </div>
      </div>

      {/* 3. What happened last time, and what they take now */}
      <div className={styles.context}>
        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <h4 className={styles.sectionTitle}>
              {t("lastVisit", "Last visit")}
            </h4>
            <HistoryLink
              to={chartLink("visits")}
              label={t("allVisits", "All visits")}
            />
          </div>
          {visits.isLoading ? (
            <p className={styles.empty}>{t("loading", "Loading…")}</p>
          ) : !lastVisit ? (
            <p className={styles.empty}>
              {t("firstVisit", "No earlier visit: this is the first visit.")}
            </p>
          ) : (
            <>
              <div className={styles.lastMeta}>
                <strong>{relDate(lastVisit.startDatetime)}</strong>
                {lastVisit.visitType?.display
                  ? ` · ${lastVisit.visitType.display}`
                  : ""}
                {cliniciansOf(lastVisit).length
                  ? ` · ${cliniciansOf(lastVisit).join(", ")}`
                  : ""}
              </div>
              {lastComplaint && (
                <div className={styles.lastComplaint}>“{lastComplaint}”</div>
              )}
              {lastDx.length ? (
                <ul className={styles.dxList}>
                  {lastDx.slice(0, 4).map((d) => (
                    <li key={d.uuid}>
                      <span className={styles.dxName} title={d.display}>
                        {withoutCode(d.display)}
                      </span>
                      {d.certainty && d.certainty !== "CONFIRMED" && (
                        <span className={styles.dxTag}>
                          {t("provisional", "Provisional")}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.empty}>
                  {t("noDiagnosis", "No diagnosis recorded")}
                </p>
              )}
              {lastPlan && (
                <div className={styles.plan}>
                  <span className={styles.planLabel}>
                    {t("planLastVisit", "Plan")}
                  </span>
                  {lastPlan}
                </div>
              )}
            </>
          )}
        </div>

        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <h4 className={styles.sectionTitle}>
              {t("currentMedicines", "Current medicines")}
            </h4>
            <HistoryLink
              to={chartLink("medications")}
              label={t("medicationHistory", "Medication history")}
            />
          </div>
          {meds.isLoading ? (
            <p className={styles.empty}>{t("loading", "Loading…")}</p>
          ) : !meds.items.length ? (
            <p className={styles.empty}>
              {t("noActiveMedicines", "No active medicines")}
            </p>
          ) : (
            <ul className={styles.rows}>
              {meds.items.map((m) => (
                <li key={m.uuid}>
                  <span className={styles.rowName}>{m.drug?.display}</span>
                  <span className={styles.rowSub}>
                    {[
                      m.dose != null && m.doseUnits
                        ? `${fmt(m.dose)} ${m.doseUnits.display}`
                        : m.dosingInstructions,
                      m.route?.display,
                      m.frequency?.display,
                      m.asNeeded ? t("asNeeded", "as needed") : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  <span className={styles.resultDate}>
                    {t("sinceWhen", "since {{when}}", {
                      when: relDate(m.dateActivated),
                    })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* 4. Results: lab and imaging */}
      <div className={classNames(styles.context, styles.contextNext)}>
        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <h4 className={styles.sectionTitle}>
              {t("recentResults", "Recent results")}
            </h4>
            <button
              type="button"
              className={styles.historyLink}
              onClick={openLabReport}
              aria-haspopup="dialog"
            >
              {t("viewLabReport", "View lab report")}
              <span aria-hidden> →</span>
            </button>
          </div>
          {labs.isLoading ? (
            <p className={styles.empty}>{t("loading", "Loading…")}</p>
          ) : !labs.results.length ? (
            <p className={styles.empty}>
              {t("noResults", "No lab results yet")}
            </p>
          ) : (
            <ul className={styles.results}>
              {labs.results.map((r) => (
                <li
                  key={r.id}
                  className={classNames(r.flag && styles.resultFlagged)}
                >
                  <span className={styles.resultName}>{r.name}</span>
                  <span className={styles.resultValue}>
                    {r.value}
                    {r.unit ? (
                      <span className={styles.unit}> {r.unit}</span>
                    ) : null}
                    {r.flag === "high" && (
                      <span className={styles.flagHigh}>
                        ↑ {t("high", "High")}
                      </span>
                    )}
                    {r.flag === "low" && (
                      <span className={styles.flagHigh}>
                        ↓ {t("low", "Low")}
                      </span>
                    )}
                    {r.flag === "abnormal" && (
                      <span className={styles.flagHigh}>
                        {t("abnormal", "Abnormal")}
                      </span>
                    )}
                    {r.previous && (
                      <span
                        className={styles.previous}
                        title={t(
                          "previousResult",
                          "Previous: {{value}} on {{date}}",
                          {
                            value: r.previous.value,
                            date: relDate(r.previous.date),
                          },
                        )}
                      >
                        {" ← "}
                        {r.previous.value}
                      </span>
                    )}
                  </span>
                  <span className={styles.resultDate}>
                    {relDate(r.date)}
                    {r.previous
                      ? ` · ${t("previousOn", "previous {{date}}", {
                          date: relDate(r.previous.date),
                        })}`
                      : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <h4 className={styles.sectionTitle}>{t("imaging", "Imaging")}</h4>
            <HistoryLink
              to={chartLink("radiologyOrders")}
              label={t("imagingHistory", "Imaging history")}
            />
          </div>
          {imaging.isLoading ? (
            <p className={styles.empty}>{t("loading", "Loading…")}</p>
          ) : !imaging.report ? (
            <p className={styles.empty}>
              {t("noImaging", "No imaging reports yet")}
            </p>
          ) : (
            <div className={styles.imaging}>
              <div className={styles.imagingHead}>
                <span className={styles.rowName}>
                  {imaging.report.test ?? t("imagingReport", "Imaging report")}
                </span>
                <span className={styles.imagingMeta}>
                  <span className={styles.resultDate}>
                    {relDate(imaging.report.date)}
                  </span>
                  <ViewImagesButton
                    accessionNumber={imaging.report.accessionNumber}
                    viewerUrl={config.doctorSnapshot.imaging.viewerUrl}
                  />
                </span>
              </div>
              {imaging.report.impression && (
                <p className={styles.impression}>{imaging.report.impression}</p>
              )}
              {imaging.report.findings && (
                <details className={styles.findings}>
                  <summary>{t("findings", "Findings")}</summary>
                  {imaging.report.findings}
                </details>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 5. Still waiting on */}
      <div className={classNames(styles.context, styles.contextNext)}>
        <div className={classNames(styles.panel, styles.panelWide)}>
          <div className={styles.panelHead}>
            <h4 className={styles.sectionTitle}>
              {t("awaitingResults", "Awaiting results")}
              {pending.items.length > 0 && (
                <span className={styles.count}>{pending.items.length}</span>
              )}
            </h4>
            <HistoryLink
              to={chartLink("orders")}
              label={t("allOrders", "All orders")}
            />
          </div>
          {pending.isLoading ? (
            <p className={styles.empty}>{t("loading", "Loading…")}</p>
          ) : !pending.items.length ? (
            <p className={styles.empty}>
              {t("nothingPending", "Nothing pending: every test is reported.")}
            </p>
          ) : (
            <ul className={styles.rows}>
              {pending.items.map((o) => (
                <li key={o.uuid}>
                  <span className={styles.rowName}>
                    {o.display}
                    {o.urgency === "STAT" && (
                      <span className={styles.flagHigh}>
                        {t("urgent", "Urgent")}
                      </span>
                    )}
                  </span>
                  <span className={styles.rowSub}>
                    {[
                      o.orderType?.display,
                      fulfillerLabel(t, o.fulfillerStatus),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  <span className={styles.resultDate}>
                    {t("orderedWhen", "ordered {{when}}", {
                      when: relDate(o.dateActivated),
                    })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
};

/**
 * Eye button: opens the study's images in the viewer (OHIF), the same way the imaging orders app
 * does. Greyed out until PACS puts the study id (accession number) on the order.
 */
const ViewImagesButton: React.FC<{
  accessionNumber?: string;
  viewerUrl: string;
}> = ({ accessionNumber, viewerUrl }) => {
  const { t } = useTranslation();
  const label = accessionNumber
    ? t("viewImages", "View images")
    : t("imagesNotUploaded", "Images not uploaded yet");
  const open = () => {
    if (!accessionNumber || !viewerUrl) return;
    const base = viewerUrl.startsWith("http")
      ? viewerUrl
      : window.location.origin + viewerUrl;
    window.open(
      `${base}?StudyInstanceUIDs=${encodeURIComponent(accessionNumber)}`,
      "_blank",
      "noopener",
    );
  };
  return (
    <button
      type="button"
      className={styles.viewImages}
      onClick={open}
      disabled={!accessionNumber || !viewerUrl}
      aria-label={label}
      title={label}
    >
      <ViewIcon size={16} />
    </button>
  );
};

/** Lab / radiology progress of an order, in the user's language. */
function fulfillerLabel(
  t: (k: string, d: string) => string,
  status?: string | null,
) {
  switch (status) {
    case "RECEIVED":
      return t("fulfillerReceived", "received by lab");
    case "IN_PROGRESS":
      return t("fulfillerInProgress", "in progress");
    case "ON_HOLD":
      return t("fulfillerOnHold", "on hold");
    default:
      return status
        ? status.replace(/_/g, " ").toLowerCase()
        : t("notStarted", "not started");
  }
}

/** Highlighted link to the full history page for a section (vitals, results, visits…). */
const HistoryLink: React.FC<{ to: string; label: string }> = ({
  to,
  label,
}) => (
  <ConfigurableLink to={to} className={styles.historyLink}>
    {label}
    <span aria-hidden> →</span>
  </ConfigurableLink>
);

/** "8A80.0 - Migraine without aura" → "Migraine without aura" (ICD code stays in the tooltip). */
function withoutCode(name: string) {
  return name.replace(/^[A-Z0-9]{2,6}(\.[A-Z0-9]{1,4})?\s+-\s+/, "");
}

function fmt(n: number) {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
}

function trend(r?: Reading, p?: Reading): "up" | "down" | undefined {
  if (!r || !p || r.value === p.value) return undefined;
  return r.value > p.value ? "up" : "down";
}

const VitalTile: React.FC<{
  label: string;
  unit: string;
  r?: Reading;
  p?: Reading;
  k: string;
}> = ({ label, unit, r, p, k }) => (
  <Tile
    label={label}
    unit={unitLabel(r, unit)}
    value={r ? fmt(r.value) : undefined}
    flag={flagOf(r, k)}
    trend={trend(r, p)}
  />
);

const Tile: React.FC<{
  label: string;
  unit: string;
  value?: string;
  sub?: string;
  flag?: "high" | "low";
  trend?: "up" | "down";
}> = ({ label, unit, value, sub, flag, trend: dir }) => {
  const { t } = useTranslation();
  return (
    <div className={classNames(styles.tile, flag && styles.tileFlag)}>
      <div className={styles.tileLabel}>
        {label}
        {flag && (
          <span className={styles.tileBadge}>
            {flag === "high" ? t("high", "High") : t("low", "Low")}
          </span>
        )}
      </div>
      <div className={styles.tileValue}>
        {value ?? <span className={styles.dash}>—</span>}
        {value && <span className={styles.unit}> {unit}</span>}
        {value && dir && (
          <span
            className={styles.trend}
            title={t(
              "comparedWithPrevious",
              "Compared with the previous reading",
            )}
          >
            {dir === "up" ? "▲" : "▼"}
          </span>
        )}
      </div>
      {sub && <div className={styles.tileSub}>{sub}</div>}
    </div>
  );
};

/** Vitals, note and order forms save through other apps: reload this card when a workspace closes. */
function useRefreshOnWorkspaceClose(patientUuid: string) {
  const { mutate, cache } = useSWRConfig();
  useEffect(() => {
    const store = getGlobalStore<any>("workspace2");
    const count = (st: any) =>
      (st?.openedWindows ?? []).reduce(
        (n: number, w: any) => n + (w?.openedWorkspaces?.length ?? 0),
        0,
      );
    let before = count(store.getState());
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = store.subscribe((state) => {
      const now = count(state);
      if (now < before) {
        clearTimeout(timer);
        timer = setTimeout(() => {
          for (const key of cache.keys()) {
            if (
              key.includes(patientUuid) &&
              /\/visit\?|Observation\?|\/order\?/.test(key)
            )
              mutate(key);
          }
        }, 600);
      }
      before = now;
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [mutate, cache, patientUuid]);
}

export default Snapshot;
