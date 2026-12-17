/* Web estática rutaspy: lluvias extremas (IMERG) vs. red vial. Sin dependencias salvo Leaflet. */
"use strict";

const LIM = [2, 10, 25, 50, 100, 150, 200];
const COL = ["#f7f7f7", "#d9ecf7", "#9ecae1", "#fee391", "#fdae61", "#f46d43", "#d73027", "#7f0000"];
const ETQ = ["< 2", "2–10", "10–25", "25–50", "50–100", "100–150", "150–200", "> 200"];
const COL_VIA = {100: "#f46d43", 150: "#d73027", 200: "#7f0000"};
const DUR = [24, 48, 72];
/* estilo de capas de referencia */
const MC_BORDE = "#6a51a3", MC_FONDO = "#ece8f5";   // macrocuencas: violeta (no se confunde con rutas grises ni cauces azules)
const CAUCE = "#1f78b4";
const VIA = {NACIONAL: {color: "#1a1a1a", weight: 3.4}, DEPARTAMENTAL: {color: "#808080", weight: 1.3}};

const estado = { ventana: "max", umbral: 100, est: "T" };
const capas = {};
let D = {};          // datos geojson
let meta = {};
let mapa;

/* ---------- utilidades ---------- */
const esc = s => (s === null || s === undefined) ? "" :
  String(s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const fmt = (v, d = 0) => (v === null || v === undefined || Number.isNaN(v)) ? "–" :
  Number(v).toLocaleString("es-PY", {minimumFractionDigits: d, maximumFractionDigits: d});
const fechaCorta = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "–";
function claseT(T) {
  if (T === null || T === undefined || T < 2) return 0;
  for (let i = 1; i < LIM.length; i++) if (T <= LIM[i]) return i;
  return 7;
}
const colorT = T => COL[claseT(T)];
function etqT(T) {
  if (T === null || T === undefined || T < 2) return "< 2";
  if (T >= 999) return "> 200";
  return fmt(T);
}
function chip(T) {
  const k = claseT(T);
  const txt = k >= 5 ? "#fff" : "#222";
  return `<span class="chipT" style="background:${COL[k]};color:${txt}">${etqT(T)}</span>`;
}

/* T y lámina de un objeto según la ventana y la estimación elegidas */
function valT(p, est = estado.est, ventana = estado.ventana) {
  if (ventana !== "max") return p[`${est}_${ventana}h`];
  let m = null;
  for (const d of DUR) { const v = p[`${est}_${d}h`]; if (v !== null && v !== undefined && (m === null || v > m)) m = v; }
  return m;
}
function durDeMax(p, est = estado.est) {
  let m = -1, dd = null;
  for (const d of DUR) { const v = p[`${est}_${d}h`]; if (v !== null && v !== undefined && v > m) { m = v; dd = d; } }
  return dd;
}
function ventanaEf(p) { return estado.ventana === "max" ? durDeMax(p) : Number(estado.ventana); }
function lamina(p) {
  const d = ventanaEf(p);
  if (!d) return null;
  const k = estado.est === "T90" && p[`mm90_${d}h`] !== undefined ? `mm90_${d}h` : `mm_${d}h`;
  return p[k];
}

/* ---------- carga ---------- */
async function cargar() {
  const nombres = ["grilla", "nucleos", "red_vial", "tramos", "cruces", "cuencas_cruces", "macrocuencas", "thiessen", "cauces"];
  meta = await (await fetch("data/meta.json")).json();
  const res = await Promise.all(nombres.map(n => fetch(`data/${n}.geojson`).then(r => r.json())));
  nombres.forEach((n, i) => D[n] = res[i]);
}

/* ---------- mapa ---------- */
function iniciarMapa() {
  mapa = L.map("mapa", {preferCanvas: true, zoomSnap: 0.5});
  const osm = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    {maxZoom: 18, attribution: "© OpenStreetMap"}).addTo(mapa);
  const sat = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    {maxZoom: 18, attribution: "Imagen © Esri"});

  // macrocuencas: relleno claro (debajo de la grilla, recibe el mouse) + borde (encima de la grilla, sin eventos)
  capas.macroBorde = L.geoJSON(D.macrocuencas, {style: {color: MC_BORDE, weight: 1.4, opacity: 0.9, fill: false}, interactive: false});
  capas.macroBorde.eachLayer(l => { indiceBorde[l.feature.properties.mc_id] = l; });
  capas.macro = L.geoJSON(D.macrocuencas, {style: {stroke: false, fillColor: MC_FONDO, fillOpacity: 0.55}, bubblingMouseEvents: false,
    onEachFeature: (f, l) => {
      const p = f.properties;
      l.bindTooltip(`<b>${esc(p.nombre)}</b><br><span class="nota">${fmt(p.area_km2)} km² · zona ${esc(p.estacion)}</span>`,
        {sticky: true, direction: "top", offset: [0, -8], className: "tip-mc"});
      l.on("mouseover", () => indiceBorde[p.mc_id].setStyle({weight: 3.2, opacity: 1}));
      l.on("mouseout", () => capas.macroBorde.resetStyle(indiceBorde[p.mc_id]));
      l.on("click", e => { resaltar(null, true); abrirMacro(l, e.latlng); });
    }});
  capas.grilla = L.geoJSON(D.grilla, {style: estiloGrilla, interactive: false});
  capas.cauces = L.geoJSON(D.cauces, {bubblingMouseEvents: false, style: f => ({color: CAUCE, opacity: 0.9, lineCap: "round",
      weight: f.properties.area_km2 >= 5000 ? 3.2 : (f.properties.area_km2 >= 1500 ? 2.4 : 1.6)}),
    onEachFeature: (f, l) => l.bindTooltip(`Cauce principal: <b>${esc(f.properties.nombre)}</b> · ${fmt(f.properties.L_km)} km`, {sticky: true})});
  capas.thiessen = L.geoJSON(D.thiessen, {style: {color: "#2b4c7e", weight: 1.6, dashArray: "6 5", fill: false},
    interactive: false});
  capas.etqThiessen = L.layerGroup(D.thiessen.features.map(f => {
    const c = L.geoJSON(f).getBounds().getCenter();
    return L.marker(c, {interactive: false, icon: L.divIcon({className: "etq-est", html: `zona ${esc(f.properties.Name)}`, iconSize: null})});
  }));
  capas.nucleos = L.geoJSON(D.nucleos, {style: estiloNucleo, bubblingMouseEvents: false,
    onEachFeature: (f, l) => l.bindTooltip(() => tipNucleo(f.properties), {sticky: true})});
  // red vial: una capa por tipo; tocar una vía (o un tramo afectado) resalta toda la ruta en amarillo
  const capaRed = tipo => L.geoJSON(D.red_vial, {filter: f => (f.properties.TIP_DE_RED === "NACIONAL") === (tipo === "NACIONAL"),
    style: f => ({...(VIA[f.properties.TIP_DE_RED] || VIA.DEPARTAMENTAL), opacity: 0.85}),
    onEachFeature: (f, l) => {
      indiceRuta[f.properties.CODIGO] = f;
      l.bindTooltip(() => tipRuta(f.properties.CODIGO), {sticky: true});
      eventosRuta(l, f.properties.CODIGO);
    }});
  capas.redNac = capaRed("NACIONAL");
  capas.redDep = capaRed("DEPARTAMENTAL");
  capas.resalte = L.geoJSON(null, {style: {color: "#ffd800", weight: 11, opacity: 0.8, lineCap: "round", lineJoin: "round"},
    interactive: false});
  // clic en el mapa: quita el resaltado de ruta y, si el relleno de macrocuencas está apagado, muestra el píxel
  mapa.on("click", e => {
    resaltar(null, true);
    if (mapa.hasLayer(capas.macro) || !mapa.hasLayer(capas.grilla)) return;
    let px = null;
    capas.grilla.eachLayer(c => { if (!px && c.getBounds().contains(e.latlng)) px = c.feature.properties; });
    if (px) L.popup({maxWidth: 380}).setLatLng(e.latlng).setContent(popGrilla(px)).openOn(mapa);
  });
  capas.tramos = L.geoJSON(D.tramos, {style: estiloTramo, onEachFeature: (f, l) => {
    l.bindPopup(() => popTramo(f.properties));
    l.on("mouseover", () => resaltar(f.properties.CODIGO));
    l.on("mouseout", () => resaltar(fijada));
    l.on("click", e => { L.DomEvent.stopPropagation(e); fijada = f.properties.CODIGO; resaltar(fijada); l.openPopup(e.latlng); });
  }});
  capas.cuencas = L.geoJSON(D.cuencas_cruces, {style: estiloCuenca, bubblingMouseEvents: false, onEachFeature: (f, l) => l.bindPopup(() => popCuenca(f.properties))});
  capas.cruces = L.geoJSON(D.cruces, {pointToLayer: (f, ll) => L.circleMarker(ll, {...estiloCruce(f), bubblingMouseEvents: false}),
    onEachFeature: (f, l) => l.bindPopup(() => popCruce(f.properties))});
  capas.cruces.eachLayer(l => { indiceCruce[l.feature.properties.cruce_id] = l; });
  capas.cuencas.eachLayer(l => { indiceCuenca[l.feature.properties.cruce_id] = l.feature.properties; });

  // capas visibles al abrir (el resto se activa desde el control de capas); orden de dibujo abajo → arriba
  [capas.grilla, capas.etqThiessen, capas.resalte, capas.redNac, capas.nucleos, capas.tramos].forEach(c => c.addTo(mapa));
  mapa.on("overlayadd", () => { reordenar(); rellenarLeyenda(); });
  mapa.on("overlayremove", rellenarLeyenda);
  L.control.layers({"Mapa (OpenStreetMap)": osm, "Imagen satelital": sat}, {
    "Período de retorno por píxel": capas.grilla,
    "Núcleos de tormenta": capas.nucleos,
    "Rutas nacionales": capas.redNac,
    "Rutas departamentales": capas.redDep,
    "Tramos afectados": capas.tramos,
    "Cruces vía–cauce": capas.cruces,
    "Cuencas propias de cruces afectados": capas.cuencas,
    "Macrocuencas (relleno)": capas.macro,
    "Macrocuencas (límites)": capas.macroBorde,
    "Cauces principales (macrocuencas ≥ 500 km²)": capas.cauces,
    "Zonas de estación (Thiessen)": capas.thiessen,
    "Nombres de estación": capas.etqThiessen,
  }, {collapsed: true}).addTo(mapa);
  L.control.scale({imperial: false}).addTo(mapa);
  leyenda().addTo(mapa);
  rellenarLeyenda();
  mapa.fitBounds(capas.macro.getBounds(), {padding: [10, 10]});
}
const indiceCruce = {};
const indiceBorde = {};
const indiceRuta = {};   // CODIGO → feature de la red completa (una por ruta)
let fijada = null;       // ruta resaltada por clic
function resaltar(cod, fijar = false) {
  if (fijar) fijada = cod;
  capas.resalte.clearLayers();
  if (cod && indiceRuta[cod]) capas.resalte.addData(indiceRuta[cod]);
}
function eventosRuta(l, cod) {
  l.on("mouseover", () => resaltar(cod));
  l.on("mouseout", () => resaltar(fijada));
  l.on("click", e => {
    L.DomEvent.stopPropagation(e);
    resaltar(cod, true);
    L.popup().setLatLng(e.latlng).setContent(popRuta(cod)).openOn(mapa);
  });
}
function tipRuta(cod) {
  const p = indiceRuta[cod].properties;
  const rot = (p.rotulo_qgis || "").replace(new RegExp(`^${cod}\\s*\\|?\\s*`), "");
  const r = rot ? ` · ${esc(rot)}` : "";
  return `<b>${esc(cod)}</b>${r}<br><span class="nota">${p.TIP_DE_RED === "NACIONAL" ? "nacional" : "departamental"} · ` +
    `${fmt(p.km)} km en la Región Oriental</span>`;
}
function popRuta(cod) {
  let k = {100: 0, 150: 0, 200: 0}, Tm = null;
  for (const f of D.tramos.features) {
    if (f.properties.CODIGO !== cod) continue;
    const T = valT(f.properties);
    if (T === null || T === undefined) continue;
    for (const u of [100, 150, 200]) if (T >= u) k[u] += f.properties.km;
    Tm = Tm === null ? T : Math.max(Tm, T);
  }
  const v = estado.ventana === "max" ? "peor de 24/48/72 h" : `${estado.ventana} h`;
  return tipRuta(cod) + `<table><tr><th>supera</th><th class="num">km</th></tr>` +
    [100, 150, 200].map(u => `<tr><td>${u} años</td><td class="num">${fmt(k[u], 1)}</td></tr>`).join("") +
    `</table><span class="nota">Lluvia ${v}, estimación ${estado.est === "T" ? "central" : "alta (P90)"}` +
    (Tm !== null ? ` · T máx. en la ruta ${etqT(Tm)} años` : "") + `.<br>Clic fuera de la ruta para quitar el resaltado.</span>`;
}
/* al reactivar una capa se re-apila todo para que vías y cruces queden siempre encima */
function reordenar() {
  if (mapa.hasLayer(capas.macro)) capas.macro.bringToBack();     // el relleno siempre al fondo
  for (const k of ["grilla", "macroBorde", "thiessen", "cauces", "resalte", "redDep", "redNac", "nucleos", "tramos", "cuencas", "cruces"])
    if (mapa.hasLayer(capas[k])) capas[k].bringToFront();
  capas.cruces.eachLayer(l => { if (crAfectado(l.feature.properties)) l.bringToFront(); });
}
/* popup de macrocuenca + lluvia del píxel IMERG donde se hizo clic */
function abrirMacro(l, latlng) {
  let s = popMacro(l.feature.properties);
  if (latlng) {
    let px = null;
    capas.grilla.eachLayer(c => { if (!px && c.getBounds().contains(latlng)) px = c.feature.properties; });
    if (px) s += `<div style="margin-top:6px"><b>Píxel IMERG en este punto</b> · zona ${esc(px.estacion)}</div><table>${cabDur}${filasDur(px)}</table>`;
  }
  L.popup({maxWidth: 380}).setLatLng(latlng || l.getBounds().getCenter()).setContent(s).openOn(mapa);
}
const indiceCuenca = {};

