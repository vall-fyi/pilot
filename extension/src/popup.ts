// Popup: connection status, per-tab control, record → save to Pilot.
export {};
const $ = (id: string) => document.getElementById(id) as any;
const ask = (m: object): Promise<any> => chrome.runtime.sendMessage(m);
let tabId: number | undefined;

function show(s: any) {
  $("state").textContent = s.state; $("state").className = `badge ${s.state === "connected" ? "on" : ""}`;
  $("server").textContent = `${s.browserName} → ${s.serverUrl}`;
  $("err").hidden = !s.lastError; $("err").textContent = s.lastError ?? "";
  $("connect").hidden = s.state !== "disconnected"; $("disconnect").hidden = s.state === "disconnected";
}
async function refresh() {
  show((await ask({ kind: "getStatus" })).data);
  const t = (await ask({ kind: "getActiveTab" })).data;
  tabId = t?.id;
  $("tab").textContent = t ? `Tab ${t.id}: ${t.title ?? t.url}` : "No active tab";
  $("control").checked = !!t?.enabled;
  $("recIdle").hidden = !!t?.recording; $("recOn").hidden = !t?.recording;
}
$("connect").onclick = () => ask({ kind: "connect" }).then(refresh);
$("disconnect").onclick = () => ask({ kind: "disconnect" }).then(refresh);
$("control").onchange = () => tabId !== undefined && ask({ kind: "setTabEnabled", tabId, enabled: $("control").checked });
$("rec").onclick = async () => {
  const r = await ask({ kind: "startRecording" });
  $("recMsg").textContent = r.ok ? "Recording… do the steps, then come back here." : r.error;
  refresh();
};
$("stop").onclick = async () => {
  const r = await ask({ kind: "stopRecording", name: $("name").value.trim() });
  $("recMsg").textContent = r.ok ? `Saved "${r.data.name}" (${r.data.steps.length} steps) to Pilot.` : r.error;
  refresh();
};
chrome.runtime.onMessage.addListener((m: any) => { if (m?.kind === "status") show(m.status); });
refresh();
