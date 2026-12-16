// ============ pestaña Avance (tabla dinámica por canal / ruta / cliente, como el Excel) ============
{
const {$, esc, nf, descargar} = APP;
// qué etapas aplican por canal (tabla de canales de Mario)
const CANALES = {
  'Tiendas propias':{pts:1, co:1, vas:1}, 'Moderno':{co:1, vas:1}, 'Marketplace':{co:1}, 'Outlet':{co:1, vas:1},
  'e-Commerce':{co:1, vas:1}, 'Traslado de tiendas':{co:1}, 'Institucional':{}, 'Insumos':{}, 'Copacker':{}, 'Exportacion':{}};
const ESTATUS = ['Atendido','No atendido','Adicional','Programado'];
const S = {can:'', agr:'can', col:'todo', ord:'az', cor:false, est:new Set(['Atendido','No atendido','Programado']), cerrados:new Set(), abiertos:new Set()};
try { const g = JSON.parse(localStorage.getItem('avance_vista') || '{}'); ['agr','col','ord'].forEach(k => { if (g[k]) S[k] = g[k]; }); } catch(e){}
const guardar = () => { try { localStorage.setItem('avance_vista', JSON.stringify({agr:S.agr, col:S.col, ord:S.ord})); } catch(e){} };
let OTS = [], ACT = null, CARGADO = false, TIMER = null, FECHA_CARGADA = null, FIRMA = null;
const fh = s => s ? `${s.slice(8,10)}/${s.slice(5,7)} ${s.slice(11,16)}` : '';
const NOMD = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];

// ============ carga: solo el día elegido (menos datos que bajar) ============
async function cargar(forzar){
  const f = $('#fDia2').value || APP.hoy();
  try {
    const {data:u} = await APP.sb.from('ultima_actualizacion').select('*');
    ACT = u?.[0] || null; fresca();
    const firma = (ACT?.actualizado || '') + '|' + f;
    if (!forzar && firma === FIRMA) return;           // no hubo carga nueva del W4W: no se vuelve a bajar
    const rows = await APP.todo(() => APP.sb.from('reporte_avance').select('*').eq('fecha', f).order('pedido').order('estatus').order('ventana'));
    OTS = rows.map(o => ({ot:o.pedido || '(sin OT)', fecha:o.fecha, canal:o.canal || '(sin canal)', motivo:o.motivo || '(sin motivo)', zona:o.zona || '(sin zona)',
      cliente:o.cliente || '(sin cliente)', ventana:o.ventana, hora:o.hora || '', ruta:o.ruta || '(sin ruta)', est:o.estatus, u:+o.unidades||0, lib:+o.liberacion||0,
      pick:+o.picking||0, cortos:+o.cortos||0, pts:+o.pts||0, co:+o.checkout||0, vas:+o.vas||0, liq:+o.liquidacion||0, desp:+o.despacho||0, hp:o.ult_picking || ''}));
    FIRMA = firma; FECHA_CARGADA = f; CARGADO = true; pintar();
  } catch(e){ $('#fresca').innerHTML = `<span class="pt" style="background:var(--bad)"></span><div><div class="sub">No se pudo cargar la data</div><b>${esc(APP.errTxt(e))}</b></div>`; }
}

// ============ cálculo ============
const ETAPAS = [ // clave, título cantidad, título %, denominador "etapa anterior", paso que debe aplicar
  ['lib','Liberación','Avance liberación','u',null], ['pick','Picking','Avance picking','lib',null], ['pts','PTS','Avance PTS','pick','pts'],
  ['co','Check out','Avance check out','pick','co'], ['vas','VAS','Avance VAS','co','vas'], ['liq','Liquidación','Avance liquidación','vas',null],
  ['desp','Despacho','Avance despacho','liq',null]];
const suma = l => l.reduce((g, o) => { for (const k of ['u','lib','pick','cortos','pts','co','vas','liq','desp']) g[k] += o[k];
  g.ots.add(o.ot); if (o.hp > g.hp) g.hp = o.hp; g.canales.add(o.canal); return g; },
  {u:0,lib:0,pick:0,cortos:0,pts:0,co:0,vas:0,liq:0,desp:0,ots:new Set(),hp:'',canales:new Set()});
