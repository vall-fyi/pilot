// Side panel: chat with the agent about the tab you're on, next to it. Signs in with the extension's own key (pilot:connect),
// which the API lets drive only this browser. Each tab has its own conversation (chrome.storage.session, gone when the tab
// closes); a run streams its steps (GET /api/v1/agent/stream, falling back to polling) and pauses for Approve/Reject.
import { markdown, parseSSE, slashMatches, stepLabel, type Block, type Inline } from "./panelText";
export {};

type Item =
  | { k: "user"; text: string } | { k: "assistant"; text: string } | { k: "status"; text: string }
  | { k: "step"; tool: string; args: Record<string, unknown>; ok: boolean; summary: string }
  | { k: "approval"; runId: string; text: string; actions: { name: string; args: Record<string, unknown> }[]; resolved?: "approved" | "rejected" }
  | { k: "done"; text: string; runId: string } | { k: "error"; text: string; link?: string };
type Convo = { items: Item[]; history: { role: "user" | "assistant"; content: string }[]; runId?: string; since: number; lastRunId?: string; usage?: string };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ask = (m: object): Promise<any> => chrome.runtime.sendMessage(m);
const key = (tab: number) => `pilot:chat:${tab}`;
let auth: { base: string; apiKey: string; profile?: string } = { base: "", apiKey: "" };
let windowId: number | undefined, tabId: number | undefined;
let prompts: { name: string; text: string }[] = [];
let picked: { selector: string; tag: string; innerText: string } | null = null;
const following = new Map<string, AbortController>(); // runId → its stream

