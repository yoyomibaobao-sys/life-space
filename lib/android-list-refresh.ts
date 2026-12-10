import { useEffect, useRef } from "react";

const eventName = "lifespace:pull-refresh";
type Request = { page: string; tasks: Promise<unknown>[] };

export function listenForRefresh(page: string, refresh: () => Promise<unknown>) {
  const listener = (event: Event) => {
    const request = (event as CustomEvent<Request>).detail;
    if (request.page === page) request.tasks.push(Promise.resolve().then(refresh));
  };
  window.addEventListener(eventName, listener);
  return () => window.removeEventListener(eventName, listener);
}

export function useAndroidListRefresh(page: string, enabled: boolean, refresh: () => Promise<unknown>) {
  const current = useRef(refresh);
  current.current = refresh;
  useEffect(() => {
    if (!enabled) return;
    return listenForRefresh(page, () => current.current());
  }, [page, enabled]);
}

export async function refreshAndroidPage(page: string) {
  const request: Request = { page, tasks: [] };
  window.dispatchEvent(new CustomEvent(eventName, { detail: request }));
  await Promise.all(request.tasks);
}
