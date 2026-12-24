// TopoRescue Mirino - ORIZZONTE E NOMI DELLE CIME (fase 1, 7 dicembre 2026)
// Profilo dell'orizzonte calcolato dalle quote (tessere dem/<lat>_<lon>.bin.gz: Int16 little endian,
// DEM_N x DEM_N punti, riga 0 = bordo nord, colonna 0 = bordo ovest, passo 6"), con curvatura e rifrazione.
// Cime visibili (non nascoste dai rilievi) col nome su un'asta. Allineamento a mano: trascinando col dito il
// profilo sulle creste vere si corregge l'errore della bussola (S.allin, gradi, entra in corretto()).
// Usa le variabili e funzioni di index.html: S, IMP, $, RAD, DEG, norm, dif, f1, azimutVero, distanza.
"use strict";
const DEM_N = 601, DEM_PASSO = 1 / 600;          // 6 secondi d'arco, ~185 m in latitudine
const R_TERRA = 6371008.8, K_RIFR = 0.13;        // rifrazione atmosferica standard
const OR_KM = 130;                               // fin dove si guarda (10/12: 130, per Finsteraarhorn dal Giura e Triglav da Pordenone)
const OR_PASSO = 0.1;                            // gradi tra un raggio e l'altro
const OCCHIO = 1.7;                              // metri sopra il terreno
const OR = { tess: {}, h0: null, pos: null, el: null, dist: null, cime: [], stato: "", calcT: 0, staCalcolando: false,
             vF: null, vU: null, sel: null };

// ------------------------------------------------------------------ quote
function demChiave(lat, lon) { return Math.floor(lat) + "_" + Math.floor(lon); }
function demCarica(k) {
  if (OR.tess[k] !== undefined) return OR.tess[k];
  OR.tess[k] = null;                              // in caricamento
  const p = fetch("dem/" + k + ".bin.gz").then(async r => {
    if (!r.ok) { OR.tess[k] = false; return false; }
    let buf = await r.arrayBuffer();
    const u8 = new Uint8Array(buf, 0, 2);
    if (u8[0] === 0x1f && u8[1] === 0x8b) {          // ancora compresso (il server non l'ha aperto)
      if (typeof DecompressionStream === "undefined") { OR.tess[k] = false; OR.stato = "orizzonte: questo browser non sa aprire le quote (serve iOS 16.4 o piu')"; return false; }
      buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    }
    if (buf.byteLength !== DEM_N * DEM_N * 2) { OR.tess[k] = false; return false; }
    OR.tess[k] = new Int16Array(buf);
    return true;
  }).catch(() => { OR.tess[k] = false; return false; });
  OR.tess[k] = p;
  return p;
}
function quota(lat, lon) {                        // bilineare; null se manca la tessera
  const la = Math.floor(lat), lo = Math.floor(lon);
  const t = OR.tess[la + "_" + lo];
  if (!(t instanceof Int16Array)) return null;
  const fy = (la + 1 - lat) / DEM_PASSO, fx = (lon - lo) / DEM_PASSO;
  let i = Math.floor(fy), j = Math.floor(fx);
  if (i >= DEM_N - 1) i = DEM_N - 2; if (j >= DEM_N - 1) j = DEM_N - 2;
  const a = fy - i, b = fx - j, n = DEM_N;
  return (1 - a) * ((1 - b) * t[i * n + j] + b * t[i * n + j + 1]) + a * ((1 - b) * t[(i + 1) * n + j] + b * t[(i + 1) * n + j + 1]);
}
// 10/12: quota dell'osservatore = la piu' alta dei 4 punti della griglia attorno. Le quote sono il MASSIMO di
// celle da ~185 m: con la quota interpolata, chi sta su una cima o un crinale (Mont Raimeux) si trovava "sotto"
// la cella accanto e a 100 m vedeva un muro di 2,5 gradi che nascondeva le Alpi.
function quotaOsservatore(lat, lon) {
  const la = Math.floor(lat), lo = Math.floor(lon), t = OR.tess[la + "_" + lo];
  if (!(t instanceof Int16Array)) return null;
  const i = Math.min(Math.floor((la + 1 - lat) / DEM_PASSO), DEM_N - 2), j = Math.min(Math.floor((lon - lo) / DEM_PASSO), DEM_N - 2);
  return Math.max(t[i * DEM_N + j], t[i * DEM_N + j + 1], t[(i + 1) * DEM_N + j], t[(i + 1) * DEM_N + j + 1]);
}
// angolo di elevazione (radianti) di un punto a distanza d (m) e quota h, visto da quota h0
const elev = (h, d, h0) => Math.atan((h - h0 - d * d * (1 - K_RIFR) / (2 * R_TERRA)) / d);
// distanze dei campioni lungo un raggio: fitti vicino, radi lontano
const OR_DIST = (() => { const a = []; let d = 150; while (d <= OR_KM * 1000) { a.push(d); d += Math.max(60, d * 0.006); } return a; })();

