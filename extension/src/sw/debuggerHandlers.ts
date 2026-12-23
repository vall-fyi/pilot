// Optional network/console capture via chrome.debugger (requires the "debugger" permission).
// ponytail: keeps a small in-memory ring per tab; emits to backend via the provided sink.
import { redactSensitiveData } from "../protocol";
import { cleanRoutes, matchRoute, type Route } from "../routes";
// Attachment bookkeeping lives in cdpInput — Chrome refuses a second attach from the same
// extension, so trusted input and network capture MUST share one registry, not keep two.
import { ensureAttached as attachTab, detach as detachTab } from "./cdpInput.js";

interface NetEvent {
  url: string; method?: string; status?: number; requestUrl?: string; errorText?: string; resourceType?: string; mimeType?: string;
  durationMs?: number; requestHeaders?: Record<string, string>; responseHeaders?: Record<string, string>;
  tabId: number; timestamp: string;
}

const buffers = new Map<number, NetEvent[]>();
const started = new Map<string, { t: number; method: string; url: string }>();
let emit: (e: NetEvent) => void = () => {};

export function setNetworkSink(fn: (e: NetEvent) => void) { emit = fn; }

function record(tabId: number, e: NetEvent) {
  const buf = buffers.get(tabId) ?? [];
  buf.push(e); if (buf.length > 200) buf.shift();
  buffers.set(tabId, buf);
  emit(e);
}

chrome.debugger?.onEvent.addListener((source, method, params: any) => {
  const tabId = source.tabId; if (tabId === undefined) return;
  if (method === "Network.requestWillBeSent") {
    started.set(params.requestId, { t: params.timestamp * 1000, method: params.request?.method ?? "GET", url: String(params.request?.url ?? "").slice(0, 2000) });
    if (started.size > 2000) started.delete(started.keys().next().value!);
  } else if (method === "Network.responseReceived") {
    const r = params.response, st = started.get(params.requestId);
    started.delete(params.requestId);
    record(tabId, { url: r.url, requestUrl: r.url, method: st?.method ?? "GET", resourceType: params.type, status: r.status, mimeType: r.mimeType,
      durationMs: st ? Math.max(0, Math.round(params.timestamp * 1000 - st.t)) : undefined,
      responseHeaders: redactSensitiveData(r.headers ?? {}), tabId, timestamp: new Date().toISOString() });
  } else if (method === "Network.loadingFailed") {
    const st = started.get(params.requestId);
    started.delete(params.requestId);
    record(tabId, { url: st?.url ?? "", requestUrl: st?.url ?? "", method: st?.method, resourceType: params.type, errorText: params.errorText, tabId, timestamp: new Date().toISOString() });
  }
});

// ---- network mocking (Fetch domain): per-tab routes that block a request or answer it with a fake response ----
const routes = new Map<number, Route[]>();
const b64 = (s: string) => { let out = ""; for (const b of new TextEncoder().encode(s)) out += String.fromCharCode(b); return btoa(out); };

chrome.debugger?.onEvent.addListener((source, method, params: any) => {
  const tabId = source.tabId; if (tabId === undefined || method !== "Fetch.requestPaused") return;
  const r = matchRoute(routes.get(tabId) ?? [], params.request?.url ?? "", params.request?.method ?? "GET");
  const go = (m: string, p: object) => chrome.debugger.sendCommand({ tabId }, m, { requestId: params.requestId, ...p }).catch(() => {});
  if (!r) return void go("Fetch.continueRequest", {});
  if (r.action === "block") return void go("Fetch.failRequest", { errorReason: "BlockedByClient" });
  const hs = Object.entries({ "content-type": r.contentType ?? "text/plain", ...r.headers }).map(([name, value]) => ({ name, value }));
  void go("Fetch.fulfillRequest", { responseCode: r.status ?? 200, responseHeaders: hs, body: b64(r.body ?? "") });
});
async function setRoutes(tabId: number, list: Route[]) {
  routes.set(tabId, list);
  await ensureAttached(tabId);
  await chrome.debugger.sendCommand({ tabId }, "Fetch.enable", { patterns: list.map((r) => ({ urlPattern: r.url, requestStage: "Request" })) }); // only matching requests pause
  return { routes: list.map(({ body, ...r }) => ({ ...r, bodyBytes: body?.length ?? 0 })) };
}
async function clearRoutes(tabId: number) {
  routes.delete(tabId);
  await chrome.debugger.sendCommand({ tabId }, "Fetch.disable").catch(() => {});
  return { routes: [] };
}
chrome.tabs?.onRemoved.addListener((tabId) => { routes.delete(tabId); });
chrome.debugger?.onDetach.addListener((s) => { if (s.tabId !== undefined) routes.delete(s.tabId); });

async function ensureAttached(tabId: number) {
  if (!(await attachTab(tabId))) {
    throw Object.assign(new Error("Could not attach the debugger to this tab (another debugger may be attached)."), { code: "PERMISSION_DENIED" });
  }
}

