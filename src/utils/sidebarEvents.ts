export const OPEN_LOCAL_COMPONENTS_EVENT = 'wled-wiring-open-local-components';

export const dispatchOpenLocalComponents = () => {
  window.dispatchEvent(new Event(OPEN_LOCAL_COMPONENTS_EVENT));
};

export const cleanupComponentLinkFromUrl = () => {
  const url = new URL(window.location.href);
  if (url.searchParams.has('component')) {
    url.searchParams.delete('component');
    window.history.replaceState({}, '', url.toString());
  }
};

const OPEN_LOCAL_COMPONENTS_FLAG = 'wled-wiring-open-local-components-on-load';

/** Set by the component editor when the user saved a local component: the designer then opens the "Custom Components" panel. */
export const markOpenLocalComponentsOnNextLoad = () => {
  try {
    window.sessionStorage.setItem(OPEN_LOCAL_COMPONENTS_FLAG, '1');
  } catch { /* ignore */ }
};

export const consumeOpenLocalComponentsFlag = (): boolean => {
  try {
    const set = window.sessionStorage.getItem(OPEN_LOCAL_COMPONENTS_FLAG) === '1';
    if (set) window.sessionStorage.removeItem(OPEN_LOCAL_COMPONENTS_FLAG);
    return set;
  } catch {
    return false;
  }
};