async function api(method: string, path: string, body?: unknown) {
  const r = await fetch(`${auth.base}/api/v1${path}`, { method, headers: { authorization: `Bearer ${auth.apiKey}`, "content-type": "application/json", accept: "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j?.error?.message ?? `Pilot answered ${r.status}`), { status: r.status, upgrade: j?.error?.details?.upgradeUrl });
  return j;
}
async function load(tab: number): Promise<Convo> { return ((await chrome.storage.session.get(key(tab)))[key(tab)] as Convo) ?? { items: [], history: [], since: 0 }; }
async function save(tab: number, c: Convo) { await chrome.storage.session.set({ [key(tab)]: c }); if (tab === tabId) render(c); }
/** Serialize updates per tab: the stream and the UI both change a conversation. */
const locks = new Map<number, Promise<unknown>>();
function update(tab: number, fn: (c: Convo) => void) {
  const p = (locks.get(tab) ?? Promise.resolve()).then(async () => { const c = await load(tab); fn(c); await save(tab, c); return c; });
  locks.set(tab, p.catch(() => {}));
  return p;
}

// ---------------- rendering ----------------
function inlineNodes(parts: Inline[], into: HTMLElement) {
  for (const p of parts) {
    if (p.t === "text") into.append(p.v);
    else if (p.t === "code") { const c = document.createElement("code"); c.textContent = p.v; into.append(c); }
    else if (p.t === "b") { const b = document.createElement("b"); b.textContent = p.v; into.append(b); }
    else { const a = document.createElement("a"); a.href = p.href; a.target = "_blank"; a.rel = "noopener"; a.textContent = p.v; into.append(a); }
  }
}
function mdNodes(text: string, into: HTMLElement) {
  for (const b of markdown(text) as Block[]) {
    if (b.t === "pre") { const pre = document.createElement("pre"); pre.textContent = b.v; into.append(pre); }
    else if (b.t === "ul" || b.t === "ol") { const l = document.createElement(b.t); for (const it of b.items) { const li = document.createElement("li"); inlineNodes(it, li); l.append(li); } into.append(l); }
    else { const p = document.createElement(b.t === "h" ? "h3" : "p"); inlineNodes(b.c, p); into.append(p); }
  }
}
function el(cls: string, text?: string) { const d = document.createElement("div"); d.className = cls; if (text != null) d.textContent = text; return d; }
function render(c: Convo) {
  const chat = $("chat");
  chat.querySelectorAll(".msg").forEach((n) => n.remove());
  $("empty").hidden = c.items.length > 0;
  for (const it of c.items) {
    let d: HTMLElement;
    if (it.k === "user") d = el("msg user", it.text);
    else if (it.k === "assistant" || it.k === "done") { d = el(`msg agent${it.k === "done" ? " final" : ""}`); mdNodes(it.text, d); }
    else if (it.k === "status") d = el("msg status small muted", it.text);
    else if (it.k === "step") { d = el(`msg step small${it.ok ? "" : " bad"}`); d.dataset.tool = it.tool; d.append(($(it.ok ? "ic-ok" : "ic-bad") as unknown as HTMLTemplateElement).content.cloneNode(true), ` ${stepLabel(it.tool, it.args)}`);
      if (!it.ok && it.summary) { const s = el("muted", it.summary.slice(0, 200)); d.append(s); } }
    else if (it.k === "error") { d = el("msg error small", it.text); if (it.link) { const a = document.createElement("a"); a.href = it.link; a.target = "_blank"; a.textContent = " See plans"; d.append(a); } }
    else { // approval
      d = el("msg approval");
      if (it.text) { const t = el(""); mdNodes(it.text, t); d.append(t); }
      d.append(el("small", "Pilot wants to:"));
      const ul = document.createElement("ul"); for (const a of it.actions) { const li = document.createElement("li"); li.textContent = stepLabel(a.name, a.args); ul.append(li); } d.append(ul);
      if (it.resolved) d.append(el(`small ${it.resolved === "approved" ? "ok" : "muted"}`, it.resolved === "approved" ? "Approved" : "Rejected"));
      else {
        const row = el("row"), ok = document.createElement("button"), no = document.createElement("button");
        ok.textContent = "Approve"; ok.className = "sm"; ok.dataset.approve = "1"; no.textContent = "Reject"; no.className = "ghost sm"; no.dataset.approve = "0";
        const act = (yes: boolean) => async () => {
          ok.disabled = no.disabled = true;
          const tab = tabId!;
          await update(tab, (cc) => { const x = cc.items.find((i) => i === it || (i.k === "approval" && i.runId === it.runId && !i.resolved)) as any; if (x) x.resolved = yes ? "approved" : "rejected"; });
          await api("POST", "/agent/approve", { runId: it.runId, approve: yes }).catch((e) => update(tab, (cc) => cc.items.push({ k: "error", text: e.message })));
        };
        ok.onclick = act(true); no.onclick = act(false); row.append(ok, no); d.append(row);
      }
    }
    chat.append(d);
  }
  chat.scrollTop = chat.scrollHeight;
  const live = !!c.runId;
  $("stop").hidden = !live; $<HTMLButtonElement>("send").disabled = live;
  $("usage").textContent = c.usage ?? "";
  const rl = $<HTMLAnchorElement>("runLink"); rl.hidden = !c.lastRunId; if (c.lastRunId) rl.href = `${auth.base}/runs/${c.lastRunId}`;
}

// ---------------- runs ----------------
function apply(tab: number, out: any) {
  return update(tab, (c) => {
    for (const e of out.events ?? []) {
      if (e.type === "assistant" && e.text) c.items.push({ k: "assistant", text: e.text });
      else if (e.type === "tool") c.items.push({ k: "step", tool: e.tool, args: e.args ?? {}, ok: !!e.ok, summary: e.resultSummary ?? "" });
      else if (e.type === "status") c.items.push({ k: "status", text: e.note });
      else if (e.type === "awaiting_approval") c.items.push({ k: "approval", runId: out.runId, text: e.assistantText ?? "", actions: e.pendingActions ?? [] });
      else if (e.type === "done") { c.items.push({ k: "done", text: e.answer || "Done.", runId: out.runId }); c.history.push({ role: "assistant", content: String(e.answer ?? "").slice(0, 8000) }); }
      else if (e.type === "error") c.items.push({ k: "error", text: `${e.message}` });
    }
    c.since = out.cursor ?? c.since;
    const u = out.usage ?? {};
    c.usage = [u.totalTokens ? `${u.totalTokens} tokens` : "", u.aiCredits != null ? `${u.aiCredits} credits` : "", out.model ?? ""].filter(Boolean).join(" · ");
    if (out.status === "done" || out.status === "error") { if (c.runId === out.runId) c.runId = undefined; }
  });
}
async function follow(tab: number, runId: string, since: number) {
  if (following.has(runId)) return;
  const ctl = new AbortController(); following.set(runId, ctl);
  let cursor = since, live = true;
  try {
    // Stream first; if it breaks (proxy, network), poll.
    try {
      const r = await fetch(`${auth.base}/api/v1/agent/stream?runId=${runId}&since=${cursor}`, { headers: { authorization: `Bearer ${auth.apiKey}`, accept: "text/event-stream" }, signal: ctl.signal });
      if (r.status === 404) { live = false; await update(tab, (c) => { if (c.runId === runId) c.runId = undefined; }); return; }
      if (!r.ok || !r.body) throw new Error(`stream ${r.status}`);
      const rd = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { value, done } = await rd.read();
        if (done) break;
        const p = parseSSE(buf + value); buf = p.rest;
        for (const m of p.events) {
          if (m.event === "gone") { live = false; break; }
          if (m.event !== "run") continue;
          const out = JSON.parse(m.data); cursor = out.cursor; await apply(tab, out);
          if (out.status === "done" || out.status === "error") live = false;
        }
        if (!live) break;
      }
    } catch (e) { if (ctl.signal.aborted) return; }
    while (live && !ctl.signal.aborted) {
      const out = await api("GET", `/agent/events?runId=${runId}&since=${cursor}`).catch((e) => (e.status === 404 ? null : undefined));
      if (out === null) { await update(tab, (c) => { if (c.runId === runId) c.runId = undefined; }); return; }
      if (out) { cursor = out.cursor; await apply(tab, out); if (out.status === "done" || out.status === "error") return; }
      await new Promise((r) => setTimeout(r, 900));
    }
  } finally { following.delete(runId); }
}

async function send(text: string) {
  const tab = tabId; if (tab === undefined || !text.trim()) return;
  if (!$<HTMLInputElement>("control").checked) { await ask({ kind: "setTabEnabled", tabId: tab, enabled: true }); $<HTMLInputElement>("control").checked = true; }
  const c = await load(tab);
  const ctx = picked ? `[Selected element: ${picked.selector} (<${picked.tag}> "${picked.innerText.slice(0, 80)}")]\n\n` : "";
  $<HTMLButtonElement>("send").disabled = true;
  try {
    const r = await api("POST", "/agent/run", { tabId: tab, prompt: ctx + text, mode: $<HTMLSelectElement>("mode").value, attachScreenshot: $<HTMLInputElement>("shot").checked, history: c.history.slice(-12) });
    $<HTMLTextAreaElement>("prompt").value = ""; picked = null; $("picked").hidden = true;
    await update(tab, (cc) => { cc.items.push({ k: "user", text }); cc.history.push({ role: "user", content: (ctx + text).slice(0, 8000) }); cc.runId = r.runId; cc.lastRunId = r.runId; cc.since = 0; });
    void follow(tab, r.runId, 0);
  } catch (e: any) {
    await update(tab, (cc) => { cc.items.push({ k: "user", text }, { k: "error", text: e.message, link: typeof e.upgrade === "string" && e.upgrade.startsWith("https://") ? e.upgrade : undefined }); });
  } finally { $<HTMLButtonElement>("send").disabled = false; }
}

// ---------------- tab, status, prompts ----------------
async function showTab(id: number | undefined) {
  tabId = id;
  const t = id === undefined ? null : (await ask({ kind: "getTab", tabId: id })).data;
  $("tabTitle").textContent = t?.title || (t ? "Untitled tab" : "No tab");
  $("tabUrl").textContent = t?.url ?? "";
  $<HTMLInputElement>("control").checked = !!t?.enabled;
  $<HTMLInputElement>("control").disabled = !t;
  if (id === undefined) return;
  $("toolEl").hidden = true; $("toolOut").hidden = true; $<HTMLImageElement>("toolShot").hidden = true; $("toolInfo").textContent = ""; $("toolCopy").hidden = true;
  con = []; renderConsole(); if (view === "console" || t?.enabled) void loadConsole();
  const c = await load(id);
  render(c);
  if (c.runId) void follow(id, c.runId, c.since);
}
function showStatus(s: any) {
  $("state").textContent = s.state; $("state").className = `badge ${s.state === "connected" ? "on" : ""}`;
  $("err").hidden = !s.lastError; $("err").textContent = s.lastError ?? "";
}
async function whoami() {
  auth = (await ask({ kind: "panelAuth" })).data;
  $("setup").hidden = !!auth.apiKey;
  if (!auth.apiKey) { $("who").textContent = ""; return; }
  try {
    const w = await api("GET", "/whoami");
    $("who").textContent = [w.email ?? w.user, w.orgHandle ? `@${w.orgHandle}` : "", auth.profile && auth.profile !== "Pilot" ? `(${auth.profile})` : ""].filter(Boolean).join(" ");
    prompts = (await api("GET", "/prompts")).data ?? [];
  } catch (e: any) { $("who").textContent = e.status === 401 ? "The extension's key doesn't work. Check the options." : `Couldn't reach Pilot: ${e.message}`; }
}
function slash() {
  const sl = $("slash"), v = $<HTMLTextAreaElement>("prompt").value, m = slashMatches(v, prompts);
  if (!m) { sl.hidden = true; return; }
  sl.replaceChildren();
  for (const p of m) {
    const b = document.createElement("button"); b.type = "button"; b.className = "opt"; b.dataset.name = p.name; b.setAttribute("role", "option");
    const n = document.createElement("b"); n.textContent = `/${p.name}`; b.append(n, ` ${p.text.slice(0, 80)}`);
    b.onclick = () => { $<HTMLTextAreaElement>("prompt").value = `/${p.name} `; sl.hidden = true; $("prompt").focus(); };
    sl.append(b);
  }
  if (!m.length) sl.append(el("small muted", prompts.length ? `No saved prompt matches ${v}` : "No saved prompts yet: write one and press Save /"));
  sl.hidden = false;
}
async function prefill(p: { text: string; tabId: number | null } | undefined) {
  if (!p) return;
  await chrome.storage.session.remove("pilot:prefill");
  if (p.tabId != null && p.tabId !== tabId) await showTab(p.tabId);
  const ta = $<HTMLTextAreaElement>("prompt"); ta.value = p.text; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
}

// ---------------- views: Chat, Tools, Console ----------------
let view = "chat";
function showView(v: string) {
  view = v;
  for (const b of document.querySelectorAll<HTMLButtonElement>("nav.views button")) b.setAttribute("aria-selected", String(b.dataset.view === v));
  for (const id of ["chat", "tools", "console"]) $(`v-${id}`).hidden = id !== v;
  if (v === "console") void loadConsole();
}
async function ensureControl() {
  if (tabId === undefined) return false;
  if (!$<HTMLInputElement>("control").checked) { await ask({ kind: "setTabEnabled", tabId, enabled: true }); $<HTMLInputElement>("control").checked = true; }
  return true;
}
async function tool(type: string, payload?: object) {
  if (!(await ensureControl())) return null;
  const r = await ask({ kind: "panelTool", tabId, type, payload });
  if (!r.ok) { $("toolInfo").textContent = r.error ?? "That didn't work on this page."; return null; }
  return r.data;
}
function toolResult(type: string, data: any) {
  const out = $("toolOut"), img = $<HTMLImageElement>("toolShot");
  img.hidden = true; out.hidden = true; $("toolCopy").hidden = true;
  if (type === "tabs.captureVisible") { img.src = data.dataUrl; img.hidden = false; $("toolInfo").textContent = `${data.imageWidth ?? ""}×${data.imageHeight ?? ""} px`; return; }
  const text = type === "page.extractText" ? String(data?.text ?? "") : JSON.stringify(data, null, 2);
  out.textContent = text.slice(0, 200_000); out.hidden = false; $("toolCopy").hidden = false;
  const n = type === "page.extractLinks" ? data?.links?.length : type === "page.extractForms" ? data?.forms?.length : type === "page.extractTables" ? data?.tables?.length : null;
  $("toolInfo").textContent = n != null ? `${n} found` : `${text.length.toLocaleString()} characters`;
}
function showPicked(e: any) {
  const dl = $("toolElList"); dl.replaceChildren();
  const rows: [string, string][] = [["selector", e.selector], ["tag", e.tag], ["text", String(e.innerText ?? "").slice(0, 200)], ...Object.entries(e.attributes ?? {}).slice(0, 12).map(([k, v]) => [k, String(v).slice(0, 200)] as [string, string])];
  for (const [k, v] of rows) { if (!v) continue; const dt = document.createElement("dt"), dd = document.createElement("dd"); dt.textContent = k; dd.textContent = v; dl.append(dt, dd); }
  $("toolEl").hidden = false;
}
type Con = { level: string; message: string; url?: string; source?: string; line?: number; timestamp?: string };
let con: Con[] = [];
function renderConsole() {
  const only = $<HTMLInputElement>("conErrors").checked, list = $("conList");
  const rows = con.filter((e) => !only || e.level === "error").slice(-300);
  list.replaceChildren(...rows.map((e) => { const li = document.createElement("li"); li.className = e.level; li.textContent = e.message;
    const s = document.createElement("small"); s.textContent = [e.level, e.source ? `${e.source}${e.line ? `:${e.line}` : ""}` : "", e.timestamp ? new Date(e.timestamp).toLocaleTimeString() : ""].filter(Boolean).join(" · "); li.append(s); return li; }));
  $("conEmpty").hidden = rows.length > 0;
  const errs = con.filter((e) => e.level === "error").length;
  $("errCount").hidden = !errs; $("errCount").textContent = String(errs);
  list.lastElementChild?.scrollIntoView({ block: "end" });
}
async function loadConsole() {
  if (tabId === undefined) return;
  const r = await ask({ kind: "panelTool", tabId, type: "console.getRecent" }).catch(() => null);
  con = r?.ok ? (r.data?.events ?? []) : []; renderConsole();
  $("conEmpty").textContent = r?.ok ? "No console messages for this tab yet." : "Turn on “Pilot may read and act on this tab” to see its console.";
}

// ---------------- wiring ----------------
for (const b of document.querySelectorAll<HTMLButtonElement>("nav.views button")) b.onclick = () => showView(b.dataset.view!);
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-tool]")) b.onclick = async () => {
  $("toolInfo").textContent = "…"; b.disabled = true;
  try { const d = await tool(b.dataset.tool!); if (d) toolResult(b.dataset.tool!, d); } finally { b.disabled = false; }
};
$("toolCopy").onclick = () => { void navigator.clipboard.writeText($("toolOut").textContent ?? ""); $("toolCopy").textContent = "Copied"; setTimeout(() => ($("toolCopy").textContent = "Copy"), 1200); };
$("toolPick").onclick = () => $("pick").click();
$("toolAsk").onclick = () => { showView("chat"); $("prompt").focus(); };
$("conErrors").addEventListener("change", renderConsole);
$("conRefresh").onclick = () => void loadConsole();
$("conClear").onclick = async () => { if (tabId !== undefined) await ask({ kind: "panelTool", tabId, type: "console.clearRecent" }); con = []; renderConsole(); };
$("composer").addEventListener("submit", (e) => { e.preventDefault(); void send($<HTMLTextAreaElement>("prompt").value.trim()); });
$("prompt").addEventListener("input", slash);
$("prompt").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $<HTMLFormElement>("composer").requestSubmit(); } if (e.key === "Escape") $("slash").hidden = true; });
$("stop").onclick = async () => { const c = tabId !== undefined ? await load(tabId) : null; if (c?.runId) await api("POST", "/agent/stop", { runId: c.runId }).catch(() => {}); };
$("newChat").onclick = async () => { if (tabId === undefined) return; const c = await load(tabId); if (c.runId) return; await save(tabId, { items: [], history: [], since: 0 }); };
$("control").addEventListener("change", () => { if (tabId !== undefined) void ask({ kind: "setTabEnabled", tabId, enabled: $<HTMLInputElement>("control").checked }); });
$("pick").onclick = async () => {
  if (tabId === undefined) return;
  if (!$<HTMLInputElement>("control").checked) { await ask({ kind: "setTabEnabled", tabId, enabled: true }); $<HTMLInputElement>("control").checked = true; }
  const r = await ask({ kind: "pickElement", tabId });
  if (!r.ok) { $("err").hidden = false; $("err").textContent = r.error ?? "Couldn't start the picker on this page."; return; }
  $("pick").textContent = "Picking…";
};
$("unpick").onclick = () => { picked = null; $("picked").hidden = true; };
$("savePrompt").onclick = () => { if (!$<HTMLTextAreaElement>("prompt").value.trim() || $<HTMLTextAreaElement>("prompt").value.startsWith("/")) return; $("saveRow").hidden = false; $("promptName").focus(); };
$("savePromptCancel").onclick = () => { $("saveRow").hidden = true; };
$("savePromptOk").onclick = async () => {
  try {
    const p = await api("POST", "/prompts", { name: $<HTMLInputElement>("promptName").value, text: $<HTMLTextAreaElement>("prompt").value });
    prompts = [...prompts.filter((x) => x.name !== p.name), p].sort((a, b) => a.name.localeCompare(b.name));
    $("saveRow").hidden = true; $<HTMLInputElement>("promptName").value = "";
    $("usage").textContent = `Saved as /${p.name}`;
  } catch (e: any) { $("usage").textContent = e.message; }
};
chrome.runtime.onMessage.addListener((m: any, sender) => {
  if (m?.kind === "status") showStatus(m.status);
  if (m?.kind === "prefill") void prefill(m.prefill);
  if (m?.kind === "elementPicked" && sender.tab?.id === tabId) {
    picked = m.element; $("pickedSel").textContent = m.element?.selector ?? ""; $("picked").hidden = false; $("pick").textContent = "Pick";
    showPicked(m.element);
  }
  if (m?.kind === "consoleEvent" && sender.tab?.id === tabId && m.event) { con.push(m.event); if (con.length > 500) con.shift(); renderConsole(); }
  if (m?.kind === "pickerCancelled" && sender.tab?.id === tabId) $("pick").textContent = "Pick";
});
chrome.tabs.onActivated.addListener((i) => { if (i.windowId === windowId) void showTab(i.tabId); });
chrome.tabs.onUpdated.addListener((id, ch) => { if (id === tabId && (ch.title || ch.url)) void showTab(id); });
chrome.storage.onChanged.addListener((ch, area) => { if (area === "local" && ch["pilot:settings"]) void whoami(); });

(async () => {
  windowId = (await chrome.windows.getCurrent()).id;
  showStatus((await ask({ kind: "getStatus" })).data);
  await whoami();
  const t = (await ask({ kind: "getActiveTab", windowId })).data;
  await showTab(t?.id);
  await prefill((await chrome.storage.session.get("pilot:prefill"))["pilot:prefill"] as any);
})();
