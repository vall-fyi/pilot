import { type Command, type CommandResponse, ALWAYS_ALLOWED, CLOSED_ERROR, onClosed } from "../protocol";
import { tabHandlers, resolveTabId } from "./tabHandlers.js";
import { captureVisible, captureFrame, viewportMetrics } from "./screenshotHandlers.js";
import { debuggerHandlers, fullPageShot, hold, leaving } from "./debuggerHandlers.js";
import { ensureAttached, cdpClick, cdpHover, cdpType, cdpDrag, cdpSetFiles, cdpInsertText, cdpPressKey } from "./cdpInput.js";
import { isTabEnabled, setTabEnabled } from "./storage.js";
import { getSettings } from "../settings";

/** Trigger a browser download of a URL (chrome.downloads). */
function downloadFile(payload: any): Promise<unknown> {
  return new Promise((resolve, reject) => {
    if (!payload?.url) return reject(Object.assign(new Error("url required"), { code: "INVALID_COMMAND" }));
    chrome.downloads.download({ url: payload.url, filename: payload.filename }, (dlId) => {
      if (chrome.runtime.lastError || dlId === undefined) reject(Object.assign(new Error(chrome.runtime.lastError?.message ?? "download failed"), { code: "UNKNOWN_ERROR" }));
      else resolve({ downloadId: dlId, url: payload.url, filename: payload.filename });
    });
  });
}

// Only click + type need real isTrusted events. press_key stays synthetic (it explicitly
// requestSubmit()s the form on Enter, which is more reliable than native key dispatch).
const TRUSTED_ACTIONS = new Set(["page.click", "page.type"]);

/** Try to run a click/type via CDP (trusted, isTrusted:true) input. Returns the result on
 *  success, or null to signal "fall back to synthetic content-script events".
 *  Static import: a dynamic import() pulls in Vite's preload helper which references
 *  window/document and throws in the service worker. */
async function tryTrustedInput(tabId: number, type: string, payload: any, timeoutMs: number, frameId: number, closed: string[] | undefined, attach: () => Promise<boolean>): Promise<any | null> {
  const selector: string | undefined = payload?.selector;
  // ponytail: page.locate returns coords relative to the frame's own viewport, and CDP wants
  // top-level ones — so frames use synthetic input. Summing iframe offsets up the chain would lift this.
  if (!selector || frameId !== 0) return null;
  const loc = await sendToContent(tabId, "page.locate", { selector }, timeoutMs, 0, closed);
  if (!loc?.ok || !loc.result?.found) return null;                 // can't locate → fall back
  if (loc.result.isPassword) return null;                          // let content refuse password fields
  const { x, y, urlBefore } = loc.result;
  if (!(await attach())) return null;                              // no debugger → fall back
  await refuseClosed(tabId, closed);                               // the page may have moved since it was located
  const check = () => refuseClosed(tabId, closed);
  try {
    if (type === "page.click") { await cdpClick(tabId, x, y, check); return { clicked: selector, trusted: true, urlBefore }; }
    if (type === "page.type") {
      await cdpType(tabId, x, y, String(payload.text ?? ""), !payload.append, check);
      return { typed: String(payload.text ?? "").length, selector, trusted: true, mode: payload.append ? "appended" : "replaced" };
    }
  } catch (e) { if ((e as any)?.code === CLOSED_ERROR.code) throw e; return null; } // CDP hiccup → fall back
  return null;
}

const ok = (id: string, result: unknown): CommandResponse => ({ id, ok: true, result });
const fail = (id: string, code: string, message: string): CommandResponse => ({ id, ok: false, error: { code, message } });

/** Refuse when the tab or any frame in it shows a closed host right now, or is about to. */
async function refuseClosed(tabId: number, closed?: string[]) {
  if (!closed?.length) return;
  if (leaving(tabId) || (await listFrames(tabId)).frames.some((f) => onClosed(f.url, closed))) throw Object.assign(new Error(CLOSED_ERROR.message), { code: CLOSED_ERROR.code });
}

const NOBODY = /Receiving end does not exist|Could not establish connection|No frame with id/i;
/** Send a structured action to the content script of one frame of a tab (0 = top document).
 *  Always pass a frameId: without one, chrome broadcasts to every frame and the first reply wins. */
