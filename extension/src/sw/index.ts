// Pilot extension service worker: one outbound WebSocket to Pilot (wss://pilot.vall.fyi/ws), authenticated by an
// accounts API key in the hello message. Commands run through the allow-listed handlers in commandHandlers.ts.
import { REVIEW, getSettings, saveSettings, httpBase, addProfile, switchProfile, deleteProfile, type Settings } from "../settings";
import { onClosed } from "../protocol";
import { dispatchCommand, recordings, recordingClosed } from "./commandHandlers";
import { setNetworkSink } from "./debuggerHandlers";
import { prefillFor } from "../panelText";
import { loadEnabledTabs, loadHosted, setTabEnabled, isTabEnabled, enabledTabs, HOSTED_KEY } from "./storage";

const VERSION = chrome.runtime.getManifest().version;
const CAPABILITIES = ["tabs", "scripting", "screenshots", "page-extract", "element-picker", "basic-console", "basic-actions", "network"];
type Status = { state: "connected" | "connecting" | "disconnected"; serverUrl: string; browserName: string; browserId?: string; lastError?: string; enabledTabs: number[] };

let ws: WebSocket | null = null;
let state: Status["state"] = "disconnected";
let lastError: string | undefined;
let serverBrowserId: string | undefined;
let manualClose = false;
let backoff = 1000;
let heartbeat: ReturnType<typeof setInterval> | undefined;
let retry: ReturnType<typeof setTimeout> | undefined;
let settings: Settings;

const status = (): Status => ({ state, serverUrl: settings?.serverUrl ?? "", browserName: settings?.browserName ?? "", browserId: serverBrowserId, lastError, enabledTabs: enabledTabs() });
const emit = () => {
  chrome.runtime.sendMessage({ kind: "status", status: status() }).catch(() => {});
  chrome.action.setBadgeText({ text: state === "connected" ? "" : "off" }).catch(() => {});
};

async function connect() {
  manualClose = false;
  settings = await getSettings();
  if (manualClose) return; // Disconnect came meanwhile
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  if (!settings.apiKey) { lastError = "Add your Pilot API key in the extension options."; state = "disconnected"; return emit(); }
  state = "connecting"; lastError = undefined; emit();
  let sock: WebSocket;
  try { sock = new WebSocket(settings.serverUrl); } catch (e) { lastError = String(e); state = "disconnected"; emit(); return scheduleRetry(); }
  ws = sock;
  sock.onopen = () => sock.send(JSON.stringify({ type: "hello", browserId: settings.browserId, browserName: settings.browserName, extensionVersion: VERSION, token: settings.apiKey, capabilities: CAPABILITIES }));
  sock.onmessage = (ev) => onMessage(String(ev.data));
  sock.onerror = () => { lastError = lastError ?? "Couldn't reach Pilot."; };
  sock.onclose = (ev) => {
    clearInterval(heartbeat);
    if (ws === sock) ws = null;
    state = "disconnected";
    // 4001 = bad/revoked key, 4003 = key can't connect: retrying won't help until the key changes.
    if (ev.code === 4001 || ev.code === 4003) { manualClose = true; lastError = ev.reason || lastError; }
    emit();
    if (!manualClose) scheduleRetry();
  };
}
/** The person pressed Disconnect: kept for this browser session, since Chrome puts the worker to sleep (its variables go) and wakes it
 *  again every minute, and it must not come back online by itself. */
const OFF = "pilot:off";
const setOff = (on: boolean) => chrome.storage.session.set({ [OFF]: on });
async function resume() {
  if ((await chrome.storage.session.get(OFF))[OFF]) { manualClose = true; return emit(); }
  return connect();
}
function disconnect() {
  manualClose = true;
  clearTimeout(retry); clearInterval(heartbeat);
  try { ws?.close(); } catch {}
  ws = null; state = "disconnected"; emit();
}
function scheduleRetry() {
  if (manualClose) return;
  clearTimeout(retry);
  retry = setTimeout(connect, backoff);
  backoff = Math.min(backoff * 2, 30_000);
}
const send = (m: unknown) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };

async function onMessage(raw: string) {
  let msg: any; try { msg = JSON.parse(raw); } catch { return; }
  if (msg.type === "hello.ack") {
    if (msg.ok) {
      state = "connected"; serverBrowserId = msg.browserId; backoff = 1000;
      clearInterval(heartbeat); heartbeat = setInterval(() => send({ type: "ping", t: Date.now() }), 20_000);
    } else { lastError = msg.error ?? "Pilot refused the connection."; manualClose = true; }
    return emit();
  }
  if (msg.type === "command" && msg.command) send(await dispatchCommand(msg.command));
}

