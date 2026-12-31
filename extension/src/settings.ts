// Extension settings (chrome.storage.local). The API key is an accounts key with pilot:connect, created in Pilot → Settings → API keys (preset "Extension key").
// Connection profiles: several servers (or orgs), each with its own key, browser name and browser id; the popup and the
// options page switch between them. The flat fields of Settings are the active profile's.
export const DEFAULT_SERVER = "wss://pilot.vall.fyi/ws";
/** A stopped recording until it is saved or discarded in the popup: { steps, off (unticked), name }. */
export const REVIEW = "pilot:review";
export type Profile = { id: string; name: string; serverUrl: string; apiKey: string; browserId: string; browserName: string };
export type Settings = {
  serverUrl: string; apiKey: string; browserId: string; browserName: string;
  enableDebugger: boolean; trustedInput: boolean; notifications: boolean;
  profile: string; profiles: Profile[];
};
const KEY = "pilot:settings";
const newBrowserId = () => `br_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
const newProfile = (p: Partial<Profile> = {}): Profile => ({ id: p.id || `p_${crypto.randomUUID().slice(0, 8)}`, name: p.name || "Pilot",
  serverUrl: p.serverUrl || DEFAULT_SERVER, apiKey: p.apiKey ?? "", browserId: p.browserId || newBrowserId(), browserName: p.browserName || "My Chrome" });

type Stored = Partial<Settings> & { profiles?: Profile[] };
async function load(): Promise<Stored> { return ((await chrome.storage.local.get(KEY))[KEY] ?? {}) as Stored; }

export async function getSettings(): Promise<Settings> {
  const raw = await load();
  let profiles = Array.isArray(raw.profiles) && raw.profiles.length ? raw.profiles.map(newProfile) : null;
  const fresh = !profiles || profiles.some((p, i) => p.browserId !== raw.profiles?.[i]?.browserId);
  // First run (or settings from before profiles): one profile from the flat fields.
  if (!profiles) profiles = [newProfile({ name: "Pilot", serverUrl: raw.serverUrl, apiKey: raw.apiKey, browserId: raw.browserId, browserName: raw.browserName })];
  const active = profiles.find((p) => p.id === raw.profile) ?? profiles[0]!;
  const s: Settings = {
    serverUrl: active.serverUrl, apiKey: active.apiKey, browserId: active.browserId, browserName: active.browserName,
    enableDebugger: raw.enableDebugger ?? false, trustedInput: raw.trustedInput ?? true, notifications: raw.notifications ?? true,
    profile: active.id, profiles,
  };
  if (fresh || raw.profile !== active.id) await store(s);
  return s;
}
const store = (s: Settings) => chrome.storage.local.set({ [KEY]: { enableDebugger: s.enableDebugger, trustedInput: s.trustedInput, notifications: s.notifications, profile: s.profile, profiles: s.profiles } });

/** Flat fields (serverUrl, apiKey, browserName) change the active profile; `profileName` renames it. */
export async function saveSettings(patch: Partial<Settings> & { profileName?: string }) {
  const cur = await getSettings();
  const profiles = cur.profiles.map((p) => p.id !== cur.profile ? p : {
    ...p, serverUrl: patch.serverUrl ?? p.serverUrl, apiKey: patch.apiKey ?? p.apiKey, browserName: patch.browserName ?? p.browserName,
    name: patch.profileName?.trim() || p.name,
  });
  const next: Settings = { ...cur, ...pick(patch), profiles };
  await store(next);
  return getSettings();
}
const pick = (p: Partial<Settings>) => Object.fromEntries(Object.entries(p).filter(([k]) => ["enableDebugger", "trustedInput", "notifications"].includes(k)));

export async function addProfile(name: string, serverUrl?: string) {
  const cur = await getSettings();
  const p = newProfile({ name: name.trim().slice(0, 40) || `Profile ${cur.profiles.length + 1}`, serverUrl });
  await store({ ...cur, profiles: [...cur.profiles, p], profile: p.id });
  return getSettings();
}
export async function switchProfile(id: string) {
  const cur = await getSettings();
  if (!cur.profiles.some((p) => p.id === id)) throw new Error("No such profile.");
  await store({ ...cur, profile: id });
  return getSettings();
}
export async function deleteProfile(id: string) {
  const cur = await getSettings();
  if (cur.profiles.length < 2) throw new Error("Keep at least one profile.");
  const profiles = cur.profiles.filter((p) => p.id !== id);
  await store({ ...cur, profiles, profile: cur.profile === id ? profiles[0]!.id : cur.profile });
  return getSettings();
}
/** https URL of the server for REST calls (saving recordings, the side panel). */
export const httpBase = (ws: string) => ws.replace(/^ws/, "http").replace(/\/ws\/?$/, "");
