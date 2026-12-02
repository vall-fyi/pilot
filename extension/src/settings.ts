// Extension settings (chrome.storage.local). The API key is an accounts key with pilot:connect, created in Pilot → API & CLI.
export const DEFAULT_SERVER = "wss://pilot.vall.fyi/ws";
export type Settings = {
  serverUrl: string; apiKey: string; browserId: string; browserName: string;
  enableDebugger: boolean; trustedInput: boolean; notifications: boolean;
};
const KEY = "pilot:settings";

export async function getSettings(): Promise<Settings> {
  const raw = ((await chrome.storage.local.get(KEY))[KEY] ?? {}) as Partial<Settings>;
  const s: Settings = {
    serverUrl: raw.serverUrl || DEFAULT_SERVER, apiKey: raw.apiKey ?? "",
    browserId: raw.browserId || `br_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`, browserName: raw.browserName || "My Chrome",
    enableDebugger: raw.enableDebugger ?? false, trustedInput: raw.trustedInput ?? true, notifications: raw.notifications ?? true,
  };
  if (!raw.browserId) await chrome.storage.local.set({ [KEY]: s });
  return s;
}
export async function saveSettings(patch: Partial<Settings>) {
  const next = { ...(await getSettings()), ...patch };
  await chrome.storage.local.set({ [KEY]: next });
  return next;
}
/** https URL of the server for REST calls (saving recordings). */
export const httpBase = (ws: string) => ws.replace(/^ws/, "http").replace(/\/ws\/?$/, "");