setNetworkSink((e) => send({ type: "event", event: "network", data: e }));
(async () => { await loadEnabledTabs(); await loadHosted(); void resume(); })();
// A hosted browser's runner writes its settings once Chromium is up: connect with them right away.
chrome.storage.onChanged.addListener((ch, area) => { if (area === "local" && ch[HOSTED_KEY]?.newValue === true) { disconnect(); connect(); } });
chrome.runtime.onStartup?.addListener(() => resume());
// MV3 service workers sleep; an alarm wakes it to reconnect if the socket dropped.
chrome.alarms.create("pilot-keepalive", { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(() => { if (!manualClose && state === "disconnected") void resume(); });

// Console hook in the page's MAIN world (static file; bundlers can't target that world).
chrome.scripting.getRegisteredContentScripts({ ids: ["pilot-main-hook"] })
  .then((x) => x.length ? null : chrome.scripting.registerContentScripts([{ id: "pilot-main-hook", js: ["mainWorldHook.js"], matches: ["<all_urls>"], runAt: "document_start", world: "MAIN", persistAcrossSessions: true }]))
  .catch((e) => console.warn("main-world hook registration failed", e));
chrome.tabs.onRemoved.addListener((tabId) => { setTabEnabled(tabId, false); chrome.storage.session.remove(`pilot:chat:${tabId}`).catch(() => {}); });

// ---- side panel: the toolbar button keeps its popup; the panel opens from the popup, the shortcut and the context menu ----
chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: false }).catch(() => {});
const MENUS: [string, string, chrome.contextMenus.ContextType][] = [
  ["pilot-ask-selection", 'Ask Pilot about "%s"', "selection"], ["pilot-ask-link", "Ask Pilot about this link", "link"],
  ["pilot-ask-image", "Ask Pilot about this image", "image"], ["pilot-ask-page", "Ask Pilot about this page", "page"],
];
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus?.removeAll(() => {
    for (const [id, title, ctx] of MENUS) chrome.contextMenus.create({ id, title, contexts: [ctx] }, () => void chrome.runtime.lastError);
  });
});
async function openPanel(tab?: chrome.tabs.Tab) {
  // Must run in the gesture's turn: no await before open().
  if (tab?.windowId != null) await chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
}
chrome.contextMenus?.onClicked.addListener((info, tab) => {
  if (!String(info.menuItemId).startsWith("pilot-ask-")) return;
  const p = openPanel(tab);
  const prefill = { text: prefillFor(info), tabId: tab?.id ?? null, at: Date.now() };
  chrome.storage.session.set({ "pilot:prefill": prefill }).then(() => p).then(() => chrome.runtime.sendMessage({ kind: "prefill", prefill }).catch(() => {}));
});
// Keyboard shortcut (Ctrl/⌘+Shift+U by default; chrome://extensions/shortcuts) opens the panel.
chrome.commands?.onCommand.addListener((command, tab) => {
  if (command !== "open-side-panel") return;
  if (tab) { void openPanel(tab); return; }
  chrome.windows.getLastFocused().then((w) => { if (w.id != null) return chrome.sidePanel.open({ windowId: w.id }); }).catch(() => {});
});

/** Save a finished recording to Pilot as a workflow (REST, same API key). */
async function saveRecording(name: string, steps: unknown[], once?: unknown) {
  const r = await fetch(`${httpBase(settings.serverUrl)}/api/v1/workflows`, {
    method: "POST", headers: { authorization: `Bearer ${settings.apiKey}`, "content-type": "application/json", ...(once ? { "idempotency-key": String(once) } : {}) },
    body: JSON.stringify({ name, steps }), signal: AbortSignal.timeout(60_000),
  }).catch(() => { throw new Error("Not saved: no answer from Pilot. Try again."); });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message ?? `HTTP ${r.status}`);
  return j.workflow;
}

chrome.runtime.onMessage.addListener((msg: any, sender, sendResponse) => {
  // Content-script events.
  if (msg?.kind === "workflowStep") { const t = sender.tab?.id; if (t !== undefined && recordings.has(t) && !onClosed(sender.url, recordingClosed.get(t))) recordings.get(t)!.push(msg.step); return; }
  if (msg?.kind === "recorderQuery") { sendResponse({ recording: sender.tab?.id !== undefined && recordings.has(sender.tab.id) && !onClosed(sender.url, recordingClosed.get(sender.tab.id)) }); return true; }
  if (msg?.kind === "consoleEvent") { send({ type: "event", event: "console", data: { ...msg.event, tabId: sender.tab?.id ?? -1 } }); return; }
  if (msg?.kind === "elementPicked" || msg?.kind === "pickerCancelled" || msg?.kind === "prefill" || msg?.kind === "status") return; // for the side panel
  // Popup / options requests.
  ui(msg).then(sendResponse).catch((e) => sendResponse({ ok: false, error: String(e?.message ?? e) }));
  return true;
});

