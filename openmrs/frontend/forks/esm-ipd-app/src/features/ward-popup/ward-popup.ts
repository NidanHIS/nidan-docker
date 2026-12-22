import { closeWorkspaceGroup2, getGlobalStore } from '@openmrs/esm-framework';
import './ward-popup.scss';

const GROUP = 'ward-patient';
const POPUP_CLASS = 'nidan-ward-popup';
const CLOSE_CLASS = 'nidan-ward-close';
const CONTAINER = '#omrs-workspaces-container';

/**
 * Shows the ward patient windows (patient, vitals, notes, transfer, discharge, forms, orders)
 * as a centred pop-up, however they were opened: a <body> class is on while one is shown,
 * and ward-popup.scss does the rest.
 *
 * These windows have no close button on desktop (the framework leaves that to the x at the
 * top of the side rail), so this adds one to each title bar, and closes on a click on the
 * dimmed page. Both use the framework's own close, so unsaved changes still prompt.
 *
 * The patient chart app's workspace-popup.ts does the same for the chart. Once it has loaded
 * it also handles the outside press here, by pressing the last title bar button: ours.
 */
export function setupWardPopup() {
  const store = getGlobalStore<any>('workspace2');
  const isOpen = () => {
    const state = store.getState();
    return state?.openedGroup?.groupName === GROUP && state.openedWindows?.length > 0;
  };
  const isShown = () => isOpen() && !store.getState().isMostRecentlyOpenedWindowHidden;
  // On a tablet the framework shows its own close button.
  const isDesktop = () => document.body.classList.contains('omrs-breakpoint-gt-tablet');

  const addButtons = () => {
    const show = isOpen() && isDesktop();
    document.querySelectorAll(`${CONTAINER} header .cds--header__global`).forEach((bar) => {
      const existing = bar.querySelector(`.${CLOSE_CLASS}`);
      if (!show) {
        existing?.remove();
      } else if (!existing) {
        const label = window.i18next?.t?.('close', { ns: 'core', defaultValue: 'Close' }) ?? 'Close';
        const button = document.createElement('button');
        button.type = 'button';
        button.className = CLOSE_CLASS;
        button.setAttribute('aria-label', label);
        button.title = label;
        button.innerHTML =
          '<svg width="20" height="20" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true"><path d="M17.4 16 24 9.4 22.6 8 16 14.6 9.4 8 8 9.4 14.6 16 8 22.6 9.4 24 16 17.4 22.6 24 24 22.6z"/></svg>';
        button.addEventListener('click', () => closeWorkspaceGroup2());
        bar.appendChild(button);
      }
    });
  };

  // The windows render after the store changes, so watch the container as well.
  let observed: Element | null = null;
  const observer = new MutationObserver(addButtons);
  const sync = () => {
    document.body.classList.toggle(POPUP_CLASS, isShown());
    const container = document.querySelector(CONTAINER);
    if (container && container !== observed) {
      observer.disconnect();
      observer.observe(container, { childList: true, subtree: true });
      observed = container;
    }
    addButtons();
  };
  store.subscribe(sync);
  sync();

  // The dimmed backdrop is body::after, so a press on it targets <body> itself. Check the
  // press too: a drag that starts inside the pop-up and ends outside also clicks <body>.
  let pressedBackdrop = false;
  document.addEventListener(
    'pointerdown',
    (ev) => {
      pressedBackdrop =
        ev.target === document.body &&
        document.body.classList.contains(POPUP_CLASS) &&
        !document.body.classList.contains('nidan-ws-popup');
    },
    true,
  );
  document.addEventListener('click', (ev) => {
    if (pressedBackdrop && ev.target === document.body) {
      closeWorkspaceGroup2();
    }
    pressedBackdrop = false;
  });
}
