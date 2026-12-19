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

  function parsePayslip(items) {
    items = items.filter(i => i.s && i.s.trim()).map(i => ({ ...i, s: i.s.trim(), u: norm(i.s) }));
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
    const mens = find(/^MENSILIT/);
    let cand = mens ? items.filter(i => i.y < mens.y && i.y > mens.y - 25 && i.x < mens.x + 80) : [];
    if (!cand.length) cand = items.filter(i => MESI.some(m => i.u.startsWith(m)) || /TREDICES|QUATTORDICES/.test(i.u));
    for (const c of cand) {
      if (/TREDICES|13\s*\^?\s*MENS/.test(c.u)) { out.tipo = 'tredicesima'; out.mese = 12; }
      else if (/QUATTORDICES|14\s*\^?\s*MENS/.test(c.u)) { out.tipo = 'quattordicesima'; out.mese = 6; }
      const m = MESI.findIndex(x => c.u.startsWith(x));
      if (m >= 0 && out.tipo === 'ordinaria') out.mese = m + 1;
      if (out.mese) {
        const y = (c.u.match(/(20\d\d)/) || [])[1] || (items.find(i => Math.abs(i.y - c.y) <= 3 && i.x > c.x && /^20\d\d$/.test(i.s)) || {}).s;
        if (y) { out.anno = +y; break; }
      }
    }
    // azienda: prima riga in alto
    const top = items.filter(i => /[A-Z]{3}/.test(i.u)).sort((a, b) => b.y - a.y || a.x - b.x)[0];
    if (top) out.azienda = top.s;

    // totali
    const tot = find(/^TOTALI$/);
    const tr = sameRow(tot);
    if (tr.length) out.lordo = toNum(tr[0].s);
    out.netto = below(find(/^NETTO( IN)? BUSTA|^NETTO DEL MESE|^NETTO A PAGARE/));
    const inps = find(/CONTRIBUTI INPS|CONTR\.? ?IVS|CONTRIBUTO IVS/);
    const ir = sameRow(inps); if (ir.length) out.inps = toNum(ir[ir.length - 1].s);
    out.irpef = below(find(/^IRPEF NETTA/), 20);
    if (out.irpef == null) { const r = sameRow(find(/RITENUTE IRPEF/)); if (r.length) out.irpef = toNum(r[r.length - 1].s); }

    // TFR
    out.tfrMese = below(find(/^TFR MATURATO MESE|^QUOTA T\.?F\.?R\.? MESE$/));
    if (out.tfrMese == null) { const r = sameRow(find(/QUOTA TFR MESE/)); if (r.length) out.tfrMese = toNum(r[0].s); }
    out.tfrFondo = below(find(/^TFR SPETTANTE|^FONDO T\.?F\.?R|^T\.?F\.?R\.? ACCANTONATO|^TFR AL /));

    // ferie e permessi: tabella ANNO PREC. / MATURATO / GODUTO / RESIDUO
    const hdr = find(/^MATURATO$/);
    if (hdr) {
      const cols = { prec: find(/^ANNO PREC/), mat: hdr, god: find(/^GODUTO$/), res: find(/^RESIDUO$/) };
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
      if (Object.keys(fe).length) { out.ferieMat = fe.mat ?? 0; out.ferieGod = fe.god ?? 0; out.ferieRes = fe.res ?? null; }
      const rows = [lab(/^PERMESSI$/), lab(/^R\.?O\.?L\.?$/), lab(/^EX ?FEST/)].map(rowVals).filter(v => Object.keys(v).length);
      if (rows.length) {
        const sum = k => rows.reduce((a, v) => a + (v[k] || 0), 0);
        out.permMat = +sum('mat').toFixed(2); out.permGod = +sum('god').toFixed(2);
        out.permRes = rows.some(v => v.res != null) ? +sum('res').toFixed(2) : null;
      }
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
