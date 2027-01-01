// Use a single low-priority lane. Foreground reads always validate independently.
export function watchOwnerTimelines(userId: string, prepare: (id: string, owner: string, signal: AbortSignal) => Promise<void>) {
  const network = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (typeof IntersectionObserver === "undefined" || network?.saveData || network?.effectiveType?.includes("2g")) return;
  const visible = new Set<Element>();
  const visited = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active: AbortController | undefined;
  let stopped = false;

  function schedule() {
    clearTimeout(timer);
    if (stopped || active || document.hidden || visited.size >= 3) return;
    timer = setTimeout(async () => {
      if (stopped || document.hidden) return;
      const card = [...visible].find(node => node.isConnected && !visited.has(node.getAttribute("data-owner-timeline") || ""));
      const id = card?.getAttribute("data-owner-timeline");
      if (!id) return;
      visited.add(id);
      active = new AbortController();
      try { await prepare(id, userId, active.signal); }
      catch { /* Speculation must not surface errors or retry the foreground request. */ }
      finally { active = undefined; schedule(); }
    }, 400);
  }
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting && entry.intersectionRatio >= 0.25) visible.add(entry.target);
      else visible.delete(entry.target);
    }
    schedule();
  }, { threshold: 0.25 });
  document.querySelectorAll("[data-owner-timeline]").forEach(node => observer.observe(node));
  function pause() {
    active?.abort();
    schedule();
  }
  document.addEventListener("visibilitychange", pause);
  window.addEventListener("scroll", schedule, true);
  return () => {
    stopped = true;
    clearTimeout(timer);
    observer.disconnect();
    active?.abort();
    document.removeEventListener("visibilitychange", pause);
    window.removeEventListener("scroll", schedule, true);
  };
}
