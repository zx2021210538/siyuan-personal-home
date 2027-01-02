/**
 * Returns true only when `el` is connected and not hidden inside a background SiYuan tab (`.fn__none`).
 */
export function isActiveVisibleTab(el: HTMLElement | null): boolean {
  if (!el || !el.isConnected) return false;
  if (el.closest('.fn__none')) return false;
  let curr: HTMLElement | null = el;
  while (curr) {
    if (
      curr.style?.display === 'none' ||
      curr.classList?.contains('hidden') ||
      curr.hasAttribute?.('hidden')
    ) {
      return false;
    }
    curr = curr.parentElement;
  }
  return true;
}

/**
 * Prevents background or split-pane inactive tabs from hijacking global shortcuts like `paste` or `/`.
 */
export function isGalleryShortcutTargetActive(el: HTMLElement | null): boolean {
  if (!isActiveVisibleTab(el) || !el) return false;
  const activeEl = document.activeElement as HTMLElement | null;
  const sphRoot = el.closest('.sph-root');
  if (sphRoot && activeEl && sphRoot.contains(activeEl)) {
    return true;
  }
  const myWnd = el.closest('.layout__wnd');
  if (myWnd) {
    const anyActiveWnd = document.querySelector('.layout__wnd--active');
    if (anyActiveWnd && !myWnd.classList.contains('layout__wnd--active')) {
      return false;
    }
  }
  return true;
}
