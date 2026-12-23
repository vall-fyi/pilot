// Network mocking rules (network.route): pure helpers, shared by the extension and the unit tests.
export type Route = { url: string; action: "block" | "fulfill"; status?: number; contentType?: string; body?: string; headers?: Record<string, string>; method?: string };
/** "*" matches anything (also "/"); the whole URL must match. */
export function globMatch(pattern: string, url: string) {
  // Piece by piece, each at its first place: a regex with several .* tries every split and hangs the browser (as in Notify).
  const [first, ...rest] = pattern.split("*") as [string, ...string[]], last = rest.pop();
  if (last === undefined) return url === first;
  if (!url.startsWith(first)) return false;
  let at = first.length;
  for (const p of rest) { const i = url.indexOf(p, at); if (i < 0) return false; at = i + p.length; }
  return url.length - last.length >= at && url.endsWith(last);
}
/** Validate the routes a caller sends: at most 50, bodies ≤ 256 KB, plain strings only. */
export function cleanRoutes(x: unknown): Route[] {
  if (!Array.isArray(x) || !x.length) throw Object.assign(new Error("routes must be a non-empty list"), { code: "INVALID_COMMAND" });
  if (x.length > 50) throw Object.assign(new Error("at most 50 routes per tab"), { code: "INVALID_COMMAND" });
  return x.map((r: any) => {
    const url = String(r?.url ?? "").slice(0, 2000), action = r?.action === "fulfill" ? "fulfill" : r?.action === "block" ? "block" : null;
    if (!url || !action) throw Object.assign(new Error("each route needs a url pattern and action block or fulfill"), { code: "INVALID_COMMAND" });
    const body = r.body == null ? "" : typeof r.body === "string" ? r.body : JSON.stringify(r.body);
    if (body.length > 256 * 1024) throw Object.assign(new Error("a route body is 256 KB at most"), { code: "INVALID_COMMAND" });
    const status = Number.isInteger(r.status) && r.status >= 100 && r.status <= 599 ? r.status : 200;
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(r.headers ?? {}).slice(0, 30)) headers[String(k).slice(0, 100)] = String(v).slice(0, 2000);
    return { url, action, status, body, headers, contentType: r.contentType ? String(r.contentType).slice(0, 100) : undefined, method: r.method ? String(r.method).toUpperCase().slice(0, 10) : undefined };
  });
}
export const matchRoute = (list: Route[], url: string, method: string) => list.find((r) => (!r.method || r.method === method) && globMatch(r.url, url));