const aplica = (g, paso) => !paso || [...g.canales].some(c => (CANALES[c] || {})[paso]);
function denom(g, clave){   // etapa anterior que sí aplica al canal
  let d = ETAPAS.find(e => e[0]===clave)[3];
  while (!['u','lib','pick'].includes(d) && !aplica(g, ETAPAS.find(e => e[0]===d)[4])) d = ETAPAS.find(e => e[0]===d)[3];
  return g[d];
}
const fill = g => g.u ? g.pick / g.u : 0;
const heat = p => { const h = p < .5 ? p * 90 : 45 + (p - .5) * 150; return `hsl(${h.toFixed(0)},68%,${p >= .999 ? 60 : 73}%)`; };
const verCant = () => S.col !== 'pct', verPct = () => S.col !== 'cant';
function celdas(g){
  let h = `<td>${nf.format(g.ots.size)}</td><td>${nf.format(g.u)}</td>`;
  for (const [k,,,,paso] of ETAPAS){
    const ap = aplica(g, paso);
    if (verCant()) h += `<td>${ap ? (g[k] ? nf.format(g[k]) : '-') : '<span class="na">—</span>'}</td>`;
    if (verPct()){ if (!ap) h += '<td class="pc"><span class="na">—</span></td>';
      else { const d = denom(g, k), p = d ? g[k] / d : 0; h += `<td class="pc" style="background:${heat(p)}" title="${esc(nf.format(g[k]))} de ${esc(nf.format(d))}">${(p*100).toFixed(1)}%</td>`; } }
    if (k === 'pick'){
      const p = fill(g);
      h += `<td><span class="fr"><i style="width:${Math.max(2, Math.min(1,p)*40).toFixed(0)}px"></i>${Math.round(p*100)}%</span></td><td class="c">${esc(fh(g.hp)) || '-'}</td><td class="cor">${g.cortos ? nf.format(g.cortos) : '-'}</td>`;
    }
  }
  return h;
}
function cabecera(titulo){
  let h = `<th class="l st">${esc(titulo)}</th><th>Pedidos</th><th>Unidades</th>`;
  for (const [k, tc, tp] of ETAPAS){
    if (verCant()) h += `<th>${tc}</th>`; if (verPct()) h += `<th>${tp}</th>`;
    if (k === 'pick') h += '<th>Fill rate picking</th><th>Última hora de picking</th><th>Cortos</th>';
  }
  return `<tr>${h}</tr>`;
}