function sendToContent(tabId: number, action: string, payload: unknown, timeoutMs: number, frameId = 0, closed?: string[]): Promise<any> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ok: false, error: { code: "COMMAND_TIMEOUT", message: "content script timed out" } }), timeoutMs);
    chrome.tabs.sendMessage(tabId, { __bp: true, action, payload, closed }, { frameId }, (res) => {
      clearTimeout(timer);
      if (chrome.runtime.lastError) {
        const why = chrome.runtime.lastError.message ?? "";
        resolve({ ok: false, error: { code: "CONTENT_SCRIPT_FAILED", message: NOBODY.test(why) ? `${why}. Try reloading the page so the content script loads.` : "The page changed before it answered, so this may have worked. Look at the page before trying again." } });
      } else resolve(res);
    });
  });
}

/** Nobody listened, so nothing happened yet and it can be sent again; so can what only reads. A page that went away before it answered
 *  may have done it: sent again, the click would land on the page that came after. */
const again = (type: string, res: any) => res?.error?.code === "CONTENT_SCRIPT_FAILED" && (NOBODY.test(res.error.message) || /^page\.(extract|get|list|locate|waitFor)|^console\.get/.test(type));

/** Every frame in the tab, at any nesting depth. parentFrameId -1 = the top document; build the
 *  tree by following parentFrameId. frameIds stay valid until that frame navigates or is removed. */
async function listFrames(tabId: number) {
  const frames = (await chrome.webNavigation.getAllFrames({ tabId })) ?? [];
  return { frames: frames.map((f) => ({ frameId: f.frameId, parentFrameId: f.parentFrameId, url: f.url, errorOccurred: f.errorOccurred })) };
}

/** Recorded workflow steps per tab, keyed by tabId. Presence in the map == "recording".
 *  Kept in the service worker so a recording spans navigations and page reloads. */
export const recordings = new Map<number, unknown[]>();
/** Hosts whose pages a recording leaves out. */
export const recordingClosed = new Map<number, string[]>();

/** Desktop notification. The agent loop runs in the backend, so a run that pauses for approval
 *  is otherwise invisible whenever the side panel is closed — which is most of the time. */
async function notify(payload: any): Promise<unknown> {
  // Enforced here rather than in the backend: the setting lives in extension storage, and this
  // is the one place every notification passes through.
  if (!(await getSettings()).notifications) return { notified: null, suppressed: true };
  return new Promise((resolve) => {
    chrome.notifications.create({
      type: "basic", iconUrl: chrome.runtime.getURL("icons/icon128.png"),
      title: String(payload?.title ?? "Pilot"), message: String(payload?.message ?? "").slice(0, 300),
      priority: payload?.urgent ? 2 : 0,
    }, (id) => { void chrome.runtime.lastError; resolve({ notified: id ?? null }); });
  });
}

/** Tabs the user didn't share show only their id and position: no URL or title leaves the browser for them. */
function sharedOnly(x: any): any {
  const one = (t: any) => t && (isTabEnabled(t.id) ? { ...t, shared: true } : { id: t.id, active: t.active, windowId: t.windowId, index: t.index, shared: false });
  return x && Array.isArray(x.tabs) ? { tabs: x.tabs.map(one) } : one(x);
}

const LEAVES = new Set(["tabs.close", "tabs.activate", "tabs.navigate", "tabs.goBack", "tabs.goForward", "downloads.download", "debugger.detach", "network.disable",
  "network.clearRecent", "network.unroute", "console.clearRecent", "console.disableDeep", "page.stopRecorder", "page.stopElementPicker"]);

