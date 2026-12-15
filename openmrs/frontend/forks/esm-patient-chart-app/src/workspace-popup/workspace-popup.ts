import { getConfig, getGlobalStore } from '@openmrs/esm-framework';
import './workspace-popup.scss';

const BODY_CLASS = 'nidan-ws-popup';

/**
 * NidanEHR: show workspace forms (note, prescribe, lab, vitals, order basket, …) as a
 * centred popup with a dimmed background instead of a side panel.
 *
 * - The workspace window itself is unchanged; we add a <body> class while a window is
 *   open and not hidden, and workspace-popup.scss restyles it (and hides the → button).
 * - One form at a time: opening a form closes the forms opened before it, except a
 *   form with unsaved changes, which is kept so nothing typed is lost silently.
 * - Clicking the dimmed chart outside the popup presses the form's own close (×) button,
 *   so the usual "discard unsaved changes?" prompt still applies.
 * - Where it was opened decides how it shows: a window opened from the side rail (the
 *   icons on the right) stays a side panel, as in stock O3; anything else (the tab bar,
 *   the footer buttons, links in the chart) opens as a popup. Forms opened from inside a
 *   window (e.g. a note picked from "Clinical forms") show the same way as that window,
 *   and in a popup the window behind them is hidden, so only one form is on screen.
 * Turn off with config `consult.workspacesAsPopup: false`.
 */
export function setupWorkspacePopup(moduleName: string) {
  let enabled = true;
  const store = getGlobalStore<any>('workspace2');
  let lastTopWindow: string | null = null;
  let lastTopHidden = true;
  // How each open window is shown, by window name.
  const sideWindows = new Set<string>();
  // Set by a press on the side rail; the window it opens (or shows again) becomes a side panel.
  let railPressAt = 0;

  const apply = (state: any) => {
    const windows: Array<any> = state?.openedWindows ?? [];
    const open = windows.length > 0 && !state?.isMostRecentlyOpenedWindowHidden;
    const top = windows[windows.length - 1]?.windowName ?? null;

    for (const name of [...sideWindows]) {
      if (!windows.some((w) => w.windowName === name)) {
        sideWindows.delete(name);
      }
    }
    // A window that has just opened, or has just been brought back from hidden.
    const shownNow = top !== null && open && (top !== lastTopWindow || lastTopHidden);
    if (shownNow) {
      if (Date.now() - railPressAt < 1500) {
        sideWindows.add(top);
      } else if (top !== lastTopWindow) {
        sideWindows.delete(top);
      }
      railPressAt = 0;
    }
    lastTopHidden = !open;

    document.body.classList.toggle(BODY_CLASS, enabled && open && !sideWindows.has(top));

    const newWindowOpened = top !== null && top !== lastTopWindow && windows.length > 1;
    lastTopWindow = top;
    if (enabled && newWindowOpened) {
      const keep = windows.filter(
        (w, i) => i === windows.length - 1 || (w.openedWorkspaces ?? []).some((ws: any) => ws.hasUnsavedChanges),
      );
      if (keep.length < windows.length) {
        // Same as the store's own closeWorkspace for these windows, without the prompt
        // (they have no unsaved changes).
        store.setState({ ...state, openedWindows: keep });
      }
    }
  };

  store.subscribe(apply);

  // Remember presses on the side rail (the workspace action menu on the right).
  document.addEventListener(
    'pointerdown',
    (ev) => {
      const target = ev.target as Element | null;
      if (target?.closest('#omrs-workspaces-container aside')) {
        railPressAt = Date.now();
      }
    },
    true,
  );

  // Swallow the click that follows an outside press, so it doesn't also act on the chart.
  let swallowClick = false;
  document.addEventListener(
    'pointerdown',
    (ev) => {
      if (!enabled || !document.body.classList.contains(BODY_CLASS)) {
        return;
      }
      const target = ev.target as Element | null;
      // Only presses on the page behind the popup count. Menus, date pickers and dialogs
      // that forms open are rendered elsewhere in <body> and must not close the form.
      if (!target || target.closest('#omrs-workspaces-container')) {
        return;
      }
      // The dimmed backdrop is body::after, so a press on it targets <body> itself.
      const onBackdrop = target === document.body;
      if (!onBackdrop && !target.closest('#omrs-apps-container, [id^="single-spa-application"]')) {
        return;
      }
      const current = document.querySelector('#omrs-workspaces-container > div > div:first-child > div:last-child');
      const headerButtons = current?.querySelectorAll<HTMLButtonElement>('header button');
      const close = headerButtons?.[headerButtons.length - 1];
      if (!close) {
        return;
      }
      ev.preventDefault();
      ev.stopPropagation();
      close.click(); // before arming swallowClick, or it would swallow this click too
      swallowClick = true;
      setTimeout(() => (swallowClick = false), 600);
    },
    true,
  );
  document.addEventListener(
    'click',
    (ev) => {
      if (swallowClick) {
        swallowClick = false;
        ev.preventDefault();
        ev.stopPropagation();
      }
    },
    true,
  );

  getConfig(moduleName)
    .then((config: any) => {
      enabled = config?.consult?.workspacesAsPopup !== false;
      apply(store.getState());
    })
    .catch(() => apply(store.getState()));
}