const PANEL_TOOLS = ["page.extractText", "page.extractLinks", "page.extractForms", "page.extractTables", "page.extractMetadata", "tabs.captureVisible", "console.getRecent", "console.clearRecent"];
async function activeTab() { const [t] = await chrome.tabs.query({ active: true, currentWindow: true }); return t; }
async function ui(req: any): Promise<{ ok: boolean; data?: unknown; error?: string }> {
  if (["connect", "saveSettings", "addProfile", "switchProfile", "deleteProfile"].includes(req?.kind)) await setOff(false);
  switch (req?.kind) {
    case "getStatus": settings = settings ?? await getSettings(); return { ok: true, data: status() };
    case "getSettings": return { ok: true, data: await getSettings() };
    case "saveSettings": { const s = await saveSettings(req.settings); disconnect(); await connect(); return { ok: true, data: s }; }
    case "connect": await connect(); return { ok: true, data: status() };
    case "addProfile": { await addProfile(String(req.name ?? ""), req.serverUrl); disconnect(); await connect(); return { ok: true, data: await getSettings() }; }
    case "switchProfile": { await switchProfile(String(req.id)); disconnect(); await connect(); return { ok: true, data: await getSettings() }; }
    case "deleteProfile": { await deleteProfile(String(req.id)); disconnect(); await connect(); return { ok: true, data: await getSettings() }; }
    case "panelAuth": { const s = await getSettings(); return { ok: true, data: { base: httpBase(s.serverUrl), apiKey: s.apiKey, profile: s.profiles.find((p) => p.id === s.profile)?.name } }; }
    case "pickElement": {
      const r = await dispatchCommand({ id: `local_${Date.now()}`, type: "page.startElementPicker", target: { tabId: req.tabId } });
      return r.ok ? { ok: true } : { ok: false, error: r.error?.message };
    }
    case "panelTool": { // the side panel's Tools and Console views: read-only commands on this tab, run locally (nothing leaves the browser)
      if (!PANEL_TOOLS.includes(req.type)) return { ok: false, error: "Not a panel tool." };
      const r = await dispatchCommand({ id: `local_${Date.now()}`, type: req.type, target: { tabId: req.tabId }, payload: req.payload ?? {} });
      return r.ok ? { ok: true, data: r.result } : { ok: false, error: r.error?.message };
    }
    case "stopPicker": { await dispatchCommand({ id: `local_${Date.now()}`, type: "page.stopElementPicker", target: { tabId: req.tabId } }); return { ok: true }; }
    case "getTab": {
      const t = await chrome.tabs.get(Number(req.tabId)).catch(() => null);
      return { ok: true, data: t ? { id: t.id, url: t.url, title: t.title, enabled: t.id ? isTabEnabled(t.id) : false, recording: t.id ? recordings.has(t.id) : false } : null };
    }
    case "disconnect": await setOff(true); disconnect(); return { ok: true, data: status() };
    case "getActiveTab": { const t = req.windowId != null ? (await chrome.tabs.query({ active: true, windowId: req.windowId }))[0] : await activeTab(); return { ok: true, data: t ? { id: t.id, url: t.url, title: t.title, enabled: t.id ? isTabEnabled(t.id) : false, recording: t.id ? recordings.has(t.id) : false } : null }; }
    case "setTabEnabled": await setTabEnabled(req.tabId, req.enabled); emit(); return { ok: true };
    case "startRecording": {
      const t = await activeTab();
      const r = await dispatchCommand({ id: `local_${Date.now()}`, type: "page.startRecorder", target: { tabId: t?.id } }, true);
      return r.ok ? { ok: true } : { ok: false, error: r.error?.message };
    }
    case "stopRecording": {
      const t = await activeTab();
      const r = await dispatchCommand({ id: `local_${Date.now()}`, type: "page.stopRecorder", target: { tabId: t?.id } }, true);
      if (!r.ok) return { ok: false, error: r.error?.message };
      const steps = (r.result as any)?.steps ?? [];
      if (!steps.length) return { ok: false, error: "Nothing was recorded." };
      await chrome.storage.session.set({ [REVIEW]: { steps } }); // Chrome closes the popup at the next click elsewhere
      return { ok: true, data: { steps } }; // reviewed in the popup, then saveRecording; `at` goes along: Pilot tells by it which click was only an Enter
    }
    case "saveRecording": {
      const steps = Array.isArray(req.steps) ? req.steps : [];
      if (!steps.length) return { ok: false, error: "Keep at least one step." };
      return { ok: true, data: await saveRecording(String(req.name || "Recorded workflow"), steps, req.once) };
    }
    default: return { ok: false, error: "unknown request" };
  }
}