function estiloGrilla(f) {
  const T = valT(f.properties);
  const k = claseT(T);
  return {stroke: false, fillColor: COL[k], fillOpacity: k === 0 ? 0 : (k <= 2 ? 0.35 : 0.62)};
}
function estiloNucleo(f) {
  const p = f.properties;
  const ok = estado.est === "T" && p.umbral_T === estado.umbral &&
    (estado.ventana === "max" || p.duracion_h === Number(estado.ventana));
  return {color: "#000", weight: ok ? 2 : 0, opacity: ok ? 0.9 : 0, fill: false, dashArray: "3 3"};
}
function estiloTramo(f) {
  const T = valT(f.properties);
  if (T === null || T < estado.umbral) return {opacity: 0, weight: 0};
  const u = T >= 200 ? 200 : (T >= 150 ? 150 : 100);
  return {color: COL_VIA[u], weight: f.properties.TIP_DE_RED === "NACIONAL" ? 7 : 4, opacity: 0.95};
}
function estiloCuenca(f) {
  const T = valT(f.properties);
  return {color: "#222", weight: 0.8, fillColor: colorT(T), fillOpacity: 0.55};
}
function crAfectado(p) { const T = valT(p); return T !== null && T !== undefined && T >= estado.umbral; }
function estiloCruce(f) {
  const af = crAfectado(f.properties);
  return af ? {radius: 6, color: "#fff", weight: 1.2, fillColor: "#000", fillOpacity: 1}
            : {radius: 2.2, color: "#555", weight: 0, fillColor: "#555", fillOpacity: 0.6};
}