/** `own`: the person records in their own popup, which doesn't share the tab with Pilot. */
export async function dispatchCommand(command: Command, own = false): Promise<CommandResponse> {
  const { id, type, payload, timeoutMs = 30_000, closed } = command;
  const tabId = command.target?.tabId;
  const frameId = command.target?.frameId ?? 0;
  /** An answer with the page in it (picture, tree, log): only if the tab is still on an open page. */
  const seen = async (x: any) => { if (!LEAVES.has(type)) await refuseClosed(await resolveTabId(tabId), closed); return ok(id, x); };

  let free = () => {};
  /** Ready for real input: from here to the end of the command no closed page comes into the tab. */
  const attach = async (tab: number) => { if (!(await ensureAttached(tab))) return false; free = await hold(tab, closed); return true; };

  try {
    // 1. Tab management — always allowed.
    if (type === "ui.notify") return ok(id, await notify(payload));
    if (type === "tabs.open") { // a tab Pilot opens is Pilot's to drive (scheduled runs, the agent's own tabs)
      const t = await tabHandlers[type](payload, tabId) as { id?: number };
      if (t?.id != null) await setTabEnabled(t.id, true);
      return ok(id, t);
    }
    if (type === "tabs.list" || type === "tabs.getActive") return ok(id, sharedOnly(await tabHandlers[type](payload, tabId)));

    // 2. Everything else acts on one tab: only a tab the user shared (Control in the popup or side panel) or one Pilot opened.
    const resolvedTab = await resolveTabId(tabId ?? (type.startsWith("tabs.") ? (payload as any)?.tabId : undefined));
    if (!own && !ALWAYS_ALLOWED.includes(type) && !isTabEnabled(resolvedTab)) {
      return fail(id, "TAB_NOT_ENABLED", `Control is not enabled for tab ${resolvedTab}. Enable it from the popup or side panel.`);
    }
    // Leaving a closed page and cleaning up stay possible (the server's list, src/closed.ts); all else is judged by where the tab is now.
    if (!LEAVES.has(type)) await refuseClosed(resolvedTab, closed);
    if (type in tabHandlers) return ok(id, await tabHandlers[type](payload, resolvedTab));
    if (type === "tabs.captureFrame") return await seen(await captureFrame(payload, resolvedTab));
    if (type === "tabs.captureVisible") {
      if (!(payload as any)?.fullPage) return await seen(await captureVisible(payload, resolvedTab));
      if (!(await getSettings()).enableDebugger) return fail(id, "PERMISSION_DENIED", "Full-page screenshots need debugger features. Enable them in Pilot settings.");
      return await seen(await fullPageShot(resolvedTab));
    }

    // 3. Debugger/network — only if the user enabled it in settings.
    if (type in debuggerHandlers) {
      const settings = await getSettings();
      if (!settings.enableDebugger) return fail(id, "PERMISSION_DENIED", "Debugger features are disabled. Enable them in Pilot settings.");
      return await seen(await debuggerHandlers[type](payload, resolvedTab));
    }

    if (type === "page.listFrames") return ok(id, await listFrames(resolvedTab));
    // These drive CDP against the top document (frame-relative coords / a top-level querySelector),
    // so pointing them at a subframe would act on the wrong element. Refuse rather than misfire.
    if (frameId !== 0 && (type === "page.drag" || type === "page.upload" || type === "page.startRecorder" || type === "page.stopRecorder")) {
      return fail(id, "INVALID_COMMAND", `${type} only works on the top frame (frameId 0).`);
    }

    // Coordinate input (canvas, <video>, maps — targets with no DOM node to select). Coords are
    // SCREENSHOT-IMAGE pixels: the model reads them off the picture it was shown, and we divide by
    // the live devicePixelRatio to get the CSS px CDP wants. Skipping that scaling is the classic
    // "every click lands at double the offset on a HiDPI screen" bug. CDP only — a synthetic event
    // at a point is not what the caller asked for, so fail loudly instead of silently downgrading.
    const pt = (payload ?? {}) as any;
    if ((type === "page.click" || type === "page.hover") && pt.x != null && pt.y != null) {
      if (!Number.isFinite(Number(pt.x)) || !Number.isFinite(Number(pt.y))) return fail(id, "INVALID_COMMAND", "x and y must be numbers.");
      const dpr = (await viewportMetrics(resolvedTab))?.dpr ?? 1;
      const x = Math.round(Number(pt.x) / dpr), y = Math.round(Number(pt.y) / dpr);
      if (!(await attach(resolvedTab))) return fail(id, "PERMISSION_DENIED", "Coordinate clicking needs trusted input — enable it in Pilot settings.");
      const check = () => refuseClosed(resolvedTab, closed);
      await check();
      if (type === "page.hover") { await cdpHover(resolvedTab, x, y); return ok(id, { hovered: { x: pt.x, y: pt.y }, cssPoint: { x, y }, dpr }); }
      await cdpClick(resolvedTab, x, y, check);
      return ok(id, { clicked: { x: pt.x, y: pt.y }, cssPoint: { x, y }, dpr, trusted: true });
    }

    // Live view takeover: type into the focused element / press a real key (no selector; trusted input only).
    if ((type === "page.type" || type === "page.pressKey") && pt.focused === true && !pt.selector) {
      if (!(await attach(resolvedTab))) return fail(id, "PERMISSION_DENIED", "Typing from live view needs trusted input — enable it in Pilot settings.");
      await refuseClosed(resolvedTab, closed);
      if (type === "page.type") { const text = String(pt.text ?? "").slice(0, 2000); await cdpInsertText(resolvedTab, text); return ok(id, { typed: text.length, focused: true, trusted: true }); }
      await cdpPressKey(resolvedTab, String(pt.key ?? "Enter").slice(0, 20));
      return ok(id, { pressed: pt.key ?? "Enter", focused: true, trusted: true });
    }

    // Workflow recording: the SW owns the step buffer; the content script only reports events.
    if (type === "page.startRecorder") {
      recordings.set(resolvedTab, []);
      recordingClosed.set(resolvedTab, closed ?? []);
      await sendToContent(resolvedTab, type, payload ?? {}, timeoutMs - 500);
      const tab = await chrome.tabs.get(resolvedTab).catch(() => undefined);
      if (tab?.url) recordings.get(resolvedTab)!.push({ type: "tabs.navigate", payload: { url: tab.url }, label: `go to ${tab.url}`, at: Date.now() });
      return ok(id, { recording: true, tabId: resolvedTab });
    }
    if (type === "page.stopRecorder") {
      const steps = recordings.get(resolvedTab) ?? [];
      recordings.delete(resolvedTab); recordingClosed.delete(resolvedTab);
      await sendToContent(resolvedTab, type, payload ?? {}, timeoutMs - 500);
      return ok(id, { recording: false, steps });
    }

    // Download / drag / file-upload — need the debugger (drag/upload) or the downloads API.
    if (type === "downloads.download") return ok(id, await downloadFile(payload));
    if (type === "page.drag" || type === "page.upload") {
      const p = (payload ?? {}) as any;
      if (!(await attach(resolvedTab))) return fail(id, "PERMISSION_DENIED", "This action needs trusted input — enable it in Pilot settings.");
      if (type === "page.upload") {
        const files = Array.isArray(p.files) ? p.files : p.file ? [p.file] : [];
        if (!p.selector || !files.length) return fail(id, "INVALID_COMMAND", "upload needs a selector and file path(s).");
        await refuseClosed(resolvedTab, closed);
        await cdpSetFiles(resolvedTab, p.selector, files);
        return ok(id, { uploaded: files, selector: p.selector });
      }
      const from = await sendToContent(resolvedTab, "page.locate", { selector: p.from }, timeoutMs - 500, 0, closed);
      const to = await sendToContent(resolvedTab, "page.locate", { selector: p.to }, timeoutMs - 500, 0, closed);
      if (!from?.ok || !from.result?.found) return fail(id, "TAB_NOT_FOUND", `drag source not found: ${p.from}`);
      if (!to?.ok || !to.result?.found) return fail(id, "TAB_NOT_FOUND", `drag target not found: ${p.to}`);
      await refuseClosed(resolvedTab, closed);
      await cdpDrag(resolvedTab, from.result.x, from.result.y, to.result.x, to.result.y);
      return ok(id, { dragged: p.from, to: p.to });
    }

    // Prefer CDP trusted input for clicks/typing/keys (real isTrusted events); fall back to synthetic.
    if (TRUSTED_ACTIONS.has(type)) {
      const settings = await getSettings();
      if (settings.trustedInput) {
        const trusted = await tryTrustedInput(resolvedTab, type, payload ?? {}, timeoutMs - 500, frameId, closed, () => attach(resolvedTab));
        if (trusted) return ok(id, trusted);
      }
    }

    let res = await sendToContent(resolvedTab, type, payload ?? {}, timeoutMs - 500, frameId, closed);
    // Self-heal / frame injection: the manifest only loads the content script in the top frame, so
    // the first command aimed at an iframe (any depth) — or at a tab opened before the extension
    // loaded — finds nobody listening. Inject into exactly that frame and retry once.
    // (Fails on chrome:// pages or a frameId that no longer exists; original error stands.)
    if (again(type, res)) {
      try {
        const files = chrome.runtime.getManifest().content_scripts?.[0]?.js ?? [];
        await chrome.scripting.executeScript({ target: { tabId: resolvedTab, frameIds: [frameId] }, files });
        // The injected file is a loader that import()s the real script, so its listener shows up a
        // beat after executeScript resolves. Retry briefly instead of failing the first command.
        for (let i = 0; i < 20; i++) {
          res = await sendToContent(resolvedTab, type, payload ?? {}, timeoutMs - 500, frameId, closed);
          if (!again(type, res)) break;
          await new Promise((r) => setTimeout(r, 100));
        }
      } catch { /* keep the original error */ }
    }
    if (res?.ok) return ok(id, res.result);
    return { id, ok: false, error: res?.error ?? { code: "CONTENT_SCRIPT_FAILED", message: "no response from content script" } };
  } catch (e) {
    const err = e as any;
    return fail(id, err.code ?? "UNKNOWN_ERROR", err.message ?? String(e));
  } finally { free(); }
}
