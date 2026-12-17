/* docshot: draw help-center style marks on a live page BEFORE taking the screenshot.
   Paste this whole file into the browser tool's JavaScript runner once per page load,
   then call the helpers. Marks are overlays (pointer-events: none) that follow their
   target when the page or an inner panel scrolls; they never change the app's own DOM,
   and __docshot.clear() removes every trace.

   Targets: a CSS selector ("#export-btn"), "text=Export report" (smallest visible
   element whose text matches), or [x, y, w, h] in viewport pixels.

   __docshot.highlight(target, {fill:true, pad:6})   rounded accent box
   __docshot.arrow(target, {side:"left"})            arrow pointing at the target
   __docshot.badge(target, 1, {corner:"top-left"})   numbered marker
   __docshot.spotlight(target)                       dim everything else
   __docshot.blur(target)                            hide personal data (all matches)
   __docshot.frame(140)                              -> {region:[x0,y0,x1,y1], clipped} to capture
   __docshot.clear()                                 remove marks and blurs
   __docshot.accent = "#FF8A00"                      change the mark colour            */
(() => {
  if (window.__docshot) window.__docshot.clear();
  const ID = "__docshot_layer";
  const api = { accent: "#FF8A00" };
  let marks = [], blurred = [];
  const layer = () => {
    let el = document.getElementById(ID);
    if (!el) {
      el = document.createElement("div");
      el.id = ID;
      el.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647";
      document.documentElement.appendChild(el);
    }
    return el;
  };
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const all = (target) => {
    if (target instanceof Element) return [target];
    if (typeof target !== "string") return [];
    if (!target.startsWith("text=")) return [...document.querySelectorAll(target)].filter(visible);
    const want = target.slice(5).trim().toLowerCase();
    const pool = [...document.querySelectorAll("body *")].filter((el) => el.id !== ID && !el.closest("#" + ID) && visible(el));
    const innermost = (list) => list.filter((el) => !list.some((o) => o !== el && el.contains(o)));
    const exact = innermost(pool.filter((el) => (el.innerText || "").trim().toLowerCase() === want));
    return exact.length ? exact : innermost(pool.filter((el) => (el.innerText || "").trim().toLowerCase().includes(want)));
  };
  const resolve = (target) => {
    if (Array.isArray(target)) return target;
    const el = all(target)[0];
    if (!el) throw new Error("docshot: nothing matches " + target);
    const r = el.getBoundingClientRect();
    if (r.top < 80 || r.bottom > innerHeight - 80) el.scrollIntoView({ block: "center", behavior: "instant" });
    return el;
  };
  const rectOf = (ref) => {
    if (Array.isArray(ref)) return { x: ref[0], y: ref[1], w: ref[2], h: ref[3] };
    const r = ref.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  };
  const round = (r) => [Math.round(r.x), Math.round(r.y), Math.round(r.w), Math.round(r.h)];
  const mark = (target, kind, paint) => {
    const ref = resolve(target);
    const node = document.createElement("div");
    node.style.cssText = "position:absolute;box-sizing:border-box";
    layer().appendChild(node);
    const m = { ref, node, kind, paint };
    marks.push(m);
    reflow();
    return round(rectOf(ref));
  };
  const reflow = () => marks.forEach((m) => m.paint(m.node, rectOf(m.ref)));
  const box = (node, r, p, extra) => {
    node.style.cssText = "position:absolute;box-sizing:border-box;" +
      `left:${r.x - p}px;top:${r.y - p}px;width:${r.w + 2 * p}px;height:${r.h + 2 * p}px;` + extra;
  };

  api.highlight = (target, o = {}) => mark(target, "box", (n, r) => {
    const c = o.color || api.accent;
    box(n, r, o.pad ?? 6, `border:3px solid ${c};border-radius:${o.radius ?? 8}px;` + (o.fill ? `background:${c}1F;` : ""));
  });
  api.spotlight = (target, o = {}) => mark(target, "box", (n, r) =>
    box(n, r, o.pad ?? 8, `border-radius:8px;box-shadow:0 0 0 9999px rgba(17,24,39,${o.dim ?? 0.45})`));
  api.badge = (target, num, o = {}) => mark(target, "box", (n, r) => {
    const p = o.pad ?? 6, corner = o.corner || "top-left", s = o.size ?? 26;
    const cx = corner.includes("left") ? r.x - p : r.x + r.w + p;
    const cy = corner.includes("top") ? r.y - p : r.y + r.h + p;
    box(n, { x: cx - s / 2, y: cy - s / 2, w: s, h: s }, 0,
      `border-radius:50%;background:${o.color || api.accent};color:#fff;text-align:center;` +
      `font:700 ${Math.round(s * 0.54)}px/${s - 4}px system-ui,sans-serif;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.28)`);
    n.textContent = String(num);
  });
  api.arrow = (target, o = {}) => { const id = "dsh" + Math.random().toString(36).slice(2, 8); return mark(target, "arrow", (n, r) => {
    const p = (o.pad ?? 6) + (o.gap ?? 14), len = o.length ?? 64, side = o.side || "left";
    const t = (o.angle ?? 25) * Math.PI / 180, along = o.along ?? 0.25, c = o.color || api.accent;
    let tip, tail;
    if (side === "left") { tip = [r.x - p, r.y + r.h * along]; tail = [tip[0] - len * Math.cos(t), tip[1] + len * Math.sin(t)]; }
    else if (side === "right") { tip = [r.x + r.w + p, r.y + r.h * along]; tail = [tip[0] + len * Math.cos(t), tip[1] + len * Math.sin(t)]; }
    else if (side === "top") { tip = [r.x + r.w * along, r.y - p]; tail = [tip[0] - len * Math.sin(t), tip[1] - len * Math.cos(t)]; }
    else { tip = [r.x + r.w * along, r.y + r.h + p]; tail = [tip[0] - len * Math.sin(t), tip[1] + len * Math.cos(t)]; }
    n.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%";
    n.dataset.box = JSON.stringify([Math.min(tip[0], tail[0]), Math.min(tip[1], tail[1]), Math.max(tip[0], tail[0]), Math.max(tip[1], tail[1])]);
    n.innerHTML = `<svg width="100%" height="100%" style="overflow:visible"><defs><marker id="${id}" markerWidth="5" markerHeight="5" refX="3.6" refY="2.5" orient="auto">` +
      `<path d="M0,0 L5,2.5 L0,5 Z" fill="${c}"/></marker></defs><line x1="${tail[0]}" y1="${tail[1]}" x2="${tip[0]}" y2="${tip[1]}" ` +
      `stroke="${c}" stroke-width="3" stroke-linecap="round" marker-end="url(#${id})"/></svg>`;
  }); };
  api.blur = (target, o = {}) => {
    const els = all(target);
    els.forEach((el) => { blurred.push([el, el.style.filter]); el.style.filter = `blur(${o.px ?? 6}px)`; });
    return els.length;
  };
  api.rect = (target) => round(rectOf(resolve(target)));
  // Region that contains every mark plus a margin of surrounding UI, clamped to the viewport.
  // minWidth keeps tight crops wide enough that UI text is not blown up when the image fills
  // the article column. "clipped" is true when a mark is off screen: scroll, or use fewer marks.
  api.frame = (margin = 140, minWidth = 720) => {
    reflow();
    const boxes = marks.map((m) => {
      if (m.kind === "arrow") return JSON.parse(m.node.dataset.box);
      const r = m.node.getBoundingClientRect();
      return [r.left, r.top, r.right, r.bottom];
    });
    if (!boxes.length) return { region: [0, 0, innerWidth, innerHeight], clipped: false };
    const raw = [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])),
                 Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
    const clipped = raw[0] < 0 || raw[1] < 0 || raw[2] > innerWidth || raw[3] > innerHeight;
    let x0 = raw[0] - margin, x1 = raw[2] + margin;
    const want = Math.min(minWidth, innerWidth);
    if (x1 - x0 < want) { const grow = (want - (x1 - x0)) / 2; x0 -= grow; x1 += grow; }
    if (x0 < 0) { x1 -= x0; x0 = 0; }
    if (x1 > innerWidth) { x0 = Math.max(0, x0 - (x1 - innerWidth)); x1 = innerWidth; }
    const c = (v, hi) => Math.max(0, Math.min(hi, Math.round(v)));
    return { region: [c(x0, innerWidth), c(raw[1] - margin, innerHeight), c(x1, innerWidth), c(raw[3] + margin, innerHeight)], clipped };
  };
  api.info = () => ({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio, marks: marks.length });
  api.clear = () => {
    document.getElementById(ID)?.remove();
    blurred.forEach(([el, f]) => { el.style.filter = f; });
    marks = []; blurred = [];
    removeEventListener("scroll", reflow, true);
    removeEventListener("resize", reflow);
    return "cleared";
  };
  addEventListener("scroll", reflow, true);
  addEventListener("resize", reflow);
  window.__docshot = api;
  return "docshot ready " + JSON.stringify(api.info());
})();