/* ---------- popups ---------- */
function filasDur(p, pref = "") {
  return DUR.map(d => `<tr><td>${d} h</td><td class="num">${fmt(p[`mm_${d}h`])} mm</td><td>${chip(p[`T_${d}h`])}</td>` +
    `<td>${p[`T90_${d}h`] !== undefined ? chip(p[`T90_${d}h`]) : ""}</td><td>${fechaCorta(p[`fin_${d}h`])}</td></tr>`).join("");
}
const cabDur = `<tr><th></th><th>lluvia</th><th>T central</th><th>T alta</th><th>hasta</th></tr>`;
function popGrilla(p) {
  return `<b>Píxel IMERG</b> · zona ${esc(p.estacion)}<table>${cabDur}${filasDur(p)}</table>` +
    `<div class="nota">T en años; «hasta» = último día de la ventana (día satelital).</div>`;
}
function popTramo(p) {
  return `<b>${esc(p.rotulo_qgis || p.CODIGO)}</b><br>${esc(p.TIP_DE_RED)} · zona ${esc(p.estacion)} · ${fmt(p.km, 1)} km en esta celda` +
    `<table>${cabDur}${filasDur(p)}</table>`;
}
function tcTxt(p) {
  return `tc Kirpich mod. ${fmt(p.tc_kirpich_h, 1)} h · USACE ${fmt(p.tc_usace_h, 1)} h · <b>media ${fmt(p.tc_media_h, 1)} h</b>`;
}
function popCruce(p) {
  const cu = indiceCuenca[p.cruce_id];
  let s = `<b>${esc(p.CODIGO)} × ${esc(p.cauce || "cauce sin nombre")}</b> <span class="nota">(${esc(p.cruce_id)})</span><br>` +
    `Macrocuenca: ${esc(p.macrocuenca)} · zona ${esc(p.estacion)}<br>` +
    `Área aportante: <b>${fmt(p.area_aporte_km2, 1)} km²</b><br>${tcTxt(p)}` +
    `<div style="margin-top:4px"><b>Lluvia en el píxel</b></div><table>${cabDur}${filasDur(p)}</table>`;
  if (cu) s += `<div style="margin-top:4px"><b>Lluvia media sobre la cuenca del cruce</b> (zona ${esc(cu.estacion_cuenca)})</div>` +
    `<table>${cabDur}${filasDur(cu)}</table>`;
  if (p.aviso_aporte) s += `<div class="nota">⚠ ${esc(p.aviso_aporte)}</div>`;
  return s;
}
function popCuenca(p) {
  return `<b>Cuenca del cruce ${esc(p.cruce_id)}</b> · ${fmt(p.area_km2, 1)} km² · zona ${esc(p.estacion_cuenca)}` +
    `<table>${cabDur}${filasDur(p)}</table>`;
}
function popMacro(p) {
  const fil = DUR.map(d => `<tr><td>${d} h</td><td class="num">${fmt(p[`mm_corr_${d}h`])} mm</td><td>${chip(p[`Tnum_mm_corr_${d}h`])}</td>` +
    `<td class="num">${fmt(p[`px_mm_corr_${d}h`])} mm</td><td>${chip(p[`Tnum_px_mm_corr_${d}h`])}</td></tr>`).join("");
  return `<b>${esc(p.nombre)}</b> <span class="nota">(${esc(p.mc_id)})</span><br>${fmt(p.area_km2)} km² · estación ${esc(p.estacion)}` +
    `<br>Lluvia total del período (media): ${fmt(p.total_corr)} mm` +
    `<table><tr><th></th><th>media</th><th>T</th><th>píxel máx.</th><th>T</th></tr>${fil}</table>` +
    `${tcTxt(p)}<br><span class="nota">Cauce principal ${fmt(p.L_km)} km, pendiente 85-10 ${fmt(p.S_m_km, 2)} m/km` +
    (p.cuenca_tc && p.cuenca_tc !== "macrocuenca" ? `<br>tc calculado sobre la ${esc(p.cuenca_tc)}` : "") + `</span>` +
    (p.avisos ? `<div class="nota">⚠ ${esc(p.avisos)}</div>` : "");
}
function tipNucleo(p) {
  return `Núcleo ${p.duracion_h} h ≥ ${p.umbral_T} años · ${fmt(p.area_km2)} km² · máx. ${fmt(p.mm_max)} mm (${fechaCorta(p.fecha_fin)})`;
}