// ============ filtros y agrupación ============
function filtradas(){
  const b = $('#fBus').value.trim().toUpperCase();
  return OTS.filter(o => S.est.has(o.est) && (!S.can || o.canal === S.can) && (!b || o.cliente.toUpperCase().includes(b) || o.ot.toUpperCase().includes(b)));
}
const NIV = {can:['canal'], canruta:['canal','zona'], rutacan:['zona','canal']};
const TIT = {can:'Canal / Cliente', canruta:'Canal / Lima-Provincia / Cliente', rutacan:'Lima-Provincia / Canal / Cliente'};
function agrupar(l, k){
  const m = new Map(); for (const o of l){ if (!m.has(o[k])) m.set(o[k], []); m.get(o[k]).push(o); }
  const orden = k === 'canal' ? Object.keys(CANALES) : k === 'zona' ? ['Lima','Provincia'] : [];
  return [...m.entries()].sort((a,b) => (orden.indexOf(a[0])+1||99) - (orden.indexOf(b[0])+1||99) || String(a[0]).localeCompare(String(b[0])));
}
let FILAS = {};
function pintar(){
  const d = FECHA_CARGADA || $('#fDia2').value;
  $('#avTit').textContent = d ? `Avance del ${NOMD[new Date(d + 'T12:00').getDay()]} ${APP.fd(d)}` : 'Avance del día';
  const b = $('#fBus').value.trim();
  $('#avSub').textContent = [S.can || 'General', {can:'por canal', canruta:'canal › Lima/Provincia', rutacan:'Lima/Provincia › canal'}[S.agr],
    S.cor ? 'solo con cortos' : '', b ? `"${b}"` : '', S.est.size < ESTATUS.length ? (S.est.has('Adicional') ? [...S.est].join(', ') : (S.est.size === 3 ? 'sin adicionales' : [...S.est].join(', '))) : 'con adicionales'].filter(Boolean).join(' · ');
  // chips de canal según lo que hay ese día
  const cans = [...new Set(OTS.map(o => o.canal))].sort((a,b) => ((Object.keys(CANALES).indexOf(a)+1)||99) - ((Object.keys(CANALES).indexOf(b)+1)||99));
  if (S.can && !cans.includes(S.can)) S.can = '';
  $('#fCan').innerHTML = [['', 'General'], ...cans.map(c => [c, c])].map(([v,t]) => `<button class="chip" data-can="${esc(v)}" aria-pressed="${S.can === v}">${esc(t)}</button>`).join('');

  const base = filtradas();
  // "solo con cortos": se queda con los clientes que tienen cortos (dentro de su grupo)
  const niv = NIV[S.agr], out = []; FILAS = {}; let id = 0;
  const clientes = l => { const m = new Map(); for (const o of l){ if (!m.has(o.cliente)) m.set(o.cliente, []); m.get(o.cliente).push(o); }
    let c = [...m.entries()].map(([k, lo]) => [k, lo, suma(lo)]);
    if (S.cor) c = c.filter(x => x[2].cortos > 0);
    return S.ord === 'av' ? c.sort((a,b) => fill(a[2]) - fill(b[2]) || a[0].localeCompare(b[0])) : c.sort((a,b) => a[0].localeCompare(b[0])); };
  const lista = S.cor ? (() => { const keep = new Set(); const m = new Map();
    for (const o of base){ const k = o.canal + '|' + o.zona + '|' + o.cliente; if (!m.has(k)) m.set(k, 0); m.set(k, m.get(k) + o.cortos); }
    return base.filter(o => m.get(o.canal + '|' + o.zona + '|' + o.cliente) > 0); })() : base;
  const rec = (l, i, pref, ind) => {
    if (i === niv.length){
      for (const [cl, lo, g] of clientes(l)){ const fid = 'f' + (id++); FILAS[fid] = {titulo:cl, ruta:(pref.slice(1).split('|').concat(cl)).join(' · '), lista:lo};
        out.push(`<tr class="hj clic" data-f="${fid}"><td class="l st" style="padding-left:${ind}px">${esc(cl)}</td>${celdas(g)}</tr>`); }
      return;
    }
    for (const [k, lg] of agrupar(l, niv[i])){
      const key = pref + '|' + k, g = suma(lg), ab = !S.cerrados.has(key), fid = 'f' + (id++);
      FILAS[fid] = {titulo:k, ruta:key.slice(1).split('|').join(' · '), lista:lg};
      const et = niv[i] === 'zona' ? 'Ruta ' + k : k;
      out.push(`<tr class="gr n${i} clic" data-f="${fid}" data-k="${esc(key)}"><td class="l st" style="padding-left:${ind}px"><span class="cv">${ab ? '⊟' : '⊞'}</span> ${esc(et)}</td>${ab ? '<td colspan="99"></td>' : celdas(g)}</tr>`);
      if (!ab) continue;
      rec(lg, i + 1, key, ind + 18);
      out.push(`<tr class="tc clic" data-f="${fid}"><td class="l st" style="padding-left:${ind}px">Total ${esc(et)}</td>${celdas(g)}</tr>`);
    }
  };
  rec(lista, 0, '', 8);
  const G = suma(lista); FILAS.tot = {titulo:'Todas las OTs', ruta:'Todas las OTs', lista};
  $('#tabla').innerHTML = `<thead>${cabecera(TIT[S.agr])}</thead><tbody>${out.join('') || '<tr><td colspan="99" style="text-align:center;color:var(--mut);padding:30px">' + (CARGADO ? 'No hay OTs con estos filtros' : 'Cargando…') + '</td></tr>'}</tbody>${lista.length ? `<tfoot><tr class="tgen clic" data-f="tot"><td class="l st">TOTAL</td>${celdas(G)}</tr></tfoot>` : ''}`;
  const pc = (a,b) => b ? (a/b*100).toFixed(1) + '%' : '—';
  $('#kpis').innerHTML = [['Pedidos', nf.format(G.ots.size), nf.format(G.u) + ' unidades'], ['Liberación', pc(G.lib, G.u), nf.format(G.lib) + ' liberadas'],
    ['Fill rate picking', pc(G.pick, G.u), nf.format(G.pick) + ' pickeadas'], ['Check out', pc(G.co, G.pick), nf.format(G.co) + ' unidades'],
    ['Liquidado', pc(G.liq, G.u), nf.format(G.liq) + ' unidades'], ['Cortos', nf.format(G.cortos), pc(G.cortos, G.u) + ' de lo programado']]
    .map(([t,v,s]) => `<div class="kpi"><div class="sub">${t}</div><b>${v}</b><div class="sub">${s}</div></div>`).join('');
}

