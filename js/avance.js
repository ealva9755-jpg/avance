// ============ pestaña Avance (diseño A) ============
{
// ============ canales: qué etapas aplican (tabla de canales de Mario) ============
const CANALES = {
  'Tiendas propias':{pts:1, co:1, vas:1}, 'Moderno':{co:1, vas:1}, 'Marketplace':{co:1}, 'Outlet':{co:1, vas:1},
  'e-Commerce':{co:1, vas:1}, 'Traslado de tiendas':{co:1}, 'Institucional':{}, 'Insumos':{}, 'Copacker':{}, 'Exportacion':{}};
let OTS = [], ACT = null, CARGADO = false, TIMER = null;
const fh = s => s ? `${s.slice(8,10)}/${s.slice(5,7)} ${s.slice(11,16)}` : '';
async function cargar(){
  try {
    const rows = await APP.todo(() => APP.sb.from('reporte_avance').select('*').gte('fecha', APP.masDias(null, -40)).order('fecha').order('pedido').order('estatus').order('ventana'));
    const {data:u} = await APP.sb.from('ultima_actualizacion').select('*');
    ACT = u?.[0] || null;
    OTS = rows.map(o => ({ot:o.pedido || '(sin OT)', fecha:o.fecha, canal:o.canal, motivo:o.motivo || '(sin motivo)', zona:o.zona || '(sin zona)', cliente:o.cliente,
      ventana:o.ventana, hora:o.hora || '', ruta:o.ruta || '', est:o.estatus, u:+o.unidades||0, lib:+o.liberacion||0, pick:+o.picking||0, cortos:+o.cortos||0,
      pts:+o.pts||0, co:+o.checkout||0, vas:+o.vas||0, liq:+o.liquidacion||0, desp:+o.despacho||0, hp:o.ult_picking || ''}));
    const sel = $('#fFecha'), prev = sel.value, fechas = [...new Set(OTS.map(o => o.fecha))].sort().reverse(), h = APP.hoy();
    sel.innerHTML = '<option value="">Todas</option>' + fechas.map(f => `<option value="${esc(f)}">${esc(APP.dia(f))}/${f.slice(0,4)}</option>`).join('');
    sel.value = CARGADO && (prev === '' || fechas.includes(prev)) ? prev : (fechas.includes(h) ? h : (fechas.find(f => f <= h) || fechas[0] || ''));
    CARGADO = true; fresca(); pintar();
  } catch(e){ $('#fresca').innerHTML = `<span class="pt" style="background:var(--bad)"></span><div><div class="sub">No se pudo cargar la data</div><b>${esc(APP.errTxt(e))}</b></div>`; }
}
// ============ estado ============
const {$, esc, nf, descargar} = APP;
const ESTATUS = ['Atendido','No atendido','Adicional','Programado'];
const S = {zona:'Todos', agr:'c', motivo:false, cif:'p', ocultas:new Set(['desp']), calc:'u', est:new Set(ESTATUS), abiertos:new Set(), todo:false};
const ETAPAS = [ // clave, título, denominador "etapa anterior", campo de paso
  ['lib','Liberado','u',null], ['pick','Picking','lib',null], ['pts','PTS','pick','pts'], ['co','Check Out','pick','co'],
  ['vas','VAS','co','vas'], ['liq','Liquidado','vas',null], ['desp','Despacho','liq',null]];
const niveles = () => ['canal', ...(S.motivo ? ['motivo'] : []), ...(S.agr==='cz' ? ['zona','cliente'] : [])];

// ============ cálculo ============
const suma = l => l.reduce((g, o) => { for (const k of ['u','lib','pick','cortos','pts','co','vas','liq','desp']) g[k] += o[k];
  g.ots.add(o.ot); if (o.hp > g.hp) g.hp = o.hp; g.canales.add(o.canal); return g; },
  {u:0,lib:0,pick:0,cortos:0,pts:0,co:0,vas:0,liq:0,desp:0,ots:new Set(),hp:'',canales:new Set()});
const aplica = (g, paso) => !paso || [...g.canales].some(c => (CANALES[c] || {})[paso]);
function denom(g, clave){ // "sobre etapa anterior": el paso previo que sí aplica
  if (S.calc === 'u') return g.u;
  let d = ETAPAS.find(e => e[0]===clave)[2];
  while (d !== 'u' && d !== 'lib' && d !== 'pick' && !aplica(g, ETAPAS.find(e => e[0]===d)[3])) d = ETAPAS.find(e => e[0]===d)[2];
  return g[d];
}
const color = p => p >= .9 ? 'var(--ok)' : p >= .6 ? 'var(--mid)' : 'var(--bad)';
function celdaPct(g, clave, paso){
  if (!aplica(g, paso)) return `<td><span class="na">—</span></td>`;
  const d = denom(g, clave), p = d ? g[clave]/d : 0, ok = p >= .9;
  const tx = ok ? 'var(--ink)' : color(p), br = ok ? '#c9d2de' : color(p);
  const pct = `<span class="pct" style="color:${tx}">${Math.round(p*100)} %</span>`, num = nf.format(g[clave]);
  const cifra = S.cif==='p' ? pct : S.cif==='n' ? `<span style="color:${tx};font-weight:600">${num}</span>` : `${pct}<span class="sub"> · ${num}</span>`;
  return `<td title="${esc(num)} de ${esc(nf.format(d))}">${cifra}<div class="bar"><i style="width:${Math.min(100,p*100).toFixed(0)}%;background:${br}"></i></div></td>`;
}
const vis = k => !S.ocultas.has(k);
const celdas = g => `<td>${nf.format(g.ots.size)}</td><td>${nf.format(g.u)}</td>` + ETAPAS.filter(e => vis(e[0])).map(([k,,,paso]) => celdaPct(g,k,paso)).join('') +
  (vis('cortos') ? `<td class="${g.cortos?'cor':''}">${g.cortos ? nf.format(g.cortos) : '—'}</td>` : '') + (vis('hp') ? `<td class="sub">${esc(fh(g.hp))}</td>` : '') +
  `<td style="text-align:center"><button class="otb" data-ot="1" aria-label="Ver OTs"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 3h10M2 7h10M2 11h6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>OTs</button></td>`;

function filtradas(){
  const f = $('#fFecha').value, b = $('#fBus').value.trim().toUpperCase();
  return OTS.filter(o => (!f || o.fecha===f) && S.est.has(o.est) && (S.zona==='Todos' || o.zona===S.zona)
    && (!b || (o.cliente || '').toUpperCase().includes(b) || o.ot.toUpperCase().includes(b)));
}
function grupos(lista, niveles){
  const m = new Map(); for (const o of lista){ const k = o[niveles[0]]; if (!m.has(k)) m.set(k, []); m.get(k).push(o); }
  const orden = niveles[0]==='zona' ? ['Lima','Provincia'] : niveles[0]==='canal' ? Object.keys(CANALES) : [];
  return [...m.entries()].sort((a,b) => (orden.indexOf(a[0])+1||99) - (orden.indexOf(b[0])+1||99) || a[0].localeCompare(b[0]));
}
const flecha = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
let FILAS = {};   // id de fila -> {titulo, lista}
function pintar(){
  const lista = filtradas(), niv = niveles(), out = []; FILAS = {}; let id = 0;
  (function nivel(l, d, ruta){
    for (const [k, sub] of grupos(l, niv.slice(d))){
      const key = ruta + '|' + k, g = suma(sub), hoja = d === niv.length-1, ab = S.todo || S.abiertos.has(key);
      const fid = 'f' + (id++); FILAS[fid] = {titulo:k, ruta:key.slice(1).split('|').join(' · '), lista:sub};
      const etiqueta = niv[d]==='zona' ? `<span class="zona">${esc(k)}</span>` : niv[d]==='motivo' ? `<span class="mot">${esc(k)}</span>` : esc(k);
      const tog = hoja ? '<span style="display:inline-block;width:26px"></span>' : `<button class="tg" data-k="${esc(key)}" aria-expanded="${ab}" aria-label="${ab?'Cerrar':'Abrir'} ${esc(k)}">${flecha}</button>`;
      out.push(`<tr class="n${hoja && d>0 ? 'x' : d} clic" data-f="${fid}" ${hoja ? '' : `data-k="${esc(key)}"`}><td style="padding-left:${18 + d*22}px">${tog}${etiqueta}</td>${celdas(g)}</tr>`);
      if (!hoja && ab) nivel(sub, d+1, key);
    }
  })(lista, 0, '');
  const G = suma(lista);
  $('#tabla').innerHTML = `<thead><tr><th>${niv.map(x => ({canal:'Canal',motivo:'Motivo',zona:'Zona',cliente:'Cliente'})[x]).join(' / ')}</th><th>OTs</th><th>Unidades</th>${ETAPAS.filter(e => vis(e[0])).map(e=>`<th>${e[1]}</th>`).join('')}${vis('cortos')?'<th>Cortos</th>':''}${vis('hp')?'<th>Últ. picking</th>':''}<th style="text-align:center">Detalle</th></tr></thead>
    <tbody>${out.join('') || '<tr><td colspan="20" style="text-align:center;color:var(--mut);padding:30px">No hay OTs con estos filtros</td></tr>'}</tbody>
    ${lista.length ? `<tfoot><tr class="tot clic" data-f="tot"><td>Total</td>${celdas(G)}</tr></tfoot>` : ''}`;
  FILAS.tot = {titulo:'Todas las OTs', ruta:'Todas las OTs', lista};
  $('#tit').textContent = (S.agr==='c' ? 'Resumen por canal' : 'Por canal y zona') + (S.motivo ? ', con motivo' : '');
  $('#nota').textContent = S.calc==='u' ? '% sobre unidades programadas' : '% sobre la etapa anterior que aplica (como el Excel)';
  const pc = (a,b) => b ? Math.round(a/b*100)+' %' : '—';
  $('#kpis').innerHTML = [['OTs programadas', nf.format(G.ots.size), 'según filtros'],['Unidades', nf.format(G.u), nf.format(G.lib)+' liberadas'],
    ['Fill rate picking', pc(G.pick,G.u), nf.format(G.pick)+' pickeadas'],['Liquidado', pc(G.liq,G.u), nf.format(G.liq)+' unidades'],['Cortos', nf.format(G.cortos), pc(G.cortos,G.u)+' de lo programado']]
    .map(([t,v,s]) => `<div class="kpi"><div class="sub">${t}</div><b>${v}</b><div class="sub">${s}</div></div>`).join('');
}

// ============ panel de OTs ============
const colEst = {Atendido:'#e3f3ea;color:#1e7d4f','No atendido':'#fde3e1;color:#c5221f',Adicional:'#fff1d6;color:#8a5a00',Programado:'#e8eefb;color:#1f3864'};
let PANEL = null;
function abrirPanel(f){
  const d = FILAS[f]; if (!d) return; PANEL = d; const g = suma(d.lista);
  $('#pSub').textContent = 'Detalle de OTs'; $('#pTit').textContent = d.ruta;
  $('#pRes').textContent = `${nf.format(g.ots.size)} OTs · ${nf.format(g.u)} unidades · ${nf.format(g.cortos)} cortos`;
  const pct = (a,b) => b ? Math.round(a/b*100)+' %' : '—';
  $('#pTabla').innerHTML = `<thead><tr><th>OT</th><th class="l">Motivo</th><th class="l">Cliente</th><th class="l">Zona</th><th class="l">Ventana</th><th>Hora carga</th><th class="l">Estatus</th><th>Unidades</th><th>Liberado</th><th>Picking</th><th>Cortos</th><th>Check Out</th><th>VAS</th><th>Liquidado</th><th>Avance</th><th>Últ. picking</th></tr></thead><tbody>${
    d.lista.slice().sort((a,b) => a.hora.localeCompare(b.hora) || a.ot.localeCompare(b.ot)).map(o => { const c = CANALES[o.canal] || {};
      return `<tr><td><b>${esc(o.ot)}</b></td><td style="text-align:left" class="sub">${esc(o.motivo)}</td><td style="text-align:left">${esc(o.cliente)}</td><td style="text-align:left">${esc(o.zona)}</td><td style="text-align:left">${esc(o.ventana)}</td><td>${esc(o.hora)}</td>
      <td style="text-align:left"><span class="est" style="background:${colEst[o.est]}">${esc(o.est)}</span></td><td>${nf.format(o.u)}</td><td>${nf.format(o.lib)}</td><td>${nf.format(o.pick)}</td>
      <td class="${o.cortos?'cor':''}">${o.cortos||'—'}</td><td>${c.co ? nf.format(o.co) : '<span class="na">—</span>'}</td><td>${c.vas ? nf.format(o.vas) : '<span class="na">—</span>'}</td><td>${nf.format(o.liq)}</td>
      <td><span class="pct" style="color:${color(o.u ? o.pick/o.u : 0)}">${pct(o.pick,o.u)}</span></td><td>${esc(fh(o.hp))}</td></tr>`; }).join('')}</tbody>`;
  $('#velo').hidden = $('#panel').hidden = false; $('#pCerrar').focus();
}
const cerrarPanel = () => { $('#velo').hidden = $('#panel').hidden = true; PANEL = null; };

// ============ exportar (funciona al abrir el archivo en el navegador) ============
const filasOT = l => [['OT','Fecha','Canal','Motivo','Zona','Cliente','Ventana','Hora carga','Estatus','Unidades','Liberado','Picking','Cortos','PTS','Check Out','VAS','Liquidado','Despacho','Últ. picking'],
  ...l.map(o => [o.ot,o.fecha,o.canal,o.motivo,o.zona,o.cliente,o.ventana,o.hora,o.est,o.u,o.lib,o.pick,o.cortos,o.pts,o.co,o.vas,o.liq,o.desp,fh(o.hp)])];

// ============ controles ============
function seg(sel, ops, clave){
  $(sel).innerHTML = ops.map(([v,t]) => `<button data-v="${v}" aria-pressed="${S[clave]===v}">${t}</button>`).join('');
  $(sel).onclick = e => { const b = e.target.closest('button'); if (!b) return; S[clave] = b.dataset.v;
    $(sel).querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x===b)); pintar(); };
}
seg('#sAgr', [['c','Solo canal'],['cz','Canal › Zona']], 'agr');
// en Canal › Zona: abrir todo lo que está antes de la zona (canal y motivo), zonas cerradas
function abrirHastaZona(){
  S.todo = false; S.abiertos.clear();   // todo cerrado: se abre al presionar ⌄
}
$('#sAgr').addEventListener('click', () => { abrirHastaZona(); pintar(); });
$('#cMot').onchange = e => { S.motivo = e.target.checked; abrirHastaZona(); pintar(); };
seg('#sCalc', [['u','sobre unidades'],['ant','sobre etapa anterior']], 'calc');
seg('#sCif', [['p','%'],['n','Unidades'],['pn','Ambos']], 'cif');
const COLS = [...ETAPAS.map(e => [e[0], e[1]]), ['cortos','Cortos'], ['hp','Últ. picking']];
$('#cCols').innerHTML = COLS.map(([k,t]) => `<label><input type="checkbox" data-c="${k}" ${S.ocultas.has(k)?'':'checked'}> ${t}</label>`).join('');
$('#cCols').onchange = e => { const k = e.target.dataset.c; e.target.checked ? S.ocultas.delete(k) : S.ocultas.add(k); pintar(); };
$('#fEst').innerHTML = ESTATUS.map(s => `<button class="chip" data-e="${s}" aria-pressed="true">${s}</button>`).join('');
$('#fEst').onclick = e => { const b = e.target.closest('button'); if (!b) return; const s = b.dataset.e;
  S.est.has(s) ? S.est.delete(s) : S.est.add(s); b.setAttribute('aria-pressed', S.est.has(s)); pintar(); };
