#!/usr/bin/env bun
// pilot: drive your browsers through Pilot's REST API (https://pilot.vall.fyi/api/v1). Needs a "CLI & API" key.
const BASE = (process.env.PILOT_URL ?? "https://pilot.vall.fyi").replace(/\/+$/, "");
const TOKEN = process.env.PILOT_TOKEN ?? "";

function parseArgs(argv: string[]) {
  const flags: Record<string, string | boolean> = {};
  const pos: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) { flags[a.slice(2)] = next; i++; } else flags[a.slice(2)] = true;
    } else pos.push(a);
  }
  return { flags, pos };
}
const die = (msg: string): never => { console.error(msg); process.exit(1); };

async function api(path: string, init: RequestInit = {}, okStatuses = [200, 201, 202]) {
  if (!TOKEN) die("Set PILOT_TOKEN to a Pilot API key (create one at " + BASE + "/tokens).");
  const res = await fetch(`${BASE}/api/v1${path}`, { ...init, headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json", accept: "application/json" } });
  const text = await res.text();
  let body: any; try { body = JSON.parse(text); } catch { body = text; }
  // Command failures (502) still carry {ok:false, error}: print them, exit non-zero.
  if (!okStatuses.includes(res.status)) die(`HTTP ${res.status}: ${typeof body === "string" ? body : JSON.stringify(body.error ?? body, null, 2)}`);
  return body;
}

async function browser(flags: Record<string, string | boolean>): Promise<string> {
  if (typeof flags.browser === "string") return flags.browser;
  const online = (await api("/browsers")).filter((b: any) => b.online && b.mine);
  if (online.length === 1) return online[0].id;
  if (!online.length) die("None of your browsers is connected. Open Chrome with the Pilot extension.");
  return die(`Several browsers are connected; pass --browser:\n${online.map((b: any) => `  ${b.id}  ${b.name}`).join("\n")}`);
}
const tab = (f: Record<string, string | boolean>) => (f.tab !== undefined ? Number(f.tab) : undefined);
let FRAME: number | undefined;
async function cmd(flags: Record<string, string | boolean>, type: string, payload?: unknown) {
  const r = await api(`/browsers/${await browser(flags)}/commands`, { method: "POST", body: JSON.stringify({ type, target: { tabId: tab(flags), frameId: FRAME }, payload }) }, [200, 502]);
  if (!r.ok) die(`${r.error?.code ?? "FAILED"}: ${r.error?.message ?? ""}`);
  return r.result;
}
const out = (x: unknown) => console.log(typeof x === "string" ? x : JSON.stringify(x, null, 2));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const HELP = `pilot: drive your own Chrome through Pilot (${BASE})

  browsers                         list browsers in your organization
  tabs | active-tab                tabs of your connected browser
  open <url>                       open a tab
  reload | close | activate        --tab <id>
  screenshot                       capture the visible tab (stored in vAll storage; prints its URL)
  text | html | links | forms | tables | frames
  click --selector <css>           page actions need control enabled for the tab in the extension
  type --selector <css> --text <s>
  send <command.type> [json]       any allow-listed command, e.g. send page.scroll '{"toBottom":true}'
  workflows                        saved workflows (recordings)
  run-workflow <wf_id>             replay on your browser (--tab to retarget)
  runs | run <wrn_id>              history
  ask "<task>"                     the AI agent, read-only (--mode approve|auto to let it act)

Options: --browser <brw_id> (needed when several of yours are online), --tab <id>, --frame <frameId>.
Env: PILOT_URL (default https://pilot.vall.fyi), PILOT_TOKEN (a "CLI & API" key from ${BASE}/tokens).`;

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { flags, pos } = parseArgs(rest);
  if (!command || command === "help" || flags.help) return out(HELP);
  if (flags.frame !== undefined) FRAME = Number(flags.frame);
  switch (command) {
    case "browsers": return out((await api("/browsers")).map((b: any) => ({ id: b.id, name: b.name, online: b.online, mine: b.mine, lastSeenAt: b.lastSeenAt })));
    case "tabs": return out(await cmd(flags, "tabs.list"));
    case "active-tab": return out(await cmd(flags, "tabs.getActive"));
    case "open": return out(await cmd(flags, "tabs.open", { url: pos[0] ?? die("open needs a <url>"), active: true }));
    case "reload": return out(await cmd(flags, "tabs.reload", {}));
    case "close": return out(await cmd(flags, "tabs.close", {}));
    case "activate": return out(await cmd(flags, "tabs.activate", {}));
    case "screenshot": { const r = await cmd(flags, "tabs.captureVisible", {}); return out({ url: r.url, title: r.title, screenshotId: r.screenshotId, screenshotUrl: r.screenshotUrl }); }
    case "frames": return out(await cmd(flags, "page.listFrames", {}));
    case "text": return out(await cmd(flags, "page.extractText", { maxChars: Number(flags.max ?? 20000) }));
    case "html": return out(await cmd(flags, "page.extractHTML", {}));
    case "links": return out(await cmd(flags, "page.extractLinks", {}));
    case "forms": return out(await cmd(flags, "page.extractForms", {}));
    case "tables": return out(await cmd(flags, "page.extractTables", {}));
    case "click": return out(await cmd(flags, "page.click", { selector: flags.selector }));
    case "type": return out(await cmd(flags, "page.type", { selector: flags.selector, text: flags.text }));
    case "send": return out(await cmd(flags, pos[0] ?? die("send needs a command type"), pos[1] ? JSON.parse(pos[1]) : undefined));
    case "workflows": return out((await api("/workflows")).map((w: any) => ({ id: w.id, name: w.name, steps: w.steps.length, lastStatus: w.lastStatus })));
    case "run-workflow": {
      const r = await api(`/workflows/${pos[0] ?? die("run-workflow needs a workflow id")}/run`, { method: "POST", body: JSON.stringify({ browserId: await browser(flags), tabId: tab(flags) }) }, [200, 502]);
      out({ runId: r.runId, ok: r.ok, result: r.answer });
      return process.exit(r.ok ? 0 : 1);
    }
    case "runs": return out((await api("/runs")).map((r: any) => ({ id: r.id, kind: r.kind, title: r.title, status: r.status, createdAt: r.createdAt })));
    case "run": return out(await api(`/runs/${pos[0] ?? die("run needs a run id")}`));
    case "ask": {
      const prompt = pos.join(" ") || die("ask needs a task");
      const { runId } = await api("/agent/run", { method: "POST", body: JSON.stringify({ browserId: await browser(flags), tabId: tab(flags), prompt, mode: flags.mode ?? "read" }) });
      for (let since = 0; ;) {
        const e = await api(`/agent/events?runId=${runId}&since=${since}`);
        since = e.cursor;
        for (const ev of e.events) {
          if (ev.type === "tool") console.error(`${ev.ok ? "✓" : "✗"} ${ev.tool} ${ev.resultSummary}`);
          if (ev.type === "awaiting_approval") console.error(`needs approval in the web UI: ${BASE}/agent?run=${runId}`);
          if (ev.type === "done") return out(ev.answer);
          if (ev.type === "error") die(`${ev.code}: ${ev.message}`);
        }
        await sleep(1000);
      }
    }
    default: console.error(`Unknown command: ${command}\n`); out(HELP); process.exit(1);
  }
}
main().catch((e) => die(String(e?.message ?? e)));