async function orizzonteAggiorna() {
  if (IMP.oriz !== "1" || !S.pos || OR.staCalcolando) return;
  if (OR.pos && distanza(OR.pos.lat, OR.pos.lon, S.pos.lat, S.pos.lon) < 250) return;
  OR.staCalcolando = true;
  try {
    const lat0 = S.pos.lat, lon0 = S.pos.lon;
    const dla = OR_KM / 111.2, dlo = OR_KM / (111.2 * Math.cos(lat0 * RAD));
    const chiavi = [];
    for (let la = Math.floor(lat0 - dla); la <= Math.floor(lat0 + dla); la++)
      for (let lo = Math.floor(lon0 - dlo); lo <= Math.floor(lon0 + dlo); lo++) chiavi.push(la + "_" + lo);
    OR.stato = "orizzonte: carico le quote (" + chiavi.length + " tessere)";
    await Promise.all(chiavi.map(demCarica));
    if (!(OR.tess[demChiave(lat0, lon0)] instanceof Int16Array)) { OR.stato = "orizzonte: quote non disponibili qui"; return; }
    OR.stato = "orizzonte: calcolo";
    await new Promise(r => setTimeout(r, 30));
    const h0 = (quotaOsservatore(lat0, lon0) || quota(lat0, lon0) || 0) + OCCHIO;
    const nR = Math.round(360 / OR_PASSO), el = new Float32Array(nR), di = new Float32Array(nR);
    const cl = Math.cos(lat0 * RAD), mLat = 1 / 111195, mLon = 1 / (111195 * cl);
    const t0 = performance.now();
    for (let r = 0; r < nR; r++) {
      const a = r * OR_PASSO * RAD, sa = Math.sin(a), ca = Math.cos(a);
      let best = -1, bd = 0;
      for (const d of OR_DIST) {
        const h = quota(lat0 + d * ca * mLat, lon0 + d * sa * mLon);
        if (h == null) continue;
        const e = elev(h, d, h0);
        if (e > best) { best = e; bd = d; }
      }
      el[r] = best; di[r] = bd;
    }
    OR.el = el; OR.dist = di; OR.h0 = h0; OR.pos = { lat: lat0, lon: lon0 };
    OR.calcT = Math.round(performance.now() - t0);
    orizzonteCime();
    OR.stato = "orizzonte pronto: " + OR.cime.length + " cime visibili (quota qui " + Math.round(h0 - OCCHIO) + " m)";
  } finally { OR.staCalcolando = false; }
}
// cime non nascoste: la loro elevazione supera quella del terreno davanti (fino a 200 m prima)
function orizzonteCime() {
  const lat0 = OR.pos.lat, lon0 = OR.pos.lon, h0 = OR.h0, out = [];
  const cl = Math.cos(lat0 * RAD), mLat = 1 / 111195, mLon = 1 / (111195 * cl);
  for (const k in S.tessere) for (const c of (S.tessere[k] || [])) {
    const [nome, q, lon, lat] = c;
    if (!q) continue;
    const d = distanza(lat0, lon0, lat, lon);
    if (d < 300 || d > OR_KM * 1000) continue;
    const az = azimutVero(lat0, lon0, lat, lon), e = elev(q, d, h0);
    const a = az * RAD, sa = Math.sin(a), ca = Math.cos(a);
    let nascosta = false;
    for (const s of OR_DIST) {
      if (s > d - 200) break;
      const h = quota(lat0 + s * ca * mLat, lon0 + s * sa * mLon);
      if (h != null && elev(h, s, h0) > e + 0.0004) { nascosta = true; break; }   // 0,02 gradi di tolleranza
    }
    if (!nascosta) out.push({ nome, q, lat, lon, d, az, el: e });
  }
  out.sort((x, y) => y.q - x.q);
  OR.cime = out;
}

