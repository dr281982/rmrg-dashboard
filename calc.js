/* RMRG calc engine - the web equivalent of the Dash Calc sheet / DAX measures.
   Every number on the dashboard comes from these functions. */
(function (root) {
  const GOALS = {
    shortagePct: 0.02,   // shortage value <= 2% of authorized value
    fillRate: 0.98,      // on hand / authorized
    signedCurrent: 0.95, // hand receipts signed within 180 days
    invCurrent: 0.95,    // items inventoried within 30 days
    avgAge: 45,          // average days an open shortage has been open
    over90: 0            // open shortages older than 90 days
  };
  const SIGN_DAYS = 180, INV_DAYS = 30;
  const BANDS = ["0-30", "31-60", "61-90", "90+"];

  function ymd(s) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ""); return m ? Date.UTC(+m[1], m[2] - 1, +m[3]) : null; }
  function days(d, asOf) { const a = ymd(d), b = ymd(asOf); return a == null ? null : Math.round((b - a) / 864e5); }
  function band(a) { return a <= 30 ? "0-30" : a <= 60 ? "31-60" : a <= 90 ? "61-90" : "90+"; }
  const r2 = x => Math.round(x * 100) / 100, r6 = x => Math.round(x * 1e6) / 1e6;

  function enrich(rows, asOf) {
    return rows.map(r => {
      const open = r.Shortage_Status === "Open";
      const age = open ? days(r.Shortage_Opened, asOf) : null;
      return Object.assign({}, r, {
        _short: open ? r.Qty_Auth - r.Qty_On_Hand : 0,
        _shortVal: open ? (r.Qty_Auth - r.Qty_On_Hand) * r.Unit_Price : 0,
        _age: age, _band: open ? band(age) : "",
        _signDays: days(r.Last_Signed, asOf), _invDays: days(r.Last_Inventoried, asOf)
      });
    });
  }

  function kpis(rs) {
    const sum = (f) => rs.reduce((s, r) => s + f(r), 0);
    const op = rs.filter(r => r.Shortage_Status === "Open");
    const ages = op.map(r => r._age);
    const bands = {}; op.forEach(r => bands[r._band] = (bands[r._band] || 0) + 1);
    const qa = sum(r => r.Qty_Auth);
    return {
      records: rs.length,
      auth_value: r2(sum(r => r.Qty_Auth * r.Unit_Price)),
      on_hand_value: r2(sum(r => r.Qty_On_Hand * r.Unit_Price)),
      shortage_value: r2(sum(r => r._shortVal)),
      fill_rate: r6(sum(r => r.Qty_On_Hand) / Math.max(1, qa)),
      signed_current: r6(rs.filter(r => r._signDays != null && r._signDays <= SIGN_DAYS).length / Math.max(1, rs.length)),
      inv_current: r6(rs.filter(r => r._invDays != null && r._invDays <= INV_DAYS).length / Math.max(1, rs.length)),
      open_shortages: op.length,
      avg_age: ages.length ? r6(ages.reduce((a, b) => a + b, 0) / ages.length) : 0,
      over90: ages.filter(a => a > 90).length,
      bands
    };
  }

  function group(rs, key, f) {
    const m = new Map(); rs.forEach(r => { const k = typeof key === "function" ? key(r) : r[key]; if (!m.has(k)) m.set(k, []); m.get(k).push(r); });
    return [...m].map(([k, v]) => ({ key: k, value: f(v), rows: v }));
  }

  // Reconciliation checks: each must show OK
  function reconcile(rs) {
    const k = kpis(rs);
    const byStatus = ["None", "Open", "Closed"].reduce((s, x) => s + rs.filter(r => r.Shortage_Status === x).length, 0);
    const bandTotal = BANDS.reduce((s, b) => s + (k.bands[b] || 0), 0);
    const unitShort = group(rs, "Unit", v => v.reduce((s, r) => s + r._shortVal, 0)).reduce((s, g) => s + g.value, 0);
    return [
      ["Status totals = record count", byStatus === k.records],
      ["Aging bands total = open shortages", bandTotal === k.open_shortages],
      ["Shortage $ by unit = total shortage $", Math.abs(unitShort - k.shortage_value) < 0.01],
      ["Authorized $ - on hand $ >= open shortage $", k.auth_value - k.on_hand_value + 0.01 >= k.shortage_value]
    ];
  }

  // CSV parsing + cleaning on load (the web version of the Power Query step)
  function parseCSV(text) {
    const out = []; let row = [], f = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ",") { row.push(f); f = ""; }
      else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(f); out.push(row); row = []; f = ""; }
      else f += c;
    }
    if (f !== "" || row.length) { row.push(f); out.push(row); }
    const head = (out.shift() || []).map(h => h.trim());
    return { head, rows: out.filter(r => r.some(x => x.trim() !== "")).map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""]))) };
  }

  const FIELDS = ["Record_ID", "Unit", "Section", "Holder", "LIN", "NSN", "Item", "Qty_Auth", "Qty_On_Hand", "Unit_Price",
    "Last_Signed", "Last_Inventoried", "Shortage_Status", "Shortage_Opened", "Shortage_Closed", "Action"];

  function toISO(s) {
    s = (s || "").trim(); if (!s) return "";
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s); if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s); if (m) return `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
    return "INVALID";
  }

  function clean(parsed, asOf) {
    const log = [], add = (check, found) => log.push({ check, found });
    const missing = FIELDS.filter(f => !parsed.head.includes(f));
    if (missing.length) return { rows: [], log: [{ check: "Missing columns: " + missing.join(", "), found: missing.length }], fatal: true };
    let rows = parsed.rows.filter(r => /\S/.test(r.Record_ID || "") && !/^total/i.test(r.Record_ID.trim()));
    add("Blank or total rows removed", parsed.rows.length - rows.length);
    const seen = new Set(), d = [];
    rows.forEach(r => { const id = r.Record_ID.trim(); if (!seen.has(id)) { seen.add(id); d.push(r); } });
    add("Duplicate Record_IDs removed", rows.length - d.length); rows = d;
    let txt = 0, num = 0, dates = 0, bad = 0;
    rows = rows.map(r => {
      const o = {};
      FIELDS.forEach(f => { const v = String(r[f] ?? ""); const t = v.replace(/[\u0000-\u001f ]/g, " ").replace(/\s+/g, " ").trim(); if (t !== v) txt++; o[f] = t; });
      ["Qty_Auth", "Qty_On_Hand", "Unit_Price"].forEach(f => { const s = o[f].replace(/[$,\s]/g, ""); if (s !== o[f]) num++; o[f] = s === "" ? 0 : Number(s); if (isNaN(o[f])) { bad++; o[f] = 0; } });
      ["Last_Signed", "Last_Inventoried", "Shortage_Opened", "Shortage_Closed"].forEach(f => { const iso = toISO(o[f]); if (iso !== o[f]) dates++; if (iso === "INVALID" || (iso && iso > asOf)) { bad++; o[f] = ""; } else o[f] = iso; });
      const st = o.Shortage_Status.toLowerCase(); o.Shortage_Status = st === "open" ? "Open" : st === "closed" ? "Closed" : "None";
      if (o.Qty_On_Hand < 0 || o.Qty_On_Hand > o.Qty_Auth) bad++;
      return o;
    });
    // casing variants -> most common spelling (e.g. "ALPHA CO" -> "Alpha Co"); "Platoon" -> "Plt"
    let cas = 0;
    ["Unit", "Section", "Holder", "Action", "Item"].forEach(f => {
      const cnt = {}; rows.forEach(o => { if (f === "Section" && /platoon/i.test(o[f])) { o[f] = o[f].replace(/platoon/i, "Plt"); cas++; } cnt[o[f]] = (cnt[o[f]] || 0) + 1; });
      const best = {}; Object.keys(cnt).forEach(v => { const k = v.toLowerCase(); if (!best[k] || cnt[v] > cnt[best[k]]) best[k] = v; });
      rows.forEach(o => { const b = best[o[f].toLowerCase()]; if (b !== o[f]) { o[f] = b; cas++; } });
    });
    add("Text fields trimmed / cleaned", txt); add("Casing and label variants standardized", cas); add("Numbers stored as text converted", num);
    add("Dates standardized", dates); add("Values flagged (invalid, future or out of range)", bad);
    return { rows, log, fatal: false };
  }

  const api = { GOALS, SIGN_DAYS, INV_DAYS, BANDS, FIELDS, days, band, enrich, kpis, group, reconcile, parseCSV, clean };
  if (typeof module !== "undefined") module.exports = api; else root.RMRG = api;
})(this);
