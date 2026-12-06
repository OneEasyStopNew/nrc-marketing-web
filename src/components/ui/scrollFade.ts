/**
 * Marks a scroll area with data-more-above and data-more-below while there is
 * more to scroll that way; src/index.css fades that edge, so a cut-off line
 * reads as "there is more". Attributes, not React state: scrolling causes no
 * render. Returns the clean-up.
 */
export function trackScrollEdges(el: HTMLElement): () => void {
  const update = (): void => {
    el.toggleAttribute('data-more-above', el.scrollTop > 1);
    el.toggleAttribute('data-more-below', el.scrollTop + el.clientHeight < el.scrollHeight - 1);
  };
  // The content grows and shrinks (a result arrives, a page changes): watch the area and what is in it.
  const sizes = new ResizeObserver(update);
  const watchChildren = (): void => {
    sizes.disconnect();
    sizes.observe(el);
    for (const child of Array.from(el.children)) sizes.observe(child);
    update();
  };
  const children = new MutationObserver(watchChildren);
  children.observe(el, { childList: true });
  el.addEventListener('scroll', update, { passive: true });
  watchChildren();
  return () => {
    el.removeEventListener('scroll', update);
    sizes.disconnect();
    children.disconnect();
    el.removeAttribute('data-more-above');
    el.removeAttribute('data-more-below');
  };
}