let divLeyenda = null;
function leyenda() {
  const c = L.control({position: "bottomleft"});
  c.onAdd = () => {
    divLeyenda = L.DomUtil.create("div", "leyenda");
    L.DomEvent.disableScrollPropagation(divLeyenda);
    L.DomEvent.disableClickPropagation(divLeyenda);
    return divLeyenda;
  };
  return c;
}
/* la leyenda muestra solo lo que está activo en el mapa */
function rellenarLeyenda() {
  if (!divLeyenda) return;
  const on = k => mapa.hasLayer(capas[k]);
  const lin = (estilo, txt) => `<span class="linea" style="${estilo}"></span>${txt}`;
  const sec = [];
  if (on("grilla") || on("cuencas"))
    sec.push("<b>Período de retorno de la lluvia</b> (años)<br>" +
      ETQ.map((e, i) => `<i style="background:${COL[i]}"></i>${e}`).join("<br>"));
  if (on("tramos"))
    sec.push("<b>Vías afectadas</b><br>" +
      [100, 150, 200].map(u => lin(`border-top:4px solid ${COL_VIA[u]}`, `≥ ${u} años`)).join("<br>") +
      `<br><span class="nota">nacional (grueso) · departamental (fino)</span>`);
  const ref = [];
  if (on("redNac")) ref.push(lin(`border-top:${VIA.NACIONAL.weight}px solid ${VIA.NACIONAL.color}`, "ruta nacional"));
  if (on("redDep")) ref.push(lin(`border-top:${VIA.DEPARTAMENTAL.weight}px solid ${VIA.DEPARTAMENTAL.color}`, "ruta departamental"));
  if (on("redNac") || on("redDep") || on("tramos")) ref.push(lin("border-top:6px solid #ffd800", "ruta resaltada (mouse / clic)"));
  if (on("nucleos")) ref.push(lin("border-top:2px dashed #000", "núcleo de tormenta"));
  if (on("cruces")) ref.push(`<span class="punto" style="background:#000"></span>cruce afectado`,
                             `<span class="punto chico" style="background:#555"></span>cruce no afectado`);
  if (on("cuencas")) ref.push(`<i style="background:#fdae61;border-color:#222"></i>cuenca propia de cruce (color = T)`);
  if (on("cauces")) ref.push(lin(`border-top:3px solid ${CAUCE}`, "cauce principal"));
  if (on("macro") || on("macroBorde")) ref.push(`<i style="background:${on("macro") ? MC_FONDO : "transparent"};border:1.5px solid ${MC_BORDE}"></i>macrocuenca`);
  if (on("thiessen")) ref.push(lin("border-top:2px dashed #2b4c7e", "zona de estación"));
  if (ref.length) sec.push("<b>Referencia</b><br>" + ref.join("<br>"));
  divLeyenda.innerHTML = sec.join("<div class=\"sep\"></div>");
  divLeyenda.style.display = sec.length ? "" : "none";
}