// ------------------------------------------------------------------ geometria della fotocamera
// Vettori in coordinate est-nord-su dalla matrice W3C R = Rz(a)Rx(b)Ry(g): colonne = assi del telefono.
function assiTelefono(al, be, ga) {
  const a = al * RAD, b = be * RAD, g = ga * RAD;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
  const X = [ca * cg - sa * sb * sg, sa * cg + ca * sb * sg, -cb * sg];
  const Y = [-sa * cb, ca * cb, sb];
  const Z = [ca * sg + sa * sb * cg, sa * sg - ca * sb * cg, cb * cg];
  return { X, Y, Z };
}
const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const unit = p => { const l = Math.hypot(p[0], p[1], p[2]) || 1; return [p[0] / l, p[1] / l, p[2] / l]; };
const ruotaAz = (p, dg) => { const d = dg * RAD, c = Math.cos(d), s = Math.sin(d); return [p[0] * c + p[1] * s, -p[0] * s + p[1] * c, p[2]]; };
function vettore(az, el) { const a = az * RAD; return [Math.sin(a) * Math.cos(el), Math.cos(a) * Math.cos(el), Math.sin(el)]; }

// avanti e su della fotocamera (lievemente filtrati), ruotati in modo che l'azimut dell'asse sia azGeo
function camera(azGeo) {
  if (S.alfa == null) return null;
  const T = assiTelefono(S.alfa, S.beta, S.gamma);
  const ang = (screen.orientation && typeof screen.orientation.angle === "number") ? screen.orientation.angle :
              (typeof window.orientation === "number" ? window.orientation : 0);
  let f = [-T.Z[0], -T.Z[1], -T.Z[2]];
  let u = ang === 90 ? T.X : (ang === -90 || ang === 270) ? [-T.X[0], -T.X[1], -T.X[2]] : T.Y;
  // 9/12: il profilo deve restare INCOLLATO all'immagine quando si muove il telefono. Il movimento lo danno gli
  // angoli del telefono (giroscopio, pronti); la bussola da' solo la rotazione d'insieme (dlt), che si filtra a
  // parte: col metodo B e' gia' costante, col metodo A (bussola diretta, nervosa) si addolcisce.
  const dltT = dif(azGeo, Math.atan2(f[0], f[1]) * DEG);
  OR.dlt = OR.dlt == null ? dltT : OR.dlt + dif(dltT, OR.dlt) * (metodo() === "B" ? 0.5 : 0.08);
  const k = 0.7;                                 // filtro leggero sugli assi (1 = nessuno)
  OR.vF = OR.vF ? unit(OR.vF.map((v, i) => v + k * (f[i] - v))) : f;
  OR.vU = OR.vU ? unit(OR.vU.map((v, i) => v + k * (u[i] - v))) : u;
  f = OR.vF; u = OR.vU;
  const dlt = OR.dlt;
  f = ruotaAz(f, dlt); u = ruotaAz(u, dlt);
  if (S.allinEl) {                               // allineamento verticale: ruota attorno all'asse destro
    const r = unit(cross(f, u)), t = S.allinEl * RAD, c = Math.cos(t), s = Math.sin(t);
    f = unit([f[0] * c + u[0] * s, f[1] * c + u[1] * s, f[2] * c + u[2] * s]);
    u = unit(cross(r, f));
  }
  const r = unit(cross(f, u));
  u = unit(cross(r, f));
  return { f, u, r };
}
// 9/12: ingrandimento vero / dichiarato per ogni zoom tarato (1 a zoom 1); in mezzo in linea retta
function fattoreZoom(z) {
  const P = [[1, 1]].concat(Object.entries(IMP.zfat || {}).map(([k, v]) => [parseFloat(k), v]).filter(p => p[0] > 1.05 && p[1] > 0))
    .sort((a, b) => a[0] - b[0]);
  if (z <= P[0][0]) return P[0][1];
  for (let i = 0; i < P.length - 1; i++)
    if (z <= P[i + 1][0]) return P[i][1] + (P[i + 1][1] - P[i][1]) * (z - P[i][0]) / (P[i + 1][0] - P[i][0]);
  return P[P.length - 1][1];
}
function focale() {                               // pixel CSS per radiante al centro
  const v = $("vid"); if (!v.videoWidth) return null;
  const W = v.clientWidth, H = v.clientHeight, vw = v.videoWidth, vh = v.videoHeight;
  const sc = Math.max(W / vw, H / vh);
  const fv = (Math.max(vw, vh) / 2) / Math.tan((parseFloat(IMP.fov) || 68) / 2 * RAD);
  return fv * sc * S.zoom * fattoreZoom(S.zoom);
}
function proietta(cam, F, cx, cy, az, el) {
  const v = vettore(az, el), z = dot(v, cam.f);
  if (z < 0.2) return null;
  return [cx + F * dot(v, cam.r) / z, cy - F * dot(v, cam.u) / z];
}

