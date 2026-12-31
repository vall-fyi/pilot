// Popup: open the side panel, connection (profile) status, per-tab control, record → review → save to Pilot.
import { sayIn } from "./panelText";
import { httpBase, REVIEW } from "./settings";
export {};
const $ = (id: string) => document.getElementById(id) as any;
const ask = (m: object): Promise<any> => chrome.runtime.sendMessage(m);
let tabId: number | undefined, windowId: number | undefined, steps: any[] = [];

function show(s: any) {
  $("state").textContent = s.state; $("state").className = `badge ${s.state === "connected" ? "on" : ""}`;
  $("server").textContent = `${s.browserName} → ${s.serverUrl}`;
  $("open").href = httpBase(s.serverUrl || "wss://pilot.vall.fyi/ws");
  $("err").hidden = !s.lastError; sayIn($("err"), s.lastError ?? "");
  $("connect").hidden = s.state !== "disconnected"; $("disconnect").hidden = s.state === "disconnected";
}
async function refresh() {
  show((await ask({ kind: "getStatus" })).data);
  const st = (await ask({ kind: "getSettings" })).data;
  $("profileRow").hidden = st.profiles.length < 2;
  $("profile").replaceChildren(...st.profiles.map((p: any) => { const o = document.createElement("option"); o.value = p.id; o.textContent = p.name; o.selected = p.id === st.profile; return o; }));
  const t = (await ask({ kind: "getActiveTab" })).data;
  tabId = t?.id; windowId = (await chrome.windows.getCurrent()).id;
  $("tab").textContent = t ? t.title || t.url || "Untitled tab" : "No active tab";
  $("control").checked = !!t?.enabled;
  $("recIdle").hidden = !!t?.recording || steps.length > 0; $("recOn").hidden = !t?.recording;
}
// sidePanel.open must run in the click's own turn (user gesture): windowId is known from refresh().
$("panel").onclick = () => { if (windowId != null) chrome.sidePanel.open({ windowId }).then(() => window.close()).catch((e) => { $("err").hidden = false; $("err").textContent = String(e?.message ?? e); }); };
$("profile").onchange = () => ask({ kind: "switchProfile", id: $("profile").value }).then(refresh);
$("connect").onclick = () => ask({ kind: "connect" }).then(refresh);
$("disconnect").onclick = () => ask({ kind: "disconnect" }).then(refresh);
$("control").onchange = () => tabId !== undefined && ask({ kind: "setTabEnabled", tabId, enabled: $("control").checked });
$("rec").onclick = async () => {
  const r = await ask({ kind: "startRecording" });
  $("recMsg").textContent = r.ok ? "Recording… do the steps, then come back here." : r.error;
  refresh();
};
$("stop").onclick = async () => {
  const r = await ask({ kind: "stopRecording" });
  $("recMsg").textContent = r.ok ? "" : r.error;
  if (r.ok) review(r.data);
  refresh();
};
function review(x: { steps: any[]; off?: number[]; name?: string }) {
  steps = x.steps; $("name").value = x.name ?? "";
  $("steps").replaceChildren(...steps.map((s: any, i: number) => {
    const li = document.createElement("li"), cb = document.createElement("input"), lab = document.createElement("span");
    cb.type = "checkbox"; cb.checked = !x.off?.includes(i); cb.dataset.i = String(i); lab.textContent = s.label ?? s.type; li.append(cb, lab); return li;
  }));
  $("recReview").hidden = false;
}
const over = () => { steps = []; return chrome.storage.session.remove(REVIEW); };
$("recReview").addEventListener("input", () => chrome.storage.session.set({ [REVIEW]: { steps, name: $("name").value, off: [...document.querySelectorAll<HTMLInputElement>("#steps input:not(:checked)")].map((c) => Number(c.dataset.i)) } }));
$("discard").onclick = async () => { await over(); $("recReview").hidden = true; $("recMsg").textContent = "Discarded."; refresh(); };
let sent = { of: "", id: "" }; // pressed again after a lost answer: still one workflow
$("saveRec").onclick = async () => {
  const keep = [...document.querySelectorAll<HTMLInputElement>("#steps input:checked")].map((c) => steps[Number(c.dataset.i)]);
  const name = $("name").value.trim(), of = JSON.stringify([name, keep]);
  if (sent.of !== of) sent = { of, id: crypto.randomUUID() };
  $("saveRec").disabled = true; $("recMsg").textContent = "Saving…";
  const r = await ask({ kind: "saveRecording", name, steps: keep, once: sent.id }).finally(() => { $("saveRec").disabled = false; });
  if (!r.ok) { $("recMsg").textContent = r.error; return; }
  $("recMsg").textContent = `Saved "${r.data.name}" (${r.data.steps.length} steps) to Pilot.`;
  await over(); $("recReview").hidden = true; refresh();
};
chrome.runtime.onMessage.addListener((m: any) => { if (m?.kind === "status") show(m.status); });
chrome.storage.session.get(REVIEW).then((x) => { if (x[REVIEW]) review(x[REVIEW] as any); return refresh(); });
