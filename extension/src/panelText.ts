// Pure helpers shared by the service worker and the side panel (unit-tested in test/unit.test.ts).
/** Text the panel puts in its composer for a context-menu pick. */
export function prefillFor(info: { menuItemId: string | number; selectionText?: string; linkUrl?: string; srcUrl?: string; pageUrl?: string }) {
  switch (info.menuItemId) {
    case "pilot-ask-selection": return `About this text on the page:\n"${(info.selectionText ?? "").slice(0, 2000)}"\n\n`;
    case "pilot-ask-link": return `About this link: ${info.linkUrl ?? ""}\n\n`;
    case "pilot-ask-image": return `About the image ${info.srcUrl ?? ""} on this page (take a screenshot to see it):\n\n`;
    default: return "About this page: ";
  }
}

/** One line for an agent tool call, as the panel shows it ("Click #go", "Type "pilot" into #q"). */
export function stepLabel(tool: string, a: Record<string, any> = {}) {
  const q = (s: unknown, n = 60) => { const t = String(s ?? ""); return t.length > n ? `${t.slice(0, n)}…` : t; };
  const where = a.selector ? ` ${q(a.selector)}` : a.x != null ? ` at ${a.x},${a.y}` : "";
  switch (tool) {
    case "click": return `Click${where}`;
    case "click_at": return `Click${a.label ? ` "${q(a.label, 40)}"` : ""}${where}`;
    case "hover_at": return `Point${where}`;
    case "type": return `Type "${q(a.text, 40)}" into${where || " the field"}`;
    case "set_field": return `Set${where} to "${q(a.value, 40)}"`;
    case "press_key": return `Press ${q(a.key)}`;
    case "navigate": return `Go to ${q(a.url)}`;
    case "switch_tab": return `Switch to tab ${a.tabId ?? ""}`.trim();
    case "screenshot": return "Take a screenshot";
    case "extract_text": return "Read the page";
    case "list_interactive": return "List the page's controls";
    case "find": return `Find "${q(a.query, 40)}"`;
    case "scroll": return a.selector ? `Scroll to ${q(a.selector)}` : "Scroll to the bottom";
    case "wait_for": return `Wait for ${q(a.selector)}`;
    case "get_console": return "Read the console";
    case "get_network": return "Read network requests";
    case "get_selected_element": return "Look at the selected element";
    case "list_tabs": return "List tabs";
    case "list_frames": return "List frames";
    case "switch_frame": return "Switch frame";
    case "drag": return `Drag ${q(a.from)} to ${q(a.to)}`;
    case "upload_file": return `Upload a file to${where}`;
    case "download": return `Download ${q(a.url)}`;
    default: return `${tool}${Object.keys(a).length ? ` ${q(JSON.stringify(a), 80)}` : ""}`;
  }
}

/** A message with its web address to click (the plan's limit names one). */
export function sayIn(el: HTMLElement, text: string) {
  el.replaceChildren(...text.split(/(https:\/\/\S+)/).map((s, i) => (i % 2 ? Object.assign(document.createElement("a"), { href: s, target: "_blank", rel: "noopener", textContent: s }) : s)));
}

/** A saved prompt's name as Pilot keeps it (src/prompts.ts save): "/Summary" is summary. */
export const promptName = (s: string) => s.trim().replace(/^\//, "").toLowerCase();

/** Split a server-sent-events buffer into complete messages; `rest` is the incomplete tail. */
export function parseSSE(buf: string): { events: { event: string; data: string }[]; rest: string } {
  const parts = buf.replace(/\r\n/g, "\n").split("\n\n"), rest = parts.pop() ?? "", events = [];
  for (const p of parts) {
    let event = "message"; const data: string[] = [];
    for (const line of p.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    }
    if (data.length) events.push({ event, data: data.join("\n") });
  }
  return { events, rest };
}

/** A small Markdown subset for agent answers (paragraphs, lists, code blocks, `code`, **bold**, *italic*, [links](https://…)), as data
 *  the panel turns into DOM nodes (never innerHTML). */
export type Inline = { t: "text"; v: string } | { t: "code"; v: string } | { t: "b" | "i"; v: string } | { t: "a"; v: string; href: string };
export type Block = { t: "p"; c: Inline[] } | { t: "ul"; items: Inline[][] } | { t: "ol"; items: Inline[][] } | { t: "pre"; v: string } | { t: "h"; c: Inline[] };
export function inline(s: string): Inline[] {
  const out: Inline[] = [], re = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|(?<![\w*])\*(?![\s*])([^*]*[^\s*])\*(?![\w*])/g;
  let i = 0, m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > i) out.push({ t: "text", v: s.slice(i, m.index) });
    if (m[1] != null) out.push({ t: "code", v: m[1] }); else if (m[2] != null) out.push({ t: "b", v: m[2] }); else if (m[5] != null) out.push({ t: "i", v: m[5] }); else out.push({ t: "a", v: m[3]!, href: m[4]! });
    i = m.index + m[0].length;
  }
  if (i < s.length) out.push({ t: "text", v: s.slice(i) });
  return out;
}
export function markdown(text: string): Block[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n"), out: Block[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) out.push({ t: "p", c: inline(para.join(" ")) }); para = []; };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (/^```/.test(l)) {
      flush(); const code: string[] = [];
      for (i++; i < lines.length && !/^```/.test(lines[i]!); i++) code.push(lines[i]!);
      out.push({ t: "pre", v: code.join("\n") }); continue;
    }
    const li = /^\s*(?:([-*])|(\d+)[.)])\s+(.*)$/.exec(l);
    if (li) {
      flush(); const kind: "ul" | "ol" = li[1] ? "ul" : "ol", last = out[out.length - 1];
      if (last && (last.t === "ul" || last.t === "ol") && last.t === kind) last.items.push(inline(li[3]!)); else out.push({ t: kind, items: [inline(li[3]!)] } as Block);
      continue;
    }
    const h = /^#{1,6}\s+(.*)$/.exec(l);
    if (h) { flush(); out.push({ t: "h", c: inline(h[1]!) }); continue; }
    if (!l.trim()) { flush(); continue; }
    para.push(l.trim());
  }
  flush();
  return out;
}

/** Saved prompts matching what's typed after "/" (null when the composer isn't a slash command). */
export function slashMatches<T extends { name: string }>(typed: string, prompts: T[]): T[] | null {
  if (!typed.startsWith("/") || /\s/.test(typed)) return null;
  const q = typed.slice(1).toLowerCase();
  return prompts.filter((p) => p.name.includes(q));
}
