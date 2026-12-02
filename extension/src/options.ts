// Options: API key, browser name, server. Saving reconnects.
export {};
const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
const FIELDS = ["apiKey", "browserName", "serverUrl"] as const;
const FLAGS = ["trustedInput", "enableDebugger", "notifications"] as const;
chrome.runtime.sendMessage({ kind: "getSettings" }).then((r: any) => {
  for (const k of FIELDS) $(k).value = r.data[k] ?? "";
  for (const k of FLAGS) $(k).checked = !!r.data[k];
  warn();
});
const warn = () => { ($("warn") as HTMLElement).hidden = /^wss:\/\//.test($("serverUrl").value) || /^ws:\/\/(localhost|127\.0\.0\.1)/.test($("serverUrl").value); };
$("serverUrl").addEventListener("input", warn);
document.getElementById("f")!.addEventListener("submit", async (e) => {
  e.preventDefault();
  const settings: Record<string, unknown> = {};
  for (const k of FIELDS) settings[k] = $(k).value.trim();
  for (const k of FLAGS) settings[k] = $(k).checked;
  await chrome.runtime.sendMessage({ kind: "saveSettings", settings });
  document.getElementById("saved")!.textContent = "Saved. Connecting…";
  setTimeout(async () => {
    const s = (await chrome.runtime.sendMessage({ kind: "getStatus" })).data;
    document.getElementById("saved")!.textContent = s.state === "connected" ? "Connected." : s.lastError ?? s.state;
  }, 1500);
});