/* ---------- tablas ---------- */
function tabla(cont, cols, filas, alClic) {
  let orden = {k: null, asc: false};
  function render() {
    let f = filas.slice();
    if (orden.k !== null) {
      const c = cols[orden.k];
      f.sort((a, b) => {
        const x = c.v(a), y = c.v(b);
        const nx = (x === null || x === undefined), ny = (y === null || y === undefined);
        if (nx && ny) return 0; if (nx) return 1; if (ny) return -1;
        return (x < y ? -1 : x > y ? 1 : 0) * (orden.asc ? 1 : -1);
      });
    }
    const th = cols.map((c, i) => `<th data-i="${i}" class="${c.num ? "num" : ""}" title="${esc(c.t || "")}">${c.h}${orden.k === i ? (orden.asc ? " ▲" : " ▼") : ""}</th>`).join("");
    const tb = f.map((r, j) => `<tr data-j="${j}">` + cols.map(c => `<td class="${c.num ? "num" : ""}">${c.f ? c.f(r) : esc(c.v(r))}</td>`).join("") + "</tr>").join("");
    cont.innerHTML = f.length ? `<table><thead><tr>${th}</tr></thead><tbody>${tb}</tbody></table>`
                              : `<p class="nota">Ningún elemento supera el umbral con esta selección.</p>`;
    cont.querySelectorAll("th").forEach(h => h.onclick = () => {
      const i = Number(h.dataset.i); orden = {k: i, asc: orden.k === i ? !orden.asc : false}; render();
    });
    if (alClic) cont.querySelectorAll("tbody tr").forEach(tr => tr.onclick = () => alClic(f[Number(tr.dataset.j)]));
  }
  render();
}

