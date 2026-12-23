// Popup: open the side panel, connection (profile) status, per-tab control, record → review → save to Pilot.
import { httpBase } from "./settings";
export {};
const $ = (id: string) => document.getElementById(id) as any;
const ask = (m: object): Promise<any> => chrome.runtime.sendMessage(m);
let tabId: number | undefined, windowId: number | undefined, steps: any[] = [];

function show(s: any) {
  $("state").textContent = s.state; $("state").className = `badge ${s.state === "connected" ? "on" : ""}`;
  $("server").textContent = `${s.browserName} → ${s.serverUrl}`;
  $("open").href = httpBase(s.serverUrl || "wss://pilot.vall.fyi/ws");
  $("err").hidden = !s.lastError; $("err").textContent = s.lastError ?? "";
  $("connect").hidden = s.state !== "disconnected"; $("disconnect").hidden = s.state === "disconnected";
}
async function refresh() {
  show((await ask({ kind: "getStatus" })).data);
  const st = (await ask({ kind: "getSettings" })).data;
  $("profileRow").hidden = st.profiles.length < 2;
  $("profile").replaceChildren(...st.profiles.map((p: any) => { const o = document.createElement("option"); o.value = p.id; o.textContent = p.name; o.selected = p.id === st.profile; return o; }));
  const t = (await ask({ kind: "getActiveTab" })).data;
  tabId = t?.id; windowId = (await chrome.windows.getCurrent()).id;
  $("tab").textContent = t ? `Tab ${t.id}: ${t.title ?? t.url}` : "No active tab";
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
  if (!r.ok) { $("recMsg").textContent = r.error; return refresh(); }
  steps = r.data.steps; $("recMsg").textContent = "";
  $("steps").replaceChildren(...steps.map((s: any, i: number) => {
    const li = document.createElement("li"), cb = document.createElement("input"), lab = document.createElement("span");
    cb.type = "checkbox"; cb.checked = true; cb.dataset.i = String(i); lab.textContent = s.label ?? s.type; li.append(cb, lab); return li;
  }));
  $("recReview").hidden = false; refresh();
};
$("discard").onclick = () => { steps = []; $("recReview").hidden = true; $("recMsg").textContent = "Discarded."; refresh(); };
$("saveRec").onclick = async () => {
  const keep = [...document.querySelectorAll<HTMLInputElement>("#steps input:checked")].map((c) => steps[Number(c.dataset.i)]);
  const r = await ask({ kind: "saveRecording", name: $("name").value.trim(), steps: keep });
  if (!r.ok) { $("recMsg").textContent = r.error; return; }
  $("recMsg").textContent = `Saved "${r.data.name}" (${r.data.steps.length} steps) to Pilot.`;
  steps = []; $("recReview").hidden = true; refresh();
};
chrome.runtime.onMessage.addListener((m: any) => { if (m?.kind === "status") show(m.status); });
refresh();
