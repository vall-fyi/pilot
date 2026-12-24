// The extension side of the Pilot protocol. Redaction is shared with the server.
export { redactSensitiveData } from "./redaction"; // symlink to src/redaction.ts (a plain copy in the public repo)

export type Command = { id: string; type: string; target?: { tabId?: number; frameId?: number; browserId?: string }; payload?: unknown; timeoutMs?: number;
  /** Hosts this command must not touch (Pilot sends accounts, where the person signs in and approves). */ closed?: string[] };
/** Is this address on one of those hosts (or below one)? */
export function onClosed(url: string | undefined, closed: string[] | undefined): boolean {
  if (!url || !closed?.length) return false;
  let h = "";
  try { h = new URL(url.replace(/^(?:(?:view-source|blob):)+/i, "")).hostname.replace(/\.+$/, ""); } catch { return false; }
  return closed.some((c) => h === c || h.endsWith(`.${c}`));
}
export const CLOSED_ERROR = { code: "SITE_CLOSED", message: "This page is only for people: sign-in, approvals, keys and team. Pilot doesn't read or act on it." };
export type CommandResponse = { id: string; ok: boolean; result?: unknown; error?: { code: string; message: string; details?: unknown } };

/** Commands allowed even when the target tab is NOT control-enabled (tab management + capture). */
/** Commands that don't act on one tab. Everything else needs the tab's Control toggle (or a tab Pilot opened).
 *  tabs.list / tabs.getActive answer for every tab, but only shared tabs show their URL and title. */
export const ALWAYS_ALLOWED = ["tabs.list", "tabs.open", "tabs.getActive", "ui.notify"];

export interface SelectedElement {
  tag: string; id: string; classes: string[]; selector: string; xpath: string; innerText: string; outerHTML: string;
  rect: { x: number; y: number; width: number; height: number }; attributes: Record<string, string>;
}
export interface ConsoleEvent {
  level: "error" | "warning" | "info"; message: string; source?: string; line?: number; column?: number; stack?: string;
  timestamp: string; tabId: number; url: string;
}
