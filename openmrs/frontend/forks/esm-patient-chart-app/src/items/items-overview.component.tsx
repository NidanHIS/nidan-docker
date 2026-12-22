import React, { useCallback, useEffect, useMemo, useState } from 'react';
import classNames from 'classnames';
import { useTranslation } from 'react-i18next';
import { useSWRConfig } from 'swr';
import {
  ExtensionSlot,
  getGlobalStore,
  launchWorkspace2,
  openmrsFetch,
  restBaseUrl,
  showModal,
  showSnackbar,
  useConfig,
  usePatient,
} from '@openmrs/esm-framework';
import { useOrderBasket, useStartVisitIfNeeded } from '@openmrs/esm-patient-common-lib';
import { type ChartConfig } from '../config-schema';
import {
  type AllergyItem,
  type ConditionItem,
  type MedicationOrder,
  buildMedicationOrder,
  doseLine,
  fmtDate,
  useActiveMedications,
  useAllergyItems,
  useConditionItems,
} from './items.resource';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import styles from './items.scss';

interface Props {
  patientUuid: string;
  patient?: fhir.Patient;
}

type Selected = { kind: 'allergy'; id: string } | { kind: 'condition'; id: string } | { kind: 'med'; id: string } | null;

/**
 * Itemized patient summary (NidanEHR): allergies, problems and active medicines
 * as compact lists. Clicking a row opens one detail card with the item's facts
 * and a fixed footer of actions, so every kind of item works the same way.
 * Pattern from Robert Floyd, "Using UI and UX design to fix healthcare" (7:25).
 */