// ------------------------------------------------------------------ disegno sopra l'immagine
function orizzonteDisegna(azGeo) {
  const nT = Object.values(S.tessere).filter(Array.isArray).length;     // arrivate altre cime: ricontrolla
  if (OR.el && nT !== OR.nTess) { OR.nTess = nT; orizzonteCime(); }
  const cv = $("ovl"), g = cv.getContext("2d");
  const dpr = window.devicePixelRatio || 1, W = innerWidth, H = innerHeight;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  OR.sel = null;
  OR.ultimo = null;
  if (IMP.oriz !== "1" || !OR.el || azGeo == null) return;
  const cam = camera(azGeo), F = focale();
  if (!cam || !F) return;
  const cx = W / 2, cy = H / 2;
  const v = $("vid"), x0 = v.offsetLeft, y0 = v.offsetTop, x1 = x0 + v.clientWidth, y1 = y0 + v.clientHeight;
  g.save(); g.beginPath(); g.rect(x0, y0, x1 - x0, y1 - y0); g.clip();
  // profilo
  const semi = Math.min(85, Math.atan(Math.hypot(W, H) / 2 / F) * DEG + 2);
  const nR = OR.el.length, r0 = Math.round(dif(azGeo, 0) / OR_PASSO);
  g.lineWidth = 1.2; g.strokeStyle = "#ff1a1a"; g.shadowColor = "#000"; g.shadowBlur = 1.5;   // 8/12: rosso vivo; 24/12: piu' sottile (era 2.2)
  g.beginPath(); let su = false;
  for (let k = -Math.ceil(semi / OR_PASSO); k <= Math.ceil(semi / OR_PASSO); k++) {
    const i = ((r0 + k) % nR + nR) % nR;
    const p = proietta(cam, F, cx, cy, i * OR_PASSO, OR.el[i]);
    if (!p) { su = false; continue; }
    if (su) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]);
    su = true;
  }
  g.stroke(); g.shadowBlur = 0;
  // cime: nomi ad altezza fissa, asta fino alla cima; le piu' alte hanno la precedenza
  // 8/12: i nomi partono SOTTO il riquadro dei gradi (prima finivano dietro); scritta verticale dal basso in alto
  const suB = $("su") ? $("su").getBoundingClientRect().bottom : 0;
  const yTesto = Math.max(y0 + 6, suB + 6);
  const prese = [], passo = 20;                 // 8/12: meno nomi ammassati
  let vicina = null;
  // 9/12: precedenza a chi SI VEDE di piu' (elevazione sullo schermo), non alla quota: una cima alta ma lontana
  // (Coglians a 70 km) non deve togliere il nome a una vicina ben visibile (Rest a 37 km). La cima scelta con
  // "Cima" ha sempre il nome. Bonus a chi sta sulla linea dell'orizzonte (cresta in vista).
  const cand = [];
  for (const c of OR.cime) {
    if (Math.abs(dif(c.az, azGeo)) > semi) continue;
    const p = proietta(cam, F, cx, cy, c.az, c.el);
    if (!p || p[0] < x0 || p[0] > x1) continue;
    const i = ((Math.round(c.az / OR_PASSO) % OR.el.length) + OR.el.length) % OR.el.length;
    const sulCrinale = c.el >= OR.el[i] - 0.0015;
    const scelta = S.cima && S.cima.nome === c.nome && Math.abs((S.cima.lat || 0) - c.lat) < 1e-4;
    cand.push({ c, p, pr: (scelta ? 100 : 0) + c.el * DEG + (sulCrinale ? 1 : 0) });
  }
  cand.sort((a, b) => b.pr - a.pr);
  for (const { c, p } of cand) {
    if (prese.some(x => Math.abs(x - p[0]) < passo)) continue;
    prese.push(p[0]);
    if (prese.length > 35) break;
    const dx = Math.abs(p[0] - cx);
    if (dx < 10 && (!vicina || dx < vicina.dx)) vicina = { c, dx, p };
    c._p = p;
  }
  const et = [];
  for (const c of OR.cime) {
    const p = c._p; if (!p) continue; c._p = null;
    et.push({ nome: c.nome, q: c.q, x: p[0], y: p[1] });
    const sel = vicina && vicina.c === c;
    g.font = (sel ? "bold 13px" : "12px") + " -apple-system, Helvetica, Arial, sans-serif";
    const t = c.nome + " " + c.q + (sel ? " · " + (c.d / 1000).toFixed(1).replace(".", ",") + " km" : "");
    const lung = Math.min(g.measureText(t).width, 0.45 * H);
    // fondo della scritta: sotto il riquadro, ma mai sotto la cima
    const yBase = Math.min(yTesto + lung, p[1] - 10);
    g.strokeStyle = sel ? "#ffd24a" : "rgba(255,255,255,.85)"; g.lineWidth = sel ? 1.6 : 1;
    g.beginPath(); g.moveTo(p[0], p[1] - 2); g.lineTo(p[0], yBase + 2); g.stroke();
    g.fillStyle = sel ? "#ffd24a" : "#fff"; g.beginPath(); g.arc(p[0], p[1], sel ? 2.5 : 1.8, 0, 7); g.fill();
    g.save(); g.translate(p[0] + 4, yBase); g.rotate(-Math.PI / 2);
    g.lineWidth = 3; g.strokeStyle = "rgba(0,0,0,.75)";
    g.strokeText(t, 0, 0, 0.45 * H); g.fillText(t, 0, 0, 0.45 * H); g.restore();
  }
  g.restore();
  OR.ultimo = { F, cx, cy, et, cam };
  if (vicina) OR.sel = vicina.c;
}

