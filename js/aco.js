// ============ Acondicionado: Supervisor, Escáner y Maestros ============
{
const {$, esc, nf, sb, errTxt, descargar, hoy} = APP;
const rpc = async (fn, args) => { const {data, error} = await sb.rpc(fn, args); if (error) throw error; return data; };
const CANAL_OPC = ['TIENDAS PROPIAS', 'SAGA CORNER', 'SAGA PREDIST.', 'OECHSLE', 'RIPLEY', 'ONLINE', 'INSTITUCIONAL', 'EXPORTACION', 'OTROS'];
const ZONA_OPC = ['PICKING', 'CONSOLIDADO', 'PTL', 'CHECKOUT', 'CALIDAD', 'ACO', 'DESPA', 'EXPORTACION', 'TIENDAS PROPIAS', 'DEPARTAMENTAL'];
const ORD_ZONA = ['PICKING', 'CONSOLIDADO', 'PTL', 'CHECKOUT', 'CALIDAD', 'ACO', 'DESPA', 'EXPORTACION', 'TIENDAS PROPIAS', 'DEPARTAMENTAL', 'SIN ASIGNAR'];
const hora = t => t ? new Date(t).toLocaleTimeString('es-PE', {hour:'2-digit', minute:'2-digit'}) : '';
const fechaHora = t => t ? new Date(t).toLocaleString('es-PE', {day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit'}) : '';

// ======================================================================
// Estado de la carga de ACO (lo comparten Supervisor y Escáner)
// ======================================================================
let CARGA = null;
async function leerCarga(){ CARGA = await rpc('aco_carga'); return CARGA; }
function avisoCarga(){
  const c = CARGA || {}, min = c.minutos ?? null;
  let cls = 'ok', ico = '🟢', txt;
  if (c.ultima == null){ cls = 'er'; ico = '🔴'; txt = '<b>Todavía no hay cargas de ACO.</b> Instala el agente en una PC de ACO (INSTALAR_ACO.bat).'; }
  else if (!c.conectadas){ cls = 'er'; ico = '🔴'; txt = `<b>Ninguna PC está actualizando ACO.</b> Última carga ${esc(fechaHora(c.ultima))} (hace ${min} min). Prende una PC con el agente o corre PROBAR_CARGA.`; }
  else if (min > 30){ cls = 'wa'; ico = '🟡'; txt = `<b>La carga está atrasada:</b> última ${esc(fechaHora(c.ultima))} (hace ${min} min). Revisa el log del agente.`; }
  else txt = `<b>Conectado · se actualiza cada 15 min</b> · última carga ${esc(hora(c.ultima))} (hace ${min} min) · ${esc(c.pc || '')} · ${c.conectadas} PC conectada(s)`;
  if (c.error) { cls = 'er'; ico = '🔴'; txt += ` · <b>la última carga falló:</b> ${esc(c.error)}`; }
  const est = c.cargando ? `🔄 Cargando en ${esc(c.cargando)}…` : c.pendiente ? '⏳ Carga pedida, esperando una PC…' : '';
  return `<div class="aviso ${cls}"><span>${ico}</span><span>${txt}</span><span class="sub" id="acoPedEst">${est}</span>
    ${APP.rol() !== 'aco_operario' ? `<button class="btn" data-x="pedir" style="margin-left:auto" ${c.pendiente || c.cargando ? 'disabled' : ''}>⟳ Pedir carga ahora</button>` : ''}</div>`;
}
async function pedirCarga(){
  try { await rpc('pedir_carga', {p_tarea: 'aco'}); await leerCarga(); if ($('#acoKpis')) pintarSup(); }
  catch(e){ alert(errTxt(e)); }
}

// ======================================================================
// SUPERVISOR
// ======================================================================
let B = [], IDX = new Map(), ULTIMA_CARGA = null, DESDE = null, T_SUP = null;
const F = {estado: 'RECIBIDO', canal: '', zona: 'ACO', q: ''};
const SEL = new Set();
const llego = b => b.zona === 'ACO' || b.zona === 'DESPA';

function armarSup(){
  $('#secAco').innerHTML = `<div class="pag">
    <div class="cabeza"><div><div class="sub">Crepier · DINET</div><h1>Avance de acondicionado</h1></div>
      <div class="acc"><button class="btn" data-x="corte">⬇ Exportar corte</button><button class="btn" data-x="escaneos">⬇ Descargar escaneos</button></div></div>
    <div id="acoCarga"></div><div id="acoAlerta"></div>
    <div class="kpis" id="acoKpis"></div>
    <div class="card" style="margin-bottom:12px">
      <div class="acc" style="justify-content:space-between;margin-bottom:10px"><h2>Avance por etapa <small>clic en un canal o cliente para abrirlo · clic en una OT para ver sus bultos</small></h2>
        <div class="acc"><label class="sub"><input type="checkbox" id="acoTodos" style="min-height:0"> ver canales que no pasan por VAS</label>
          <span class="acc" role="group" aria-label="Cifra"><button class="chip" data-cif="u" aria-pressed="true">Unidades</button><button class="chip" data-cif="b" aria-pressed="false">Bultos</button></span></div></div>
      <div class="tbl" style="max-height:600px"><table id="acoEtapas" class="td"></table></div></div>
    <div class="card"><h2>Bultos</h2>
      <div class="acc" style="margin-bottom:10px"><span id="acoChips" class="acc"></span>
        <select id="acoFCanal"></select><select id="acoFZona"></select>
        <input id="acoFBus" placeholder="Buscar EX, pedido o sucursal…" style="width:230px">
        <span style="margin-left:auto"></span>
        <button class="btn" data-x="deshacer" disabled>↶ Deshacer</button>
        <button class="btn pri" data-x="terminar" disabled>✔ Pasar a TERMINADO</button></div>
      <div class="tbl"><table id="acoTabla"></table></div>
      <div class="sub" style="margin-top:8px">Marca los RECIBIDOS que ya tienen cinta y pásalos a TERMINADO. "Deshacer" vuelve un paso atrás (pide motivo). Se muestran hasta 500 filas: usa los filtros.</div></div>
  </div>`;
  $('#acoFCanal').onchange = e => { F.canal = e.target.value; SEL.clear(); pintarSup(); };
  $('#acoFZona').onchange = e => { F.zona = e.target.value; SEL.clear(); pintarSup(); };
  $('#acoFBus').oninput = e => { F.q = e.target.value.trim().toUpperCase(); pintarTabla(); };
  $('#acoTodos').onchange = e => { ET.todos = e.target.checked; pintarEtapas(); };
}

async function cargarSup(forzar){
  await leerCarga();
  if (forzar || !B.length || CARGA.ultima !== ULTIMA_CARGA){          // hubo carga nueva del W4W: se baja todo
    const ahora = CARGA.ahora;
    B = await APP.todo(() => sb.rpc('aco_bultos').order('bulto'));   // Supabase da máx. 1000 filas por pedido: se pide por páginas
    IDX = new Map(B.map(b => [b.bulto, b]));
    ULTIMA_CARGA = CARGA.ultima; DESDE = ahora;
  } else {                                                             // si no, solo los estados que cambiaron
    const ahora = CARGA.ahora, cambios = await APP.todo(() => sb.rpc('aco_estados', {p_desde: DESDE}).order('bulto'));
    for (const c of cambios){ const b = IDX.get(c.bulto); if (b) Object.assign(b, c); }
    DESDE = ahora;
  }
  pintarSup();
}

function pintarSup(){
  if (!$('#acoKpis')) return;
  $('#acoCarga').innerHTML = avisoCarga();
  const canales = [...new Set(B.map(b => b.canal))].sort((a, b) => (a === 'SIN ASIGNAR') - (b === 'SIN ASIGNAR') || a.localeCompare(b));
  const zonas = ORD_ZONA.filter(z => B.some(b => b.zona === z));
  // alerta de maestros
  const sc = B.filter(b => b.canal === 'SIN ASIGNAR').length, sz = B.filter(b => b.zona === 'SIN ASIGNAR').length;
  $('#acoAlerta').innerHTML = '' && (sc || sz) ? `<div class="aviso wa">⚠️ <span>${sc ? `<b>${sc}</b> bultos sin canal` : ''}${sc && sz ? ' · ' : ''}${sz ? `<b>${sz}</b> bultos en ubicaciones sin zona` : ''}.</span><button class="btn" data-x="maestros" style="margin-left:auto">Ir a Maestros →</button></div>` : '';
  pintarEtapas();
  // filtros
  $('#acoFCanal').innerHTML = '<option value="">Todos los canales</option>' + canales.map(c => `<option ${c === F.canal ? 'selected' : ''}>${esc(c)}</option>`).join('');
  $('#acoFZona').innerHTML = '<option value="">Todas las zonas</option>' + zonas.map(z => `<option ${z === F.zona ? 'selected' : ''}>${esc(z)}</option>`).join('');
  pintarTabla();
}

// ---------- avance por etapa: Canal ▸ Cliente ▸ OT ----------
const ETAPAS = [['PICKING', 'Picking'], ['CONSOLIDADO', 'Consolidado'], ['PTL', 'PTL'], ['CHECKOUT', 'Checkout'], ['ESPERA', 'Esperando en ACON'], ['PISTOLEADO', 'Pistoleado en ACON']];
const ET = {cif: 'u', todos: false, abiertos: new Set(), cerrados: new Set()};
const etapaDe = b => b.zona === 'ACO' ? (b.estado === 'PENDIENTE' ? 'ESPERA' : 'PISTOLEADO') : b.zona;
function pintarEtapas(){
  const l = B.filter(b => ETAPAS.some(([k]) => k === etapaDe(b)) && (ET.todos || b.pasa_vas === 'Si'));
  const val = x => ET.cif === 'u' ? x.reduce((a, b) => a + (+b.unidades || 0), 0) : x.length;
  const celdas = x => ETAPAS.map(([k]) => { const v = val(x.filter(b => etapaDe(b) === k)); return `<td class="n ${k === 'ESPERA' ? 'hl' : ''}">${v ? nf.format(v) : '·'}</td>`; }).join('') + `<td class="n"><b>${nf.format(val(x))}</b></td>`;
const ORDC = ['Tiendas propias', 'Moderno', 'Outlet', 'e-Commerce', 'Marketplace', 'Traslado de tiendas', 'Institucional', 'Insumos', 'Copacker', 'Exportacion'];
  const grupos = (x, f, canal) => { const m = new Map(); x.forEach(b => { const k = f(b); if (!m.has(k)) m.set(k, []); m.get(k).push(b); });
    return [...m].sort((a, b) => canal ? ((ORDC.indexOf(a[0]) + 1 || 99) - (ORDC.indexOf(b[0]) + 1 || 99)) : String(a[0]).localeCompare(String(b[0]))); };   // como la tabla dinámica: canales en su orden, clientes y OTs A→Z
  // indicadores por etapa
  $('#acoKpis').innerHTML = ETAPAS.slice(0, 5).map(([k, t]) => { const x = l.filter(b => etapaDe(b) === k);
    return `<div class="kpi ${k === 'ESPERA' ? 'rec' : ''}"><div class="l">${t}</div><div class="v">${nf.format(val(x))}</div><div class="d">${nf.format(x.length)} bultos · ${nf.format(x.reduce((a, b) => a + (+b.unidades || 0), 0))} u.</div></div>`; }).join('');
  let h = '';
  for (const [c, lc] of grupos(l, b => b.canal_motivo, true)){
    const kc = 'c|' + c, ac = !ET.cerrados.has(kc);          // canales abiertos por defecto
    h += `<tr class="f0" data-ab="${esc(kc)}"><td><span class="cv">${ac ? '⊟' : '⊞'}</span>${esc(c)}</td><td></td><td></td>${celdas(lc)}</tr>`;
    if (!ac) continue;
    for (const [cl, lcl] of grupos(lc, b => b.cliente)){
      const kcl = kc + '|' + cl, acl = ET.abiertos.has(kcl);  // clientes cerrados por defecto
      h += `<tr class="ru" data-ab="${esc(kcl)}"><td></td><td><span class="cv">${acl ? '⊟' : '⊞'}</span>${esc(cl)}</td><td></td>${celdas(lcl)}</tr>`;
      if (!acl) continue;
      for (const [ot, lot] of grupos(lcl, b => b.pedidos))
        h += `<tr class="ot" data-ot="${esc(ot.split(', ')[0])}" title="Ver sus bultos abajo"><td></td><td></td><td><code>${esc(ot)}</code></td>${celdas(lot)}</tr>`;
    }
  }
  $('#acoEtapas').innerHTML = `<thead><tr><th>Canal</th><th>Cliente</th><th>Pedido</th>${ETAPAS.map(([, t]) => `<th class="n">${t}</th>`).join('')}<th class="n">Total</th></tr></thead><tbody>${h ||
    '<tr><td colspan="10" style="text-align:center;color:var(--mut);padding:18px">Sin bultos en estas etapas</td></tr>'}<tr class="tt"><td colspan="3">Total general</td>${celdas(l)}</tr></tbody>`;
}

function filtrados(conEstado = true){
  return B.filter(b => (!conEstado || F.estado === 'TODOS' || b.estado === F.estado) && (!F.canal || b.canal === F.canal) && (!F.zona || b.zona === F.zona)
    && (!F.q || (b.bulto + ' ' + b.pedidos + ' ' + b.cliente + ' ' + b.lpn_ejemplo).toUpperCase().includes(F.q)));
}
function pintarTabla(){
  const base = filtrados(false);
  $('#acoChips').innerHTML = ['RECIBIDO', 'PENDIENTE', 'TERMINADO', 'TODOS'].map(e =>
    `<button class="chip" data-est="${e}" aria-pressed="${F.estado === e}">${e[0] + e.slice(1).toLowerCase()} (${e === 'TODOS' ? base.length : base.filter(b => b.estado === e).length})</button>`).join('');
  const l = filtrados(), puede = F.estado === 'RECIBIDO' || F.estado === 'TERMINADO';
  [...SEL].forEach(k => { if (!l.some(b => b.bulto === k)) SEL.delete(k); });
  const todosSel = l.length > 0 && l.slice(0, 500).every(b => SEL.has(b.bulto));
  $('#acoTabla').innerHTML = `<thead><tr>${puede ? `<th><input type="checkbox" data-x="todos" ${todosSel ? 'checked' : ''} style="min-height:0"></th>` : ''}<th>Bulto</th><th>Estado</th><th>Canal</th><th>Sucursal</th><th>Pedido</th><th>Ubicación</th><th class="n">SKU</th><th class="n">Unid.</th><th>Recibido</th><th>Terminado</th></tr></thead><tbody>${
    l.slice(0, 500).map(b => `<tr>${puede ? `<td><input type="checkbox" data-sel="${esc(b.bulto)}" ${SEL.has(b.bulto) ? 'checked' : ''} style="min-height:0"></td>` : ''}
      <td><code>${esc(b.bulto)}</code></td><td><span class="tag ${b.estado}">${b.estado}</span></td><td>${esc(b.canal)}</td><td>${esc(b.cliente)}</td>
      <td>${esc(b.pedidos)}</td><td>${esc(b.ubicacion)}</td><td class="n">${b.skus}</td><td class="n">${nf.format(b.unidades)}</td>
      <td class="sub">${b.recibido_por ? esc(APP.aUsuario(b.recibido_por)) + ' ' + esc(hora(b.recibido_en)) : ''}</td>
      <td class="sub">${b.terminado_por ? esc(APP.aUsuario(b.terminado_por)) + ' ' + esc(hora(b.terminado_en)) : ''}</td></tr>`).join('')
    || '<tr><td colspan="11" style="text-align:center;color:var(--mut);padding:20px">Sin bultos con este filtro</td></tr>'}</tbody>`;
  const bt = $('[data-x=terminar]'), bd = $('[data-x=deshacer]');
  const selRec = [...SEL].filter(k => IDX.get(k)?.estado === 'RECIBIDO').length;
  bt.disabled = !selRec; bt.textContent = `✔ Pasar a TERMINADO${selRec ? ` (${selRec})` : ''}`;
  bd.disabled = !SEL.size; bd.textContent = `↶ Deshacer${SEL.size ? ` (${SEL.size})` : ''}`;
}

async function terminar(){
  const l = [...SEL].filter(k => IDX.get(k)?.estado === 'RECIBIDO');
  try { const n = await rpc('aco_terminar', {p_bultos: l}); SEL.clear(); await cargarSup(); toast(`${n} bulto(s) pasados a TERMINADO`); }
  catch(e){ alert(errTxt(e)); }
}
function deshacer(){
  const l = [...SEL];
  $('#dlgF').innerHTML = `<h2>Deshacer ${l.length} bulto(s)</h2><div class="sub">TERMINADO vuelve a RECIBIDO y RECIBIDO vuelve a PENDIENTE. Queda registrado.</div>
    <label>Motivo<input id="dMot" placeholder="Ej.: se escaneó por error"></label><div id="dMsg"></div>
    <div class="grp"><button class="pri" type="button" id="dOk">Deshacer</button><button value="no">Cancelar</button></div>`;
  $('#dlg').showModal();
  $('#dOk').onclick = async () => {
    try { await rpc('aco_deshacer', {p_bultos: l, p_motivo: $('#dMot').value}); $('#dlg').close(); SEL.clear(); await cargarSup(); }
    catch(e){ APP.msg('#dMsg', errTxt(e)); }
  };
}
function exportarCorte(){
  descargar(`corte_aco_${hoy()}.csv`, [['Bulto', 'LPN', 'Estado', 'Canal', 'Sucursal', 'Pedido(s)', 'Motivo', 'Zona', 'Ubicación', 'SKU', 'Unidades', 'Recibido por', 'Recibido', 'Terminado por', 'Terminado'],
    ...filtrados(false).map(b => [b.bulto, b.lpn_ejemplo, b.estado, b.canal, b.cliente, b.pedidos, b.motivo, b.zona, b.ubicacion, b.skus, b.unidades,
      APP.aUsuario(b.recibido_por), fechaHora(b.recibido_en), APP.aUsuario(b.terminado_por), fechaHora(b.terminado_en)])]);
}
function bajarEscaneos(){
  $('#dlgF').innerHTML = `<h2>Descargar escaneos</h2><div class="sub">Todos los escaneos (recibidos, repetidos, rechazados, terminados y deshechos) con quién y a qué hora.</div>
    <label>Desde<input type="date" id="eDe" value="${hoy()}"></label><label>Hasta<input type="date" id="eHa" value="${hoy()}"></label><div id="eMsg"></div>
    <div class="grp"><button class="pri" type="button" id="eOk">Descargar</button><button value="no">Cancelar</button></div>`;
  $('#dlg').showModal();
  $('#eOk').onclick = async () => {
    try {
      const d = await APP.todo(() => sb.rpc('aco_escaneos', {p_desde: $('#eDe').value, p_hasta: $('#eHa').value}).order('en'));
      if (!d.length) return APP.msg('#eMsg', 'No hay escaneos en esas fechas.');
      descargar(`escaneos_aco_${$('#eDe').value}_${$('#eHa').value}.csv`, [['Fecha y hora', 'Usuario', 'Código escaneado', 'Resultado', 'Mensaje', 'Bulto', 'Pedido(s)', 'Sucursal', 'Canal', 'Unidades', 'Zona', 'Estado actual'],
        ...d.map(x => [String(x.en).replace('T', ' ').slice(0, 19), APP.aUsuario(x.usuario), x.codigo, x.resultado, x.mensaje, x.bulto, x.pedidos, x.cliente, x.canal, x.unidades, x.zona, x.estado])]);
      $('#dlg').close();
    } catch(e){ APP.msg('#eMsg', errTxt(e)); }
  };
}
function toast(t){ let e = $('#acoToast'); if (!e){ e = document.createElement('div'); e.id = 'acoToast';
  e.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:#14202e;color:#fff;padding:10px 18px;border-radius:8px;z-index:9;transition:.25s';
  document.body.append(e); } e.textContent = t; e.style.opacity = 1; clearTimeout(e._t); e._t = setTimeout(() => e.style.opacity = 0, 2200); }

$('#secAco').addEventListener('click', e => {
  const x = e.target.closest('[data-x]')?.dataset.x;
  if (x === 'terminar') return terminar();
  if (x === 'deshacer') return deshacer();
  if (x === 'corte') return exportarCorte();
  if (x === 'escaneos') return bajarEscaneos();
  if (x === 'pedir') return pedirCarga();
  if (x === 'maestros') return document.querySelector('[data-t=Maestros]').click();
  const ab = e.target.closest('[data-ab]'); if (ab){ const k = ab.dataset.ab, S = k.split('|').length === 2 ? ET.cerrados : ET.abiertos; S.has(k) ? S.delete(k) : S.add(k); return pintarEtapas(); }
  const ot = e.target.closest('[data-ot]'); if (ot){ F.q = ot.dataset.ot.toUpperCase(); $('#acoFBus').value = ot.dataset.ot; F.canal = ''; F.zona = ''; F.estado = 'TODOS'; SEL.clear(); pintarSup(); return $('#acoTabla').scrollIntoView({behavior: 'smooth', block: 'center'}); }
  const cf = e.target.closest('[data-cif]'); if (cf){ ET.cif = cf.dataset.cif; document.querySelectorAll('#secAco [data-cif]').forEach(x => x.setAttribute('aria-pressed', x === cf)); return pintarEtapas(); }
  const ch = e.target.closest('[data-est]'); if (ch){ F.estado = ch.dataset.est; SEL.clear(); return pintarTabla(); }
});
$('#secAco').addEventListener('change', e => {
  if (e.target.dataset.sel){ e.target.checked ? SEL.add(e.target.dataset.sel) : SEL.delete(e.target.dataset.sel); return pintarTabla(); }
  if (e.target.dataset.x === 'todos'){ filtrados().slice(0, 500).forEach(b => e.target.checked ? SEL.add(b.bulto) : SEL.delete(b.bulto)); pintarTabla(); }
});

// ======================================================================
// ESCÁNER (PDA Zebra / celular): el lector escribe el código y da Enter
// ======================================================================
const COLA_KEY = 'aco_cola';
const leerCola = () => { try { return JSON.parse(localStorage.getItem(COLA_KEY) || '[]'); } catch { return []; } };
const guardarCola = c => { try { localStorage.setItem(COLA_KEY, JSON.stringify(c)); } catch {} };
const idLocal = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2));
let ULT = [], T_ESC = null, enviando = false;

function armarEsc(){
  $('#secEscaner').innerHTML = `<div class="pag">
    <div class="esc-cab"><div style="font:700 17px 'Space Grotesk',sans-serif">Recepción ACO</div>
      <div style="font-size:12px;opacity:.85">👤 ${esc(APP.usuario())} · ${esc(new Date().toLocaleDateString('es-PE'))}</div>
      <div class="cont"><div><b id="escMios">–</b><span>Recibí hoy</span></div><div><b id="escPend">–</b><span>Por recibir en ACO</span></div></div></div>
    <form class="lector" id="escForm" autocomplete="off"><input id="escIn" placeholder="Escanea la etiqueta EX" inputmode="none" autocapitalize="characters" spellcheck="false"><button type="submit" aria-label="Enviar">➜</button></form>
    <div class="acc" style="margin-top:8px"><button class="btn" type="button" id="escCamBtn">📷 Escanear con la cámara</button>
      <span class="sub">o toca dos veces el campo para escribir el código</span></div>
    <div id="escCam" hidden style="margin-top:10px"><div id="escCamVista" style="width:100%;border-radius:12px;overflow:hidden;background:#000"></div>
      <div class="acc" style="margin-top:6px;justify-content:space-between"><span class="sub" id="escCamMsg">Apunta al código de barras de la etiqueta</span><button class="btn" type="button" id="escCamCerrar">✕ Cerrar cámara</button></div></div>
    <div id="escCola"></div>
    <div id="escRes" class="res idle">Pistolea un bulto.<br>Aquí verás a qué canal y sucursal va.</div>
    <div class="card ult" style="margin-top:12px"><h2 style="margin-bottom:6px">Últimos escaneos</h2><div id="escUlt"><div class="sub">Todavía nada</div></div></div>
    <div id="escCarga" style="margin-top:12px"></div>
  </div>`;
  const inp = $('#escIn');
  $('#escForm').onsubmit = e => { e.preventDefault(); const v = inp.value.trim().toUpperCase(); inp.value = ''; if (v) escanear(v); inp.focus(); };
  $('#escCamBtn').onclick = abrirCamara;
  $('#escCamCerrar').onclick = cerrarCamara;
  inp.addEventListener('dblclick', () => { inp.setAttribute('inputmode', 'text'); inp.blur(); inp.focus(); });
  // el foco vuelve solo al campo (para que el lector siempre escriba ahí)
  inp.addEventListener('blur', () => setTimeout(() => { if (APP.pestana() === 'Escaner' && !CAM && !$('#dlg').open && document.activeElement?.tagName !== 'INPUT') inp.focus(); }, 300));
}
// ---------- cámara del celular (lee códigos de barras y QR) ----------
let CAM = null, ULT_CAM = {cod: '', t: 0};
const cargarLib = () => window.Html5Qrcode ? Promise.resolve() : new Promise((ok, mal) => {
  const sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js';
  sc.onload = ok; sc.onerror = () => mal(new Error('No se pudo cargar el lector de la cámara (revisa internet)')); document.head.append(sc); });
async function abrirCamara(){
  if (CAM) return;
  $('#escCam').hidden = false; $('#escCamMsg').textContent = 'Abriendo cámara…';
  try {
    await cargarLib();
    const F = Html5QrcodeSupportedFormats;
    CAM = new Html5Qrcode('escCamVista', {formatsToSupport: [F.CODE_128, F.CODE_39, F.EAN_13, F.QR_CODE, F.DATA_MATRIX], experimentalFeatures: {useBarCodeDetectorIfSupported: true}, verbose: false});
    await CAM.start({facingMode: 'environment'}, {fps: 10, qrbox: (w, h) => ({width: Math.min(w * 0.9, 420), height: Math.min(h * 0.45, 180)})}, cod => {
      cod = String(cod).trim().toUpperCase();
      const ahora = Date.now();
      if (cod === ULT_CAM.cod && ahora - ULT_CAM.t < 3000) return;   // la misma etiqueta sigue frente a la cámara
      ULT_CAM = {cod, t: ahora}; escanear(cod);
    }, () => {});
    $('#escCamMsg').textContent = 'Apunta al código de barras de la etiqueta';
    $('#escCamBtn').hidden = true;
  } catch(e){
    $('#escCamMsg').textContent = /Permission|NotAllowed/i.test(e?.name + e?.message) ? 'Sin permiso para usar la cámara: actívalo en el candado de la barra de direcciones.' : (e?.message || String(e));
    CAM = null;
  }
}
async function cerrarCamara(){
  try { if (CAM) { await CAM.stop(); CAM.clear(); } } catch {}
  CAM = null; if ($('#escCam')) { $('#escCam').hidden = true; $('#escCamBtn').hidden = false; $('#escIn')?.focus(); }
}

function bip(ok){
  try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain();
    o.frequency.value = ok ? 1200 : 300; o.connect(g); g.connect(a.destination); g.gain.value = .15; o.start(); o.stop(a.currentTime + (ok ? .12 : .4)); } catch {}
  try { navigator.vibrate?.(ok ? 60 : [120, 80, 120]); } catch {}
}
const TXT = {RECIBIDO: ['ok', '✅ RECIBIDO'], REPETIDO: ['wa', '⚠️ Ya escaneado'], NO_EXISTE: ['er', '⛔ No encontrado'], NO_EN_ACO: ['er', '⛔ No está en ACO'],
             DESPACHADO: ['er', '⛔ Ya despachado'], USA_EX: ['er', '⛔ Escanea la etiqueta EX']};