// ============ panel de OTs ============
const colEst = {Atendido:'#e3f3ea;color:#1e7d4f','No atendido':'#fde3e1;color:#c5221f',Adicional:'#fff1d6;color:#8a5a00',Programado:'#e8eefb;color:#1f3864'};
const color = p => p >= .9 ? 'var(--ok)' : p >= .6 ? 'var(--mid)' : 'var(--bad)';
let PANEL = null;
function abrirPanel(f){
  const d = FILAS[f]; if (!d) return; PANEL = d; const g = suma(d.lista);
  $('#pSub').textContent = 'Detalle de OTs'; $('#pTit').textContent = d.ruta;
  $('#pRes').textContent = `${nf.format(g.ots.size)} OTs · ${nf.format(g.u)} unidades · ${nf.format(g.cortos)} cortos`;
  const pct = (a,b) => b ? Math.round(a/b*100)+' %' : '—';
  $('#pTabla').innerHTML = `<thead><tr><th>OT</th><th class="l">Motivo</th><th class="l">Cliente</th><th class="l">Ruta</th><th>Hora carga</th><th class="l">Estatus</th><th>Unidades</th><th>Liberado</th><th>Picking</th><th>Cortos</th><th>Check Out</th><th>VAS</th><th>Liquidado</th><th>Fill rate</th><th>Últ. picking</th></tr></thead><tbody>${
    d.lista.slice().sort((a,b) => a.hora.localeCompare(b.hora) || a.ot.localeCompare(b.ot)).map(o => { const c = CANALES[o.canal] || {};
      return `<tr><td><b>${esc(o.ot)}</b></td><td style="text-align:left" class="sub">${esc(o.motivo)}</td><td style="text-align:left">${esc(o.cliente)}</td><td style="text-align:left">${esc(o.ruta)}</td><td>${esc(o.hora)}</td>
      <td style="text-align:left"><span class="est" style="background:${colEst[o.est]}">${esc(o.est)}</span></td><td>${nf.format(o.u)}</td><td>${nf.format(o.lib)}</td><td>${nf.format(o.pick)}</td>
      <td class="${o.cortos?'cor':''}">${o.cortos||'—'}</td><td>${c.co ? nf.format(o.co) : '<span class="na">—</span>'}</td><td>${c.vas ? nf.format(o.vas) : '<span class="na">—</span>'}</td><td>${nf.format(o.liq)}</td>
      <td><span class="pct" style="color:${color(o.u ? o.pick/o.u : 0)}">${pct(o.pick,o.u)}</span></td><td>${esc(fh(o.hp))}</td></tr>`; }).join('')}</tbody>`;
  $('#velo').hidden = $('#panel').hidden = false; $('#pCerrar').focus();
}
const cerrarPanel = () => { $('#velo').hidden = $('#panel').hidden = true; PANEL = null; };

// ============ exportar ============
const filasOT = l => [['OT','Fecha','Canal','Ruta','Motivo','Zona','Cliente','Ventana','Hora carga','Estatus','Unidades','Liberado','Picking','Cortos','PTS','Check Out','VAS','Liquidado','Despacho','Últ. picking'],
  ...l.map(o => [o.ot,o.fecha,o.canal,o.ruta,o.motivo,o.zona,o.cliente,o.ventana,o.hora,o.est,o.u,o.lib,o.pick,o.cortos,o.pts,o.co,o.vas,o.liq,o.desp,fh(o.hp)])];