// ------------------------------------------------------------------ allineamento col dito
// Un dito che scorre (non un tocco) sposta il profilo: in orizzontale corregge l'azimut, in verticale l'elevazione.
let trasc = null;
document.addEventListener("touchstart", e => {
  trasc = null;
  if (IMP.oriz !== "1" || !OR.el || e.touches.length !== 1) return;
  const el = e.target;
  if (el.closest && el.closest("#su,#giu,#cima,#fisso,#anteprima,#taraZ,.pann,button,input,select,a")) return;
  trasc = { x: e.touches[0].clientX, y: e.touches[0].clientY, a0: S.allin || 0, e0: S.allinEl || 0, mosso: false };
}, { passive: true });
document.addEventListener("touchmove", e => {
  if (!trasc || e.touches.length !== 1) { trasc = null; return; }
  const dx = e.touches[0].clientX - trasc.x, dy = e.touches[0].clientY - trasc.y;
  if (!trasc.mosso && Math.hypot(dx, dy) < 15) return;
  trasc.mosso = true;
  const F = focale(); if (!F) return;
  S.allin = Math.round((trasc.a0 - dx / F * DEG) * 100) / 100;
  S.allinEl = Math.round((trasc.e0 + dy / F * DEG) * 100) / 100;   // giu' = fotocamera piu' in alto
}, { passive: true });
document.addEventListener("touchend", () => { trasc = null; }, { passive: true });
