// Per-tab control enablement, persisted across SW restarts via storage.session.
const KEY = "pilot:enabledTabs";
let enabled = new Set<number>();

export async function loadEnabledTabs() {
  try {
    const v = (await chrome.storage.session.get(KEY))[KEY] as number[] | undefined;
    if (v) enabled = new Set(v);
  } catch {}
  return enabled;
}

// storage.session is the source of truth. Keep the in-memory set synced on every change so
// that all copies of this module (bundler may duplicate it across SW chunks) agree, and so
// the set survives service-worker restarts. Without this the command gate can read a stale set.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "session" && changes[KEY]) enabled = new Set((changes[KEY].newValue as number[]) ?? []);
});

async function persist() {
  try { await chrome.storage.session.set({ [KEY]: [...enabled] }); } catch {}
}

// Hosted mode (Pilot's hosted browsers only: a fresh Chromium in a sandbox, no person's tabs in it): every tab is Pilot's.
// Set only through chrome.storage.local "pilot:hosted", which pages can't reach; a desk install never has it.
export const HOSTED_KEY = "pilot:hosted";
let hosted = false;
export async function loadHosted() { try { hosted = (await chrome.storage.local.get(HOSTED_KEY))[HOSTED_KEY] === true; } catch {} return hosted; }
chrome.storage.onChanged.addListener((changes, area) => { if (area === "local" && changes[HOSTED_KEY]) hosted = changes[HOSTED_KEY].newValue === true; });
export const isHosted = () => hosted;

export function isTabEnabled(tabId: number) { return hosted || enabled.has(tabId); }
export function enabledTabs() { return [...enabled]; }
export async function setTabEnabled(tabId: number, on: boolean) {
  if (on) enabled.add(tabId); else enabled.delete(tabId);
  await persist();
}
