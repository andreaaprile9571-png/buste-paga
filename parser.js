/* Lettore locale delle buste paga: riceve gli elementi di testo di pdf.js
   ({s, x, y, w}) e restituisce i valori. Tarato sul cedolino TeamSystem,
   con ricerche più generiche come riserva per altri formati. */
(function (root) {
  const MESI = ['GENNAIO','FEBBRAIO','MARZO','APRILE','MAGGIO','GIUGNO','LUGLIO','AGOSTO','SETTEMBRE','OTTOBRE','NOVEMBRE','DICEMBRE'];
  const isNum = s => /^-?[\d.]*\d,\d{1,5}-?$/.test(s);
  const toNum = s => { const neg = /-/.test(s); const n = parseFloat(s.replace(/-/g, '').replace(/\./g, '').replace(',', '.')); return neg ? -n : n; };
  const norm = s => s.toUpperCase().replace(/\s+/g, ' ').trim();
  // quanto due intervalli orizzontali si sovrappongono (negativo = distanza)
  const ov = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);

  // Alcuni PDF (per esempio quelli ristampati o "stampati in PDF") spezzano il testo
  // lettera per lettera: ricompone le parole e i numeri vicini sulla stessa riga.
  function merge(raw) {
    const rows = [];
    for (const i of raw) {
      if (i.h === 0 || i.s == null) continue;
      let r = rows.find(r => Math.abs(r.y - i.y) < 1.2);
      if (!r) rows.push(r = { y: i.y, it: [] });
      r.it.push(i);
    }
    const out = [];
    for (const r of rows) {
      r.it.sort((a, b) => a.x - b.x);
      let cur = null;
      const flush = () => { if (cur && cur.s.trim()) out.push(cur); cur = null; };
      for (const i of r.it) {
        const blank = !i.s.trim();
        if (blank) { if (i.w > 2.5) flush(); continue; }
        if (cur && i.x - (cur.x + cur.w) < 2.5) { cur.s += (i.x - (cur.x + cur.w) > 1.2 ? ' ' : '') + i.s; cur.w = i.x + i.w - cur.x; }
        else { flush(); cur = { s: i.s, x: i.x, y: r.y, w: i.w }; }
      }
      flush();
    }
    return out;
  }
  const clean = s => { s = s.trim(); return /^[-\d\s.,]+$/.test(s) && /\d/.test(s) ? s.replace(/\s+/g, '') : s.replace(/\s+/g, ' '); };

  function parsePayslip(items) {
    items = merge(items).map(i => ({ ...i, s: clean(i.s) })).map(i => ({ ...i, u: norm(i.s).replace(/ /g, '') }));
    const nums = items.filter(i => isNum(i.s));
    const find = (re, pick) => { const c = items.filter(i => re.test(i.u)); return pick ? pick(c) : c[0]; };
    // numero sotto un'etichetta, nella stessa colonna
    const below = (lab, maxDy = 26) => {
      if (!lab) return null;
      const c = nums.filter(n => n.y < lab.y - 1 && n.y > lab.y - maxDy && ov(n, lab) > -25);
      if (!c.length) return null;
      const top = Math.max(...c.map(n => n.y));
      const row = c.filter(n => top - n.y < 4);
      return toNum(row.sort((a, b) => ov(b, lab) - ov(a, lab))[0].s);
    };
    // numeri sulla stessa riga, a destra dell'etichetta
    const sameRow = lab => lab ? nums.filter(n => Math.abs(n.y - lab.y) <= 4 && n.x > lab.x).sort((a, b) => a.x - b.x) : [];
    const out = { anno: null, mese: null, tipo: 'ordinaria', azienda: '', note: '' };

    // mese e anno
    const mens = find(/^MENSILIT|^MESEDIRETRIBUZIONE/);
    let cand = mens ? items.filter(i => i.y < mens.y && i.y > mens.y - 25 && i.x < mens.x + 80) : [];
    if (!cand.length) cand = items.filter(i => MESI.some(m => i.u.startsWith(m)) || /TREDICES|QUATTORDICES/.test(i.u));
    for (const c of cand) {
      if (/TREDICES|^13\^?A?MENS/.test(c.u)) { out.tipo = 'tredicesima'; out.mese = 12; }
      else if (/QUATTORDICES|^14\^?A?MENS/.test(c.u)) { out.tipo = 'quattordicesima'; out.mese = 6; }
      const m = MESI.findIndex(x => c.u.startsWith(x));
      if (m >= 0 && out.tipo === 'ordinaria') out.mese = m + 1;
      if (out.mese) {
        const y = (c.u.match(/(20\d\d)/) || [])[1] || (items.find(i => Math.abs(i.y - c.y) <= 3 && i.x > c.x && /^20\d\d$/.test(i.s)) || {}).s;
        if (y) { out.anno = +y; break; }
      }
    }
    // azienda: prima riga in alto
    const ditta = find(/^DITTA$/);
    const dv = ditta && items.filter(i => i.y < ditta.y - 1 && i.y > ditta.y - 22 && Math.abs(i.x - ditta.x) < 15 && /[A-Z]{3}/.test(i.u)).sort((a, b) => b.y - a.y)[0];
    const top = dv || items.filter(i => /[A-Z]{3}/.test(i.u)).sort((a, b) => b.y - a.y || a.x - b.x)[0];
    if (top) out.azienda = top.s;

    // totali
    const tot = find(/^TOTALI$/);
    const tr = sameRow(tot);
    if (tr.length) out.lordo = toNum(tr[0].s);
    if (out.lordo == null) out.lordo = below(find(/^TOTALECOMPETENZE$/));
    out.netto = below(find(/^NETTO(IN)?BUSTA|^NETTODELMESE|^NETTOAPAGARE/));
    // etichetta cercata sull'intera riga (le parole possono essere spezzate)
    const lineFind = re => {
      const ys = [...new Set(items.map(i => Math.round(i.y)))];
      for (const y of ys.sort((a, b) => b - a)) {
        const t = items.filter(i => Math.abs(i.y - y) <= 1.5 && !isNum(i.s)).sort((a, b) => a.x - b.x);
        if (t.length && re.test(t.map(i => i.u).join(''))) return { x: t[0].x, y: t[0].y, w: 1 };
      }
      return null;
    };
    const trCol = find(/^TRATTENUTE$/);
    const pickTr = lab => { const r = sameRow(lab); if (!r.length) return null; return toNum((trCol ? r.sort((a, b) => ov(b, trCol) - ov(a, trCol))[0] : r[r.length - 1]).s); };
    out.inps = pickTr(lineFind(/CONTRIBUTIINPS|CONTR\.?IVS|CONTRIBUTOIVS/));
    if (out.inps == null) {
      // formato con il riquadro contributi: INPS meno gli eventuali esoneri
      let t = 0, any = false;
      for (const l of items.filter(i => /^INPS/.test(i.u))) { const n = sameRow(l)[0]; if (n && n.x - (l.x + l.w) < 140) { t += toNum(n.s); any = true; } }
      if (any) out.inps = +t.toFixed(2);
    }
    out.irpef = below(find(/^IRPEFNETTA$/) || find(/^IRPEFNETTA/), 20);
    if (out.irpef == null) out.irpef = pickTr(lineFind(/RITENUTEIRPEF/));

    // TFR
    out.tfrMese = below(find(/^TFRMATURATOMESE|^QUOTAT\.?F\.?R\.?MESE$/));
    if (out.tfrMese == null) { const r = sameRow(find(/QUOTATFRMESE/)); if (r.length) out.tfrMese = toNum(r[0].s); }
    if (out.tfrMese == null) out.tfrMese = below(find(/^TFRTOTALE$/));
    out.tfrBase = below(find(/^RETRIBUZIONEUTILETFR|^RETRIB\.?UTILET\.?F\.?R|^RETR\.?UTILETFR/));
    out.tfrFondo = below(find(/^TFRSPETTANTE|^FONDOT\.?F\.?R|^T\.?F\.?R\.?ACCANTONATO|^TFRAL/));

    // ferie e permessi: tabella ANNO PREC. / MATURATO / GODUTO / RESIDUO
    const hdr = find(/^MATURATO$/);
    if (hdr) {
      const cols = { prec: find(/^ANNOPREC/), mat: hdr, god: find(/^GODUTO$/), res: find(/^RESIDUO$/) };
      const rowVals = lab => {
        const v = {};
        for (const n of sameRow(lab)) {
          let best = null, sc = -30;
          for (const [k, c] of Object.entries(cols)) if (c && Math.abs(c.y - hdr.y) < 4) { const s = ov(n, c); if (s > sc) { sc = s; best = k; } }
          if (best && v[best] == null) v[best] = toNum(n.s);
        }
        return v;
      };
      const lab = re => items.find(i => re.test(i.u) && i.y < hdr.y && i.x < hdr.x);
      const fe = rowVals(lab(/^FERIE$/));
      // in TeamSystem MATURATO e GODUTO sono progressivi dall'inizio dell'anno
      if (Object.keys(fe).length) { out.ferieMatP = fe.mat ?? 0; out.ferieGodP = fe.god ?? 0; out.ferieRes = fe.res ?? null; }
      const rows = [lab(/^PERMESSI$/), lab(/^R\.?O\.?L\.?$/), lab(/^EXFEST/)].map(rowVals).filter(v => Object.keys(v).length);
      if (rows.length) {
        const sum = k => rows.reduce((a, v) => a + (v[k] || 0), 0);
        out.permMatP = +sum('mat').toFixed(2); out.permGodP = +sum('god').toFixed(2);
        out.permRes = rows.some(v => v.res != null) ? +sum('res').toFixed(2) : null;
      }
    }

    // formato a riquadri: FERIE / PERMESSI ... ciascuno con RES. ANNI PREC. / MATURATI / GODUTI / RESIDUI TOTALI
    if (out.ferieRes == null && out.permRes == null) {
      const groups = { ferie: [], perm: [] };
      for (const h of items.filter(i => i.u === 'MATURATI')) {
        const row = items.filter(i => Math.abs(i.y - h.y) < 3);
        const left = row.filter(i => /^RES\.?ANNIPREC/.test(i.u) && i.x < h.x).sort((a, b) => b.x - a.x)[0];
        const god = row.filter(i => /^GODUTI$/.test(i.u) && i.x > h.x).sort((a, b) => a.x - b.x)[0];
        const res = god && row.filter(i => /^RESIDUI/.test(i.u) && i.x > god.x).sort((a, b) => a.x - b.x)[0];
        if (!res) continue;
        const x0 = (left || h).x, x1 = res.x + res.w;
        const sec = items.filter(i => i.y > h.y + 3 && i.y < h.y + 20 && i.x + i.w > x0 && i.x < x1 && /^(FERIE|PERMESSI)/.test(i.u)).sort((a, b) => a.y - b.y)[0];
        if (!sec || /BANCAORE/.test(sec.u)) continue;
        const cols = { prec: left, mat: h, god, res }, v = {};
        for (const n of nums.filter(n => n.y < h.y - 2 && n.y > h.y - 16 && n.x + n.w > x0 - 5 && n.x < x1 + 5)) {
          let best = null, sc = -10;
          for (const [k, c] of Object.entries(cols)) if (c) { const s = ov(n, c); if (s > sc) { sc = s; best = k; } }
          if (best && v[best] == null) v[best] = toNum(n.s);
        }
        groups[/^FERIE/.test(sec.u) ? 'ferie' : 'perm'].push(v);
      }
      const sum = (a, k) => +a.reduce((t, v) => t + (v[k] || 0), 0).toFixed(2);
      if (groups.ferie.length) { const a = groups.ferie; out.ferieMatP = sum(a, 'mat'); out.ferieGodP = sum(a, 'god'); out.ferieRes = sum(a, 'res'); }
      if (groups.perm.length) { const a = groups.perm; out.permMatP = sum(a, 'mat'); out.permGodP = sum(a, 'god'); out.permRes = sum(a, 'res'); }
    }

    // straordinari: righe delle voci con STRAORD, colonna ORE/GIORNI
    const og = find(/^ORE\/GIORNI$/);
    let st = 0, any = false;
    for (const l of items.filter(i => /STRAORD/.test(i.u))) {
      const r = sameRow(l); if (!r.length) continue;
      const n = og ? r.sort((a, b) => ov(b, og) - ov(a, og))[0] : r[0];
      st += toNum(n.s); any = true;
    }
    if (any) out.straord = +st.toFixed(2);

    const found = ['lordo','netto','tfrMese','ferieRes','permRes'].filter(k => out[k] != null).length;
    out.ok = !!(out.anno && out.mese && out.netto != null);
    out.qualita = found;
    return out;
  }
  root.parsePayslip = parsePayslip;
  if (typeof module !== 'undefined') module.exports = parsePayslip;
})(typeof window !== 'undefined' ? window : globalThis);