// ============ controles ============
function seg(sel, ops, clave){
  $(sel).innerHTML = ops.map(([v,t]) => `<button data-v="${v}" aria-pressed="${S[clave]===v}">${t}</button>`).join('');
  $(sel).onclick = e => { const b = e.target.closest('button'); if (!b) return; S[clave] = b.dataset.v; if (clave === 'agr') S.cerrados.clear();
    $(sel).querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x===b)); guardar(); pintar(); };
}
seg('#sAgr', [['can','Solo canal'],['canruta','Canal › Lima/Provincia'],['rutacan','Lima/Provincia › Canal']], 'agr');
seg('#sCol', [['todo','Todo'],['pct','Solo %'],['cant','Solo cantidades']], 'col');
seg('#sOrd', [['az','A → Z'],['av','Menor avance primero']], 'ord');
$('#fCan').onclick = e => { const b = e.target.closest('[data-can]'); if (!b) return; S.can = b.dataset.can; pintar(); };
$('#fEst').innerHTML = ESTATUS.map(s => `<button class="chip" data-e="${s}" aria-pressed="${S.est.has(s)}">${s}</button>`).join('');
$('#fEst').onclick = e => { const b = e.target.closest('button'); if (!b) return; const s = b.dataset.e;
  S.est.has(s) ? S.est.delete(s) : S.est.add(s); b.setAttribute('aria-pressed', S.est.has(s)); pintar(); };
$('#cCor').onchange = e => { S.cor = e.target.checked; pintar(); };
$('#fDia2').onchange = () => { S.cerrados.clear(); OTS = []; pintar(); cargar(true); };
let tm; $('#fBus').oninput = () => { clearTimeout(tm); tm = setTimeout(pintar, 200); };
$('#bXls').onclick = () => descargar(`avance_${FECHA_CARGADA || 'dia'}.csv`, filasOT(filtradas()));
$('#pXls').onclick = () => PANEL && descargar(`ots_${PANEL.titulo.replace(/\W+/g,'_')}.csv`, filasOT(PANEL.lista));
$('#tabla').onclick = e => {
  const tr = e.target.closest('tr.clic'); if (!tr) return;
  if (tr.dataset.k){ const k = tr.dataset.k; S.cerrados.has(k) ? S.cerrados.delete(k) : S.cerrados.add(k); pintar(); }
  else abrirPanel(tr.dataset.f);
};
$('#tabla').oncontextmenu = e => { const tr = e.target.closest('tr.clic'); if (!tr) return; e.preventDefault(); abrirPanel(tr.dataset.f); };
$('#velo').onclick = cerrarPanel; $('#pCerrar').onclick = cerrarPanel;
document.addEventListener('keydown', e => { if (e.key === 'Escape') cerrarPanel(); });
function fresca(){
  if (!ACT?.actualizado){ $('#fresca').innerHTML = '<span class="pt" style="background:var(--mut)"></span><div><div class="sub">Data del W4W</div><b>sin cargas registradas</b></div>'; return; }
  const ult = ACT.actualizado.replace(' ', 'T'), min = Math.round((new Date() - new Date(ult.slice(0,19) + '-05:00')) / 60000), viejo = min > 30;
  const hace = min < 60 ? `hace ${min} min` : min < 1440 ? `hace ${Math.floor(min/60)} h ${min%60} min` : `hace ${Math.floor(min/1440)} día(s)`;
  $('#fresca').innerHTML = `<span class="pt" style="background:${viejo ? 'var(--mid)' : 'var(--ok)'}"></span>
    <div><div class="sub">Data del W4W actualizada</div><b>${esc(APP.fd(ult.slice(0,10)))} ${esc(ult.slice(11,16))}</b> <span class="sub">· ${esc(hace)}</span></div>`;
}
// ============ API para el armazón ============
window.AVANCE = {mostrar(){
  if (!$('#fDia2').value) $('#fDia2').value = APP.hoy();
  cargar(!CARGADO); clearInterval(TIMER); TIMER = setInterval(() => { if (APP.pestana() === 'Avance' && !document.hidden) cargar(false); }, 2*60*1000); }};
}