function mostrarRes(cod, r){
  const [cls, tit] = TXT[r.resultado] || ['er', r.resultado];
  $('#escRes').className = 'res ' + cls;
  $('#escRes').innerHTML = `<div class="h">${tit}</div><div><code style="font-size:15px">${esc(cod)}</code></div>
    ${r.canal ? `<div class="canal">${esc(r.canal)}</div>` : ''}
    ${r.cliente ? `<dl><dt>Sucursal</dt><dd>${esc(r.cliente)}</dd><dt>Pedido</dt><dd>${esc(r.pedidos)}</dd><dt>Contenido</dt><dd>${r.skus} SKU · ${nf.format(r.unidades)} unid.</dd><dt>Ubicación</dt><dd>${esc(r.ubicacion)} (${esc(r.zona)})</dd></dl>` : ''}
    ${r.mensaje ? `<p style="margin:10px 0 0">${esc(r.mensaje)}</p>` : ''}`;
  ULT.unshift({cod, res: r.resultado, cls}); ULT = ULT.slice(0, 8);
  $('#escUlt').innerHTML = ULT.map(u => `<div class="it"><code>${esc(u.cod)}</code><span class="tag ${u.cls === 'ok' ? 'RECIBIDO' : u.cls === 'wa' ? 'PENDIENTE' : ''}" style="${u.cls === 'er' ? 'background:var(--err-bg);color:var(--err)' : ''}">${esc((TXT[u.res] || [, u.res])[1].replace(/^\S+ /, ''))}</span></div>`).join('');
  bip(cls === 'ok');
}
async function escanear(cod){
  const item = {cod, id: idLocal()};
  try {
    const r = await rpc('aco_escanear', {p_codigo: cod, p_id_local: item.id});
    mostrarRes(cod, r); contadores();
  } catch(e){
    if (/fetch|network|Failed|conexi/i.test(e?.message || String(e))){   // sin wifi: a la cola
      const c = leerCola(); c.push(item); guardarCola(c); pintarCola();
      $('#escRes').className = 'res wa'; $('#escRes').innerHTML = `<div class="h">📶 Sin conexión</div><div><code>${esc(cod)}</code></div><p>Guardado en este equipo. Se enviará solo cuando vuelva la señal.</p>`; bip(false);
    } else { $('#escRes').className = 'res er'; $('#escRes').innerHTML = `<div class="h">⛔ Error</div><p>${esc(errTxt(e))}</p>`; bip(false); }
  }
}
function pintarCola(){ const n = leerCola().length; $('#escCola').innerHTML = n ? `<div class="cola">📶 <b>${n}</b> escaneo(s) guardados sin conexión: se enviarán solos.</div>` : ''; }
async function enviarCola(){
  if (enviando) return; const c = leerCola(); if (!c.length) return;
  enviando = true;
  try { while (c.length){ const it = c[0]; const r = await rpc('aco_escanear', {p_codigo: it.cod, p_id_local: it.id}); c.shift(); guardarCola(c); ULT.unshift({cod: it.cod, res: r.resultado, cls: (TXT[r.resultado] || ['er'])[0]}); } }
  catch {} finally { enviando = false; pintarCola(); }
}
async function contadores(){
  try { const c = await rpc('aco_contadores'); $('#escMios').textContent = nf.format(c.mios_hoy); $('#escPend').textContent = nf.format(c.pendientes_aco); } catch {}
}

