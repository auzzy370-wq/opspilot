/* Read-only static demo. Renders a snapshot exported from the seeded database. */
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const label = (s) => String(s).replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
const fmt = (d) => (d ? new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—");
const badge = (v, cls) => `<span class="badge ${cls}">${label(v)}</span>`;
const priorityBadge = (v) => badge(v, "p-" + v);
const statusBadge = (v) => badge(v, "st-" + v);
const slaBadge = (v, prefix) => `<span class="badge s-${v}">${prefix ? prefix + ": " : ""}${label(v)}</span>`;
const catBadge = (v) => badge(v, "cat");

let DATA;

function show(view) {
  document.querySelectorAll(".view").forEach((v) => v.classList.add("hidden"));
  $("#" + view).classList.remove("hidden");
  document.querySelectorAll(".sidebar nav button").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  window.scrollTo(0, 0);
}

/* ---------- SVG charts (no dependencies) ---------- */
function lineChart(points) {
  const W = 640, H = 250, pad = { l: 32, r: 12, t: 10, b: 40 };
  const max = Math.max(1, ...points.map((p) => Math.max(p.created, p.resolved)));
  const top = Math.ceil(max / 6) * 6;
  const x = (i) => pad.l + (i * (W - pad.l - pad.r)) / Math.max(1, points.length - 1);
  const y = (v) => pad.t + (1 - v / top) * (H - pad.t - pad.b);
  const path = (key) => points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join(" ");
  let grid = "";
  for (let i = 0; i <= 4; i++) {
    const v = (top / 4) * i;
    grid += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="#e2e8f0" stroke-dasharray="3 3"/><text x="${pad.l - 6}" y="${y(v) + 4}" font-size="11" text-anchor="end" fill="#64748b">${v}</text>`;
  }
  const labels = points.map((p, i) => (i % 1 === 0 ? `<text x="${x(i)}" y="${H - 20}" font-size="10" text-anchor="middle" fill="#64748b">${p.date.slice(5)}</text>` : "")).join("");
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Ticket volume per day">${grid}${labels}
    <path d="${path("created")}" fill="none" stroke="#4f46e5" stroke-width="2"/>
    <path d="${path("resolved")}" fill="none" stroke="#10b981" stroke-width="2"/></svg>
    <div class="legend"><span style="--c:#4f46e5">Created</span><span style="--c:#10b981">Resolved</span></div>`;
}

function barChart(data) {
  const order = ["URGENT", "HIGH", "MEDIUM", "LOW"];
  const colors = { URGENT: "#ef4444", HIGH: "#f97316", MEDIUM: "#0ea5e9", LOW: "#94a3b8" };
  const rows = order.map((k) => ({ label: k, count: (data.find((d) => d.label === k) || {}).count || 0 }));
  const W = 320, H = 230, pad = { l: 28, r: 8, t: 10, b: 30 };
  const max = Math.max(1, ...rows.map((r) => r.count));
  const top = Math.ceil(max / 3) * 3;
  const bw = (W - pad.l - pad.r) / rows.length;
  const y = (v) => pad.t + (1 - v / top) * (H - pad.t - pad.b);
  let grid = "";
  for (let i = 0; i <= 3; i++) {
    const v = (top / 3) * i;
    grid += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" stroke="#e2e8f0" stroke-dasharray="3 3"/><text x="${pad.l - 5}" y="${y(v) + 4}" font-size="11" text-anchor="end" fill="#64748b">${v}</text>`;
  }
  const bars = rows.map((r, i) => {
    const bx = pad.l + i * bw + bw * 0.15;
    return `<rect x="${bx}" y="${y(r.count)}" width="${bw * 0.7}" height="${y(0) - y(r.count)}" rx="4" fill="${colors[r.label]}"/>
      <text x="${bx + bw * 0.35}" y="${H - 10}" font-size="11" text-anchor="middle" fill="#64748b">${label(r.label)}</text>`;
  }).join("");
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Open tickets by priority">${grid}${bars}</svg>`;
}

function donutChart(data) {
  const colors = ["#6366f1", "#14b8a6", "#f59e0b", "#ec4899", "#94a3b8"];
  const total = data.reduce((s, d) => s + d.count, 0) || 1;
  const R = 70, r = 45, cx = 110, cy = 105;
  let angle = -Math.PI / 2;
  const arcs = data.map((d, i) => {
    const a2 = angle + (d.count / total) * Math.PI * 2;
    const gap = 0.03;
    const s = angle + gap / 2, e = a2 - gap / 2;
    const large = e - s > Math.PI ? 1 : 0;
    const p = (rad, ang) => `${(cx + rad * Math.cos(ang)).toFixed(2)},${(cy + rad * Math.sin(ang)).toFixed(2)}`;
    const path = `M${p(R, s)} A${R},${R} 0 ${large} 1 ${p(R, e)} L${p(r, e)} A${r},${r} 0 ${large} 0 ${p(r, s)} Z`;
    angle = a2;
    return `<path d="${path}" fill="${colors[i % colors.length]}"/>`;
  }).join("");
  const legend = data.map((d, i) => `<span style="--c:${colors[i % colors.length]}">${label(d.label)}</span>`).join("");
  return `<svg viewBox="0 0 220 210" width="100%" style="max-height:220px" role="img" aria-label="New tickets by category">${arcs}</svg><div class="legend">${legend}</div>`;
}

/* ---------- views ---------- */
function renderDashboard() {
  const s = DATA.kpis.summary;
  const compliance = s.slaCompliance === null ? "—" : Math.round(s.slaCompliance * 100) + "%";
  const attention = DATA.tickets
    .filter((t) => ["OPEN", "PENDING"].includes(t.status) && [t.firstResponseSla, t.resolutionSla].some((x) => x === "BREACHED" || x === "AT_RISK"))
    .sort((a, b) => new Date(a.resolutionDueAt) - new Date(b.resolutionDueAt))
    .slice(0, 8);
  $("#dashboard").innerHTML = `
    <h1>Operations dashboard</h1>
    <p class="sub">Last ${s.rangeDays} days · ${esc(DATA.organization)}</p>
    <div class="stats">
      <div class="card"><div class="stat-title">Open tickets</div><div class="stat-value">${s.open}</div></div>
      <div class="card"><div class="stat-title">Created (${s.rangeDays}d)</div><div class="stat-value">${s.created}</div></div>
      <div class="card"><div class="stat-title">Resolved (${s.rangeDays}d)</div><div class="stat-value">${s.resolved}</div></div>
      <div class="card"><div class="stat-title">SLA compliance</div><div class="stat-value ${s.slaCompliance < 0.9 ? "warn" : "good"}">${compliance}</div><div class="stat-hint">Finished SLA clocks met</div></div>
      <div class="card"><div class="stat-title">SLA breached</div><div class="stat-value ${s.slaBreachedOpen ? "bad" : ""}">${s.slaBreachedOpen}</div><div class="stat-hint">Open tickets</div></div>
      <div class="card"><div class="stat-title">SLA at risk</div><div class="stat-value ${s.slaAtRiskOpen ? "warn" : ""}">${s.slaAtRiskOpen}</div><div class="stat-hint">Open tickets</div></div>
    </div>
    <div class="grid-3">
      <div class="card"><h2>Ticket volume per day</h2>${lineChart(DATA.kpis.dailyVolume)}</div>
      <div class="card"><h2>Response times (median)</h2>
        <div class="stat-title" style="margin-top:12px">First response</div><div class="stat-value">${s.medianFirstResponseMinutes ?? "—"} min</div>
        <div class="stat-title" style="margin-top:18px">Resolution</div><div class="stat-value">${s.medianResolutionHours ?? "—"} h</div>
      </div>
    </div>
    <div class="grid-eq">
      <div class="card"><h2>Open tickets by priority</h2>${barChart(DATA.kpis.byPriority)}</div>
      <div class="card"><h2>New tickets by category (${s.rangeDays}d)</h2>${donutChart(DATA.kpis.byCategory)}</div>
      <div class="card"><h2>Needs attention</h2><ul class="attention">${attention.map((t) => `
        <li><div style="display:flex;justify-content:space-between;gap:8px"><a href="#ticket/${t.id}" class="link" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">#${t.number} ${esc(t.subject)}</a>${priorityBadge(t.priority)}</div>
        <div style="margin-top:4px">${slaBadge(t.firstResponseSla, "Response")}${slaBadge(t.resolutionSla, "Resolution")}</div></li>`).join("")}</ul></div>
    </div>`;
}

const filters = { q: "", status: "", priority: "", category: "", sla: "" };

function renderTickets() {
  const opts = (arr, cur, any) => `<option value="">${any}</option>` + arr.map((o) => `<option ${o === cur ? "selected" : ""}>${o}</option>`).join("");
  const list = DATA.tickets.filter((t) =>
    (!filters.status || t.status === filters.status) &&
    (!filters.priority || t.priority === filters.priority) &&
    (!filters.category || t.category === filters.category) &&
    (!filters.sla || (filters.sla === "breached" ? [t.firstResponseSla, t.resolutionSla].includes("BREACHED") : [t.firstResponseSla, t.resolutionSla].includes("AT_RISK"))) &&
    (!filters.q || `${t.subject} ${t.customerEmail} ${t.customerName}`.toLowerCase().includes(filters.q.toLowerCase())));
  $("#tickets").innerHTML = `
    <h1>Tickets</h1><p class="sub">${list.length} matching tickets</p>
    <div class="filters">
      <input id="fq" placeholder="Search subject or customer" value="${esc(filters.q)}" style="width:240px" />
      <select id="fs">${opts(["OPEN", "PENDING", "RESOLVED", "CLOSED"], filters.status, "All statuses")}</select>
      <select id="fp">${opts(["URGENT", "HIGH", "MEDIUM", "LOW"], filters.priority, "All priorities")}</select>
      <select id="fc">${opts(["BILLING", "TECHNICAL", "ACCOUNT", "FEATURE_REQUEST", "OTHER"], filters.category, "All categories")}</select>
      <select id="fsla"><option value="">Any SLA</option><option value="breached" ${filters.sla === "breached" ? "selected" : ""}>SLA breached</option><option value="at_risk" ${filters.sla === "at_risk" ? "selected" : ""}>SLA at risk</option></select>
    </div>
    <div class="table-wrap"><table>
      <thead><tr><th>Ticket</th><th>Customer</th><th>Status</th><th>Priority</th><th>Category</th><th>SLA</th><th>Assignee</th><th>Created</th></tr></thead>
      <tbody>${list.map((t) => `<tr class="clickable" data-id="${t.id}">
        <td><a class="link" href="#ticket/${t.id}">#${t.number} ${esc(t.subject)}</a></td>
        <td>${esc(t.customerName || t.customerEmail)}</td><td>${statusBadge(t.status)}</td><td>${priorityBadge(t.priority)}</td><td>${catBadge(t.category)}</td>
        <td>${slaBadge(t.firstResponseSla, "Resp")}<br/>${slaBadge(t.resolutionSla, "Res")}</td>
        <td>${t.assignee ? esc(t.assignee) : '<span style="color:#94a3b8">Unassigned</span>'}</td><td style="white-space:nowrap;color:#64748b">${fmt(t.createdAt)}</td></tr>`).join("") || `<tr><td colspan="8" style="text-align:center;color:#64748b;padding:30px">No tickets match these filters.</td></tr>`}
      </tbody></table></div>`;
  $("#fq").addEventListener("input", (e) => { filters.q = e.target.value; const pos = e.target.selectionStart; renderTickets(); const i = $("#fq"); i.focus(); i.setSelectionRange(pos, pos); });
  $("#fs").onchange = (e) => { filters.status = e.target.value; renderTickets(); };
  $("#fp").onchange = (e) => { filters.priority = e.target.value; renderTickets(); };
  $("#fc").onchange = (e) => { filters.category = e.target.value; renderTickets(); };
  $("#fsla").onchange = (e) => { filters.sla = e.target.value; renderTickets(); };
}

function renderTicket(id) {
  const t = DATA.tickets.find((x) => x.id === id);
  if (!t) { location.hash = "#tickets"; return; }
  $("#ticket").innerHTML = `
    <a href="#tickets" class="link">← Back to tickets</a>
    <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:10px 0 16px">
      <div><h1>#${t.number} ${esc(t.subject)}</h1><p class="sub" style="margin:4px 0 0">From ${esc(t.customerName || "")} · ${esc(t.customerEmail)} · via ${label(t.source)} · opened ${fmt(t.createdAt)}</p></div>
      <div>${statusBadge(t.status)}${priorityBadge(t.priority)}${catBadge(t.category)}</div>
    </div>
    <div class="detail">
      <div>${t.messages.map((m) => `<div class="msg ${m.kind === "AGENT_REPLY" ? "agent" : m.kind === "INTERNAL_NOTE" ? "note" : ""}">
          <div class="msg-head"><strong>${m.kind === "AGENT_REPLY" ? esc(m.author || "Agent") : m.kind === "INTERNAL_NOTE" ? "Internal note" : esc(t.customerName || m.fromEmail || "Customer")}</strong><span>${fmt(m.createdAt)}</span></div>
          <p>${esc(m.body)}</p></div>`).join("")}</div>
      <div>
        <div class="card" style="margin-bottom:14px"><h2>SLA</h2>
          <div style="display:flex;justify-content:space-between;font-size:14px"><div><div class="stat-title">First response due</div>${fmt(t.firstResponseDueAt)}${t.firstRespondedAt ? `<div class="stat-hint">Replied ${fmt(t.firstRespondedAt)}</div>` : ""}</div>${slaBadge(t.firstResponseSla)}</div>
          <div style="display:flex;justify-content:space-between;font-size:14px;margin-top:12px"><div><div class="stat-title">Resolution due</div>${fmt(t.resolutionDueAt)}${t.resolvedAt ? `<div class="stat-hint">Resolved ${fmt(t.resolvedAt)}</div>` : ""}</div>${slaBadge(t.resolutionSla)}</div>
        </div>
        <div class="card ai"><div style="display:flex;justify-content:space-between"><h2 style="color:#581c87">AI triage</h2><span class="badge cat">${t.aiProvider === "OPENAI" ? "LLM" : "Rules engine"}${t.aiConfidence != null ? " · " + Math.round(t.aiConfidence * 100) + "%" : ""}</span></div>
          <p style="font-size:14px">${esc(t.aiSummary || "Not triaged")}</p><div>${catBadge(t.category)}${priorityBadge(t.priority)}</div>
          ${t.aiSuggestedReply ? `<details style="font-size:13px;margin-top:8px" open><summary style="cursor:pointer;color:#6b21a8">Suggested reply</summary><p style="white-space:pre-wrap;background:#fff;padding:8px;border-radius:6px">${esc(t.aiSuggestedReply)}</p></details>` : ""}
        </div>
      </div>
    </div>`;
  show("ticket");
}

const SAMPLES = [
  ["URGENT: production outage", "Our production API is down and returning 500 errors. We are fully blocked."],
  ["Charged twice", "Hi, I was charged twice this month for my subscription. Can you refund the duplicate payment?"],
  ["Can't log in", "I reset my password but I'm still locked out."],
  ["Feature request", "It would be great if you could add a CSV export for our weekly ops review."],
];

function renderTriage() {
  $("#triage").innerHTML = `
    <h1>Try AI triage</h1>
    <p class="sub">Type a customer message. In the full app this runs in the background worker: an LLM when <code>OPENAI_API_KEY</code> is set, otherwise this keyword rules engine.</p>
    <div class="detail">
      <div class="card">
        <div class="filters">${SAMPLES.map((s, i) => `<button class="badge cat" data-sample="${i}" style="cursor:pointer">${esc(s[0])}</button>`).join("")}</div>
        <input id="tsubject" placeholder="Subject" style="width:100%;margin-bottom:8px" />
        <textarea id="tbody" rows="7" placeholder="Customer message" style="width:100%"></textarea>
        <div style="margin-top:8px"><button class="btn" id="trun">Run triage</button></div>
      </div>
      <div class="card ai" id="tresult"><h2 style="color:#581c87">Result</h2><p style="color:#64748b;font-size:14px">Run triage to see the category, priority and suggested reply.</p></div>
    </div>`;
  document.querySelectorAll("[data-sample]").forEach((b) => b.onclick = () => {
    const [s, body] = SAMPLES[+b.dataset.sample];
    $("#tsubject").value = s; $("#tbody").value = body; run();
  });
  const run = () => {
    const r = window.rulesTriage($("#tsubject").value, $("#tbody").value);
    $("#tresult").innerHTML = `<div style="display:flex;justify-content:space-between"><h2 style="color:#581c87">Result</h2><span class="badge cat">Rules engine · ${Math.round(r.confidence * 100)}%</span></div>
      <p style="font-size:14px">${esc(r.summary)}</p><div>${catBadge(r.category)}${priorityBadge(r.priority)}</div>
      <div class="stat-title" style="margin-top:12px">Suggested reply</div><p style="white-space:pre-wrap;background:#fff;padding:8px;border-radius:6px;font-size:13px">${esc(r.suggestedReply)}</p>`;
  };
  $("#trun").onclick = run;
}

function route() {
  const h = location.hash.slice(1);
  if (h.startsWith("ticket/")) return renderTicket(h.slice(7));
  if (h === "tickets") { renderTickets(); return show("tickets"); }
  if (h === "triage") { renderTriage(); return show("triage"); }
  renderDashboard(); show("dashboard");
}

fetch("data.json").then((r) => r.json()).then((d) => {
  DATA = d;
  document.querySelectorAll(".sidebar nav button").forEach((b) => b.onclick = () => { location.hash = "#" + b.dataset.view; });
  window.addEventListener("hashchange", route);
  route();
});
