// Options: connection profiles (server + key + browser name each), flags. Saving reconnects.
import { sayIn } from "./panelText";
const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
const FIELDS = ["apiKey", "browserName", "serverUrl"] as const;
const FLAGS = ["trustedInput", "enableDebugger", "notifications"] as const;
const ask = (m: object): Promise<any> => chrome.runtime.sendMessage(m);
function fill(s: any) {
  for (const k of FIELDS) $(k).value = s[k] ?? "";
  for (const k of FLAGS) $(k).checked = !!s[k];
  const sel = document.getElementById("profile") as HTMLSelectElement;
  sel.replaceChildren(...s.profiles.map((p: any) => { const o = document.createElement("option"); o.value = p.id; o.textContent = p.name; o.selected = p.id === s.profile; return o; }));
  $("profileName").value = s.profiles.find((p: any) => p.id === s.profile)?.name ?? "";
  (document.getElementById("delProfile") as HTMLButtonElement).disabled = s.profiles.length < 2;
  warn();
}
const load = () => ask({ kind: "getSettings" }).then((r) => fill(r.data));
const warn = () => { ($("warn") as HTMLElement).hidden = /^wss:\/\//.test($("serverUrl").value) || /^ws:\/\/(localhost|127\.0\.0\.1)/.test($("serverUrl").value); };
$("serverUrl").addEventListener("input", warn);
document.getElementById("profile")!.addEventListener("change", (e) => ask({ kind: "switchProfile", id: (e.target as HTMLSelectElement).value }).then((r) => fill(r.data)));
document.getElementById("addProfile")!.addEventListener("click", () => ask({ kind: "addProfile", name: "" }).then((r) => { fill(r.data); $("profileName").focus(); }));
document.getElementById("delProfile")!.addEventListener("click", () => { const id = (document.getElementById("profile") as HTMLSelectElement).value; ask({ kind: "deleteProfile", id }).then((r) => r.ok && fill(r.data)); });
document.getElementById("f")!.addEventListener("submit", async (e) => {
  e.preventDefault();
  const settings: Record<string, unknown> = { profileName: $("profileName").value.trim() };
  for (const k of FIELDS) settings[k] = $(k).value.trim();
  for (const k of FLAGS) settings[k] = $(k).checked;
  fill((await ask({ kind: "saveSettings", settings })).data);
  document.getElementById("saved")!.textContent = "Saved. Connecting…";
  setTimeout(async () => {
    const s = (await ask({ kind: "getStatus" })).data;
    sayIn(document.getElementById("saved")!, s.state === "connected" ? "Connected." : s.lastError ?? s.state);
  }, 1500);
});
load();
