/*! vAll form controls v1. https://ui.vall.fyi/ui/v1/controls.js  (vall.fyi design/components.md#select, #slider, #progress)
 * Loaded by shell.js on every app page; public pages without the shell include it themselves:
 *   <link rel="stylesheet" href="https://ui.vall.fyi/ui/v1/controls.css"> (or app.css, which imports it)
 *   <script src="https://ui.vall.fyi/ui/v1/controls.js" defer></script>
 * The native element stays in the DOM as the source of truth: what the form posts, name/required/disabled, input+change events,
 * data-v-submit, React onChange, Playwright selectOption. A single <select> stays the visible box (app.css styles it); a click,
 * Space, Enter or ↑/↓ opens a listbox popover instead of the browser's menu: type to search past 8 options, optgroups, disabled
 * options, <option data-desc="…"> second line, data-icon="<image url>"; a bottom sheet on phones. <select multiple> is hidden
 * behind a box of chips that opens the same listbox. A menu that holds only a part says so: <select data-v-more="200 of 6,000. Type to
 * find more."> shows that line, and what is typed goes to the page as a "v-search" event {q, wait(promise)}: the page puts the hits in as
 * options (the chosen one stays among them) before its promise ends; q "" = the first part again. input[type=range] is restyled (controls.css): filled track, step marks up to
 * 10 steps, a value bubble while dragging (data-unit="%" is appended; data-v-tip="off" hides it, data-v-marks="off" the marks).
 * <input list="…"> (datalist) becomes a searchable combobox of suggestions (free text stays allowed; data-v-strict makes the
 * suggestions mandatory via setCustomValidity). input[type=color] gets a hex field + copy next to it (the native swatch/spectrum
 * stays and holds the value); input[type=file] a clear button, and it takes a file dropped anywhere on its form; a focused input[type=number] ignores the mouse wheel (the page
 * scrolls instead), and one that takes decimals (step="any" or a fraction) reads 12,5 as 12.5 before the page's own events run. A text box
 * with a maxlength says how much of a pasted text it left out. Selects inside open shadow roots: call vall.controls.upgrade(root) — controls.css is linked into that root.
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
  /** A public page in another language says these in it: window.vallWords = { "<the English text, {parts} and all>": "<its own>" }; what isn't there stays English. */
  const word = (en, x = {}) => Object.entries(x).reduce((t, [k, v]) => t.replaceAll(`{${k}}`, v), window.vallWords?.[en] || en);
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
  /** `by`: "key" or "touch", else a mouse. A phone's own keyboard never opens by itself: there the search field waits for a tap. */
  function openList(s, anchor, by) {
    if (cur) close(false);
    if (s.disabled) return;
    const sheet = PHONE.matches, name = nameOf(s), items = itemsOf(s);
    const lb = h("div", { class: "v-lb", role: "listbox", id: uid("lb"), tabindex: "-1", "aria-label": name || "Options", "aria-multiselectable": s.multiple ? "true" : null });
    const search = items.length > 8 || s.dataset.vMore ? h("input", { class: "v-lb-q", type: "text", role: "combobox", "aria-autocomplete": "list", "aria-expanded": "true",
      "aria-controls": lb.id, "aria-label": window.vallWords?.Search || !name ? word("Search") : `Search ${name}`, placeholder: word("Search"), autocomplete: "off", spellcheck: "false", enterkeyhint: "done" }) : null;
    const pop = h("div", { class: "v-lb-pop" + (sheet ? " sheet" : ""), popover: "manual", "data-v-listbox": "" },
      sheet ? h("div", { class: "v-lb-head" }, h("span", {}, name || "Choose"), h("button", { type: "button", class: "v-lb-x", "aria-label": word("Close"), onclick: () => close(true) }, cross(18))) : null,
      search, lb, h("div", { class: "v-lb-more", role: "status" }),
      sheet && s.multiple ? h("div", { class: "v-lb-foot" }, h("button", { type: "button", class: "btn sm", onclick: () => close(true) }, window.vallWords?.Close || "Done")) : null);
    (s.closest("dialog[open]") || hostOf(s)).append(pop);
    cur = { s, anchor, pop, lb, search, items, shown: [], active: -1, sheet, touch: by === "touch", typed: "", typedAt: 0, asked: "", hits: false, state: "" };
    render();
    const sel = cur.shown.findIndex((x) => x.it.o.selected);
    cur.active = sel >= 0 ? sel : cur.shown.findIndex((x) => !x.it.disabled);
    try { pop.showPopover(); } catch {}
    anchor.setAttribute("aria-expanded", "true"); anchor.setAttribute("aria-controls", lb.id);
    position(); mark();
    if (!search) return;
    const c = cur, on = (type, fn) => search.addEventListener(type, (e) => { if (cur === c) fn(e); });
    on("keydown", keys); on("focus", mark); on("blur", mark);
    on("pointerdown", (e) => { c.touch = e.pointerType === "touch"; });
    const show = () => { render(); c.active = c.touch && sheet ? -1 : c.shown.findIndex((x) => !x.it.disabled); position(); mark(); };
    on("input", () => {
      const q = search.value.trim();
      if ((s.dataset.vMore || c.asked) && q !== c.asked) {
        c.asked = q; c.hits = false; c.state = "Searching…"; clearTimeout(c.timer);
        c.timer = setTimeout(async () => {
          let error = "";
          try { await askPage(s, q); } catch { error = "No answer. Try again."; }
          if (cur !== c || c.asked !== q) return;
          const at = c.shown[c.active]?.it.o.value;
          c.items = itemsOf(s); c.hits = !error; c.state = error; if (error) c.asked = "\0"; show();
          const i = c.shown.findIndex((x) => x.it.o.value === at); if (i > 0) { c.active = i; mark(); } // where the arrow keys had gone meanwhile
        }, 250);
      }
      show();
    });
    if (!sheet || by === "key") search.focus({ preventScroll: true });
  }
  /** The page's own search for a menu that holds only a part (data-v-more). */
  function askPage(s, q) { const waits = []; s.dispatchEvent(new CustomEvent("v-search", { bubbles: true, detail: { q, wait: (p) => waits.push(p) } })); return Promise.all(waits); }
  function render() {
    const c = cur, q = c.search ? c.search.value.trim().toLowerCase() : "";
    c.lb.replaceChildren(); c.shown = [];
    let holder = c.lb, last = null;
    for (const it of c.items) {
      // hits of the page's own search stand as they came: it may read "Munchen" as "München"
      if (q && !(c.hits && it.o.value && !it.o.selected) && !`${it.label} ${it.desc} ${it.group}`.toLowerCase().includes(q)) continue;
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
    if (!c.shown.length) c.lb.append(h("div", { class: "v-lb-empty" }, c.state || (q ? word("No matches") : "No options")));
    c.pop.querySelector(".v-lb-more").textContent = c.shown.length ? c.s.dataset.vMore || "" : "";
  }
  function mark() {
    const c = cur; if (!c) return;
    c.shown.forEach((x, i) => x.d.classList.toggle("active", i === c.active));
    // named by the field that has the focus, and only there
    const owner = c.search && c.search.getRootNode().activeElement === c.search ? c.search : c.anchor, a = c.shown[c.active];
    for (const f of [c.search, c.anchor]) if (f && (f !== owner || !a)) f.removeAttribute("aria-activedescendant");
    if (a) { owner.setAttribute("aria-activedescendant", a.d.id); a.d.scrollIntoView({ block: "nearest" }); }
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
    cur = null; clearTimeout(c.timer);
    if (c.asked) setTimeout(() => { if (cur?.s !== c.s) askPage(c.s, "").catch(() => {}); }); // after the pick; the next look starts from the first part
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
  // The keys that pick and end a Japanese or Chinese word belong to the keyboard, not to us (Safari tells it by keyCode only).
  const ime = (e) => e.isComposing || e.keyCode === 229;
  // keys while the listbox is open (on the select / box, or the search field)
  function keys(e) {
    const c = cur; if (!c || ime(e)) return;
    const k = e.key, inSearch = e.target === c.search;
    if (k === "ArrowDown" || k === "ArrowUp") { e.preventDefault(); if (e.altKey) return close(true); return move(k === "ArrowDown" ? 1 : -1); }
    if (k === "PageDown" || k === "PageUp") { e.preventDefault(); return move(k === "PageDown" ? 8 : -8); }
    if ((k === "Home" || k === "End") && !(inSearch && c.search.value)) { e.preventDefault(); return move(0, k === "Home" ? 0 : c.shown.length - 1); }
    if (k === "Enter" || (k === " " && !inSearch)) {
      e.preventDefault(); const a = c.shown[c.active];
      if (!a && inSearch && c.touch && c.sheet) return c.anchor.focus({ preventScroll: true }); // "done" on a phone's keyboard: it goes, the list stays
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
    if (k === " " || k === "Enter" || k === "F4" || k === "ArrowDown" || k === "ArrowUp") { e.preventDefault(); openList(s, anchor, "key"); }
    else if (anchor !== s && k.length === 1 && !e.altKey) { e.preventDefault(); openList(s, anchor, "key"); if (cur?.search) { cur.search.value = k; cur.search.dispatchEvent(new Event("input")); } else keys(e); }
  }
  const toggle = (s, anchor, by) => cur && cur.s === s ? close(true) : openList(s, anchor, by);
  // touch: a tap opens ours (preventing touchend stops the OS picker); a scroll is left alone
  const onTouchStart = (e) => { const t = e.touches[0]; touch = t ? { x: t.clientX, y: t.clientY, el: e.currentTarget } : null; };
  const onTouchEnd = (s, anchor) => (e) => {
    const t = e.changedTouches[0], st = touch; touch = null;
    if (!st || st.el !== e.currentTarget || !t || !e.cancelable || s.disabled || Math.hypot(t.clientX - st.x, t.clientY - st.y) > 10) return;
    if (e.target.closest?.(".v-chip button")) return;
    e.preventDefault(); anchor.focus({ preventScroll: true }); toggle(s, anchor, "touch");
  };

  const POPOVER = typeof HTMLElement.prototype.showPopover === "function"; // older browsers keep the native menu
  function upSelect(s) {
    if (!POPOVER || s.dataset.vUp || s.closest(SKIP) || (s.size > 1 && !s.multiple)) return;
    s.dataset.vUp = "1";
    if (s.multiple) return upMulti(s);
    looks.push(s);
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
      if (ime(e)) return;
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
  function upColor(c, hidden, name) {
    if (c.dataset.vUp || c.closest("[data-v-native]")) return;
    c.dataset.vUp = "1";
    // only plain form fields: editors and rows that already pair the swatch with a text box keep their own layout
    const p = c.parentElement;
    if (!p || !c.closest("form,.field") || c.closest("[role=toolbar],[contenteditable]") || hidden || [...p.querySelectorAll("input:not([type=color]):not([type=hidden]):not([type=checkbox]):not([type=radio])")].length) return;
    c.classList.add("v-color");
    const label = name || "Color";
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
  function upFile(i, hidden) {
    if (i.dataset.vUp || i.closest("[data-v-native],label.btn,.btn") || hidden) return;
    i.dataset.vUp = "1";
    const x = h("button", { type: "button", class: "v-file-x", hidden: true, title: word("Clear") }, cross(16));
    i.after(x);
    const show = () => { x.hidden = !i.files?.length || i.disabled; if (!x.hidden) x.setAttribute("aria-label", window.vallWords?.Clear ? `${word("Clear")}: ${nameOf(i)}` : `Clear ${nameOf(i) || "file"}`); }; // named when seen: labels are looked up in the whole page
    i.addEventListener("change", show);
    i.form?.addEventListener("reset", () => setTimeout(show));
    x.addEventListener("click", () => { i.value = ""; show(); fire(i); i.focus(); });
    show();
  }

  // ---- number: the browser drops a comma it doesn't know (12,5 becomes 125) before any page code sees it ----
  // Caught before that: the comma goes in as the decimal sign, so the page's own input and change events already read 12.5.
  // 1.250,50 and 1,250.50 are 1250.5. 1,250 alone is 1250 or 1.25: the box asks. In a box for whole numbers it is 1250, and the
  // browser refuses 7.5 itself.
  // Digits of an Arabic, Persian, Hindi … keyboard (١٢٣) the browser drops without a word: they go in as 0 to 9, ٫ as the decimal sign.
  const ZEROS = [0x660, 0x6f0, 0x7c0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xe50, 0xed0, 0xf20, 0x1040, 0x17e0, 0x1810, 0xff10];
  const digits = (s) => s.replace(/\p{Nd}/gu, (d) => { const c = d.codePointAt(0), z = ZEROS.find((x) => c >= x && c < x + 10); return z ? String(c - z) : d; }).replace(/٫/g, ".").replace(/٬/g, "");
  /** What a person wrote → the number, "unclear" (1,250), or null (no number). */
  function numberOf(s) {
    if (s.length > 60) return null;
    const m = /^([-+]?)\s*(?:[€$£¥]|[A-Z]{3}(?=[\s\d]))?\s*([-+]?)(\d[\d.,\s'’]*|[.,]\d+)\s*(?:[€$£¥%]|[A-Z]{2,3})?$/.exec(s.trim());
    if (!m || (m[1] && m[2])) return null;
    const t = m[3].trim().replace(/(\d)[\s'’](?=\d{3}(?:\D|$))/g, "$1"), signs = t.replace(/\d/g, "");
    if (!/^[\d.,]+$/.test(t)) return null;
    const last = signs.at(-1), grouped = (x, by) => x.split(by).every((y, i) => i ? y.length === 3 : /^[1-9]\d{0,2}$/.test(y));
    let dec = null;
    if (new Set(signs).size > 1) { if (signs.indexOf(last) !== signs.length - 1 || !grouped(t.slice(0, t.indexOf(last)), signs[0])) return null; dec = last; }
    else if (signs.length > 1) { if (!grouped(t, last)) return null; }
    else if (last) { if (grouped(t, last)) return "unclear"; dec = last; }
    const [int, frac] = dec ? t.split(dec) : [t, ""];
    return Number(`${m[1] || m[2]}${int.replace(/[.,]/g, "") || 0}.${frac || 0}`);
  }
  const decimals = (n) => n?.localName === "input" && n.type === "number" && !n.readOnly && !n.disabled;
  const wholes = (n) => n.step.trim().toLowerCase() !== "any" && !(Number(n.step) > 0 && Number(n.step) % 1 !== 0);
  const read = (n, text) => { const v = numberOf(text); return v === "unclear" && wholes(n) ? Number(text.replace(/[^\d-]/g, "")) : v; };
  const typed = new WeakMap(); // box → { sep: the sign the person wrote, raw: all they wrote once a thousands sign was in it, seen: value after it, msg }
  const asking = new Set();
  const st = (n) => { let t = typed.get(n); if (!t) typed.set(n, t = { sep: "", raw: null, seen: n.value, msg: "" }); return t; };
  const tell = (n, t, msg) => { if (t.msg && n.validationMessage === t.msg) n.setCustomValidity(""); t.msg = msg; if (msg) { n.setCustomValidity(msg); asking.add(n); } else asking.delete(n); };
  const fresh = (n) => { const t = st(n); if (t.seen !== n.value) { t.sep = ""; t.raw = null; t.seen = n.value; tell(n, t, ""); } return t; }; // the page wrote its own value
  let own = false, got = false, comma = /^\d,\d$/.test((1.1).toLocaleString(navigator.language)) && !/firefox/i.test(navigator.userAgent); // comma: this browser reads 12,5 itself
  const ins = (text) => { own = true; got = false; try { document.execCommand("insertText", false, text); } finally { own = false; } };
  const sign = () => { if (comma) { ins(","); if (got) return; comma = false; } ins("."); };
  // Safari has taken the sign it doesn't know out before it tells the page (data is ""); its older event just before that still has it.
  let whole = "";
  addEventListener("textInput", (e) => { if (own || !e.data || !decimals(e.composedPath()[0])) return; whole = e.data; setTimeout(() => { whole = ""; }); }, true);
  addEventListener("beforeinput", (e) => {
    const n = e.composedPath()[0], text = whole; whole = "";
    if (own || !e.cancelable || !/^insert/.test(e.inputType) || !decimals(n)) return;
    const t = fresh(n), wrote = e.data === "" ? text : e.data ?? e.dataTransfer?.getData("text/plain") ?? "", data = digits(wrote), cur = n.value;
    const put = () => { if (data !== wrote) { e.preventDefault(); if (data) ins(data); } };
    if (!/[.,]/.test(data)) { t.raw = t.raw === null || e.inputType !== "insertText" ? null : t.raw + data; put(); return; }
    if (data.length > 1) { // pasted, or put in at once
      const v = read(n, data), plain = !data.includes(",") && data.trim() && Number.isFinite(Number(data));
      if (plain && (v === null || e.inputType === "insertText")) { t.raw = null; t.sep = ""; put(); return; } // 1.5e3; the arrows write 7.01 this way
      e.preventDefault();
      if (v === null) { say(n, window.vallWords?.["Enter a number."] || `Write a number, like ${wholes(n) ? "12" : "12.5"}.`); return; }
      t.raw = null; t.sep = v === "unclear" ? data.match(/[.,]/)[0] : "";
      let out = v === "unclear" ? data.replace(/[^\d.,-]/g, "").replace(",", ".") : String(v);
      if (/e/.test(out)) out = data.replace(/[^\d.-]/g, "");
      ins(out);
      return;
    }
    e.preventDefault();
    if (String(getSelection())) { t.raw = null; t.sep = data; ins("."); return; } // written over what was marked
    if (t.raw !== null) {
      if (cur.includes(".")) return; // a second decimal sign
      t.raw += data;
      if (data === t.sep) { check(n, t); return; }
      sign(); return;
    }
    if (!cur.includes(".")) { t.sep = data; sign(); return; }
    if (!t.sep || !/^-?[1-9]\d{0,2}\.\d{3}$/.test(cur)) return;
    // the first sign was for thousands
    t.raw = cur.replace(".", t.sep) + data;
    n.select(); ins(cur.replace(".", ""));
    if (data !== t.sep) sign();
  }, true);
  // keyboards that compose (some phones) can't be stopped: what the browser dropped goes in after
  addEventListener("compositionstart", (e) => { const n = e.composedPath()[0]; if (decimals(n)) fresh(n).was = n.value; }, true);
  addEventListener("compositionend", (e) => {
    const n = e.composedPath()[0], wrote = (e.data || "").trim(), data = digits(wrote);
    if ((!data.includes(",") && data === wrote) || !decimals(n)) return;
    const t = st(n), was = t.was || "";
    setTimeout(() => {
      if (!n.isConnected || n.getRootNode().activeElement !== n) return;
      if (data !== wrote && /^\d+$/.test(data)) { if (n.value === was && !n.validity.badInput) { t.raw = null; ins(data); } return; }
      if (/^\.?$/.test(data) && was && !(data && was.includes(".")) && !n.value && n.validity.badInput) { t.raw = null; t.sep = data; n.select(); ins(was + data); return; } // Firefox keeps the ٫ or ٬ it can't read
      if (data === "," || (data === "." && data !== wrote)) { if (was && !was.includes(".") && n.value === was) { t.raw = null; t.sep = ","; ins("."); } return; }
      const v = was ? null : read(n, data);
      if (typeof v === "number" && v !== Number(n.value || NaN)) { t.raw = null; t.sep = ""; n.select(); ins(String(v)); }
      else if (v === "unclear") { t.raw = null; t.sep = ","; n.select(); ins(data.replace(",", ".")); }
    });
  }, true);
  function check(n, t) {
    const text = t.raw ?? n.value, v = t.sep ? read(n, text) : 0;
    if (t.raw === null && t.sep && v !== "unclear" && numberOf(text) === "unclear") { t.raw = n.value.replace(".", t.sep); n.select(); ins(String(v)); return; } // 1,250
    t.seen = n.value;
    if (v === "unclear") { const d = text.replace(/[.,]/, ""), f = text.replace(",", "."); return tell(n, t, word("Write {a} or {b}.", { a: d, b: f.endsWith("0") ? Number(f) : `${f}0` }).replace(/\.$/, "")); }
    tell(n, t, t.raw !== null && v !== Number(n.value || NaN) ? window.vallWords?.["Enter a number."] || `Write it without thousands signs, like ${wholes(n) ? "1250" : "1250.5"}` : "");
  }
  addEventListener("input", (e) => {
    const n = e.composedPath()[0];
    if (own) got = true;
    if (!decimals(n)) return;
    const t = st(n);
    if (!e.inputType) { t.sep = ""; t.raw = null; } // arrows, or a script
    else if (!/^insert/.test(e.inputType)) t.raw = null;
    check(n, t);
  }, true);
  // a page that saves on change must not save what the box is asking about
  addEventListener("change", (e) => {
    const n = e.composedPath()[0];
    if (!asking.has(n) || !fresh(n).msg) return;
    e.stopImmediatePropagation(); n.reportValidity();
  }, true);
  addEventListener("reset", (e) => setTimeout(() => { for (const n of asking) if (n.form === e.target) fresh(n); }), true);

  // ---- an address, phone number or link copied with marks nobody sees (U+202A … 202C, U+200B, U+FEFF): the browser refuses it, with nothing to see ----
  // Cleaned before it goes in, so the browser's own input and change events come as ever. The two joiners stay between letters that aren't
  // Latin, where they are part of the word. Same rule as the SDK's bareAddress().
  addEventListener("beforeinput", (e) => {
    const n = e.composedPath()[0];
    if (!e.cancelable || e.defaultPrevented || !/^insertFrom/.test(e.inputType) || n?.localName !== "input" || !/^(email|tel|url)$/.test(n.type)) return;
    const v = e.data ?? e.dataTransfer?.getData("text/plain") ?? "", w = v.replace(/[\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "")
      .replace(/[\u200c\u200d]/g, (c, i, s) => s.charCodeAt(i - 1) > 127 && s.charCodeAt(i + 1) > 127 ? c : "").trim();
    if (v.trim() !== w) { e.preventDefault(); if (w) document.execCommand("insertText", false, w); }
  }, true);

  // ---- a pasted or dropped text longer than its box takes: the browser leaves the end out without a word, so the box says it ----
  let lineId = 0;
  const lines = new Map(); // box → its line
  const unsay = (el) => {
    const p = lines.get(el); if (!p) return;
    lines.delete(el); p.remove();
    const ids = (el.getAttribute("aria-describedby") || "").split(" ").filter((i) => i && i !== p.id);
    if (ids.length) el.setAttribute("aria-describedby", ids.join(" ")); else el.removeAttribute("aria-describedby");
  };
  /** One line under the box until it changes, and a toast where the page has them. */
  const say = (el, text) => {
    unsay(el);
    const p = h("p", { class: "v-left-out", role: "status", id: `v-left-out-${++lineId}` });
    const field = el.closest(".field");
    if (field) field.append(p);
    else { // beside a box in a row it would be one more thing in the row: it goes below the row
      let at = el; const row = (x) => { const c = getComputedStyle(x); return (/flex/.test(c.display) && !/column/.test(c.flexDirection)) || /grid|table/.test(c.display); };
      const up = (x) => { const q = x.parentElement; return q && !q.matches("dialog,body,li,section") && row(q) ? q : null; };
      for (let q; (q = up(at)) && at.localName !== "form";) at = q;
      if (at === el) { // in a label or a cell of a row with its button: below that row, unless the row holds more boxes
        for (let q = el.parentElement, i = 0; q && i < 3 && q.localName !== "form"; q = q.parentElement, i++) { const r = up(q); if (r && /flex/.test(getComputedStyle(r).display) && r.querySelector("button") && r.querySelectorAll("input:not([type=hidden]),textarea,select").length === 1) { at = r; break; } }
      }
      at.after(p);
    }
    p.textContent = text; p.about = el.value; lines.set(el, p); // after it is in the page: a status that arrives filled isn't read out
    el.setAttribute("aria-describedby", [el.getAttribute("aria-describedby"), p.id].filter(Boolean).join(" "));
    vall.toast?.(text, "error");
  };
  const limited = (el) => (el?.localName === "textarea" || (el?.localName === "input" && /^(text|search|url|tel|email)$/.test(el.type))) && el.maxLength > 12 && !el.readOnly && !el.disabled
    && !/one-time-code/i.test(el.getAttribute("autocomplete") || "") && !el.closest("[data-v-native]");
  const solid = (t) => t.replace(/\s/g, "").length;
  let put = null; const FITS = "Only {n} characters fit. The rest of what you pasted was left out.";
  const settle = () => {
    const x = put; put = null;
    if (!x || !x.el.isConnected || x.el.value.length < x.el.maxLength) return;
    const n = x.el.value.length - x.kept, got = x.at === null ? null : x.el.value.slice(x.at, x.at + n), all = x.el.localName === "input" ? x.text.replace(/\n+/g, " ").trim() : x.text.trimEnd();
    if (got === null ? all.length <= n : solid(all) <= solid(got)) return; // everything is in, or only spaces and line breaks are gone
    const out = Math.max(1, all.length - n), num = (k) => k.toLocaleString("en-US");
    say(x.el, window.vallWords?.[FITS] ? word(FITS, { n: x.el.maxLength }) : `Only ${num(x.el.maxLength)} characters fit. ${out === 1 ? "The last one" : `The last ${num(out)}`} of what you pasted ${out === 1 ? "was" : "were"} left out.`);
  };
  addEventListener("beforeinput", (e) => {
    const el = e.composedPath()[0];
    if (!/^insertFrom(Paste|Drop)/.test(e.inputType) || !limited(el)) return;
    unsay(el);
    const text = (e.data ?? e.dataTransfer?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n");
    // an email box doesn't say where its selection is; what it holds selected stands in the page's selection
    const at = e.inputType === "insertFromDrop" ? null : el.selectionStart, marked = at === null ? (e.inputType === "insertFromDrop" ? 0 : String(getSelection()).length) : el.selectionEnd - at;
    if (el.value.length - marked + text.length <= el.maxLength) return;
    put = { el, text, at, kept: el.value.length - marked };
    setTimeout(settle); // a full box takes nothing and fires no input event
  }, true);
  addEventListener("input", (e) => {
    const el = e.composedPath()[0];
    if (put?.el === el) settle(); else if (lines.has(el)) unsay(el);
  }, true);
  addEventListener("reset", (e) => { for (const el of [...lines.keys()]) if (el.form === e.target) unsay(el); }, true);

  // ---- a file dropped on a form goes into its file field; dropped anywhere else it doesn't open in place of the page (what was typed
  // would be gone). The form's one visible file field takes it, or the one marked data-v-drop. A picture pasted into a text box of such a
  // form goes the same way. Runs after everything the page itself does with the event, and only when the page left it alone. ----
  const withFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  const dropField = (e) => {
    const path = e.composedPath(), form = path.find((n) => n.localName === "form");
    const all = [...(form?.elements || [])].filter((i) => i.type === "file" && !i.matches(":disabled") && !i.closest("[data-v-native]"));
    const marked = all.filter((i) => i.hasAttribute("data-v-drop")), seen = all.filter((i) => !hiddenInput(i) && i.getClientRects().length);
    if (marked.length === 1) return marked[0];
    return seen.length === 1 ? seen[0] : seen.find((i) => path.some((n) => n !== form && n.nodeType === 1 && n.matches(".field,label") && n.contains(i))) || null;
  };
  const takes = (i, f) => {
    const want = i.accept.toLowerCase().split(",").map((x) => x.trim()).filter(Boolean), type = f.type.toLowerCase(), name = f.name.toLowerCase();
    return !want.length || want.some((w) => w[0] === "." ? name.endsWith(w) : w.endsWith("/*") ? type.startsWith(w.slice(0, -1)) : type === w) || (!type && !want.every((w) => w[0] === "."));
  };
  const putFiles = (i, files) => {
    const good = files.filter((f) => takes(i, f)), bad = files.filter((f) => !good.includes(f));
    const same = (a, b) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
    if (!i.multiple && good.length > 1) { say(i, window.vallWords?.[NOT_HERE] || "One file at a time here."); return; }
    if (good.length) {
      const dt = new DataTransfer(), had = i.multiple ? [...i.files] : [];
      for (const f of [...had, ...good.filter((f) => !had.some((x) => same(x, f)))]) dt.items.add(f);
      i.files = dt.files; fire(i);
      if (i.isConnected && i.getClientRects().length) i.scrollIntoView({ block: "nearest" });
    }
    if (bad.length && i.isConnected) say(i, window.vallWords?.[NOT_HERE] || `${bad.length === 1 ? bad[0].name : `${bad.length} files`} can't be added here.`);
  };
  const NOT_HERE = "This can't be added here."; let over = null;
  const ring = (f) => { if (over === f) return; over?.removeAttribute("data-v-dropping"); over = f; f?.setAttribute("data-v-dropping", ""); };
  const dragging = (on) => { document.documentElement.toggleAttribute("data-v-dragging", on); if (!on) ring(null); };
  const editable = (n) => n?.isContentEditable, isFile = (n) => n?.localName === "input" && n.type === "file" && !n.matches(":disabled");
  const files = {
    dragover(e) {
      if (!withFiles(e)) return;
      const t = e.composedPath()[0], i = e.defaultPrevented ? null : dropField(e);
      ring(i && !isFile(t) ? i.form : null);
      if (e.defaultPrevented || isFile(t) || (editable(t) && !i)) return; // an editor may take files by itself: its drop is asked below
      e.preventDefault(); e.dataTransfer.dropEffect = i ? "copy" : "none";
    },
    drop(e) {
      dragging(false);
      if (!withFiles(e) || e.defaultPrevented || isFile(e.composedPath()[0])) return;
      e.preventDefault();
      const i = dropField(e), folder = (x) => x.webkitGetAsEntry?.()?.isDirectory;
      const items = [...e.dataTransfer.items].filter((x) => x.kind === "file"), files = items.filter((x) => !folder(x)).map((x) => x.getAsFile()).filter(Boolean);
      if (!i) return;
      if (files.length) putFiles(i, files); else say(i, window.vallWords?.[NOT_HERE] || "A folder can't be added here.");
    },
    paste(e) {
      const t = e.composedPath()[0], files = [...(e.clipboardData?.files || [])];
      if (e.defaultPrevented || !files.length || e.clipboardData.getData("text/plain") || !/^(textarea|input)$/.test(t.localName || "") || isFile(t)) return;
      const i = dropField(e), fit = i ? files.filter((f) => takes(i, f)) : [];
      if (!fit.length || (!i.multiple && (i.files.length || fit.length > 1))) return;
      e.preventDefault(); putFiles(i, fit);
    },
  };
  // registered anew as each event starts, so it is the last listener of the page
  for (const [type, fn] of Object.entries(files)) addEventListener(type, () => { removeEventListener(type, fn); addEventListener(type, fn); }, true);
  addEventListener("dragenter", (e) => { if (withFiles(e)) dragging(true); }, true); // frames (an email's text) let the file through to the page
  addEventListener("dragleave", (e) => { if (!e.relatedTarget && (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= innerWidth || e.clientY >= innerHeight)) dragging(false); }, true);
  addEventListener("pointermove", () => { if (document.documentElement.hasAttribute("data-v-dragging")) dragging(false); }, { capture: true, passive: true });

  // [offline.js: scripts/build-offline.ts makes /ui/v1/offline.js from these lines]
  // ---- a public page's form (no shell; with it, shell.js does this) sent without a connection: the browser's error page would take the
  // place of ours and of everything typed. It stays, and says so at the button. The browser can be wrong (a VPN): when the server answers,
  // the form goes out after all. First of all listeners: a page's own "sending" state never starts. ----
  const NO_LINE = { en: "You're offline. Nothing was sent. What you typed is still here.", de: "Keine Verbindung. Es wurde nichts gesendet. Alle Eingaben sind noch da.",
    fr: "Pas de connexion. Rien n'a été envoyé. Votre saisie est toujours là.", es: "Sin conexión. No se ha enviado nada. Todo lo escrito sigue aquí.",
    it: "Nessuna connessione. Non è stato inviato nulla. Quanto scritto è ancora qui.", pt: "Sem ligação. Nada foi enviado. O que escreveu continua aqui.",
    nl: "Geen verbinding. Er is niets verzonden. Wat u hebt ingevuld, staat er nog.", pl: "Brak połączenia. Nic nie wysłano. Wpisany tekst nadal tu jest.",
    hr: "Nema internetske veze. Ništa nije poslano. Što ste upisali, još je tu.", bs: "Nema internetske veze. Ništa nije poslano. Što ste upisali, još je tu.", sr: "Nema internet veze. Ništa nije poslato. Što ste upisali, još je tu.",
    cs: "Nejste připojeni k internetu. Nic se neodeslalo. Co jste napsali, tu zůstalo.", sk: "Nie ste pripojení na internet. Nič sa neodoslalo. Čo ste napísali, tu zostalo.",
    sl: "Ni povezave. Nič ni bilo poslano. Kar ste vpisali, je še tu.", hu: "Nincs internetkapcsolat. Semmi nem lett elküldve. Amit beírt, még itt van.",
    ro: "Fără conexiune. Nu s-a trimis nimic. Ce ați scris este încă aici.", bg: "Няма връзка с интернет. Нищо не е изпратено. Написаното от вас още е тук.",
    el: "Δεν υπάρχει σύνδεση. Δεν στάλθηκε τίποτα. Όσα γράψατε είναι ακόμα εδώ.", tr: "Bağlantı yok. Hiçbir şey gönderilmedi. Yazdıklarınız hâlâ burada.",
    sv: "Ingen anslutning. Inget har skickats. Det du skrev finns kvar här.", da: "Ingen forbindelse. Intet er sendt. Det, du skrev, er her stadig.",
    no: "Ingen tilkobling. Ingenting er sendt. Det du skrev, er her fortsatt.", fi: "Ei yhteyttä. Mitään ei lähetetty. Kirjoittamasi teksti on yhä tässä.",
    et: "Ühendus puudub. Midagi ei saadetud. Teie kirjutatu on endiselt siin.", lv: "Nav savienojuma. Nekas netika nosūtīts. Jūsu rakstītais joprojām ir šeit.",
    lt: "Nėra ryšio. Niekas neišsiųsta. Tai, ką parašėte, tebėra čia.", uk: "Немає з’єднання. Нічого не надіслано. Те, що ви написали, досі тут.",
    ru: "Нет подключения. Ничего не отправлено. То, что вы написали, осталось здесь.", ar: "لا يوجد اتصال بالإنترنت. لم يُرسَل شيء. ما كتبته ما زال هنا.",
    he: "אין חיבור לאינטרנט. שום דבר לא נשלח. מה שכתבתם עדיין כאן.", fa: "اتصال اینترنت برقرار نیست. چیزی ارسال نشد. آنچه نوشته‌اید هنوز اینجاست.",
    ur: "انٹرنیٹ کنکشن نہیں ہے۔ کچھ نہیں بھیجا گیا۔ آپ کا لکھا ہوا ابھی یہیں ہے۔", hi: "इंटरनेट कनेक्शन नहीं है। कुछ भी नहीं भेजा गया। आपका लिखा हुआ अभी भी यहीं है।",
    bn: "ইন্টারনেট সংযোগ নেই। কিছুই পাঠানো হয়নি। আপনি যা লিখেছেন তা এখনও এখানে আছে।", id: "Tidak ada koneksi. Tidak ada yang terkirim. Yang Anda tulis masih ada di sini.",
    ms: "Tiada sambungan. Tiada apa-apa dihantar. Apa yang anda tulis masih ada di sini.", vi: "Không có kết nối. Chưa gửi gì cả. Nội dung bạn đã nhập vẫn còn ở đây.",
    th: "ไม่มีการเชื่อมต่ออินเทอร์เน็ต ยังไม่ได้ส่งข้อมูลใด ๆ ข้อความที่คุณพิมพ์ยังอยู่ที่นี่", zh: "没有网络连接。什么都没有发送。您填写的内容还在这里。",
    ja: "インターネットに接続されていません。何も送信されていません。入力した内容は残っています。", ko: "인터넷에 연결되어 있지 않습니다. 아무것도 전송되지 않았습니다. 입력한 내용은 그대로 있습니다.",
    sq: "Nuk ka lidhje. Nuk u dërgua asgjë. Ajo që shkruat është ende këtu.", mk: "Нема интернет-врска. Ништо не е испратено. Она што го напишавте е уште тука." };
  const first = !window.__vOffline; window.__vOffline = true; // a page with both files asks once
  let answered = 0; const asked = new WeakSet(); // one question per form: a second press must not send it twice
  // The browser often thinks there is a line when there is none (a train, a hotel's Wi-Fi), and a server may be away for a moment: then its error
  // page took everything typed too, for good where Back doesn't bring it. So the server is asked before each form goes out (after the page's own
  // listeners: what a script sends itself isn't held). Slow isn't away, and a page that may not ask just sends.
  let pass = null, faces = [], barred = false;
  addEventListener("securitypolicyviolation", (e) => { if (e.effectiveDirective === "connect-src") barred = true; });
  const noLine = (f, by) => { const where = by || f.querySelector("button:not([type=button]),input[type=submit]") || f.elements[0]; if (where) say(where, NO_LINE[document.documentElement.lang.slice(0, 2).toLowerCase()] || NO_LINE.en); };
  const ask = async (f, by) => {
    // What the page's listeners did to this press goes with it when it goes out: the SDK's key in the address (without it a repeat is stored twice) and its "just sent" mark.
    const on = by?.hasAttribute("formaction") ? by : f, name = on === f ? "action" : "formaction", url = on.getAttribute(name), mark = f.dataset.vSent;
    if (mark) setTimeout(() => { f.dataset.vSent = mark; });
    const was = faces, there = await fetch("/healthz", { method: "HEAD", cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(2500) }).then((r) => r.status < 500, async (x) => { await new Promise((ok) => setTimeout(ok, 50)); return barred || x.name === "TimeoutError"; });
    if (!f.isConnected) return;
    if (there) {
      const plain = on.getAttribute(name); if (url !== null) on.setAttribute(name, url);
      answered = Date.now(); pass = f;
      try { f.requestSubmit(by?.isConnected && by.form === f ? by : null); } finally { pass = null; if (plain === null) on.removeAttribute(name); else on.setAttribute(name, plain); }
      return;
    }
    gone.delete(f); delete f.dataset.vSent; for (const [b, off, html] of was) { if (b.disabled !== off) b.disabled = off; if (b.innerHTML !== html) b.innerHTML = html; } // its "Sending…"
    if (by) unsay(by); noLine(f, by);
  };
  addEventListener("submit", (e) => {
    const f = e.target, by = e.submitter, at = (k) => (by?.getAttribute(`form${k}`) || f.getAttribute(k) || "").toLowerCase();
    if (first && pass === f) return void e.stopImmediatePropagation();
    if (first && f.elements) faces = [...f.elements].filter((x) => x.localName === "button").map((b) => [b, b.disabled, b.innerHTML]);
    if (!first || e.defaultPrevented || navigator.onLine !== false || Date.now() - answered < 5000 || document.querySelector("vall-shell") || at("method") !== "post" || (at("target") && at("target") !== "_self")) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (asked.has(f)) return;
    asked.add(f);
    const where = by || f.querySelector("button:not([type=button]),input[type=submit]") || f.elements[0];
    if (where) unsay(where);
    fetch("/healthz", { method: "HEAD", cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(4000) }).finally(() => asked.delete(f)).then(() => {
      answered = Date.now(); if (f.isConnected) f.requestSubmit(by?.isConnected && by.form === f ? by : null);
    }, () => noLine(f, by));
  }, true);
  // ---- a double click, or a second press while the answer is still on its way, sent every form twice: two invoices, two tasks. The same form
  // with the same content and button goes out once in ten seconds. Changed fields, another button and forms a script sends itself aren't held.
  const SENT = { en: "Already sent. One moment…", de: "Schon gesendet. Einen Moment…", fr: "Déjà envoyé. Un instant…", es: "Ya está enviado. Un momento…", it: "Già inviato. Un momento…",
    pt: "Já foi enviado. Um momento…", nl: "Al verzonden. Een moment…", pl: "Już wysłano. Chwileczkę…", hr: "Već je poslano. Samo trenutak…", bs: "Već je poslano. Samo trenutak…", sr: "Već je poslato. Samo trenutak…",
    cs: "Už odesláno. Okamžik…", sk: "Už odoslané. Moment…",
    sl: "Že poslano. Trenutek…", hu: "Már elküldve. Egy pillanat…",
    ro: "Deja trimis. Un moment…", bg: "Вече е изпратено. Един момент…",
    el: "Έχει ήδη σταλεί. Μια στιγμή…", tr: "Zaten gönderildi. Bir dakika…",
    sv: "Redan skickat. Ett ögonblick…", da: "Allerede sendt. Et øjeblik…",
    no: "Allerede sendt. Et øyeblikk…", fi: "Lähetetty jo. Hetkinen…",
    et: "Juba saadetud. Üks hetk…", lv: "Jau nosūtīts. Mirklīti…",
    lt: "Jau išsiųsta. Akimirką…", uk: "Уже надіслано. Одну мить…",
    ru: "Уже отправлено. Одну минуту…", ar: "تم الإرسال بالفعل. لحظة من فضلك…",
    he: "כבר נשלח. רק רגע…", fa: "قبلاً ارسال شده است. یک لحظه…",
    ur: "پہلے ہی بھیجا جا چکا ہے۔ ایک لمحہ…", hi: "पहले ही भेजा जा चुका है। एक क्षण…",
    bn: "আগেই পাঠানো হয়েছে। একটু অপেক্ষা করুন…", id: "Sudah terkirim. Tunggu sebentar…",
    ms: "Sudah dihantar. Sebentar…", vi: "Đã gửi rồi. Xin chờ một chút…",
    th: "ส่งแล้ว รอสักครู่…", zh: "已经发送。请稍候…",
    ja: "すでに送信しました。少々お待ちください…", ko: "이미 보냈습니다. 잠시만 기다려 주세요…",
    sq: "U dërgua tashmë. Një moment…", mk: "Веќе е испратено. Еден момент…" };
  let gone = new WeakMap(); // form → what went out, and when
  const twice = (e) => {
    const f = e.target, by = e.submitter, at = (k) => (by?.getAttribute(`form${k}`) || f.getAttribute(k) || "").toLowerCase();
    if (e.defaultPrevented || f.localName !== "form" || at("method") !== "post" || (at("target") && at("target") !== "_self")) return;
    const what = JSON.stringify([at("action"), by?.name, by?.value, [...new FormData(f)].map(([k, v]) => [k, typeof v === "string" ? v : [v.name, v.size, v.lastModified]])]), was = gone.get(f), ms = Date.now() - was?.at;
    if (was?.what !== what || !(ms < 10_000)) {
      gone.set(f, { what, at: Date.now() });
      if (!barred && Date.now() - answered > 5000 && f.requestSubmit && AbortSignal.timeout && !document.querySelector("vall-shell")) { e.preventDefault(); void ask(f, by); }
      return;
    }
    e.preventDefault();
    const where = by || f.querySelector("button:not([type=button]),input[type=submit]");
    if (ms > 800 && where) say(where, SENT[document.documentElement.lang.slice(0, 2).toLowerCase()] || SENT.en); // a double click needs no word
  };
  // registered anew as each submit starts, so it is the last listener: a page that sends the form itself has said so by then
  if (first) addEventListener("submit", () => { removeEventListener("submit", twice); addEventListener("submit", twice); }, true);
  addEventListener("pageshow", (e) => { if (e.persisted) gone = new WeakMap(); }); // back on the page: sending again is meant
  // [/offline.js]

  // ---- data-saved="<selector>" on a button, link or form: what it does (Send, Run now, Turn on) goes by those fields as they are SAVED,
  // so it waits while one of them is changed on the page and shows which. Never on what stops something (Off, Pause, Close). Fields a
  // script saves by itself: vall.saved(form) afterwards; an in-place form that stays on the page counts as saved when its answer is ok. ----
  const kept = new WeakMap(), sent = new WeakMap(); // field → what is saved, when that isn't what the page came with
  const worth = (n) => n.type === "checkbox" || n.type === "radio" ? String(n.checked) : n.localName === "select" ? [...n.selectedOptions].map((o) => o.value).join("\n") : n.type === "color" ? n.value.toLowerCase() : n.value.trim();
  const came = (n) => {
    if (n.type === "checkbox" || n.type === "radio") return String(n.defaultChecked);
    if (n.localName === "select") { const o = [...n.options].filter((x) => x.defaultSelected); return (n.multiple ? o : o.length ? o.slice(-1) : [...n.options].filter((x) => !x.disabled).slice(0, 1)).map((x) => x.value).join("\n"); }
    return n.type === "color" ? hex6(n.defaultValue) || "#000000" : n.defaultValue.trim();
  };
  const fieldsOf = (f) => [...(f?.elements || [])].filter((n) => /^(input|select|textarea)$/.test(n.localName));
  const changed = (n) => /^(input|select|textarea)$/.test(n.localName) && !n.disabled && !/^(hidden|submit|button|reset|image)$/.test(n.type) && worth(n) !== (kept.has(n) ? kept.get(n) : came(n));
  const note = (f) => new Map(fieldsOf(f).map((n) => [n, worth(n)])), keepAll = (m) => m?.forEach((v, n) => kept.set(n, v));
  vall.saved = (f) => keepAll(note(typeof f === "string" ? document.querySelector(f) : f));
  addEventListener("submit", (e) => { if (e.target.matches?.("form[data-v-inplace]") && !e.target.dataset.vBusy) sent.set(e.target, note(e.target)); }, true);
  document.addEventListener("vall:inplace", (e) => { const f = e.detail?.form; if (e.detail?.data?.ok && f?.isConnected) keepAll(sent.get(f)); });
  addEventListener("click", (e) => {
    const b = e.composedPath()[0]?.closest?.("button,a,input[type=submit]")?.closest("[data-saved]"), sel = b?.dataset.saved.trim();
    let x; try { x = sel && [...document.querySelectorAll(sel)].find(changed); } catch { return; } // an app's own data-saved that isn't a selector
    if (!x) return;
    e.preventDefault(); e.stopImmediatePropagation();
    for (let d; (d = x.closest("details:not([open])"));) d.open = true;
    const mine = "Save this change first.";
    if (x._vBox) { x._vBox.scrollIntoView({ block: "center" }); x._vBox.focus(); } // a multi-select: the box stands for the hidden one
    else if (x.getClientRects().length) {
      if (!x.validationMessage) x.setCustomValidity(mine);
      const seen = !x.reportValidity(), clear = () => { if (x.validationMessage === mine) x.setCustomValidity(""); };
      for (const k of ["pointerdown", "keydown", "click", "input"]) addEventListener(k, clear, { capture: true, once: true });
      if (seen) return;
      x.scrollIntoView({ block: "center" });
    }
    vall.toast?.("Save your changes first.", "error");
  }, true);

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

  // ---- what has to be read from the page's styles and labels: all read together once everything else is written, then written ----
  // Asked one by one between changes, the browser works out the whole page again for each of them (AGENTS-2560, AGENTS-3058).
  // looks: closed selects a page reset back to the browser look (a framework's form reset) get the kit chevron. late: file and color fields.
  let looks = [], late = [];
  const later = (up) => (i) => { if (!i.dataset.vUp) late.push([i, up]); };
  function together() {
    const fields = late.map(([i, up]) => [i, up, hiddenInput(i), up === upColor && nameOf(i)]);
    const bare = looks.filter((s) => { const cs = getComputedStyle(s), a = cs.appearance || cs.webkitAppearance; return a && a !== "none" && !s.classList.contains("v-msel-native"); });
    looks = []; late = [];
    for (const s of bare) s.classList.add("v-sel-chev");
    for (const [i, up, hidden, name] of fields) up(i, hidden, name);
  }
  // open shadow roots: link controls.css once (the popover, chevron and swatch styles live there)
  const hostOf = (el) => { const rt = el.getRootNode(); return rt instanceof ShadowRoot ? (styleRoot(rt), rt) : document.body; };
  function styleRoot(rt) {
    if (!(rt instanceof ShadowRoot) || rt.querySelector("link[data-v-controls]")) return;
    rt.prepend(h("link", { rel: "stylesheet", href: `${UI}ui/v1/controls.css`, "data-v-controls": "" }));
  }

  // ---- wiring ----
  // ---- a page the browser translates: code, commands and a word to be typed exactly stay as they are; the copy buttons read them from the page ----
  // Both, as Chrome's translator doesn't always keep to the attribute. Never inside an editor: it watches its own elements.
  const upKeep = (n) => { if (n.translate === false || n.closest("[contenteditable]")) return; n.translate = false; n.classList.add("notranslate"); };
  const upCopy = (b) => { let t; try { t = document.querySelector(b.dataset.copy); } catch { return; } if (t && !t.matches("input,textarea,select")) upKeep(t); };
  const upWord = (i) => { for (const l of i.labels ?? []) l.querySelectorAll("b,strong,em,q").forEach(upKeep); };
  const EL = { "pre,code,kbd,samp": upKeep, "[data-copy^='#']": upCopy, "input[name=confirm]": upWord, select: upSelect, "input[type=range]": upRange, "input[list]": upList, "input[type=color]": later(upColor), "input[type=file]": later(upFile), "input[type=number]": upNumber };
  const upgrade = (root) => {
    if (!root?.querySelectorAll) return;
    styleRoot(root.getRootNode?.() || root);
    for (const [sel, up] of Object.entries(EL)) { if (root.matches?.(sel)) up(root); root.querySelectorAll(sel).forEach(up); }
  };
  const scan = (root) => { upgrade(root); together(); };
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
    for (const [el, p] of lines) if (!el.isConnected || el.value !== p.about) unsay(el);
    for (const n of asking) { if (!n.isConnected) asking.delete(n); else fresh(n); }
    if (dl && !dl.input.isConnected) dlClose();
  }, 400);
  const start = () => {
    scan(document);
    new MutationObserver((ms) => {
      for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && !n.matches("[data-v-listbox],.v-range-tip,.v-msel,.v-color-x,.v-file-x")) upgrade(n);
      together();
    }).observe(document.documentElement, { childList: true, subtree: true });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  vall.controls = { upgrade: scan, close: () => { close(false); dlClose(); } };
})();