function tablaCruces() {
  const filas = D.cruces.features.map(f => f.properties).filter(crAfectado).map(p => {
    const cu = indiceCuenca[p.cruce_id];
    return {...p, Tpx: valT(p), mm: lamina(p), Tcu: cu ? valT(cu) : null};
  }).sort((a, b) => (b.Tpx - a.Tpx) || ((b.area_aporte_km2 || 0) - (a.area_aporte_km2 || 0)));
  tabla(document.getElementById("t-cruces"), [
    {h: "Ruta", v: r => r.CODIGO},
    {h: "Cauce", v: r => r.cauce || "s/n"},
    {h: "Área km²", v: r => r.area_aporte_km2, f: r => fmt(r.area_aporte_km2, 1), num: true, t: "Área aportante al cruce"},
    {h: "Lluvia mm", v: r => r.mm, f: r => fmt(r.mm), num: true, t: "Lluvia en el píxel (ventana elegida o la peor)"},
    {h: "T píxel", v: r => r.Tpx, f: r => chip(r.Tpx), t: "Período de retorno en el píxel (años)"},
    {h: "T cuenca", v: r => r.Tcu, f: r => chip(r.Tcu), t: "Período de retorno de la lluvia media sobre la cuenca del cruce"},
    {h: "tc h", v: r => r.tc_media_h, f: r => fmt(r.tc_media_h, 1), num: true, t: "tc medio (Kirpich mod. y USACE)"},
    {h: "Zona", v: r => r.estacion},
  ], filas, r => {
    const l = indiceCruce[r.cruce_id];
    if (!l) return;
    if (!mapa.hasLayer(capas.cruces)) capas.cruces.addTo(mapa);
    mapa.setView(l.getLatLng(), 13); l.openPopup();
  });
  return filas.length;
}

