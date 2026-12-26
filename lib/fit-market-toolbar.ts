// Measure actual labels, including the unread badge and active filter count.
export function fitMarketToolbar(header: HTMLElement | null) {
  if (!header) return;
  const fit = () => {
    if (!header.clientWidth) return;
    for (const size of ["normal", "tight", "small", "wrap"]) {
      header.dataset.fit = size;
      if (header.scrollWidth <= header.clientWidth) break;
    }
  };
  fit();
  const resize = new ResizeObserver(fit);
  resize.observe(header);
  const content = new MutationObserver(fit);
  content.observe(header, { subtree: true, childList: true, characterData: true });
  return () => {
    resize.disconnect();
    content.disconnect();
  };
}
