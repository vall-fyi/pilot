/*! vAll form controls v1. https://ui.vall.fyi/ui/v1/controls.js  (vall.fyi design/components.md#select, #slider, #progress)
 * Loaded by shell.js on every app page; public pages without the shell include it themselves:
 *   <link rel="stylesheet" href="https://ui.vall.fyi/ui/v1/controls.css"> (or app.css, which imports it)
 *   <script src="https://ui.vall.fyi/ui/v1/controls.js" defer></script>
 * The native element stays in the DOM as the source of truth: what the form posts, name/required/disabled, input+change events,
 * data-v-submit, React onChange, Playwright selectOption. A single <select> stays the visible box (app.css styles it); a click,
 * Space, Enter or ↑/↓ opens a listbox popover instead of the browser's menu: type to search past 8 options, optgroups, disabled
 * options, <option data-desc="…"> second line, data-icon="<image url>"; a bottom sheet on phones. <select multiple> is hidden
 * behind a box of chips that opens the same listbox. input[type=range] is restyled (controls.css): filled track, step marks up to
 * 10 steps, a value bubble while dragging (data-unit="%" is appended; data-v-tip="off" hides it, data-v-marks="off" the marks).
 * <input list="…"> (datalist) becomes a searchable combobox of suggestions (free text stays allowed; data-v-strict makes the
 * suggestions mandatory via setCustomValidity). input[type=color] gets a hex field + copy next to it (the native swatch/spectrum
 * stays and holds the value); input[type=file] a clear button; a focused input[type=number] ignores the mouse wheel (the page
 * scrolls instead). Selects inside open shadow roots: call vall.controls.upgrade(root) — controls.css is linked into that root.
 * Opt out: data-v-native on the element or an ancestor. New elements (no-reload swaps, dialogs, SPAs) are picked up by a
 * MutationObserver; window.vall.controls.upgrade(root) for others. No dependencies, no inline handlers (nonce CSP safe). */