const ItemsOverview: React.FC<Props> = ({ patientUuid, patient: patientProp }) => {
  const { t } = useTranslation();
  const config = useConfig<ChartConfig>();
  const { patient: fetchedPatient } = usePatient(patientUuid);
  const patient = patientProp ?? fetchedPatient;

  const allergies = useAllergyItems(patientUuid);
  const conditions = useConditionItems(patientUuid);
  const meds = useActiveMedications(patientUuid, config.drugOrderTypeUUID);
  const [selected, setSelected] = useState<Selected>(null);

  // The stock allergy/condition forms and the order basket refresh only their own
  // app's data cache, not this one, so reload the lists whenever a workspace closes.
  useEffect(() => {
    const store = getGlobalStore<any>('workspace2');
    const count = (st: any) =>
      (st?.openedWindows ?? []).reduce((n: number, w: any) => n + (w?.openedWorkspaces?.length ?? 0), 0);
    let last = count(store.getState());
    return store.subscribe((st: any) => {
      const now = count(st);
      if (now < last) {
        allergies.mutate();
        conditions.mutate();
        meds.mutate();
      }
      last = now;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = (next: Selected) =>
    setSelected((cur) => (cur && next && cur.kind === next.kind && cur.id === next.id ? null : next));
  const isSel = (kind: string, id: string) => selected?.kind === kind && selected.id === id;

  const selAllergy = selected?.kind === 'allergy' ? allergies.items.find((a) => a.id === selected.id) : undefined;
  const selCondition = selected?.kind === 'condition' ? conditions.items.find((c) => c.id === selected.id) : undefined;
  const selMed = selected?.kind === 'med' ? meds.items.find((m) => m.uuid === selected.id) : undefined;
  const hasDetail = !!(selAllergy || selCondition || selMed);

  const startVisitIfNeeded = useStartVisitIfNeeded(patientUuid);
  const addAllergy = () => launchWorkspace2('patient-allergy-form-workspace', { formContext: 'creating' });
  const addCondition = () => launchWorkspace2('conditions-form-workspace', { formContext: 'creating' });
  const addMedication = () =>
    startVisitIfNeeded().then((ok) => {
      if (ok) launchWorkspace2('add-drug-order');
    });

  const activeConditions = conditions.items.filter((c) => c.clinicalStatus === 'Active').length;

  return (
    <section className={styles.items} aria-label={t('patientItems', 'Allergies, problems and medicines')}>
      <div className={classNames(styles.split, hasDetail && styles.withDetail)}>
        <div className={styles.lists}>
          {/* Allergies: safety first */}
          <ItemList
            title={t('allergies', 'Allergies')}
            count={allergies.items.length}
            loading={allergies.isLoading}
            error={allergies.error}
            onAdd={addAllergy}
            addLabel={t('addAllergy', 'Add allergy')}
            empty={
              <span className={styles.warnText}>
                {t('allergiesNotRecorded', 'Allergies not recorded')}
              </span>
            }
          >
            {allergies.items.map((a) => (
              <Row
                key={a.id}
                selected={isSel('allergy', a.id)}
                onClick={() => toggle({ kind: 'allergy', id: a.id })}
                name={a.display}
                meta={a.reactionManifestations.join(', ') || t('noReactionRecorded', 'No reaction recorded')}
                badge={severityBadge(a, t)}
              />
            ))}
          </ItemList>

          <ItemList
            title={t('problems', 'Problems')}
            count={conditions.items.length}
            countNote={
              conditions.items.length ? t('activeCount', '{{n}} active', { n: activeConditions }) : undefined
            }
            loading={conditions.isLoading}
            error={conditions.error}
            onAdd={addCondition}
            addLabel={t('addProblem', 'Add problem')}
            empty={t('noProblems', 'No problems recorded')}
          >
            {conditions.items.map((c) => (
              <Row
                key={c.id}
                selected={isSel('condition', c.id)}
                onClick={() => toggle({ kind: 'condition', id: c.id })}
                name={c.display}
                meta={c.onsetDateTime ? t('since', 'since {{date}}', { date: fmtDate(c.onsetDateTime) }) : ''}
                badge={
                  <span className={classNames(styles.badge, c.clinicalStatus === 'Active' ? styles.ok : styles.neutral)}>
                    {c.clinicalStatus || '—'}
                  </span>
                }
                dim={c.clinicalStatus !== 'Active'}
              />
            ))}
          </ItemList>

          {config.itemsOverview.showMedicines && (
            <ItemList
              title={t('activeMedicines', 'Active medicines')}
              count={meds.items.length}
              loading={meds.isLoading}
              error={meds.error}
              onAdd={addMedication}
              addLabel={t('prescribe', 'Prescribe')}
              empty={t('noActiveMedicines', 'No active medicines')}
            >
              {meds.items.map((m) => (
                <Row
                  key={m.uuid}
                  selected={isSel('med', m.uuid)}
                  onClick={() => toggle({ kind: 'med', id: m.uuid })}
                  name={m.drug?.display}
                  meta={doseLine(m)}
                  badge={<span className={styles.metaDate}>{fmtDate(m.dateActivated)}</span>}
                />
              ))}
            </ItemList>
          )}
        </div>

        {hasDetail && (
          <aside className={styles.detail} aria-live="polite">
            {selAllergy && (
              <AllergyCard
                allergy={selAllergy}
                patientUuid={patientUuid}
                onClose={() => setSelected(null)}
                onChanged={() => allergies.mutate()}
              />
            )}
            {selCondition && (
              <ConditionCard
                condition={selCondition}
                patientUuid={patientUuid}
                onClose={() => setSelected(null)}
                onChanged={() => conditions.mutate()}
              />
            )}
            {selMed && patient && (
              <MedicationCard
                order={selMed}
                patient={patient}
                onClose={() => setSelected(null)}
                onChanged={() => meds.mutate()}
              />
            )}
          </aside>
        )}
      </div>
      {/* Hidden: lets the stock conditions app load this patient's conditions, which its
          edit form needs to pre-fill. Filled by config ("conditions-overview-widget"). */}
      <div hidden aria-hidden>
        <ExtensionSlot name="nidan-items-preload-slot" state={{ patientUuid, patient }} />
      </div>
    </section>
  );
};

export default ItemsOverview;

// ---------------------------------------------------------------- list parts

function ItemList({
  title,
  count,
  countNote,
  loading,
  error,
  onAdd,
  addLabel,
  empty,
  children,
}: {
  title: string;
  count: number;
  countNote?: string;
  loading: boolean;
  error: unknown;
  onAdd: () => void;
  addLabel: string;
  empty: React.ReactNode;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className={styles.list}>
      <div className={styles.listHead}>
        <h4 className={styles.listTitle}>
          {title}
          {count > 0 && <span className={styles.count}>{count}</span>}
          {countNote && <span className={styles.countNote}>{countNote}</span>}
        </h4>
        <button type="button" className={styles.addBtn} onClick={onAdd}>
          + {addLabel}
        </button>
      </div>
      {loading ? (
        <div className={styles.emptyLine}>{t('loading', 'Loading…')}</div>
      ) : error ? (
        <div className={classNames(styles.emptyLine, styles.errText)}>
          {t('couldNotLoad', 'Could not load. Refresh the page to try again.')}
        </div>
      ) : count === 0 ? (
        <div className={styles.emptyLine}>
          {empty}
          <button type="button" className={styles.linkBtn} onClick={onAdd}>
            + {t('add', 'Add')}
          </button>
        </div>
      ) : (
        <ul className={styles.rows}>{children}</ul>
      )}
    </div>
  );
}

interface RowProps {
  name: string;
  meta?: string;
  badge?: React.ReactNode;
  selected: boolean;
  dim?: boolean;
  onClick: () => void;
}

const Row: React.FC<RowProps> = ({ name, meta, badge, selected, dim, onClick }) => {
  return (
    <li>
      <button
        type="button"
        className={classNames(styles.row, selected && styles.rowSel, dim && styles.rowDim)}
        aria-pressed={selected}
        onClick={onClick}
      >
        <span className={styles.rowMain}>
          <span className={styles.rowName}>{name}</span>
          {meta && <span className={styles.rowMeta}>{meta}</span>}
        </span>
        {badge}
        <span className={styles.chev} aria-hidden>
          ›
        </span>
      </button>
    </li>
  );
};

function severityBadge(a: AllergyItem, t: (k: string, d: string) => string) {
  const sev = (a.reactionSeverity ?? '').toLowerCase();
  if (sev === 'severe' || a.criticality === 'high')
    return <span className={classNames(styles.badge, styles.crit)}>{t('severe', 'Severe')}</span>;
  if (sev === 'moderate') return <span className={classNames(styles.badge, styles.warn)}>{t('moderate', 'Moderate')}</span>;
  if (sev === 'mild') return <span className={classNames(styles.badge, styles.neutral)}>{t('mild', 'Mild')}</span>;
  return null;
}

// ---------------------------------------------------------------- detail cards

function Card({
  kind,
  title,
  badges,
  onClose,
  fields,
  actions,
}: {
  kind: string;
  title: string;
  badges?: React.ReactNode;
  onClose: () => void;
  fields: Array<[string, React.ReactNode]>;
  actions: React.ReactNode;
}) {
  const { t } = useTranslation();
  const shown = fields.filter(([, v]) => v !== undefined && v !== null && v !== '');
  return (
    <div className={styles.card}>
      <div className={styles.cardHead}>
        <div>
          <div className={styles.cardKind}>{kind}</div>
          <h4 className={styles.cardTitle}>{title}</h4>
          {badges && <div className={styles.cardBadges}>{badges}</div>}
        </div>
        <button type="button" className={styles.closeBtn} onClick={onClose} aria-label={t('close', 'Close')}>
          ×
        </button>
      </div>
      <dl className={styles.fields}>
        {shown.map(([label, value]) => (
          <div key={label} className={styles.field}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className={styles.cardFoot}>{actions}</div>
    </div>
  );
}

function AllergyCard({
  allergy,
  patientUuid,
  onClose,
  onChanged,
}: {
  allergy: AllergyItem;
  patientUuid: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const edit = () => launchWorkspace2('patient-allergy-form-workspace', { allergy, formContext: 'editing' });
  const remove = () => {
    const close = showModal('delete-allergy-modal', {
      closeDeleteModal: () => {
        close();
        onChanged();
      },
      allergyId: allergy.id,
      patientUuid,
    });
  };
  const recorded = [fmtDate(allergy.recordedDate), allergy.recordedBy].filter(Boolean).join(' · ');
  return (
    <Card
      kind={t('allergy', 'Allergy')}
      title={allergy.display}
      badges={severityBadge(allergy, t)}
      onClose={onClose}
      fields={[
        [t('reaction', 'Reaction'), allergy.reactionManifestations.join(', ')],
        [t('severity', 'Severity'), capitalise(allergy.reactionSeverity)],
        [t('category', 'Type'), capitalise(allergy.category)],
        [t('status', 'Status'), allergy.clinicalStatus],
        [t('note', 'Note'), allergy.note],
        [t('recorded', 'Recorded'), recorded],
      ]}
      actions={
        <>
          <button type="button" className={classNames(styles.btn, styles.btnP)} onClick={edit}>
            {t('edit', 'Edit')}
          </button>
          <span className={styles.spacer} />
          <button type="button" className={classNames(styles.btn, styles.btnDanger)} onClick={remove}>
            {t('delete', 'Delete')}
          </button>
        </>
      }
    />
  );
}

function ConditionCard({
  condition,
  patientUuid,
  onClose,
  onChanged,
}: {
  condition: ConditionItem;
  patientUuid: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const active = condition.clinicalStatus === 'Active';

  const edit = () =>
    launchWorkspace2('conditions-form-workspace', {
      workspaceTitle: t('editCondition', 'Edit condition'),
      condition,
      formContext: 'editing',
    });
  const remove = () => {
    const close = showModal('condition-delete-confirmation-dialog', {
      closeDeleteModal: () => {
        close();
        onChanged();
      },
      conditionId: condition.id,
      patientUuid,
    });
  };
  // Mark the problem resolved today (status INACTIVE, end date now).
  const resolve = () => {
    setBusy(true);
    openmrsFetch(`${restBaseUrl}/condition/${condition.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { clinicalStatus: 'INACTIVE', endDate: new Date().toISOString() },
    })
      .then(() => {
        showSnackbar({ kind: 'success', title: t('problemResolved', 'Problem marked resolved'), subtitle: condition.display });
        onChanged();
      })
      .catch((e) =>
        showSnackbar({
          kind: 'error',
          title: t('couldNotResolve', 'Could not mark resolved'),
          subtitle: e?.message ?? t('useEditInstead', 'Use Edit to change the status.'),
        }),
      )
      .finally(() => setBusy(false));
  };

  return (
    <Card
      kind={t('problem', 'Problem')}
      title={condition.display}
      badges={
        <span className={classNames(styles.badge, active ? styles.ok : styles.neutral)}>
          {condition.clinicalStatus || '—'}
        </span>
      }
      onClose={onClose}
      fields={[
        [t('onset', 'Onset'), fmtDate(condition.onsetDateTime)],
        // An active problem can keep an old end date after being re-activated; don't show it.
        [t('resolved', 'Resolved'), active ? '' : fmtDate(condition.abatementDateTime)],
        [t('recorded', 'Recorded'), fmtDate(condition.recordedDate)],
      ]}
      actions={
        <>
          {active && (
            <button type="button" className={classNames(styles.btn, styles.btnP)} disabled={busy} onClick={resolve}>
              {busy ? t('saving', 'Saving…') : t('markResolved', 'Mark resolved')}
            </button>
          )}
          <button type="button" className={classNames(styles.btn, active ? styles.btnS : styles.btnP)} onClick={edit}>
            {t('edit', 'Edit')}
          </button>
          <span className={styles.spacer} />
          <button type="button" className={classNames(styles.btn, styles.btnDanger)} onClick={remove}>
            {t('delete', 'Delete')}
          </button>
        </>
      }
    />
  );
}

function MedicationCard({
  order,
  patient,
  onClose,
  onChanged,
}: {
  order: MedicationOrder;
  patient: fhir.Patient;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const { mutate } = useSWRConfig();
  const { orders, setOrders } = useOrderBasket<any>(patient, 'medications');
  const inBasket = orders.some((o) => o.uuid === order.uuid);

  // Same group props as the stock medications app, so the order basket treats this
  // like any other order of that visit.
  const groupProps = useMemo(
    () => ({
      patient,
      patientUuid: patient.id,
      visitContext: order.encounter?.visit,
      mutateVisitContext: () => {
        mutate((key) => typeof key === 'string' && key.startsWith(`${restBaseUrl}/order?patient=${patient.id}`));
        onChanged();
      },
    }),
    [patient, order, mutate, onChanged],
  );
  const windowProps = { encounterUuid: order.encounter?.uuid };

  const toBasket = useCallback(
    (action: 'RENEW' | 'DISCONTINUE') => {
      setOrders([...orders, buildMedicationOrder(order, action)]);
      launchWorkspace2('order-basket', {}, windowProps, groupProps);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orders, setOrders, order, groupProps],
  );
  const changeDose = () =>
    launchWorkspace2(
      'add-drug-order',
      { order: buildMedicationOrder(order, 'REVISE'), orderToEditOrdererUuid: order.orderer?.uuid },
      windowProps,
      groupProps,
    );

  const qty = [order.quantity, order.quantityUnits?.display].filter((x) => x != null && x !== '').join(' ');
  const duration = order.duration ? `${order.duration} ${order.durationUnits?.display ?? ''}`.trim() : '';
  const started = [fmtDate(order.dateActivated), order.orderer?.person?.display ?? order.orderer?.display]
    .filter(Boolean)
    .join(' · ');

  return (
    <Card
      kind={t('medicine', 'Medicine')}
      title={order.drug?.display}
      badges={
        <>
          <span className={classNames(styles.badge, styles.ok)}>{t('active', 'Active')}</span>
          {inBasket && <span className={classNames(styles.badge, styles.info)}>{t('inOrderBasket', 'In order basket')}</span>}
        </>
      }
      onClose={onClose}
      fields={[
        [t('dose', 'Dose'), doseLine(order)],
        [t('instructions', 'Instructions'), order.dosingType !== 'org.openmrs.FreeTextDosingInstructions' ? order.dosingInstructions : ''],
        [t('duration', 'Duration'), duration],
        [t('quantity', 'Quantity'), qty],
        [t('refills', 'Refills'), order.numRefills != null ? String(order.numRefills) : ''],
        [t('medicineReason', 'Reason'), order.orderReasonNonCoded],
        [t('started', 'Started'), started],
        [t('ends', 'Ends'), fmtDate(order.autoExpireDate)],
        [t('orderNumber', 'Order no.'), order.orderNumber],
      ]}
      actions={
        <>
          <button
            type="button"
            className={classNames(styles.btn, styles.btnP)}
            disabled={inBasket}
            onClick={() => toBasket('RENEW')}
          >
            {t('refill', 'Refill')}
          </button>
          <button type="button" className={classNames(styles.btn, styles.btnS)} disabled={inBasket} onClick={changeDose}>
            {t('changeDose', 'Change dose')}
          </button>
          <span className={styles.spacer} />
          <button
            type="button"
            className={classNames(styles.btn, styles.btnDanger)}
            disabled={inBasket}
            onClick={() => toBasket('DISCONTINUE')}
          >
            {t('discontinue', 'Discontinue')}
          </button>
        </>
      }
    />
  );
}

function capitalise(s?: string) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : '';
}