function tablaRutas() {
  const ag = {};
  for (const f of D.tramos.features) {
    const p = f.properties, T = valT(p);
    if (T === null || T < 100) continue;
    const k = p.CODIGO;
    ag[k] = ag[k] || {CODIGO: k, rotulo: p.rotulo_qgis, tipo: p.TIP_DE_RED, k100: 0, k150: 0, k200: 0, Tmax: 0, zonas: new Set()};
    ag[k].k100 += p.km; if (T >= 150) ag[k].k150 += p.km; if (T >= 200) ag[k].k200 += p.km;
    ag[k].Tmax = Math.max(ag[k].Tmax, T); ag[k].zonas.add(p.estacion);
  }
  const filas = Object.values(ag).map(r => ({...r, zonas: [...r.zonas].join(", ")}));
  filas.sort((a, b) => b.k100 - a.k100);
  tabla(document.getElementById("t-rutas"), [
    {h: "Ruta", v: r => r.CODIGO, f: r => `<b>${esc(r.CODIGO)}</b><br><span class="nota">${esc(r.rotulo !== r.CODIGO ? r.rotulo : r.tipo)}</span>`},
    {h: "km ≥100", v: r => r.k100, f: r => fmt(r.k100, 1), num: true},
    {h: "km ≥150", v: r => r.k150, f: r => fmt(r.k150, 1), num: true},
    {h: "km ≥200", v: r => r.k200, f: r => fmt(r.k200, 1), num: true},
    {h: "T máx.", v: r => r.Tmax, f: r => chip(r.Tmax)},
    {h: "Zona", v: r => r.zonas},
  ], filas, r => {
    const b = L.latLngBounds([]);
    capas.tramos.eachLayer(l => { if (l.feature.properties.CODIGO === r.CODIGO && (valT(l.feature.properties) || 0) >= 100) b.extend(l.getBounds()); });
    if (b.isValid()) mapa.fitBounds(b, {padding: [30, 30]});
    resaltar(r.CODIGO, true);
  });
  return filas.reduce((s, r) => s + (estado.umbral === 100 ? r.k100 : estado.umbral === 150 ? r.k150 : r.k200), 0);
}

function tablaCuencas() {
  const dsel = estado.ventana === "max" ? null : estado.ventana;
  const filas = D.macrocuencas.features.map(f => {
    const p = f.properties;
    const d = dsel || DUR.reduce((a, x) => ((p[`Tnum_px_mm_corr_${x}h`] || 0) > (p[`Tnum_px_mm_corr_${a}h`] || 0) ? x : a), 24);
    return {...p, mm: p[`mm_corr_${d}h`], T: p[`Tnum_mm_corr_${d}h`], px: p[`px_mm_corr_${d}h`], Tpx: p[`Tnum_px_mm_corr_${d}h`], d};
  });
  filas.sort((a, b) => (b.Tpx || 0) - (a.Tpx || 0));
  tabla(document.getElementById("t-cuencas"), [
    {h: "Macrocuenca", v: r => r.nombre, f: r => `${esc(r.nombre)}<br><span class="nota">${fmt(r.area_km2)} km² · ${esc(r.estacion)}</span>`},
    {h: "h", v: r => r.d, num: true, t: "Ventana mostrada"},
    {h: "Media mm", v: r => r.mm, f: r => fmt(r.mm), num: true},
    {h: "T media", v: r => r.T, f: r => chip(r.T)},
    {h: "Píxel mm", v: r => r.px, f: r => fmt(r.px), num: true},
    {h: "T píxel", v: r => r.Tpx, f: r => chip(r.Tpx)},
    {h: "tc K", v: r => r.tc_kirpich_h, f: r => fmt(r.tc_kirpich_h), num: true, t: "Kirpich modificado (DNIT), horas"},
    {h: "tc U", v: r => r.tc_usace_h, f: r => fmt(r.tc_usace_h), num: true, t: "USACE, horas"},
    {h: "tc medio", v: r => r.tc_media_h, f: r => fmt(r.tc_media_h), num: true, t: "Media de Kirpich y USACE, horas"},
  ], filas, r => {
    capas.macro.eachLayer(l => { if (l.feature.properties.mc_id === r.mc_id) { mapa.fitBounds(l.getBounds()); abrirMacro(l, null); } });
  });
}