(() => {
  if (window.__vallControls) return;
  window.__vallControls = 1;
  const SELF = document.currentScript?.src || "https://ui.vall.fyi/ui/v1/controls.js";
  const UI = new URL("../../", SELF).href;
  const h = (tag, props = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "class") el.className = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    el.append(...kids.flat(Infinity).filter((c) => c != null && c !== false));
    return el;
  };
  /** The suite's cross (the same drawing as shell.js "x"; this file also runs where the shell isn't loaded). */
  const cross = (size) => { const t = document.createElement("template");
    t.innerHTML = `<svg class="v-ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`;
    return t.content.firstChild; };
  const fill = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((c) => c != null && c !== false && c !== ""));
  const safeUrl = (u) => {
    if (!u || typeof u !== "string") return null;
    try { const x = new URL(u, location.href); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; }
  };
  const vall = (window.vall = window.vall || {});
  if (!document.querySelector('link[href*="/ui/v1/app.css"],link[href*="/ui/v1/controls.css"]'))
    document.head.append(h("link", { rel: "stylesheet", href: `${UI}ui/v1/controls.css` }));
  const PHONE = matchMedia("(max-width: 599.98px)");
  const SKIP = "[data-v-native],[data-msel],.msel-native";
  const multis = new Set(), ranges = new Set();
  let seq = 0, cur = null, touch = null, tipEl = null, tipFor = null;
  const uid = (p) => `v-${p}${++seq}`;
  const norm = (t) => (t || "").replace(/\s+/g, " ").trim();
  const fire = (el) => { el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); };
  const nameOf = (s) => {
    const a = s.getAttribute("aria-label"); if (a) return a;
    const by = s.getAttribute("aria-labelledby");
    if (by) { const rt = s.getRootNode(); return norm(by.split(/\s+/).map((id) => (rt.getElementById?.(id) || document.getElementById(id))?.textContent).join(" ")); }
    return norm([...(s.labels || [])].map((l) => { const c = l.cloneNode(true); c.querySelectorAll("select,input,textarea,button,option").forEach((x) => x.remove()); return c.textContent; }).join(" "));
  };
  const itemsOf = (s) => [...s.options].filter((o) => !o.hidden).map((o) => {
    const g = o.parentElement?.tagName === "OPTGROUP" ? o.parentElement : null;
    return { o, label: o.label || norm(o.text), desc: o.dataset.desc || "", icon: safeUrl(o.dataset.icon || "") || "", group: g ? g.label : "", disabled: o.disabled || !!g?.disabled };
  });

  // ---- the listbox popover (one open at a time) ----
  function openList(s, anchor) {
    if (cur) close(false);
    if (s.disabled) return;
    const sheet = PHONE.matches, name = nameOf(s), items = itemsOf(s);
    const lb = h("div", { class: "v-lb", role: "listbox", id: uid("lb"), tabindex: "-1", "aria-label": name || "Options", "aria-multiselectable": s.multiple ? "true" : null });
    const search = items.length > 8 ? h("input", { class: "v-lb-q", type: "text", role: "combobox", "aria-autocomplete": "list", "aria-expanded": "true",
      "aria-controls": lb.id, "aria-label": name ? `Search ${name}` : "Search", placeholder: "Search", autocomplete: "off", spellcheck: "false", enterkeyhint: "done" }) : null;
    const pop = h("div", { class: "v-lb-pop" + (sheet ? " sheet" : ""), popover: "manual", "data-v-listbox": "" },
      sheet ? h("div", { class: "v-lb-head" }, h("span", {}, name || "Choose"), h("button", { type: "button", class: "v-lb-x", "aria-label": "Close", onclick: () => close(true) }, cross(18))) : null,
      search, lb,
      sheet && s.multiple ? h("div", { class: "v-lb-foot" }, h("button", { type: "button", class: "btn sm", onclick: () => close(true) }, "Done")) : null);
    (s.closest("dialog[open]") || hostOf(s)).append(pop);
    cur = { s, anchor, pop, lb, search, items, shown: [], active: -1, sheet, typed: "", typedAt: 0 };
    render();
    const sel = cur.shown.findIndex((x) => x.it.o.selected);
    cur.active = sel >= 0 ? sel : cur.shown.findIndex((x) => !x.it.disabled);
    try { pop.showPopover(); } catch {}
    anchor.setAttribute("aria-expanded", "true"); anchor.setAttribute("aria-controls", lb.id);
    position(); mark();
    if (search && !sheet) { search.addEventListener("keydown", (e) => keys(e)); search.addEventListener("input", () => { render(); cur.active = cur.shown.findIndex((x) => !x.it.disabled); position(); mark(); }); search.focus(); }
    else if (search) search.addEventListener("input", () => { render(); cur.active = -1; mark(); });
  }
  function render() {
    const c = cur, q = c.search ? c.search.value.trim().toLowerCase() : "";
    c.lb.replaceChildren(); c.shown = [];
    let holder = c.lb, last = null;
    for (const it of c.items) {
      if (q && !`${it.label} ${it.desc} ${it.group}`.toLowerCase().includes(q)) continue;
      if (it.group !== last) {
        last = it.group; holder = c.lb;
        if (it.group) { const gid = uid("g"); holder = h("div", { role: "group", "aria-labelledby": gid }, h("div", { class: "v-lb-gh", id: gid, role: "presentation" }, it.group)); c.lb.append(holder); }
      }
      const k = c.shown.length;
      const d = h("div", { class: "v-opt", role: "option", id: uid("o"), "aria-selected": String(it.o.selected), "aria-disabled": it.disabled ? "true" : null,
        onpointerdown: (e) => e.preventDefault(), onclick: () => { if (!it.disabled && cur === c) { c.active = k; mark(); pick(it); } } },
        it.icon ? h("img", { src: it.icon, alt: "" }) : null,
        h("span", { class: "v-opt-t" }, h("span", {}, it.label || " "), it.desc ? h("span", { class: "v-opt-d" }, it.desc) : null));
      holder.append(d); c.shown.push({ it, d });
    }
    if (!c.shown.length) c.lb.append(h("div", { class: "v-lb-empty" }, q ? "No matches" : "No options"));
  }
  function mark() {
    const c = cur; if (!c) return;
    c.shown.forEach((x, i) => x.d.classList.toggle("active", i === c.active));
    const owner = c.search && !c.sheet ? c.search : c.anchor, a = c.shown[c.active];
    if (a) { owner.setAttribute("aria-activedescendant", a.d.id); a.d.scrollIntoView({ block: "nearest" }); } else owner.removeAttribute("aria-activedescendant");
  }
  function position() {
    const c = cur; if (!c || c.sheet) return;
    const r = c.anchor.getBoundingClientRect(), p = c.pop;
    if (r.bottom < 0 || r.top > innerHeight || (!r.width && !r.height)) return close(false);
    p.style.minWidth = `${Math.min(Math.max(r.width, 180), innerWidth - 16)}px`; p.style.maxWidth = `${Math.min(480, innerWidth - 16)}px`;
    p.style.maxHeight = "360px"; p.style.top = "0px"; p.style.left = "0px";
    const b = p.getBoundingClientRect(), below = innerHeight - r.bottom - 12, above = r.top - 12;
    const up = below < Math.min(b.height, 200) && above > below, room = Math.max(120, up ? above : below);
    const hgt = Math.min(b.height, room, 360);
    p.style.maxHeight = `${Math.min(360, room)}px`;
    p.style.top = `${Math.round(up ? r.top - 4 - hgt : r.bottom + 4)}px`;
    p.style.left = `${Math.round(Math.max(8, Math.min(r.left, innerWidth - b.width - 8)))}px`;
  }
  function close(focus) {
    const c = cur; if (!c) return;
    cur = null;
    try { c.pop.hidePopover(); } catch {}
    c.pop.remove();
    c.anchor.setAttribute("aria-expanded", "false"); c.anchor.removeAttribute("aria-activedescendant"); c.anchor.removeAttribute("aria-controls");
    if (focus && c.anchor.isConnected) c.anchor.focus({ preventScroll: true });
  }
  function pick(it) {
    const c = cur, s = c.s;
    if (s.multiple) {
      it.o.selected = !it.o.selected; fire(s); drawBox(s);
      c.shown.forEach((x) => x.d.setAttribute("aria-selected", String(x.it.o.selected)));
      return;
    }
    const changed = !it.o.selected;
    close(true);
    if (changed) { it.o.selected = true; fire(s); }
  }
  function move(d, to) {
    const c = cur, n = c.shown.length; if (!n) return;
    let i = to != null ? to : c.active < 0 ? (d > 0 ? 0 : n - 1) : c.active + d;
    i = Math.max(0, Math.min(n - 1, i));
    const step = d < 0 || to === n - 1 ? -1 : 1;
    while (c.shown[i]?.it.disabled && i >= 0 && i < n) i += step;
    if (i >= 0 && i < n) c.active = i;
    mark();
  }
  // keys while the listbox is open (on the select / box, or the search field)
  function keys(e) {
    const c = cur; if (!c) return;
    const k = e.key, inSearch = e.target === c.search;
    if (k === "ArrowDown" || k === "ArrowUp") { e.preventDefault(); if (e.altKey) return close(true); return move(k === "ArrowDown" ? 1 : -1); }
    if (k === "PageDown" || k === "PageUp") { e.preventDefault(); return move(k === "PageDown" ? 8 : -8); }
    if ((k === "Home" || k === "End") && !(inSearch && c.search.value)) { e.preventDefault(); return move(0, k === "Home" ? 0 : c.shown.length - 1); }
    if (k === "Enter" || (k === " " && !inSearch)) {
      e.preventDefault(); const a = c.shown[c.active];
      if (a && !a.it.disabled) pick(a.it); else if (!c.s.multiple) close(true);
      return;
    }
    if (k === "Escape") { e.preventDefault(); e.stopPropagation(); return close(true); }
    if (k === "Tab") return close(true); // focus goes back to the select, then Tab moves on from there
    if (!inSearch && k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { // type-ahead
      e.preventDefault();
      const now = Date.now(); c.typed = (now - c.typedAt > 700 ? "" : c.typed) + k.toLowerCase(); c.typedAt = now;
      const n = c.shown.length, from = c.typed.length === 1 ? c.active + 1 : Math.max(0, c.active);
      for (let j = 0; j < n; j++) { const x = c.shown[(from + j) % n]; if (!x.it.disabled && x.it.label.toLowerCase().startsWith(c.typed)) { c.active = (from + j) % n; break; } }
      mark();
    }
  }
  // keys on a closed (or open, no search field) select / multi box
  function anchorKeys(e, s, anchor) {
    if (cur && cur.s === s) return keys(e);
    if (s.disabled || e.ctrlKey || e.metaKey) return;
    const k = e.key;
    if (k === " " || k === "Enter" || k === "F4" || k === "ArrowDown" || k === "ArrowUp") { e.preventDefault(); openList(s, anchor); }
    else if (anchor !== s && k.length === 1 && !e.altKey) { e.preventDefault(); openList(s, anchor); if (cur?.search) { cur.search.value = k; cur.search.dispatchEvent(new Event("input")); } else keys(e); }
  }
  const toggle = (s, anchor) => cur && cur.s === s ? close(true) : openList(s, anchor);
  // touch: a tap opens ours (preventing touchend stops the OS picker); a scroll is left alone
  const onTouchStart = (e) => { const t = e.touches[0]; touch = t ? { x: t.clientX, y: t.clientY, el: e.currentTarget } : null; };
  const onTouchEnd = (s, anchor) => (e) => {
    const t = e.changedTouches[0], st = touch; touch = null;
    if (!st || st.el !== e.currentTarget || !t || !e.cancelable || s.disabled || Math.hypot(t.clientX - st.x, t.clientY - st.y) > 10) return;
    if (e.target.closest?.(".v-chip button")) return;
    e.preventDefault(); anchor.focus({ preventScroll: true }); toggle(s, anchor);
  };

  const POPOVER = typeof HTMLElement.prototype.showPopover === "function"; // older browsers keep the native menu
  function upSelect(s) {
    if (!POPOVER || s.dataset.vUp || s.closest(SKIP) || (s.size > 1 && !s.multiple)) return;
    s.dataset.vUp = "1";
    if (s.multiple) return upMulti(s);
    chev(s);
    s.setAttribute("aria-haspopup", "listbox"); s.setAttribute("aria-expanded", "false");
    s.addEventListener("mousedown", (e) => { if (e.button !== 0 || s.disabled) return; e.preventDefault(); s.focus({ preventScroll: true }); toggle(s, s); });
    s.addEventListener("touchstart", onTouchStart, { passive: true });
    s.addEventListener("touchend", onTouchEnd(s, s));
    s.addEventListener("keydown", (e) => anchorKeys(e, s, s));
  }
  function upMulti(s) {
    const box = h("div", { class: "v-msel" + (s.classList.contains("sm") ? " sm" : ""), role: "combobox", tabindex: "0", "aria-haspopup": "listbox", "aria-expanded": "false", "data-v-msel": "" });
    s.classList.add("v-msel-native"); s.tabIndex = -1; s.setAttribute("aria-hidden", "true");
    s.after(box); s._vBox = box;
    s.addEventListener("focus", () => box.focus());
    s.addEventListener("change", () => drawBox(s));
    box.addEventListener("mousedown", (e) => { if (e.button !== 0 || s.disabled || e.target.closest(".v-chip button")) return; e.preventDefault(); box.focus(); toggle(s, box); });
    box.addEventListener("touchstart", onTouchStart, { passive: true });
    box.addEventListener("touchend", onTouchEnd(s, box));
    box.addEventListener("keydown", (e) => anchorKeys(e, s, box));
    new MutationObserver(() => drawBox(s)).observe(s, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["disabled", "label", "selected"] });
    multis.add(s); drawBox(s);
  }
  function drawBox(s) {
    const box = s._vBox; if (!box) return;
    const picked = [...s.selectedOptions], sig = `${s.disabled}|${nameOf(s)}|${picked.map((o) => `${o.value}\u0000${o.label}`).join("\u0001")}`;
    if (box._sig === sig) return;
    box._sig = sig;
    box.setAttribute("aria-label", nameOf(s) || "Options"); box.setAttribute("aria-disabled", String(s.disabled)); box.tabIndex = s.disabled ? -1 : 0;
    fill(box, picked.length ? picked.map((o) => h("span", { class: "v-chip" }, h("span", {}, o.label),
      s.disabled ? null : h("button", { type: "button", tabindex: "-1", "aria-label": `Remove ${o.label}`, onclick: (e) => { e.stopPropagation(); o.selected = false; fire(s); drawBox(s); } }, cross(14))))
      : h("span", { class: "ph" }, s.dataset.placeholder || "Choose…"));
  }

  // ---- slider ----
  const num = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
  const frac = (r) => { const min = num(r.min, 0), max = num(r.max, 100); return max > min ? Math.max(0, Math.min(1, (num(r.value, 0) - min) / (max - min))) : 0; };
  function paint(r) {
    r._vLast = r.value;
    r.style.setProperty("--v-fill", `calc(var(--v-th, 18px) / 2 + ${frac(r).toFixed(4)} * (100% - var(--v-th, 18px)))`);
  }
  function marks(r) {
    const min = num(r.min, 0), max = num(r.max, 100), step = num(r.getAttribute("step"), 0), n = step > 0 ? Math.round((max - min) / step) : 0;
    if (n >= 2 && n <= 10 && r.dataset.vMarks !== "off")
      r.style.setProperty("--v-marks", `radial-gradient(circle at 3px 50%, color-mix(in srgb, var(--text-muted, #71717a) 55%, transparent) 0 1.6px, transparent 2.2px) calc(var(--v-th, 18px) / 2 - 3px) 50% / calc((100% - var(--v-th, 18px)) / ${n}) 100% repeat-x`);
  }
  function tip(r, show) {
    if (!show || !r || r.dataset.vTip === "off") { if (tipEl) { try { tipEl.hidePopover(); } catch {} tipEl.remove(); } tipFor = null; return; }
    if (!tipEl) tipEl = h("div", { class: "v-range-tip", popover: "manual", "aria-hidden": "true" });
    const host = r.closest("dialog[open]") || hostOf(r);
    if (tipEl.parentNode !== host) host.append(tipEl);
    tipFor = r;
    tipEl.textContent = r.getAttribute("aria-valuetext") || `${r.value}${r.dataset.unit || ""}`;
    try { if (!tipEl.matches(":popover-open")) tipEl.showPopover(); } catch {}
    const b = r.getBoundingClientRect(), th = parseFloat(getComputedStyle(r).getPropertyValue("--v-th")) || 18;
    tipEl.style.left = `${Math.round(b.left + th / 2 + frac(r) * (b.width - th))}px`; tipEl.style.top = `${Math.round(b.top + b.height / 2 - th / 2 - 6)}px`;
  }
  function upRange(r) {
    if (r.dataset.vUp || r.closest("[data-v-native]")) return;
    r.dataset.vUp = "1"; ranges.add(r);
    paint(r); marks(r);
    r.addEventListener("input", () => { paint(r); if (tipFor === r) tip(r, true); });
    r.addEventListener("change", () => paint(r));
    r.addEventListener("pointerdown", () => tip(r, true));
    r.addEventListener("keydown", (e) => { if (/^(Arrow|Page|Home|End)/.test(e.key)) setTimeout(() => tip(r, true)); });
    r.addEventListener("blur", () => { if (tipFor === r) tip(null, false); });
  }
  addEventListener("pointerup", () => { if (tipFor) setTimeout(() => tip(null, false), 300); });
  addEventListener("pointercancel", () => tip(null, false));

  // ---- datalist: <input list> → a combobox of suggestions (the native popup is switched off by moving list= to data-v-list) ----
  let dl = null;
  const dlOf = (i) => { const id = i.dataset.vList, rt = i.getRootNode(); return id ? (rt.getElementById?.(id) || document.getElementById(id)) : null; };
  const dlItems = (i) => { const d = dlOf(i); return d ? [...d.querySelectorAll("option")].filter((o) => !o.disabled && o.value !== "").map((o) => ({ value: o.value, label: norm(o.label || o.textContent) })) : []; };
  function dlStrict(i) {
    if (!("vStrict" in i.dataset)) return;
    const v = i.value.trim(), ok = !v || dlItems(i).some((x) => x.value === v);
    i.setCustomValidity(ok ? "" : i.dataset.vStrict || "Choose one of the suggestions.");
  }
  function dlOpen(i) {
    const all = dlItems(i); if (!all.length || i.disabled || i.readOnly) return dlClose();
    const q = i.value.trim().toLowerCase();
    let shown = q ? all.filter((x) => `${x.value} ${x.label}`.toLowerCase().includes(q)) : all;
    if (shown.length === 1 && shown[0].value === i.value) shown = [];
    if (!shown.length) return dlClose();
    shown = shown.slice(0, 60);
    if (!dl || dl.input !== i) {
      dlClose();
      const lb = h("div", { class: "v-lb", role: "listbox", id: uid("lb"), "aria-label": nameOf(i) ? `Suggestions for ${nameOf(i)}` : "Suggestions" });
      const pop = h("div", { class: "v-lb-pop v-dl", popover: "manual", "data-v-listbox": "" }, lb);
      (i.closest("dialog[open]") || hostOf(i)).append(pop);
      try { pop.showPopover(); } catch {}
      dl = { input: i, pop, lb, shown: [], active: -1 };
      i.setAttribute("aria-controls", lb.id);
    }
    dl.shown = shown; dl.active = -1;
    fill(dl.lb, shown.map((x, k) => h("div", { class: "v-opt", role: "option", id: uid("o"), "aria-selected": "false",
      onpointerdown: (e) => e.preventDefault(), onclick: () => dlPick(k) },
      h("span", { class: "v-opt-t" }, h("span", {}, x.value), x.label && x.label !== x.value ? h("span", { class: "v-opt-d" }, x.label) : null))));
    i.setAttribute("aria-expanded", "true"); i.removeAttribute("aria-activedescendant");
    dlPos();
  }
  function dlPos() {
    if (!dl) return;
    const r = dl.input.getBoundingClientRect(), p = dl.pop;
    if (r.bottom < 0 || r.top > innerHeight || (!r.width && !r.height)) return dlClose();
    p.style.minWidth = `${Math.min(Math.max(r.width, 180), innerWidth - 16)}px`; p.style.maxWidth = `${Math.min(Math.max(r.width, 320), innerWidth - 16)}px`;
    const below = innerHeight - r.bottom - 12, above = r.top - 12, up = below < 160 && above > below;
    p.style.maxHeight = `${Math.max(120, Math.min(300, up ? above : below))}px`; p.style.top = "0px"; p.style.left = "0px";
    const b = p.getBoundingClientRect();
    p.style.top = `${Math.round(up ? r.top - 4 - b.height : r.bottom + 4)}px`;
    p.style.left = `${Math.round(Math.max(8, Math.min(r.left, innerWidth - b.width - 8)))}px`;
  }
  function dlMark() {
    dl.shown.forEach((_, k) => dl.lb.children[k]?.classList.toggle("active", k === dl.active));
    const a = dl.lb.children[dl.active];
    if (a) { dl.input.setAttribute("aria-activedescendant", a.id); a.scrollIntoView({ block: "nearest" }); } else dl.input.removeAttribute("aria-activedescendant");
  }
  function dlPick(k) {
    const c = dl, x = c?.shown[k]; if (!x) return;
    dlClose();
    c.input.value = x.value; dlStrict(c.input); fire(c.input);
    c.input.focus({ preventScroll: true });
  }
  function dlClose() {
    const c = dl; if (!c) return;
    dl = null;
    try { c.pop.hidePopover(); } catch {}
    c.pop.remove();
    c.input.setAttribute("aria-expanded", "false"); c.input.removeAttribute("aria-activedescendant"); c.input.removeAttribute("aria-controls");
  }
  function upList(i) {
    if (!POPOVER || i.dataset.vUp || i.closest("[data-v-native]")) return;
    const d = i.list; if (!d?.id) return;
    i.dataset.vUp = "1"; i.dataset.vList = d.id; i.removeAttribute("list");
    i.setAttribute("role", "combobox"); i.setAttribute("aria-autocomplete", "list"); i.setAttribute("aria-expanded", "false");
    if (!i.hasAttribute("autocomplete")) i.setAttribute("autocomplete", "off");
    i.addEventListener("input", (e) => { if (e.isTrusted) dlOpen(i); });
    i.addEventListener("change", () => dlStrict(i));
    i.addEventListener("blur", () => { dlStrict(i); setTimeout(() => { if (dl?.input === i && !i.matches(":focus")) dlClose(); }); });
    i.addEventListener("click", () => { if (dl?.input !== i) dlOpen(i); });
    i.addEventListener("keydown", (e) => {
      const k = e.key, open = dl?.input === i;
      if ((k === "ArrowDown" || k === "ArrowUp") && !open) { e.preventDefault(); dlOpen(i); if (dl) { dl.active = k === "ArrowDown" ? 0 : dl.shown.length - 1; dlMark(); } return; }
      if (!open) return;
      if (k === "ArrowDown" || k === "ArrowUp") { e.preventDefault(); const n = dl.shown.length; dl.active = (dl.active + (k === "ArrowDown" ? 1 : n - 1 + (dl.active < 0 ? 1 : 0))) % n; dlMark(); }
      else if (k === "Enter" && dl.active >= 0) { e.preventDefault(); dlPick(dl.active); }
      else if (k === "Escape") { e.preventDefault(); e.stopPropagation(); dlClose(); }
      else if (k === "Tab") dlClose();
    });
    dlStrict(i);
  }

  // ---- color: keep the native swatch (spectrum, eyedropper); add a hex field (no name: the swatch holds the value) + copy ----
  const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
  const hex6 = (v) => { const m = HEX.exec(v.trim()); if (!m) return null; const x = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1]; return `#${x.toLowerCase()}`; };
  function upColor(c) {
    if (c.dataset.vUp || c.closest("[data-v-native]")) return;
    c.dataset.vUp = "1";
    // only plain form fields: editors and rows that already pair the swatch with a text box keep their own layout
    const p = c.parentElement;
    if (!p || !c.closest("form,.field") || c.closest("[role=toolbar],[contenteditable]") || hiddenInput(c) || [...p.querySelectorAll("input:not([type=color]):not([type=hidden]):not([type=checkbox]):not([type=radio])")].length) return;
    c.classList.add("v-color");
    const label = nameOf(c) || "Color";
    const t = h("input", { type: "text", class: "v-hex", inputmode: "text", spellcheck: "false", autocomplete: "off", maxlength: "7", "aria-label": `${label} hex`, value: c.value });
    const cp = h("button", { type: "button", class: "v-hex-copy", "aria-label": `Copy ${label}`, title: "Copy" });
    const box = h("span", { class: "v-color-x", "data-v-color": "" }, t, cp);
    c.after(box);
    const sync = () => { if (document.activeElement !== t) t.value = c.value; t.disabled = c.disabled; cp.disabled = c.disabled; };
    c.addEventListener("input", sync); c.addEventListener("change", sync);
    t.addEventListener("input", () => { const v = hex6(t.value); t.toggleAttribute("aria-invalid", !v && t.value.trim() !== ""); if (v && v !== c.value) { c.value = v; fire(c); } });
    t.addEventListener("blur", () => { t.removeAttribute("aria-invalid"); t.value = c.value; });
    cp.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(c.value); cp.dataset.done = ""; setTimeout(() => delete cp.dataset.done, 1200); } catch { t.focus(); t.select(); }
    });
    colors.add(c);
  }
  const colors = new Set();

  // ---- file: native button restyled in controls.css (::file-selector-button); a clear button once something is chosen ----
  const hiddenInput = (i) => {
    if (i.hidden || i.closest("[hidden]")) return true;
    const cs = getComputedStyle(i);
    return cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < .1 || (cs.position === "absolute" && (parseFloat(cs.width) <= 2 || cs.clip !== "auto" || cs.clipPath !== "none"))
      || /\b(sr-only|visually-hidden|hidden)\b/.test(i.className);
  };
  function upFile(i) {
    if (i.dataset.vUp || i.closest("[data-v-native],label.btn,.btn") || hiddenInput(i)) return;
    i.dataset.vUp = "1";
    const x = h("button", { type: "button", class: "v-file-x", hidden: true, "aria-label": `Clear ${nameOf(i) || "file"}`, title: "Clear" }, cross(16));
    i.after(x);
    const show = () => { x.hidden = !i.files?.length || i.disabled; };
    i.addEventListener("change", show);
    i.form?.addEventListener("reset", () => setTimeout(show));
    x.addEventListener("click", () => { i.value = ""; show(); fire(i); i.focus(); });
    show();
  }

  // ---- number: a wheel over a focused field scrolls the page instead of changing the value ----
  const scroller = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowY; if (/(auto|scroll)/.test(o) && p.scrollHeight > p.clientHeight) return p; } return null; };
  function upNumber(n) {
    if (n.dataset.vUp || n.closest("[data-v-native]")) return;
    n.dataset.vUp = "1";
    n.addEventListener("wheel", (e) => {
      if (n.getRootNode().activeElement !== n || e.ctrlKey) return;
      e.preventDefault();
      const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1, s = scroller(n);
      (s || window).scrollBy(e.deltaX * k, e.deltaY * k);
    }, { passive: false });
  }

  // ---- closed selects a page reset back to the browser look (a framework's form reset): give them the kit chevron ----
  function chev(s) {
    const cs = getComputedStyle(s), a = cs.appearance || cs.webkitAppearance;
    if (a && a !== "none" && !s.classList.contains("v-msel-native")) s.classList.add("v-sel-chev");
  }
  // open shadow roots: link controls.css once (the popover, chevron and swatch styles live there)
  const hostOf = (el) => { const rt = el.getRootNode(); return rt instanceof ShadowRoot ? (styleRoot(rt), rt) : document.body; };
  function styleRoot(rt) {
    if (!(rt instanceof ShadowRoot) || rt.querySelector("link[data-v-controls]")) return;
    rt.prepend(h("link", { rel: "stylesheet", href: `${UI}ui/v1/controls.css`, "data-v-controls": "" }));
  }

  // ---- wiring ----
  const EL = { select: upSelect, "input[type=range]": upRange, "input[list]": upList, "input[type=color]": upColor, "input[type=file]": upFile, "input[type=number]": upNumber };
  const scan = (root) => {
    if (!root?.querySelectorAll) return;
    styleRoot(root.getRootNode?.() || root);
    for (const [sel, up] of Object.entries(EL)) { if (root.matches?.(sel)) up(root); root.querySelectorAll(sel).forEach(up); }
  };
  document.addEventListener("pointerdown", (e) => {
    if (dl && !dl.pop.contains(e.composedPath()[0]) && e.composedPath()[0] !== dl.input) dlClose();
    const c = cur; if (!c) return;
    const t = e.composedPath()[0] || e.target;
    if (t === c.pop) { const b = c.pop.getBoundingClientRect(); if (e.clientY < b.top || e.clientY > b.bottom || e.clientX < b.left || e.clientX > b.right) close(false); return; }
    if (!c.pop.contains(t) && !c.anchor.contains(t)) close(false);
  }, true);
  addEventListener("scroll", (e) => { if (cur && !cur.pop.contains(e.target)) position(); if (dl && !dl.pop.contains(e.target)) dlPos(); if (tipFor) tip(tipFor, true); }, { capture: true, passive: true });
  addEventListener("resize", () => { if (cur && cur.sheet !== PHONE.matches) close(false); else position(); dlPos(); });
  // what changes without an event: options set by script (multi box), a range's value set by script, removed elements
  setInterval(() => {
    if (cur && (!cur.s.isConnected || cur.s.disabled)) close(false);
    for (const s of multis) { if (!s.isConnected) { s._vBox?.remove(); multis.delete(s); } else drawBox(s); }
    for (const r of ranges) { if (!r.isConnected) ranges.delete(r); else if (r.value !== r._vLast) paint(r); }
    for (const c of colors) { const t = c.nextElementSibling?.querySelector?.(".v-hex"); if (!c.isConnected) colors.delete(c); else if (t && document.activeElement !== t && t.value !== c.value) t.value = c.value; }
    if (dl && !dl.input.isConnected) dlClose();
  }, 400);
  const start = () => {
    scan(document);
    new MutationObserver((ms) => {
      for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && !n.matches("[data-v-listbox],.v-range-tip,.v-msel,.v-color-x,.v-file-x")) scan(n);
    }).observe(document.documentElement, { childList: true, subtree: true });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  vall.controls = { upgrade: scan, close: () => { close(false); dlClose(); } };
})();