export const debuggerHandlers: Record<string, (payload: any, tabId?: number) => Promise<unknown>> = {
  "debugger.attach": async (_p, tabId) => { await ensureAttached(need(tabId)); return { attached: tabId }; },
  "debugger.detach": async (_p, tabId) => { const id = need(tabId); await detachTab(id); return { detached: id }; },
  "network.enable": async (_p, tabId) => { const id = need(tabId); await ensureAttached(id); await chrome.debugger.sendCommand({ tabId: id }, "Network.enable"); return { enabled: id }; },
  "network.disable": async (_p, tabId) => { const id = need(tabId); await chrome.debugger.sendCommand({ tabId: id }, "Network.disable"); return { disabled: id }; },
  "network.getRecent": async (_p, tabId) => ({ events: buffers.get(need(tabId)) ?? [] }),
  "network.clearRecent": async (_p, tabId) => { buffers.set(need(tabId), []); return { cleared: true }; },
  "console.enableDeep": async (_p, tabId) => { const id = need(tabId); await ensureAttached(id); await chrome.debugger.sendCommand({ tabId: id }, "Runtime.enable"); return { enabled: id }; },
  "page.snapshot": async (p, tabId) => axSnapshot(need(tabId), Math.min(Math.max(Number(p?.maxLines) || 1500, 50), 5000)),
  "page.printPdf": async (p, tabId) => printPdf(need(tabId), p),
  "network.route": async (p, tabId) => { const id = need(tabId); const list = cleanRoutes(p?.routes); return setRoutes(id, p?.append ? [...(routes.get(id) ?? []), ...list].slice(-50) : list); },
  "network.unroute": async (_p, tabId) => clearRoutes(need(tabId)),
  "console.disableDeep": async (_p, tabId) => { const id = need(tabId); await chrome.debugger.sendCommand({ tabId: id }, "Runtime.disable"); return { disabled: id }; },
};

const cdp = <T = any>(tabId: number, method: string, params: object = {}) => chrome.debugger.sendCommand({ tabId }, method, params) as Promise<T>;

/** The whole page, not just the viewport (CDP captureBeyondViewport, capped at 16,000 px tall). */
export async function fullPageShot(tabId: number) {
  await ensureAttached(tabId);
  const m = await cdp(tabId, "Page.getLayoutMetrics");
  const size = m.cssContentSize ?? m.contentSize;
  const tab = await chrome.tabs.get(tabId);
  const r = await cdp<{ data: string }>(tabId, "Page.captureScreenshot", { format: "png", captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: Math.ceil(size.width), height: Math.min(Math.ceil(size.height), 16_000), scale: 1 } });
  return { mimeType: "image/png", dataUrl: `data:image/png;base64,${r.data}`, url: tab.url, title: tab.title, fullPage: true,
    imageWidth: Math.ceil(size.width), imageHeight: Math.min(Math.ceil(size.height), 16_000), timestamp: new Date().toISOString() };
}

/** Accessibility tree as indented "role "name" [state]" lines: a compact view of the page for models and scripts. */
async function axSnapshot(tabId: number, max = 1500) {
  await ensureAttached(tabId);
  const { nodes } = await cdp<{ nodes: any[] }>(tabId, "Accessibility.getFullAXTree");
  const byId = new Map(nodes.map((n) => [n.nodeId, n]));
  const lines: string[] = [];
  const walk = (n: any, depth: number) => {
    if (!n || lines.length >= max) return;
    const role = n.role?.value ?? "", name = String(n.name?.value ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    const skip = n.ignored || ((role === "generic" || role === "none" || role === "StaticText" || role === "InlineTextBox") && !name) || role === "InlineTextBox";
    if (!skip) {
      const st = (n.properties ?? []).filter((p: any) => ["checked", "expanded", "selected", "disabled", "focused", "required"].includes(p.name) && p.value?.value)
        .map((p: any) => p.value.value === true ? p.name : `${p.name}=${p.value.value}`);
      lines.push(`${"  ".repeat(depth)}${role}${name ? ` "${name}"` : ""}${st.length ? ` [${st.join(", ")}]` : ""}`);
    }
    for (const c of n.childIds ?? []) walk(byId.get(c), skip ? depth : depth + 1);
  };
  walk(nodes.find((n) => !n.parentId), 0);
  return { snapshot: lines.join("\n"), lines: lines.length, truncated: lines.length >= max };
}

async function printPdf(tabId: number, p: any) {
  await ensureAttached(tabId);
  const r = await cdp<{ data: string }>(tabId, "Page.printToPDF", { printBackground: true, landscape: !!p?.landscape, preferCSSPageSize: true });
  const tab = await chrome.tabs.get(tabId);
  return { mimeType: "application/pdf", dataUrl: `data:application/pdf;base64,${r.data}`, url: tab.url, title: tab.title, timestamp: new Date().toISOString() };
}

function need(tabId?: number): number {
  if (tabId === undefined) throw Object.assign(new Error("debugger commands require a tabId"), { code: "TAB_NOT_FOUND" });
  return tabId;
}