/* ---------- actualización ---------- */
function actualizar() {
  capas.grilla.setStyle(estiloGrilla);
  capas.nucleos.setStyle(estiloNucleo);
  capas.tramos.setStyle(estiloTramo);
  capas.cuencas.setStyle(estiloCuenca);
  capas.cruces.eachLayer(l => l.setStyle(estiloCruce(l.feature)));
  reordenar();
  const nc = tablaCruces();
  const km = tablaRutas();
  tablaCuencas();
  const v = estado.ventana === "max" ? "24/48/72 h" : `${estado.ventana} h`;
  document.getElementById("resumen").textContent =
    `Superan ${estado.umbral} años (${v}): ${fmt(km, 0)} km de rutas · ${nc} cruces`;
}

function iniciarUI() {
  document.getElementById("titulo").textContent = meta.titulo;
  document.title = meta.titulo;
  document.getElementById("periodo").innerHTML =
    `Lluvia del <b>${fechaCorta(meta.inicio)}</b> al <b>${fechaCorta(meta.fin)}</b> (último dato satelital) · ` +
    `${esc(meta.producto)} · actualizado ${esc(meta.generado)}`;
  document.getElementById("aviso").textContent = meta.aviso;
  document.getElementById("fuentes").innerHTML = [meta.producto, meta.referencia, `Red vial: ${meta.red_vial}`,
    `Cauces: ${meta.cauces}`, "Modelo de elevación MERIT/SRTM 92 m"].map(esc).join(" · ");
  document.getElementById("pie").innerHTML = `${esc(meta.autor)} · ${esc(meta.aviso)}`;
  document.getElementById("l-descargas").innerHTML = meta.descargas.map(d =>
    `<li><a href="${esc(d.archivo)}" download>${esc(d.etiqueta)}</a> <span class="nota">(${fmt(d.kb)} KB)</span></li>`).join("");
  document.querySelectorAll(".pestanas button").forEach(b => b.onclick = () => {
    document.querySelectorAll(".pestanas button, .pagina").forEach(x => x.classList.remove("activa"));
    b.classList.add("activa"); document.getElementById(b.dataset.p).classList.add("activa");
  });
  // vista inicial desde la URL (#v=48&u=150&e=T90&p=p-rutas); se actualiza al cambiar los controles
  const h = new URLSearchParams(location.hash.slice(1));
  if (["24", "48", "72", "max"].includes(h.get("v"))) estado.ventana = h.get("v");
  if (["100", "150", "200"].includes(h.get("u"))) estado.umbral = Number(h.get("u"));
  if (["T", "T90"].includes(h.get("e"))) estado.est = h.get("e");
  document.getElementById("ventana").value = estado.ventana;
  document.getElementById("umbral").value = String(estado.umbral);
  document.getElementById("estimacion").value = estado.est;
  const pg = h.get("p");
  if (pg && document.getElementById(pg)) document.querySelector(`.pestanas button[data-p="${pg}"]`).click();
  const aHash = () => history.replaceState(null, "", `#v=${estado.ventana}&u=${estado.umbral}&e=${estado.est}`);
  document.getElementById("ventana").onchange = e => { estado.ventana = e.target.value; aHash(); actualizar(); };
  document.getElementById("umbral").onchange = e => { estado.umbral = Number(e.target.value); aHash(); actualizar(); };
  document.getElementById("estimacion").onchange = e => { estado.est = e.target.value; aHash(); actualizar(); };
}

cargar().then(() => { iniciarUI(); iniciarMapa(); actualizar(); })
  .catch(err => { document.getElementById("periodo").textContent = "Error al cargar los datos: " + err; console.error(err); });