$('#fFecha').onchange = pintar;
let tm; $('#fBus').oninput = () => { clearTimeout(tm); tm = setTimeout(pintar, 200); };
$('#bAbrir').onclick = () => { S.todo = true; pintar(); };
$('#bCerrar').onclick = () => { S.todo = false; S.abiertos.clear(); pintar(); };
$('#bXls').onclick = () => descargar(`avance_${$('#fFecha').value || 'todas'}.csv`, filasOT(filtradas()));
$('#pXls').onclick = () => PANEL && descargar(`ots_${PANEL.titulo.replace(/\W+/g,'_')}.csv`, filasOT(PANEL.lista));
function alternar(k){
    if (S.todo){ S.todo = false; document.querySelectorAll('.tg[aria-expanded=true]').forEach(x => S.abiertos.add(x.dataset.k)); }
    S.abiertos.has(k) ? S.abiertos.delete(k) : S.abiertos.add(k); pintar(); }
$('#tabla').onclick = e => {
  const tr = e.target.closest('tr.clic'); if (!tr) return;
  if (e.target.closest('[data-ot]') || !tr.dataset.k) abrirPanel(tr.dataset.f);   // botón OTs, o fila sin nivel debajo
  else alternar(tr.dataset.k);
};
$('#tabla').oncontextmenu = e => { const tr = e.target.closest('tr.clic'); if (!tr) return; e.preventDefault(); abrirPanel(tr.dataset.f); };
$('#velo').onclick = cerrarPanel; $('#pCerrar').onclick = cerrarPanel;
document.addEventListener('keydown', e => { if (e.key === 'Escape') cerrarPanel(); });
// abierto por defecto el primer nivel (canales muestran Lima / Provincia)
function fresca(){
  if (!ACT?.actualizado){ $('#fresca').innerHTML = '<span class="pt" style="background:var(--mut)"></span><div><div class="sub">Data del W4W</div><b>sin cargas registradas</b></div>'; return; }
  const ult = ACT.actualizado.replace(' ', 'T'), min = Math.round((new Date() - new Date(ult)) / 60000), viejo = min > 90;
  const dias = ACT.desde && ACT.hasta ? Math.round((new Date(ACT.hasta) - new Date(ACT.desde)) / 86400000) + 1 : null;
  const hace = min < 60 ? `hace ${min} min` : min < 1440 ? `hace ${Math.floor(min/60)} h ${min%60} min` : `hace ${Math.floor(min/1440)} día(s)`;
  $('#fresca').innerHTML = `<span class="pt" style="background:${viejo ? 'var(--mid)' : 'var(--ok)'}"></span>
    <div><div class="sub">Data del W4W actualizada</div><b>${esc(APP.fd(ult.slice(0,10)))} ${esc(ult.slice(11,16))}</b> <span class="sub">· ${esc(hace)}</span></div>
    ${dias ? `<div style="border-left:1px solid var(--line);padding-left:12px"><div class="sub">Cubre</div><b>${dias} días</b> <span class="sub">· ${esc(APP.fd(ACT.desde))} al ${esc(APP.fd(ACT.hasta))}</span></div>` : ''}`;
}
// ============ API para el armazón ============
window.AVANCE = {mostrar(){ if (!CARGADO) cargar(); clearInterval(TIMER); TIMER = setInterval(() => { if (APP.pestana() === 'Avance') cargar(); }, 5*60*1000); }};
}
