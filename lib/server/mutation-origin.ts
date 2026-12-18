// Next development may normalize request.url to its wildcard listen host.
// A browser's Host and Origin must still agree exactly on the loopback origin.
export function isValidMutationOrigin(request: Request, development = false) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const source = new URL(origin);
    const target = new URL(request.url);
    if (source.origin === target.origin) return true;
    if (!development || source.protocol !== "http:" || target.protocol !== "http:") return false;
    if (!["0.0.0.0", "[::]"].includes(target.hostname)) return false;
    if (!["localhost", "127.0.0.1", "[::1]"].includes(source.hostname)) return false;
    if (source.port !== target.port) return false;
    const host = request.headers.get("host");
    return Boolean(host && host.toLowerCase() === source.host.toLowerCase());
  } catch {
    return false;
  }
}