$('#secEscaner').addEventListener('click', e => { if (e.target.closest('[data-x=pedir]')) pedirCarga().then(() => { $('#escCarga').innerHTML = avisoCarga(); }); });

// ======================================================================
// MAESTROS
// ======================================================================
function armarMae(){
  $('#secMaestros').innerHTML = `<div class="pag">
    <div class="cabeza"><div><div class="sub">El W4W no trae canal ni zona: salen de estas dos tablas. Lo que cambies aquí se aplica al instante.</div><h1>Maestros de acondicionado</h1></div></div>
    <div class="grid2" style="align-items:start">
      <div class="card"><h2>Clientes → Canal <small>cliente + tipo de pedido (OT / PVC)</small></h2>
        <div class="acc" style="margin-bottom:8px"><button class="chip" data-mf="SIN" aria-pressed="true">Sin asignar</button><button class="chip" data-mf="TODOS" aria-pressed="false">Todos</button>
          <input id="maeBus" placeholder="Buscar cliente…" style="margin-left:auto;width:200px"></div>
        <div class="tbl"><table id="maeCan"></table></div>
        <div class="sub" style="margin-top:8px">"(regla)" = canal puesto por regla automática (Ripley, Oechsle, Saga, Crepier/Concept/Outlet, Cliente genérico). Si eliges uno, queda fijo en el maestro.</div></div>
      <div class="card"><h2>Ubicaciones → Zona <small>por prefijo · gana el más largo</small></h2>
        <div class="tbl" style="max-height:420px"><table id="maeZon"></table></div>
        <form class="acc" id="maeAdd" style="margin-top:10px"><input name="p" placeholder="Prefijo, ej. B6.CN.VE" required style="width:170px">
          <select name="z">${ZONA_OPC.map(z => `<option>${z}</option>`).join('')}</select><button class="btn pri">+ Agregar</button></form>
        <div class="sub" style="margin-top:6px">Ej.: el prefijo <code>B6.DESPA</code> agrupa B6.DESPA.01, .02… en DESPA. Lo no asignado sale como SIN ASIGNAR.</div></div>
    </div></div>`;
  $('#maeBus').oninput = pintarMae;
  $('#maeAdd').onsubmit = async e => { e.preventDefault(); await guardarZona(e.target.p.value, e.target.z.value); e.target.reset(); };
}
let MAE = {can: [], zon: [], filtro: 'SIN'};
async function cargarMae(){
  try { [MAE.can, MAE.zon] = await Promise.all([APP.todo(() => sb.rpc('aco_canales')), APP.todo(() => sb.rpc('aco_zonas'))]); pintarMae(); }
  catch(e){ $('#maeCan').innerHTML = `<tr><td>${esc(errTxt(e))}</td></tr>`; }
}
function pintarMae(){
  const q = ($('#maeBus')?.value || '').trim().toUpperCase();
  document.querySelectorAll('#secMaestros [data-mf]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mf === MAE.filtro));
  const l = MAE.can.filter(c => (MAE.filtro === 'TODOS' || c.canal === 'SIN ASIGNAR') && (!q || c.cliente.toUpperCase().includes(q)));
  const opc = v => `<option value="">${v === 'SIN ASIGNAR' ? 'SIN ASIGNAR' : '(regla)'}</option>` + [...new Set([...CANAL_OPC, v].filter(x => x && x !== 'SIN ASIGNAR'))].map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('') + '<option value="__otro">Otro…</option>';
  $('#maeCan').innerHTML = `<thead><tr><th>Cliente (sucursal)</th><th>Tipo</th><th class="n">Bultos</th><th>Canal</th></tr></thead><tbody>${
    l.map(c => `<tr style="${c.canal === 'SIN ASIGNAR' ? 'background:#fff8e8' : ''}"><td>${esc(c.cliente)}</td><td>${esc(c.tipo)}</td><td class="n">${c.bultos}</td>
      <td><select data-cli="${esc(c.cliente)}" data-tipo="${esc(c.tipo)}">${c.en_maestro ? opc(c.canal) : opc(c.canal === 'SIN ASIGNAR' ? 'SIN ASIGNAR' : '').replace('(regla)', '(regla) ' + esc(c.canal))}</select></td></tr>`).join('')
    || '<tr><td colspan="4" style="text-align:center;color:var(--ter);padding:18px">✔ Todos los clientes tienen canal</td></tr>'}</tbody>`;
  $('#maeZon').innerHTML = `<thead><tr><th>Prefijo</th><th>Zona</th><th class="n">Bultos</th><th></th></tr></thead><tbody>${
    MAE.zon.map(z => `<tr style="${z.en_maestro ? '' : 'background:#fff8e8'}"><td><code>${esc(z.prefijo)}</code></td>
      <td><select data-pref="${esc(z.prefijo)}">${z.en_maestro ? '' : '<option value="" selected>SIN ASIGNAR</option>'}${[...new Set([...ZONA_OPC, z.en_maestro ? z.zona : ''])].filter(Boolean).map(o => `<option ${z.en_maestro && o === z.zona ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></td>
      <td class="n">${z.bultos}</td><td>${z.en_maestro ? `<button class="btn" data-borrar="${esc(z.prefijo)}" title="Quitar">✕</button>` : ''}</td></tr>`).join('')}</tbody>`;
}
async function guardarZona(p, z){ try { await rpc('aco_zona_guardar', {p_prefijo: p, p_zona: z}); toast('Guardado'); await cargarMae(); B = []; } catch(e){ alert(errTxt(e)); } }
$('#secMaestros').addEventListener('click', e => {
  const f = e.target.closest('[data-mf]'); if (f){ MAE.filtro = f.dataset.mf; return pintarMae(); }
  const b = e.target.closest('[data-borrar]'); if (b && confirm(`¿Quitar el prefijo ${b.dataset.borrar}? Sus bultos quedarán SIN ASIGNAR.`)) guardarZona(b.dataset.borrar, '');
});
$('#secMaestros').addEventListener('change', async e => {
  const s = e.target;
  if (s.dataset.cli !== undefined){
    let v = s.value; if (v === '__otro'){ v = (prompt('Nombre del canal nuevo:') || '').trim().toUpperCase(); if (!v) return pintarMae(); }
    try { await rpc('aco_canal_guardar', {p_cliente: s.dataset.cli, p_tipo: s.dataset.tipo, p_canal: v}); toast('Guardado'); await cargarMae(); B = []; } catch(err){ alert(errTxt(err)); }
  }
  if (s.dataset.pref !== undefined && s.value) guardarZona(s.dataset.pref, s.value);
});

// ======================================================================
// API para el armazón
// ======================================================================
const armados = {};
window.ACO = {async mostrar(t){
  clearInterval(T_SUP); clearInterval(T_ESC);
  if (t !== 'Escaner') cerrarCamara();
  if (t === 'Aco'){
    if (!armados.Aco){ armarSup(); armados.Aco = 1; }
    try { await cargarSup(!B.length); } catch(e){ $('#acoKpis').innerHTML = `<div class="aviso er">${esc(errTxt(e))}</div>`; }
    T_SUP = setInterval(() => { if (APP.pestana() === 'Aco') cargarSup().catch(() => {}); }, 15000);   // estados cada 15 s; todo solo si hubo carga nueva
  }
  if (t === 'Escaner'){
    if (!armados.Escaner){ armarEsc(); armados.Escaner = 1; }
    $('#escIn').focus(); pintarCola(); contadores(); enviarCola();
    leerCarga().then(() => { $('#escCarga').innerHTML = avisoCarga(); }).catch(() => {});
    T_ESC = setInterval(() => { if (APP.pestana() !== 'Escaner') return; enviarCola(); contadores(); leerCarga().then(() => { $('#escCarga').innerHTML = avisoCarga(); }).catch(() => {}); }, 20000);
  }
  if (t === 'Maestros'){ if (!armados.Maestros){ armarMae(); armados.Maestros = 1; } cargarMae(); }
}};
}
