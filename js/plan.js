// ============ pestaña Plan de despachos (solo admin y planificación) ============
{
const {$, esc, nf, p2, fd, dia, sb, errTxt, descargar} = APP;
const RUTAS_BASE = ['Ruta 1 - Lima','Ruta 2 - Lima','Ruta 3 - Lima','Ruta Provincia','Ripley','Ruta Taller','Ruta Institucional','Ruta Online Dinet'];
const HOY = () => APP.hoy();
const rpc = async (fn, args) => { const {data, error} = await sb.rpc(fn, args); if (error) throw error; return data; };
const aviso = (el, e) => { $(el).insertAdjacentHTML('beforeend', `<div class="alerta er"><div>${esc(errTxt(e))}</div></div>`); };

// ============ datos (vienen de Supabase) ============
let PLAN = [], HIST = [], DIAS = [], RUTAS = [], ULT = null, LISTO = false;
const fila = r => ({id:r.id, ot:r.pedido, fdesp:r.fecha, hora:r.hora || '', ruta:r.ruta || '', corte:r.corte || 1, zona:r.zona, parcial:!!r.parcial,
  cliente:r.cliente || '(pendiente de W4W)', motivo:r.motivo || '(pendiente)', canal:r.canal, unidades:+r.unidades || 0, pend:!r.existe, liquidada:!!r.liquidada,
  por:APP.aUsuario(r.actualizado_por), en:r.actualizado_en});
async function cargarDia(){
  const d = $('#fDia').value;
  const [pl, h, ds, rt, ua] = await Promise.all([APP.todo(() => sb.rpc('plan_listar', {p_desde:d, p_hasta:d}).order('id')), rpc('historial', {p_limite:200}),
    rpc('plan_dias', {p_desde: APP.masDias(d, -3), p_hasta: APP.masDias(d, 3)}), rpc('plan_rutas', {}).catch(() => []), sb.from('ultima_actualizacion').select('actualizado')]);
  PLAN = pl.map(fila); HIST = h; DIAS = ds || [];
  RUTAS = [...new Set([...(rt || []).map(r => r.ruta), ...PLAN.map(p => p.ruta)].filter(Boolean))];
  if (!RUTAS.length) RUTAS = RUTAS_BASE.slice();
  $('#dlRutas').innerHTML = RUTAS.map(r => `<option value="${esc(r)}">`).join('');
  const a = ua?.data?.[0]?.actualizado; ULT = a ? new Date(String(a).replace(' ', 'T').slice(0,19) + '-05:00') : null;
}
// pone una ruta en un <select>; si no existe en la lista, la agrega

// ============ lectura del Excel (4 columnas: N° Pedido, Fecha de despacho, Hora despacho, Ruta) ============
const serial = v => { const d = new Date(Date.UTC(1899,11,30) + Math.round(v*86400)*1000);
  return {f: v >= 1 ? `${d.getUTCFullYear()}-${p2(d.getUTCMonth()+1)}-${p2(d.getUTCDate())}` : null, h: `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`}; };
const aFecha = v => v == null || v === '' ? null : typeof v === 'number' ? serial(v).f : (String(v).match(/(\d{4})-(\d{2})-(\d{2})/) ? String(v).slice(0,10) : (m => m ? `${m[3]}-${p2(m[2])}-${p2(m[1])}` : null)(String(v).match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/)));
const aHora = v => v == null || v === '' ? null : typeof v === 'number' ? serial(v % 1).h : (m => m ? `${p2(m[1])}:${m[2]}` : null)(String(v).match(/(\d{1,2}):(\d{2})/));
function leerHoja(m){
  const i = m.findIndex(r => r && r.some(c => /n.?\s*pedido/i.test(String(c ?? ''))));
  if (i < 0) throw new Error('No encuentro la columna "N° Pedido".');
  const cab = m[i].map(c => String(c ?? '').trim().toLowerCase()), col = t => cab.findIndex(c => c.startsWith(t));
  const C = {desp:col('fecha de despacho'), hora:col('hora despacho'), ruta:cab.indexOf('ruta'), corte:col('n corte'), ot:cab.findIndex(c => /n.?\s*pedido/.test(c))};
  if (C.desp < 0 || C.hora < 0 || C.ruta < 0) throw new Error('Faltan columnas: el archivo debe tener N° Pedido, Fecha de despacho, Hora despacho y Ruta.');
  const v = (r, k) => C[k] < 0 ? null : r[C[k]];
  return m.slice(i+1).filter(r => r && r[C.ot]).map(r => ({ot:String(r[C.ot]).trim().toUpperCase(), fdesp:aFecha(v(r,'desp')), hora:aHora(v(r,'hora')),
    ruta:String(v(r,'ruta') ?? '').trim(), corte:+v(r,'corte') || 1}));
}

// ============ revisión: el sistema cruza con el W4W y avisa ============
async function revisar(filas){
  const rev = {ok:[], repetidas:[], dupArchivo:[], noW4W:[], liquidadas:[], errores:[]};
  const buenas = [];
  for (const f of filas){ if (!f.fdesp || !f.hora || !f.ruta) rev.errores.push({...f, cliente:'', unidades:0, msg:'Falta fecha, hora o ruta'}); else buenas.push(f); }
  if (!buenas.length) return rev;
  const filasRev = buenas.map(f => ({pedido:f.ot, fecha:f.fdesp, hora:f.hora, ruta:f.ruta, corte:f.corte}));
  const r = await APP.todo(() => sb.rpc('plan_revisar', {p_filas: filasRev}).order('pedido'));
  for (const x of r){
    const f = {ot:x.pedido, fdesp:x.fecha, hora:x.hora, ruta:x.ruta, corte:x.corte, cliente:x.cliente || '(pendiente de W4W)', motivo:x.motivo || '(pendiente)',
      canal:x.canal, zona:x.zona, unidades:+x.unidades || 0, pend:!x.existe};
    if (x.dup){ rev.dupArchivo.push(f); continue; }
    if (x.existe && x.liquidada){ rev.liquidadas.push(f); continue; }
    if (!x.existe) rev.noW4W.push(f);
    if (x.antes_fecha) rev.repetidas.push({...f, parcial:true, antes:{fdesp:x.antes_fecha, hora:x.antes_hora || '', ruta:x.antes_ruta || ''}, decision:null});
    else rev.ok.push(f);
  }
  return rev;
}

// ============ vistas del plan general ============
const CANAL = {'VENTA EN TIENDA':'Tiendas propias','MUESTRAS':'Tiendas propias','TRANSFERENCIA':'Tiendas propias','REPOSICION':'Tiendas propias','VENTAS':'Moderno',
  'DESPACHO A DOMICILIO':'Marketplace','VENTA EN VERDE':'Marketplace','COPACKER INTERNO':'Copacker','INSUMOS':'Insumos','VENTA INSTITUCIONAL':'Institucional','EXPORTACION':'Exportación'};
const canalDe = f => (f.canal && f.canal !== '(sin canal)') ? f.canal : (CANAL[String(f.motivo).toUpperCase()] || '(sin canal)');
const zonaDe = f => f.zona ? String(f.zona).charAt(0).toUpperCase() + String(f.zona).slice(1).toLowerCase()
  : (/provincia/i.test(f.ruta) || /\b(TRUJILLO|AREQUIPA|PIURA|CHICLAYO|CUSCO|CAYMA|HUANCAYO)\b/i.test(f.cliente) ? 'Provincia' : 'Lima');
const ORD_CANAL = ['Tiendas propias','Moderno','Marketplace','Outlet','e-Commerce','Traslado de tiendas','Institucional','Insumos','Copacker','Exportación','Exportacion'];
const PALETA = ['#1f3864','#4f74b3','#9aa9bf','#c27c00','#3ecf8e','#8b5cf6','#d9534f','#5bc0de','#7a6a53','#2e7d32'];
const COLM = {}; const colM = m => COLM[m] || (COLM[m] = PALETA[Object.keys(COLM).length % PALETA.length]);
const VISTA = {};
const SEL = new Set();
function vista(cont, filas, conSel){
  const V = VISTA[cont] || (VISTA[cont] = {modo:'td', agr:'cz', abiertos:new Set(), todo:false, celda:null, cerrados:new Set()});
  if (cont === 'dia'){ V.modo = 'td'; V.agr = 'cz'; }
  if (V.zonas === undefined){ try { V.zonas = localStorage.getItem('plan_zonas') !== '0'; } catch(e){ V.zonas = true; } }
  const sel = cont === 'dia' ? `<div class="acc" style="justify-content:flex-end;margin-bottom:8px"><label class="sub" style="display:flex;gap:6px;align-items:center;margin-right:auto;cursor:pointer"><input type="checkbox" data-zonas="${cont}" ${V.zonas ? 'checked' : ''} style="min-height:0;width:18px;height:18px"> Separar Lima / Provincia</label><button class="btn" data-cont="${cont}" data-abrir="1">Abrir todo</button><button class="btn" data-cont="${cont}" data-abrir="0">Cerrar todo</button></div>` : `<div class="acc" style="justify-content:space-between;margin-bottom:10px"><div class="vsel" role="group" aria-label="Vista del plan" data-cont="${cont}">${[['td','Como la tabla dinámica'],['mx','Hora × Ruta'],['tj','Tarjetas por ruta']]
    .map(([k,t]) => `<button data-modo="${k}" aria-pressed="${V.modo===k}">${t}</button>`).join('')}</div>${V.modo==='td' ? `<div class="acc"><div class="vsel" role="group" aria-label="Agrupar" data-cont="${cont}">${[['cz','Canal › Zona › Cliente'],['dh','Despacho › Hora › Ruta']].map(([k,t]) => `<button data-agr="${k}" aria-pressed="${V.agr===k}">${t}</button>`).join('')}</div><button class="btn" data-cont="${cont}" data-abrir="1">Abrir todo</button><button class="btn" data-cont="${cont}" data-abrir="0">Cerrar todo</button></div>` : ''}</div>`;
  if (!filas.length) return sel + '<div class="vacio">Sin OTs</div>';
  const mots = [...new Set(filas.map(f => f.motivo))].sort(), sum = l => l.reduce((a,f) => a + f.unidades, 0);
  const porMot = l => mots.map(m => { const u = l.filter(f => f.motivo === m).reduce((a,f) => a + f.unidades, 0); return `<td class="n">${u ? nf.format(u) : ''}</td>`; }).join('');
  const agrupa = (l, k) => { const m = new Map(); l.forEach(f => { if (!m.has(f[k])) m.set(f[k], []); m.get(f[k]).push(f); }); return [...m.entries()].sort((x,y) => String(x[0]).localeCompare(String(y[0]))); };
  const ck = o => conSel && o.id ? `<input type="checkbox" data-s="${o.id}" ${SEL.has(o.id)?'checked':''} aria-label="Seleccionar ${esc(o.ot)}" style="min-height:0;width:18px;height:18px">` : '';
  const marcas = o => `${o.parcial ? ' <span class="tag t-in">parcial</span>' : ''}${o.pend ? (o.pendTxt || ' <span class="tag t-wa">pendiente W4W</span>') : ''}${o.liquidada ? ' <span class="tag t-ok">liquidada</span>' : ''}`;
  if (V.modo === 'td' && V.agr === 'cz'){
    const cols = l => `<td class="n">${nf.format(l.length)}</td><td class="n">${nf.format(sum(l))}</td>`;
    const fs = filas.map(f => ({...f, _canal: canalDe(f), _zona: zonaDe(f)}));
    const canales = agrupa(fs, '_canal').sort((a,b) => ((ORD_CANAL.indexOf(a[0])+1)||99) - ((ORD_CANAL.indexOf(b[0])+1)||99));
    const tg = (ab, claro) => `<span class="cv"${claro ? ' style="color:#c8d3e6"' : ''}>${ab ? '⊟' : '⊞'}</span>`;
    let h = '';
    const zTxt = z => z === 'Provincia' ? 'Provincias' : z;
    for (const [c, lc] of canales){
      const kc = 'c|'+c, abc = V.todo || !V.cerrados.has(kc);
      h += `<tr class="f0 ru" data-cont="${cont}" data-k="${esc(kc)}" data-niv="c"><td></td><td colspan="2">${tg(abc,1)}${esc(c)}</td>${abc ? '<td></td><td></td>' : cols(lc)}</tr>`;
      if (!abc) continue;
      const zonas = V.zonas ? agrupa(lc, '_zona').sort((a,b) => (a[0] === 'Lima' ? 0 : 1) - (b[0] === 'Lima' ? 0 : 1)) : [['', lc]];
      for (const [z, lz] of zonas){
        for (const [cl, lcl] of agrupa(lz, 'cliente')){
          const k = kc+'|'+z+'|'+cl, ab = V.todo || V.abiertos.has(k);
          h += `<tr class="ru" data-cont="${cont}" data-k="${esc(k)}"><td></td><td colspan="2" style="padding-left:30px">${tg(ab)}${esc(cl)}</td>${cols(lcl)}</tr>`;
          if (ab) for (const o of lcl.slice().sort((x,y) => x.ot.localeCompare(y.ot)))
            h += `<tr><td>${ck(o)}</td><td style="padding-left:60px"><b>${esc(o.ot)}</b>${marcas(o)}</td><td class="sub">${esc(dia(o.fdesp))} · ${esc(o.hora)} · ${esc(o.ruta)}</td>${cols([o])}</tr>`;
        }
        if (V.zonas) h += `<tr class="stz"><td></td><td colspan="2" style="padding-left:30px">Total ${esc(zTxt(z))}</td>${cols(lz)}</tr>`;
      }
      h += `<tr class="stc"><td colspan="3">Total ${esc(c)}</td>${cols(lc)}</tr>`;
    }
    h += `<tr class="tt"><td colspan="3">Total general</td>${cols(fs)}</tr>`;
    return sel + `<div style="overflow:auto;border:1px solid var(--line);border-radius:12px"><table class="td"><thead><tr><th style="width:34px"></th><th>Canal / Cliente / Pedido</th><th>Despacho · hora · ruta</th><th class="n">Pedidos</th><th class="n">Unidades</th></tr></thead><tbody>${h}</tbody></table></div>`;
  }
  if (V.modo === 'td'){
    let h = '';
    for (const [f, lf] of agrupa(filas, 'fdesp')){
      h += `<tr class="f0"><td colspan="3">${esc(dia(f))}</td><td class="n">${lf.length}</td>${porMot(lf)}<td class="n">${nf.format(sum(lf))}</td></tr>`;
      for (const [hr, lh] of agrupa(lf, 'hora')){
        h += `<tr class="f1"><td></td><td colspan="2">${esc(hr)}</td><td class="n">${lh.length}</td>${porMot(lh)}<td class="n">${nf.format(sum(lh))}</td></tr>`;
        for (const [rt, lr] of agrupa(lh, 'ruta')){
          const k = f+'|'+hr+'|'+rt, ab = V.todo || V.abiertos.has(k);
          h += `<tr class="ru" data-cont="${cont}" data-k="${esc(k)}"><td></td><td></td><td><span class="cv">${ab?'⊟':'⊞'}</span>${esc(rt)} <span class="zona">${esc(zonaDe(lr[0]))}</span></td><td class="n">${lr.length}</td>${porMot(lr)}<td class="n">${nf.format(sum(lr))}</td></tr>`;
          if (ab) for (const o of lr.slice().sort((x,y) => x.ot.localeCompare(y.ot)))
            h += `<tr><td>${ck(o)}</td><td></td><td style="padding-left:40px"><b>${esc(o.ot)}</b> <span class="sub">${esc(o.cliente)}</span>${marcas(o)}</td><td class="n">1</td>${porMot([o])}<td class="n">${nf.format(o.unidades)}</td></tr>`;
        }
      }
    }
    h += `<tr class="tt"><td colspan="3">Total general</td><td class="n">${filas.length}</td>${porMot(filas)}<td class="n">${nf.format(sum(filas))}</td></tr>`;
    return sel + `<div style="overflow:auto;border:1px solid var(--line);border-radius:12px"><table class="td"><thead><tr><th style="width:34px"></th><th>Despacho / Hora</th><th>Ruta / N° Pedido</th><th class="n">OTs</th>${mots.map(m => `<th class="n">${esc(m)}</th>`).join('')}<th class="n">Total</th></tr></thead><tbody>${h}</tbody></table></div>`;
  }
  if (V.modo === 'mx'){
    const rutas = [...new Set(filas.map(f => f.ruta))].sort(), max = Math.max(1, ...agrupa(filas, 'hora').flatMap(([,l]) => agrupa(l,'ruta').map(([,x]) => sum(x))));
    let h = '';
    for (const [f, lf] of agrupa(filas, 'fdesp')){
      h += `<h3 style="margin:6px 0">${esc(dia(f))} <span class="sub">· ${lf.length} OTs · ${nf.format(sum(lf))} u.</span></h3><div style="overflow:auto"><table class="mx"><thead><tr><th>Hora</th>${rutas.map(r => `<th style="text-align:center">${esc(r)}</th>`).join('')}<th class="n">Total</th></tr></thead><tbody>`;
      for (const [hr, lh] of agrupa(lf, 'hora')){
        h += `<tr><td><b>${esc(hr)}</b></td>` + rutas.map(r => { const l = lh.filter(x => x.ruta === r), k = f+'|'+hr+'|'+r; if (!l.length) return '<td></td>';
          const t = sum(l) / max; return `<td class="c${V.celda===k?' on':''}" data-cont="${cont}" data-celda="${esc(k)}" style="background:rgba(31,56,100,${(0.08+0.6*t).toFixed(2)});color:${t>.55?'#fff':'var(--ink)'}"><b>${nf.format(sum(l))}</b>${l.length} OTs</td>`; }).join('') + `<td class="n"><b>${nf.format(sum(lh))}</b><div class="sub">${lh.length} OTs</div></td></tr>`;
      }
      h += `<tr class="g0"><td>Total</td>${rutas.map(r => { const l = lf.filter(x => x.ruta === r); return `<td style="text-align:center">${l.length ? nf.format(sum(l)) : ''}</td>`; }).join('')}<td class="n">${nf.format(sum(lf))}</td></tr></tbody></table></div>`;
    }
    const det = V.celda ? filas.filter(x => `${x.fdesp}|${x.hora}|${x.ruta}` === V.celda) : [];
    return sel + h + (det.length ? `<div class="card" style="margin-top:12px;padding:6px 0"><div class="cab"><b>${esc(V.celda.split('|').slice(1).join(' · '))} · ${det.length} OTs</b><span class="sub">clic en otra celda para cambiar</span></div>${tablaOT(det)}</div>` : '<div class="sub" style="margin-top:8px">Clic en una celda para ver sus OTs</div>');
  }
  let h = '';
  for (const [f, lf] of agrupa(filas, 'fdesp')) for (const [hr, lh] of agrupa(lf, 'hora')){
    h += `<h3 style="margin:14px 0 8px">${esc(dia(f))} · ${esc(hr)} <span class="sub">· ${lh.length} OTs · ${nf.format(sum(lh))} u.</span></h3><div class="tarj">`;
    for (const [rt, lr] of agrupa(lh, 'ruta')){ const t = sum(lr) || 1, cl = agrupa(lr, 'cliente').sort((a,b) => sum(b[1]) - sum(a[1]));
      h += `<div class="tj"><div class="acc" style="justify-content:space-between"><b>${esc(rt)}</b><span class="zona">${esc(zonaDe(lr[0]))}</span></div>
        <div style="margin-top:6px"><b class="u">${nf.format(sum(lr))}</b> <span class="sub">u. · ${lr.length} OTs · ${cl.length} clientes</span></div>
        <div class="mb">${mots.map(m => { const u = lr.filter(x => x.motivo===m).reduce((a,x)=>a+x.unidades,0); return u ? `<i title="${esc(m)}: ${nf.format(u)}" style="width:${(u/t*100).toFixed(1)}%;background:${colM(m)}"></i>` : ''; }).join('')}</div>
        <div class="sub">${cl.slice(0,3).map(([c,l]) => `${esc(c)} (${nf.format(sum(l))})`).join(' · ')}${cl.length > 3 ? ` · +${cl.length-3} más` : ''}</div></div>`; }
    h += '</div>';
  }
  return sel + `<div class="acc" style="gap:12px;font-size:12px;color:var(--mut)">${mots.map(m => `<span><i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${colM(m)};margin-right:4px"></i>${esc(m)}</span>`).join('')}</div>` + h;
}
$('#secPlan').addEventListener('click', e => {
  const ag = e.target.closest('[data-agr]');
  if (ag){ const c2 = ag.parentElement.dataset.cont; VISTA[c2].agr = ag.dataset.agr; VISTA[c2].abiertos.clear(); c2 === 'rev' ? pintarRevision() : pintar(); return; }
  const m = e.target.closest('[data-modo]'), ab = e.target.closest('[data-abrir]'), r = e.target.closest('tr.ru[data-cont]'), c = e.target.closest('[data-celda]');
  const cont = (m && m.parentElement.dataset.cont) || (ab || r || c)?.dataset.cont; if (!cont || !VISTA[cont]) return;
  const V = VISTA[cont];
  if (m) V.modo = m.dataset.modo;
  else if (ab){ V.todo = ab.dataset.abrir === '1'; V.abiertos.clear(); V.cerrados = new Set();
    if (!V.todo && V.agr === 'cz') document.querySelectorAll(`tr.ru[data-cont="${cont}"][data-niv]`).forEach(x => V.cerrados.add(x.dataset.k)); }
  else if (r && r.dataset.niv){ const k = r.dataset.k; if (V.todo) V.todo = false; V.cerrados.has(k) ? V.cerrados.delete(k) : V.cerrados.add(k); }
  else if (r){ const k = r.dataset.k; if (V.todo){ V.todo = false; document.querySelectorAll(`tr.ru[data-cont="${cont}"]`).forEach(x => V.abiertos.add(x.dataset.k)); } V.abiertos.has(k) ? V.abiertos.delete(k) : V.abiertos.add(k); }
  else if (c) V.celda = V.celda === c.dataset.celda ? null : c.dataset.celda;
  cont === 'rev' ? pintarRevision() : pintar();
});
const tablaOT = (l, extra) => `<div style="overflow:auto;max-height:260px"><table><thead><tr><th>OT</th><th>Cliente</th><th>Despacho</th><th>Ruta</th><th class="n">Unid.</th>${extra ? extra.th : ''}</tr></thead><tbody>${
  l.map((f,i) => `<tr><td><b>${esc(f.ot)}</b></td><td>${esc(f.cliente)}</td><td>${esc(fd(f.fdesp))} ${esc(f.hora||'')}</td><td>${esc(f.ruta)}</td><td class="n">${nf.format(f.unidades)}</td>${extra ? extra.td(f,i) : ''}</tr>`).join('')}</tbody></table></div>`;
// ============ asistente: 1 archivo → 2 revisar → 3 listo ============
let REV = null, FILAS = null, NOMBRE = '', ALERTA = null, REEMP = null, OTRAS = 0; const ABIERTOS_REP = new Set();
function paso(n){ document.querySelectorAll('#pasos span').forEach((s,i) => s.classList.toggle('on', i === n-1)); }
function paso1(){
  paso(1); REV = null;
  $('#cuerpo').innerHTML = `<div class="drop" id="drop"><b style="font-size:16px">Arrastra aquí el Excel con el plan completo del ${esc(dia(REEMP))}</b><span class="sub">Una fila por OT con 4 columnas: <b>N° Pedido · Fecha de despacho · Hora despacho · Ruta</b>. Cliente, motivo, canal y unidades salen del W4W.</span>
    <div class="acc"><label class="btn" style="display:inline-flex;align-items:center">Elegir archivo<input type="file" id="fArch" accept=".xlsx,.xls,.csv" hidden></label><button class="btn" id="bPlantilla">Descargar plantilla</button></div></div>`;
  $('#pie').innerHTML = `<span class="sub">Nada se guarda hasta que confirmes en el paso 2</span><span></span>`;
  const drop = $('#drop');
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('sobre'); }; drop.ondragleave = () => drop.classList.remove('sobre');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('sobre'); if (e.dataTransfer.files[0]) leer(e.dataTransfer.files[0]); };
  $('#fArch').onchange = e => e.target.files[0] && leer(e.target.files[0]);
  $('#bPlantilla').onclick = () => {
    if (!window.XLSX) return descargar('Plantilla_plan_despachos.csv', [['N° Pedido','Fecha de despacho','Hora despacho','Ruta']]);
    const ws = XLSX.utils.aoa_to_sheet([['N° Pedido','Fecha de despacho','Hora despacho','Ruta']]); ws['!cols'] = [{wch:16},{wch:18},{wch:15},{wch:22}];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'D_B'); XLSX.writeFile(wb, 'Plantilla_plan_despachos.xlsx');
  };
}
async function leer(file){
  try { if (!window.XLSX) throw new Error('Se necesita internet para leer el Excel (librería XLSX).');
    const wb = XLSX.read(await file.arrayBuffer(), {cellDates:false}), ws = wb.Sheets['D_B'] || wb.Sheets[wb.SheetNames[0]];
    NOMBRE = file.name; const todas = leerPlantilla(XLSX.utils.sheet_to_json(ws, {header:1, raw:true, defval:null}), true).map(f => ({...f, fdesp: f.fdesp || REEMP}));
    OTRAS = todas.filter(f => f.fdesp !== REEMP).length; const filas = todas.filter(f => f.fdesp === REEMP);
    if (!filas.length && OTRAS) throw new Error(`Ninguna fila es del ${fd(REEMP)} (${OTRAS} filas son de otras fechas).`);
    if (!filas.length) throw new Error('El archivo no tiene OTs debajo de los encabezados.');
    $('#cuerpo').innerHTML = '<div class="vacio">Cruzando con el W4W…</div>';
    await paso2(filas);
  } catch(e){ if (!$('#drop')) paso1(); aviso('#cuerpo', e); }
}
async function paso2(filas){
  ALERTA = null; ABIERTOS_REP.clear(); FILAS = filas; REV = await revisar(filas); paso(2); pintarRevision();
}
function pintarRevision(){
  const R = REV, fechas = [...new Set(FILAS.map(f => f.fdesp).filter(Boolean))].sort();
  const pend = R.repetidas.filter(r => r.decision === null).length;
  const entra = [...R.ok, ...R.repetidas.filter(r => r.decision === 'si')];
  const bloque = (cls, titulo, desc, lista, extra) => lista.length ? `<div class="alerta ${cls}"><div><div><b>${titulo}</b> <span class="tag ${cls==='wa'?'t-wa':'t-er'}">${lista.length}</span><div class="sub">${desc}</div></div></div>${tablaOT(lista, extra)}</div>` : '';
  R.repetidas.forEach((r, i) => r._i = i);
  const porDia = [...new Set(R.repetidas.map(r => r.antes.fdesp))].sort();
  const nAl = [['pen','pendientes de W4W', R.noW4W.length, 't-wa'], ['liq','ya liquidadas (no entran)', R.liquidadas.length, 't-er'],
    ['dup','repetidas en el archivo', R.dupArchivo.length, 't-er'], ['err','filas incompletas', R.errores.length, 't-er']].filter(x => x[2]);
  const desp = porDia.map(d => { const l = R.repetidas.filter(r => r.antes.fdesp === d), falta = l.filter(r => r.decision === null).length;
    const abierto = ABIERTOS_REP.has(d) || (ABIERTOS_REP.size === 0 && falta > 0 && d === porDia.find(x => R.repetidas.some(r => r.antes.fdesp === x && r.decision === null)));
    return `<details class="alerta wa" data-dia="${esc(d)}" ${abierto ? 'open' : ''}><summary style="list-style:none;cursor:pointer;padding:12px 16px;display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap;background:#fff8e8">
      <span><b>⚠ ${l.length} OT${l.length>1?'s':''} ya planificada${l.length>1?'s':''} el ${esc(dia(d))}</b> <span class="sub">· OTs parciales · ${falta ? `<b style="color:var(--mid)">faltan decidir ${falta}</b>` : 'decididas'}</span></span>
      <span class="dec"><button class="si" data-todas="si" data-dia="${esc(d)}">Incluir todas</button><button class="no" data-todas="no" data-dia="${esc(d)}">No incluir ninguna</button><span class="sub" style="align-self:center;margin-left:6px">${abierto ? '▲' : '▼'}</span></span></summary>
      <div style="overflow:auto;max-height:300px"><table><thead><tr><th>OT</th><th>Cliente</th><th>Estaba el ${esc(fd(d))}</th><th class="n">Unid.</th><th>¿Incluir en este plan?</th></tr></thead><tbody>${
        l.map(f => `<tr><td><b>${esc(f.ot)}</b></td><td>${esc(f.cliente)}</td><td>${esc(f.antes.hora)} · ${esc(f.antes.ruta)}</td><td class="n">${nf.format(f.unidades)}</td>
          <td><span class="dec"><button class="si" data-r="${f._i}" data-d="si" aria-pressed="${f.decision==='si'}">Incluir</button><button class="no" data-r="${f._i}" data-d="no" aria-pressed="${f.decision==='no'}">No</button></span></td></tr>`).join('')}</tbody></table></div></details>`; }).join('');
  const det = {pen: bloque('wa', 'Todavía no están en el W4W', 'Entran como "pendiente de W4W" y se completan solas en la próxima carga del W4W.', R.noW4W),
    liq: bloque('er', 'Ya liquidadas en el W4W', 'Ya salieron; no entran al plan.', R.liquidadas), dup: bloque('er', 'Repetidas dentro del archivo', 'Se toma la primera fila de cada OT.', R.dupArchivo),
    err: bloque('er', 'Filas incompletas', 'Les falta fecha, hora o ruta. No entran.', R.errores)};
  $('#cuerpo').innerHTML = `<div class="sub">${esc(NOMBRE)} · ${FILAS.length} filas · despacho ${esc(fechas.map(fd).join(', '))} · cliente, motivo y unidades completados desde el W4W</div>
    <div class="kpis">${[['OTs en el plan', entra.length], ['Unidades', nf.format(entra.reduce((a,f)=>a+f.unidades,0))], ['Rutas', new Set(entra.map(f=>f.ruta)).size], ['Horas de despacho', new Set(entra.map(f=>f.fdesp+f.hora)).size], ['Parciales por decidir', pend]]
      .map(([t,v]) => `<div class="kpi"><div class="sub">${t}</div><b style="${t==='Parciales por decidir'&&v?'color:var(--mid)':''}">${v}</b></div>`).join('')}</div>
    <div><h2 style="margin-bottom:8px">Plan general</h2>${vista('rev', entra, false)}</div>
    ${desp || nAl.length ? '<h2 style="margin:8px 0 0">Alertas</h2>' : ''}
    ${desp ? `<div style="display:flex;flex-direction:column;gap:8px">${desp}<div class="sub">Estas OTs ya estuvieron en un plan anterior (parciales). El plan anterior no cambia. "No" la deja fuera de este plan.</div></div>` : ''}
    ${nAl.length ? `<div class="al"><b>Otras alertas</b>${nAl.map(([k,t,n,c]) => `<span class="tag ${c}" data-al="${k}" role="button" tabindex="0" aria-pressed="${ALERTA===k}">${n} ${t}</span>`).join('')}<span class="sub">clic para ver</span></div>${ALERTA && det[ALERTA] ? det[ALERTA] : ''}` : ''}
    ${OTRAS ? `<div class="alerta wa"><div><b>${OTRAS} fila(s) del archivo son de otras fechas: no entran</b><span class="sub">Aquí solo se reemplaza el ${esc(dia(REEMP))}. Para otros días usa el panel de la derecha.</span></div></div>` : ''}
    ${fechas.some(f => f < HOY()) ? `<div class="alerta wa"><div><b>Ojo: hay fechas de despacho pasadas (${esc(fechas.filter(f => f < HOY()).map(fd).join(', '))})</b></div></div>` : ''}`;
  $('#pie').innerHTML = `<button class="btn" id="bVolver">← Elegir otro archivo</button><div class="acc"><span class="sub">${pend ? `Falta decidir ${pend} OT(s) parciales (planificadas antes)` : `Las OTs que hoy tiene el ${esc(fd(REEMP))} se quitan (quedan en el historial)`}</span><label class="sub" style="display:flex;gap:6px;align-items:center">Escribe <b>REEMPLAZAR</b><input id="bConf" style="width:130px" autocomplete="off"></label><button class="btn pri" id="bOk" disabled style="background:var(--bad);border-color:var(--bad)">Reemplazar el plan del ${esc(fd(REEMP))} (${entra.length} OTs)</button></div>`;
  const okHab = () => { $('#bOk').disabled = pend > 0 || !entra.length || $('#bConf').value.trim().toUpperCase() !== 'REEMPLAZAR'; };
  $('#bConf').oninput = okHab; okHab();
  $('#bVolver').onclick = paso1; $('#bOk').onclick = () => guardar(entra);
}
$('#cuerpo').addEventListener('toggle', e => { const d = e.target.closest?.('details[data-dia]'); if (d){ d.open ? ABIERTOS_REP.add(d.dataset.dia) : ABIERTOS_REP.delete(d.dataset.dia); const fl = d.querySelector('summary .sub[style*="align-self"]'); if (fl) fl.textContent = d.open ? '▲' : '▼'; } }, true);
$('#cuerpo').addEventListener('click', e => {
  const al = e.target.closest('[data-al]'); if (al && REV){ ALERTA = ALERTA === al.dataset.al ? '-' : al.dataset.al; pintarRevision(); return; }
  const b = e.target.closest('[data-r],[data-todas]'); if (!b || !REV) return;
  e.preventDefault();
  if (b.dataset.todas) REV.repetidas.filter(r => !b.dataset.dia || r.antes.fdesp === b.dataset.dia).forEach(r => r.decision = b.dataset.todas); else REV.repetidas[+b.dataset.r].decision = b.dataset.d;
  document.querySelectorAll('#cuerpo details[data-dia]').forEach(d => d.open ? ABIERTOS_REP.add(d.dataset.dia) : ABIERTOS_REP.delete(d.dataset.dia));
  pintarRevision();
});
async function guardar(entra){
  $('#bOk').disabled = true; $('#bOk').textContent = 'Guardando…';
  try {
    const r = await rpc('plan_subir', {p_filas: entra.map(f => ({pedido:f.ot, fecha:f.fdesp, hora:f.hora, ruta:f.ruta, corte:f.corte}))});
    const fechas = (r.fechas || []).slice().sort();
    paso(3);
    $('#cuerpo').innerHTML = `<div class="vacio"><div style="font:700 26px 'Space Grotesk',sans-serif;color:var(--ok)">Plan guardado</div>
      <p>${r.insertadas} OTs para ${esc(fechas.map(fd).join(', '))}${r.reemplazadas ? ` · reemplazó ${r.reemplazadas} que había` : ''}${r.parciales ? ` · ${r.parciales} parciales` : ''}. El Avance ya las toma.</p></div>`;
    $('#pie').innerHTML = `<span></span><button class="btn pri" data-cerrar>Ver el plan</button>`;
    refrescar();
  } catch(e){ $('#bOk').disabled = false; $('#bOk').textContent = 'Reemplazar'; aviso('#cuerpo', e); $('#cuerpo').scrollTop = 1e6; }
}
// ============ planes pasados ============
let PAS = [], PAS_SEL = null, PAS_FILTRO = 'pend', PAS_DET = [];
const COL_EST = {'Completa':'t-ok', 'Salió después':'t-in', 'Parcial':'t-wa', 'No salió':'t-er'};
const pct = (a,b) => b ? Math.round(a/b*100) + ' %' : '—', colP = p => p >= .95 ? 'var(--ok)' : p >= .85 ? 'var(--mid)' : 'var(--bad)';
async function cargarPasados(){
  $('#pasRes').innerHTML = '<div class="vacio">Cargando…</div>';
  try { PAS = await rpc('planes_pasados', {p_desde: APP.masDias(null, -45), p_hasta: APP.masDias(null, -1)});
    if (!PAS_SEL || !PAS.some(p => p.fecha === PAS_SEL)) PAS_SEL = PAS[0]?.fecha || null;
    await cargarPasado(); }
  catch(e){ $('#pasRes').innerHTML = `<div class="vacio">${esc(errTxt(e))}</div>`; }
}
async function cargarPasado(){
  PAS_DET = PAS_SEL ? await APP.todo(() => sb.rpc('plan_pasado', {p_fecha: PAS_SEL}).order('pedido')) : []; pintarPasados();
}
function pintarPasados(){
  $('#pasRes').innerHTML = PAS.length ? `<table><thead><tr><th>Fecha de despacho</th><th>Cargó</th><th class="n">OTs</th><th class="n">Pedido (u.)</th><th class="n">Liquidado ese día</th><th class="n">Cumplimiento</th><th class="n">Liquidado después</th><th class="n">Pendiente (u.)</th><th class="n">OTs incompletas</th></tr></thead><tbody>${
    PAS.map(p => { const u = +p.pedido_u, d = +p.liq_dia;
      return `<tr class="ru" data-pas="${esc(p.fecha)}" style="cursor:pointer${p.fecha===PAS_SEL?';background:#eef4ff':''}"><td><b>${esc(dia(p.fecha))}</b></td><td class="sub">${esc((p.cargo || '').split(', ').map(APP.aUsuario).join(', '))}</td>
        <td class="n">${nf.format(p.ots)}</td><td class="n">${nf.format(u)}</td><td class="n">${nf.format(d)}</td><td class="n" style="font-weight:700;color:${colP(u?d/u:0)}">${pct(d,u)}</td><td class="n">${+p.liq_despues?nf.format(p.liq_despues):'—'}</td>
        <td class="n"><b>${nf.format(p.pendiente)}</b></td><td class="n">${+p.incompletas ? `<span class="tag t-wa">${p.incompletas}</span>` : '—'}</td></tr>`; }).join('')}</tbody></table>` : '<div class="vacio">Todavía no hay planes pasados (últimos 45 días)</div>';
  if (!PAS_SEL){ $('#pasDet').innerHTML = ''; return; }
  const l = PAS_DET, u = l.reduce((a,p)=>a + +p.pedido_u,0), d = l.reduce((a,p)=>a + +p.liq_dia,0);
  const cuenta = e => l.filter(p => p.estado === e).length, vis = l.filter(p => PAS_FILTRO === 'todas' || p.estado !== 'Completa');
  $('#pasDet').innerHTML = `<div class="cab"><div><h2>Plan del ${esc(dia(PAS_SEL))}</h2><div class="sub">${l.length} OTs · ${nf.format(u)} u. pedidas</div></div>
      <div class="vsel" role="group" aria-label="Filtro"><button data-pf="pend" aria-pressed="${PAS_FILTRO==='pend'}">Solo incompletas (${l.length - cuenta('Completa')})</button><button data-pf="todas" aria-pressed="${PAS_FILTRO==='todas'}">Todas (${l.length})</button></div></div>
    <div style="padding:14px 18px;display:flex;flex-direction:column;gap:14px">
    <div class="kpis">${[['Cumplimiento del día', pct(d,u)], ['Completas', cuenta('Completa')], ['Parciales', cuenta('Parcial')], ['Salieron después', cuenta('Salió después')], ['No salieron', cuenta('No salió')]]
      .map(([t,v]) => `<div class="kpi"><div class="sub">${t}</div><b>${esc(v)}</b></div>`).join('')}</div>
    ${vis.length ? `<div style="overflow:auto;max-height:420px"><table><thead><tr><th>OT</th><th>Cliente</th><th>Hora · Ruta</th><th class="n">Pedido</th><th class="n">Liquidado ese día</th><th class="n">Liquidado después</th><th class="n">Pendiente</th><th>Estado</th><th>¿Replanificada?</th></tr></thead><tbody>${
      vis.map(o => { const pe = +o.pendiente;
        return `<tr><td><b>${esc(o.pedido)}</b></td><td>${esc(o.cliente || '')}</td><td>${esc(o.hora || '')} · ${esc(o.ruta || '')}</td><td class="n">${nf.format(o.pedido_u)}</td><td class="n">${+o.liq_dia?nf.format(o.liq_dia):'—'}</td><td class="n">${+o.liq_despues?nf.format(o.liq_despues):'—'}</td>
          <td class="n"><b style="${pe?'color:var(--bad)':''}">${pe?nf.format(pe):'—'}</b></td><td><span class="tag ${COL_EST[o.estado] || ''}">${esc(o.estado)}</span></td><td class="sub">${o.replanificada ? 'sí, el ' + esc(fd(o.replanificada)) : (pe ? '<b style="color:var(--mid)">no</b>' : '')}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="vacio">Todas las OTs de ese plan salieron completas el mismo día</div>'}
    <div class="sub">"Ese día" = liquidada hasta la fecha de despacho del plan. "Después" = liquidada en un día posterior. Pendiente = pedido − liquidado. "¿Replanificada?" dice si la OT entró en un plan posterior.</div>
    <div><button class="btn" id="pasXls">Descargar este plan</button></div></div>`;
}

// ============ lectura de plantilla (vieja: N° Pedido / Fecha de despacho / Hora despacho / Ruta · nueva: Pedido / Fecha / Hora / Ruta) ============
function leerPlantilla(m, exigir){
  const esPed = c => /^(n.?\s*)?pedido/i.test(String(c ?? '').trim());
  const i = m.findIndex(r => r && r.some(esPed));
  if (i < 0) throw new Error('No encuentro la columna "Pedido".');
  const cab = m[i].map(c => String(c ?? '').trim().toLowerCase()), col = re => cab.findIndex(c => re.test(c));
  const C = {ot:cab.findIndex(c => esPed(c)), desp:[col(/^fecha( de)? despacho/), col(/^fecha programada de carga/), col(/^fecha$/), col(/^fecha/)].find(x => x >= 0) ?? -1,
    hora:[col(/^hora( de)? despacho/), col(/^hora programada de carga/), col(/^hora$/), col(/^hora/)].find(x => x >= 0) ?? -1, ruta:[col(/^ruta$/), col(/^ruta/)].find(x => x >= 0) ?? -1};
  if (exigir && (C.hora < 0 || C.ruta < 0)) throw new Error('Faltan columnas: el archivo debe tener Pedido, Fecha, Hora y Ruta.');
  const v = (r, k) => C[k] < 0 ? null : r[C[k]];
  return m.slice(i+1).filter(r => r && r[C.ot]).map(r => ({ot:String(r[C.ot]).trim().toUpperCase(), fdesp:aFecha(v(r,'desp')), hora:aHora(v(r,'hora')),
    ruta:String(v(r,'ruta') ?? '').trim(), corte:1}));
}

// ============ tira de días ============
const NOM = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const diaLargo = f => `${NOM[new Date(f + 'T12:00').getDay()]} ${fd(f)}`;
function pintarDias(){
  const d = $('#fDia').value, m = new Map(DIAS.map(x => [x.fecha, x]));
  $('#dias').innerHTML = [-3,-2,-1,0,1,2,3].map(k => { const f = APP.masDias(d, k), x = m.get(f);
    return `<button class="dia${k === 0 ? ' on' : ''}${x ? '' : ' vac'}${f === HOY() ? ' hoy' : ''}" data-dia="${f}">${esc(dia(f))}<small>${x ? `${nf.format(x.ots)} OTs` : 'sin plan'}</small></button>`; }).join('');
}
$('#dias').addEventListener('click', e => { const b = e.target.closest('[data-dia]'); if (b) irDia(b.dataset.dia); });
$('#dPrev').onclick = () => irDia(APP.masDias($('#fDia').value, -1));
$('#dNext').onclick = () => irDia(APP.masDias($('#fDia').value, 1));
$('#fDia').onchange = () => irDia($('#fDia').value);
function irDia(f){ if (!f) return; $('#fDia').value = f; limpiarPanel(); refrescar(); }

// ============ estado de la carga del W4W ============
const haceTxt = ms => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m/60)} h ${m % 60} min`; };
const cargaAtrasada = () => !ULT || (Date.now() - ULT) > 30 * 60000;
function pintarCarga(){
  $('#cargaW4W').innerHTML = ULT ? `W4W actualizado <b style="color:${cargaAtrasada() ? 'var(--bad)' : 'inherit'}">${esc(p2(ULT.getHours()))}:${esc(p2(ULT.getMinutes()))}</b> (hace ${esc(haceTxt(Date.now() - ULT))})` : '';
}

// ============ plan del día (centro, solo lectura) ============
const ACC = {SUBIDA:'Cargó el plan', AGREGAR:'Agregó OTs', MOVER:'Movió OTs', QUITAR:'Quitó OTs', EDITAR:'Editó', APLICAR:'Cambió el plan'};
function txtHist(h){
  const d = h.despues || {}, a = h.antes;
  if (h.accion === 'SUBIDA') return `Cargó el plan (${(d.fechas || []).map(fd).join(', ')}): ${d.insertadas} OTs${d.reemplazadas ? `, reemplazó ${d.reemplazadas}` : ''}${d.parciales ? `, ${d.parciales} parciales` : ''}`;
  if (h.accion === 'AGREGAR') return `Agregó ${d.insertadas ?? (d.pedidos || []).length} OT(s) al ${fd(h.fecha)} · ${d.ruta || ''} ${d.hora || ''}: ${(d.pedidos || []).slice(0,8).join(', ')}${(d.pedidos || []).length > 8 ? '…' : ''}`;
  if (h.accion === 'APLICAR'){ const p = (d.filas || []).map(x => x.pedido), t = [d.nuevas && `agregó ${d.nuevas}`, d.movidas && `movió ${d.movidas}`, d.cambiadas && `cambió hora/ruta a ${d.cambiadas}`].filter(Boolean).join(', ');
    return `Plan del ${fd(h.fecha)}: ${t || 'sin cambios'}${d.con_liquidadas ? ' (incluye liquidadas)' : ''}${d.con_pend_w4w ? ' (incluye pendientes de W4W)' : ''} · ${p.slice(0,8).join(', ')}${p.length > 8 ? '…' : ''}`; }
  const ots = (a || []).map(x => x.pedido);
  if (h.accion === 'MOVER') return `Movió ${d.n ?? ots.length} OT(s) a ${fd(d.fecha)} ${d.hora || ''} · ${d.ruta || ''}: ${ots.slice(0,8).join(', ')}${ots.length > 8 ? '…' : ''}`;
  if (h.accion === 'QUITAR') return `Quitó ${d.n ?? ots.length} OT(s)${h.fecha ? ` del ${fd(h.fecha)}` : ''} (${d.motivo || ''}): ${ots.slice(0,8).join(', ')}${ots.length > 8 ? '…' : ''}`;
  return ACC[h.accion] || h.accion;
}
const enLima = t => { const x = new Date(t); return {f: APP.iso(x), h: `${p2(x.getHours())}:${p2(x.getMinutes())}`}; };
let SOLO_PEND = false;
function marcarPendientes(){
  for (const p of PLAN){ if (!p.pend){ p.pendTxt = null; continue; }
    const en = p.en ? new Date(p.en) : null, ms = en ? Date.now() - en : 0;
    const rojo = en && ULT && (ULT - en) > 2 * 3600000;   // hubo cargas buenas 2 h después de agregarla y sigue sin aparecer
    p.pendTxt = ` <span class="tag ${rojo ? 't-er' : 't-wa'}">${rojo ? `no aparece en el W4W hace ${esc(haceTxt(ms))} → revisa el número` : `pendiente W4W${en ? ' · hace ' + esc(haceTxt(ms)) : ''}`}</span>`; }
}
function pintar(){
  const d = $('#fDia').value, b = $('#pfBus').value.trim().toUpperCase();
  marcarPendientes();
  const npe = PLAN.filter(p => p.pend).length;
  if (!npe) SOLO_PEND = false;
  const l = PLAN.filter(p => (!b || p.ot.includes(b) || p.cliente.toUpperCase().includes(b)) && (!SOLO_PEND || p.pend));
  const zl = PLAN.filter(p => zonaDe(p) === 'Lima').length, u = PLAN.reduce((a,p) => a + p.unidades, 0);
  document.querySelectorAll('[data-dl]').forEach(x => x.textContent = fd(d));
  $('#pTitulo').textContent = `Plan del ${diaLargo(d)}`;
  const ult = PLAN.slice().sort((x,y) => String(y.en).localeCompare(String(x.en)))[0];
  $('#pTag').innerHTML = ult?.en ? `<span class="tag t-ok">último cambio ${esc(enLima(ult.en).h)} · ${esc(ult.por)}</span>` : '';
  $('#pkpis').innerHTML = [[nf.format(PLAN.length), 'OTs'], [nf.format(u), 'unidades'], [new Set(PLAN.map(p => p.ruta)).size, 'rutas'], [`${zl} / ${PLAN.length - zl}`, 'Lima / Provincia'],
    [PLAN.filter(p => p.parcial).length, 'parciales']].map(([v,t]) => `<span><b>${esc(v)}</b> ${t}</span>`).join('') + '<span class="sp"></span><span class="sub">Solo lectura · los cambios se hacen en el panel de la derecha →</span>';
  pintarCarga();
  let av = '';
  if (cargaAtrasada() && PLAN.length) av += `<div class="aviso er">⚠ El W4W no se actualiza ${ULT ? `hace <b>${esc(haceTxt(Date.now() - ULT))}</b>` : 'todavía'}: cliente, unidades y avance pueden estar desactualizados.</div>`;
  if (npe) av += `<div class="aviso wa"><b>${npe} OT${npe > 1 ? 's' : ''} del día sigue${npe > 1 ? 'n' : ''} sin aparecer en el W4W</b> <button class="lnk" id="bSoloPend">${SOLO_PEND ? 'ver todas' : 'ver cuáles'}</button></div>`;
  $('#pAvisos').innerHTML = av;
  $('#plan').innerHTML = !PLAN.length
    ? `<div class="vacio">No hay plan para el ${esc(diaLargo(d))}.<br><span class="sub">Agrega OTs desde el panel de la derecha (pegando celdas o subiendo el Excel).</span></div>`
    : vista('dia', l, false);
  $('#hist').innerHTML = HIST.map(h => { const t = enLima(h.en); return `<li><div class="sub">${esc(fd(t.f))} ${esc(t.h)} · <b>${esc(APP.aUsuario(h.usuario))}</b></div><div>${esc(txtHist(h))}</div></li>`; }).join('') || '<li class="sub">Sin cambios</li>';
  pintarDias();
}
$('#pfBus').oninput = pintar;
$('#pAvisos').addEventListener('click', e => { if (e.target.closest('#bSoloPend')){ SOLO_PEND = !SOLO_PEND; if (SOLO_PEND) VISTA.dia && (VISTA.dia.todo = true); pintar(); } });
async function refrescar(){
  try { await cargarDia(); pintar(); }
  catch(e){ $('#pAvisos').innerHTML = `<div class="aviso er"><b>No se pudo leer el plan</b> ${esc(errTxt(e))}</div>`; }
}

// ============ menú ⋯ Más ============
$('#bMas').onclick = e => { e.stopPropagation(); $('#pMenu').classList.toggle('open'); };
document.addEventListener('click', e => { if (!e.target.closest('#pMenu')) $('#pMenu').classList.remove('open'); });
$('#pMenu').addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (!b) return; $('#pMenu').classList.remove('open');
  const d = $('#fDia').value;
  if (b.dataset.m === 'exportar') descargar(`plan_${d}.csv`, [['Pedido','Fecha','Hora','Ruta','Cliente','Canal','Zona','Unidades','Parcial','Pendiente W4W'],
    ...PLAN.map(p => [p.ot, fd(p.fdesp) + '/' + p.fdesp.slice(0,4), p.hora, p.ruta, p.cliente, canalDe(p), zonaDe(p), p.unidades, p.parcial ? 'sí' : '', p.pend ? 'sí' : ''])]);
  if (b.dataset.m === 'hist') $('#dHist').showModal();
  if (b.dataset.m === 'reemplazar'){ REEMP = d; $('#cTitulo').textContent = `Reemplazar todo el plan del ${diaLargo(d)}`; paso1(); $('#dCarga').showModal(); }
});

// ============ panel derecho: tabla tipo Excel ============
let MODO = 'agregar', G = [], RES = new Map(), T_REV = null, SEQ = 0, REVISANDO = false;
const COLS = () => MODO === 'agregar' ? [['ot','Pedido','OT_00…'], ['fecha','Fecha','dd/mm/aaaa'], ['hora','Hora','08:00'], ['ruta','Ruta','elige']] : [['ot','Pedido','OT_00…']];
const filaVacia = () => ({ot:'', fecha:'', hora:'', ruta:''});
const fISO = s => { s = String(s || '').trim(); if (!s) return null; let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return s.slice(0,10);
  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.](\d{2,4}))?$/); if (!m) return 'x';
  const y = m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : $('#fDia').value.slice(0,4); return `${y}-${p2(m[2])}-${p2(m[1])}`; };
const hNorm = s => { s = String(s || '').trim().toLowerCase(); if (!s) return null; const m = s.match(/^(\d{1,2})(?::(\d{2}))?\s*(a\.?\s*m\.?|p\.?\s*m\.?)?$/); if (!m) return 'x';
  let h = +m[1]; if (m[3] && /p/.test(m[3]) && h < 12) h += 12; if (m[3] && /a/.test(m[3]) && h === 12) h = 0; return h > 23 || +(m[2] || 0) > 59 ? 'x' : `${p2(h)}:${m[2] || '00'}`; };
const fVer = iso => iso ? `${iso.slice(8,10)}/${iso.slice(5,7)}/${iso.slice(0,4)}` : '';
function pintarGrid(){
  while (G.length < 6 || G[G.length-1].ot) G.push(filaVacia());
  const c = COLS(), d = $('#fDia').value;
  $('#pGrid').innerHTML = `<thead><tr><th class="nn"></th><th class="ic"></th>${c.map(x => `<th>${x[1]}</th>`).join('')}</tr></thead><tbody>${G.map((r,i) => {
    const e = RES.get(i);
    return `<tr><td class="nn">${i+1}</td><td class="ic ${e ? e.c : ''}" title="${esc(e ? e.t : '')}">${e ? e.i : ''}</td>${c.map(([k,,ph]) =>
      `<td><input data-r="${i}" data-k="${k}" value="${esc(k === 'fecha' ? (r.fecha ? fVer(r.fecha) : '') : r[k])}" placeholder="${i === 0 ? (k === 'fecha' ? fVer(d) : ph) : ''}"${k === 'ruta' ? ' list="dlRutas"' : ''} autocomplete="off" spellcheck="false"></td>`).join('')}</tr>`; }).join('')}</tbody>`;
}
$('#pGrid').addEventListener('input', e => { const x = e.target.closest('input[data-r]'); if (!x) return; const r = G[+x.dataset.r], k = x.dataset.k;
  r[k] = k === 'fecha' ? (fISO(x.value) || '') : (k === 'ot' ? x.value.trim().toUpperCase() : x.value.trim());
  if (k === 'fecha') r._fTxt = x.value;
  if (k === 'ot' && +x.dataset.r === G.length - 1 && x.value){ G.push(filaVacia()); const tb = $('#pGrid tbody'); tb.insertAdjacentHTML('beforeend', `<tr><td class="nn">${G.length}</td><td class="ic"></td>${COLS().map(([k2]) => `<td><input data-r="${G.length-1}" data-k="${k2}"${k2 === 'ruta' ? ' list="dlRutas"' : ''} autocomplete="off" spellcheck="false"></td>`).join('')}</tr>`); }
  programarRevision(); });
$('#pGrid').addEventListener('paste', e => { const x = e.target.closest('input[data-r]'); if (!x) return;
  const t = (e.clipboardData || window.clipboardData).getData('text'); if (!/[\t\n]/.test(t.trim())) return; e.preventDefault();
  const c = COLS().map(z => z[0]), r0 = +x.dataset.r, c0 = c.indexOf(x.dataset.k);
  t.replace(/\r/g, '').split('\n').filter(l => l.trim()).forEach((l, i) => { while (G.length <= r0 + i) G.push(filaVacia());
    l.split('\t').forEach((v, j) => { const k = c[c0 + j]; if (!k) return; v = v.trim();
      G[r0+i][k] = k === 'fecha' ? (fISO(v) || '') : k === 'ot' ? v.toUpperCase() : k === 'hora' ? (hNorm(v) === 'x' ? v : (hNorm(v) || '')) : v; }); });
  pintarGrid(); programarRevision(true); });
$('#pGrid').addEventListener('keydown', e => { const x = e.target.closest('input[data-r]'); if (!x || !['Enter','ArrowDown','ArrowUp'].includes(e.key) || (e.key !== 'Enter' && x.list && x.value)) return;
  const n = $(`#pGrid input[data-r="${+x.dataset.r + (e.key === 'ArrowUp' ? -1 : 1)}"][data-k="${x.dataset.k}"]`); if (n){ e.preventDefault(); n.focus(); } });
$('#pFila').onclick = () => { G.push(filaVacia()); pintarGrid(); };
$('#pLimpiar').onclick = () => limpiarPanel();
function limpiarPanel(){ G = []; RES.clear(); $('#pVal').innerHTML = ''; pintarGrid(); pintarPie(); }
document.querySelectorAll('[data-md]').forEach(b => b.onclick = () => { MODO = b.dataset.md;
  document.querySelectorAll('[data-md]').forEach(x => x.setAttribute('aria-pressed', x === b));
  $('#pCols').innerHTML = MODO === 'agregar' ? 'Columnas: <b>Pedido · Fecha · Hora · Ruta</b>' : 'Columna: <b>Pedido</b> (lo demás se ignora)';
  $('#pMot').hidden = MODO !== 'quitar'; $('#pMot').style.display = MODO === 'quitar' ? 'flex' : 'none'; limpiarPanel(); });
$('#pPlant').onclick = () => { const cab = [['Pedido','Fecha','Hora','Ruta']];
  if (!window.XLSX) return descargar('Plantilla_plan_dia.csv', cab);
  const ws = XLSX.utils.aoa_to_sheet(cab); ws['!cols'] = [{wch:16},{wch:12},{wch:8},{wch:22}];
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Plan'); XLSX.writeFile(wb, 'Plantilla_plan_dia.xlsx'); };
const pDrop = $('#pDrop');
pDrop.ondragover = e => { e.preventDefault(); pDrop.classList.add('sobre'); }; pDrop.ondragleave = () => pDrop.classList.remove('sobre');
pDrop.ondrop = e => { e.preventDefault(); pDrop.classList.remove('sobre'); if (e.dataTransfer.files[0]) subirArchivo(e.dataTransfer.files[0]); };
$('#pArch').onchange = e => { if (e.target.files[0]) subirArchivo(e.target.files[0]); e.target.value = ''; };
async function subirArchivo(file){
  try { if (!window.XLSX) throw new Error('Se necesita internet para leer el Excel (librería XLSX).');
    const wb = XLSX.read(await file.arrayBuffer(), {cellDates:false}), ws = wb.Sheets['Plan'] || wb.Sheets['D_B'] || wb.Sheets[wb.SheetNames[0]];
    const f = leerPlantilla(XLSX.utils.sheet_to_json(ws, {header:1, raw:true, defval:null}), MODO === 'agregar');
    if (!f.length) throw new Error('El archivo no tiene OTs debajo de los encabezados.');
    G = f.map(x => ({ot:x.ot, fecha:x.fdesp || '', hora:x.hora || '', ruta:x.ruta || ''})); RES.clear(); pintarGrid(); programarRevision(true);
    $('#pInfo').textContent = `${file.name} · ${f.length} filas`;
  } catch(e){ $('#pVal').innerHTML = `<div class="aviso er">${esc(errTxt(e))}</div>`; }
}

// ============ revisión automática (✓ ! ? ✕) ============
const ICO = {ok:['✓','ok'], wa:['!','wa'], pr:['?','pr'], er:['✕','er'], eq:['=','eq']};
function programarRevision(ya){ clearTimeout(T_REV); REVISANDO = true; pintarPie(); T_REV = setTimeout(revisarPanel, ya ? 0 : 600); }
async function revisarPanel(){
  const d = $('#fDia').value, idx = [], filas = [];
  G.forEach((r,i) => { if (!r.ot) return; idx.push(i);
    filas.push(MODO === 'agregar' ? {pedido:r.ot, fecha:r.fecha && r.fecha !== 'x' ? r.fecha : d, hora:hNorm(r.hora) === 'x' ? r.hora : (hNorm(r.hora) || ''), ruta:r.ruta} : {pedido:r.ot}); });
  RES.clear();
  if (!filas.length){ REVISANDO = false; $('#pVal').innerHTML = ''; pintarGrid(); pintarPie(); return; }
  const s = ++SEQ;
  try {
    const r = await rpc('plan_revisar_dia', {p_fecha:d, p_filas:filas, p_modo:MODO});
    if (s !== SEQ) return;
    for (const x of r){ const i = idx[x.n - 1], g = G[i]; RES.set(i, interpretar(x, g, d)); }
    REVISANDO = false;
  } catch(e){ if (s !== SEQ) return; REVISANDO = false; $('#pVal').innerHTML = `<div class="aviso er">No se pudo revisar: ${esc(errTxt(e))}</div>`; pintarPie(); return; }
  // pinta los íconos sin perder el foco de la celda
  document.querySelectorAll('#pGrid tbody tr').forEach((tr, i) => { const e = RES.get(i), td = tr.cells[1]; td.className = 'ic ' + (e ? e.c : ''); td.textContent = e ? e.i : ''; td.title = e ? e.t : ''; });
  $('#pVal').innerHTML = [...RES.entries()].sort((a,b) => a[0]-b[0]).map(([i,e]) => `<div class="vr ${e.c}"><span class="ic ${e.c}">${e.i}</span><div><b>${esc(e.ot)}</b><div>${esc(e.t)}</div></div></div>`).join('');
  pintarPie();
}
function interpretar(x, g, d){
  const cli = x.cliente ? `${x.cliente} · ${nf.format(x.unidades || 0)} u.` : '', hr = `${x.hora} · ${x.ruta}`;
  let k, t;
  switch (x.estado){
    case 'NUEVA': k = 'ok'; t = `${cli} · ${hr}`; break;
    case 'SIN_CAMBIO': k = 'eq'; t = `Ya está así en el plan del ${fd(x.fecha)} (sin cambios)`; break;
    case 'CAMBIA': k = 'wa'; t = `Ya está en el ${fd(x.fecha)}: ${x.ya_hora} · ${x.ya_ruta} → ${hr}`; break;
    case 'MUEVE': k = 'wa'; t = `Está en el plan del ${fd(x.ya_fecha)} → se mueve al ${fd(x.fecha)} · ${hr}`; break;
    case 'PARCIAL': k = 'wa'; t = `Parcial: estaba en el plan del ${fd(x.antes_fecha)} · ${cli}`; break;
    case 'LIQUIDADA': k = 'pr'; t = `Liquidada${x.liq_en ? ' el ' + fd(String(x.liq_en).slice(0,10)) : ''} → al aplicar te pregunto si la agregas igual`; break;
    case 'NO_W4W': k = 'pr'; t = 'No está en el W4W → al aplicar te pregunto si la agregas como pendiente de W4W'; break;
    case 'REPETIDA': k = 'er'; t = 'Repetida en la tabla (se toma la primera)'; break;
    case 'INCOMPLETA': k = 'er'; t = !x.hora ? 'Falta la hora' : !x.ruta ? 'Falta la ruta' : `Hora no válida: "${x.hora}"`; break;
    case 'QUITA': k = 'ok'; t = `${cli || x.pedido} → sale del ${fd(d)}`; break;
    case 'NO_ESTA': k = 'er'; t = `No está en el plan del ${fd(d)}`; break;
    default: k = 'er'; t = x.estado;
  }
  if (MODO === 'agregar' && g.fecha === 'x'){ k = 'er'; t = `Fecha no válida: "${g._fTxt || ''}"`; }
  else if (MODO === 'agregar' && x.fecha !== d){ k = 'er'; t = `Es del ${fd(x.fecha)}, no del ${fd(d)}: no entra aquí (abre el ${fd(x.fecha)} para cargarla)`; }
  else if (MODO === 'agregar' && !['er','eq'].includes(k)){
    if (x.ruta && !RUTAS.includes(x.ruta)){ t += ' · ruta nueva'; if (k === 'ok') k = 'wa'; }
  }
  return {i:ICO[k][0], c:ICO[k][1], t, ot:x.pedido, estado:x.estado, fecha:x.fecha, liq:x.liq_en};
}
function pintarPie(){
  const d = $('#fDia').value, v = [...RES.values()];
  const n = v.filter(e => MODO === 'agregar' ? !['er','eq'].includes(e.c) : e.estado === 'QUITA').length;
  $('#pAplicar').className = 'btn ' + (MODO === 'agregar' ? 'pri' : 'pel');
  $('#pAplicar').textContent = MODO === 'agregar' ? `Aplicar al ${fd(d)}` : `Quitar del ${fd(d)}`;
  $('#pAplicar').disabled = REVISANDO || !n;
  if (REVISANDO && G.some(r => r.ot)) $('#pInfo').textContent = 'Revisando…';
  else if (v.length) $('#pInfo').textContent = `${n} de ${v.length} se pueden ${MODO === 'agregar' ? 'aplicar' : 'quitar'}`;
  else $('#pInfo').textContent = 'Escribe, pega o sube OTs';
}

// ============ aplicar / quitar ============
function confirmar(titulo, html, si, no){
  return new Promise(res => { $('#kTit').textContent = titulo; $('#kCuerpo').innerHTML = html; $('#kSi').textContent = si; $('#kNo').textContent = no;
    const fin = v => { $('#dConf').close(); res(v); };
    $('#kSi').onclick = () => fin(true); $('#kNo').onclick = () => fin(false); $('#dConf').onclose = () => res(null); $('#dConf').showModal(); });
}
$('#pAplicar').onclick = async () => {
  const d = $('#fDia').value, v = [...RES.values()], btn = $('#pAplicar');
  try {
    if (MODO === 'quitar'){
      const q = v.filter(e => e.estado === 'QUITA').map(e => e.ot);
      const ok = await confirmar(`Quitar ${q.length} OT(s) del plan del ${fd(d)}`, `<div>${esc(q.slice(0,30).join(', '))}${q.length > 30 ? '…' : ''}</div><div class="sub">Motivo: <b>${esc($('#qMot').value)}</b>. No se borran: quedan en el historial.</div>`, 'Sí, quitar', 'Cancelar');
      if (!ok) return;
      btn.disabled = true; const n = await rpc('plan_quitar_pedidos', {p_fecha:d, p_pedidos:q, p_motivo:$('#qMot').value});
      limpiarPanel(); $('#pVal').innerHTML = `<div class="aviso ok">✓ ${n} OT(s) quitadas del ${fd(d)}</div>`; await refrescar(); return;
    }
    const liq = v.filter(e => e.estado === 'LIQUIDADA'), pen = v.filter(e => e.estado === 'NO_W4W');
    let conLiq = false, conPen = false;
    if (liq.length || pen.length){
      const atr = cargaAtrasada();
      const html = (liq.length ? `<div><b>Estas OTs ya salieron completas en el W4W:</b><ul>${liq.map(e => `<li><b>${esc(e.ot)}</b> — liquidada${e.liq ? ' el ' + esc(fd(String(e.liq).slice(0,10))) : ''}</li>`).join('')}</ul></div>` : '') +
        (pen.length ? `<div><b>Estas OTs aún no están en el W4W:</b><ul>${pen.map(e => `<li><b>${esc(e.ot)}</b></li>`).join('')}</ul>
          <div class="sub">Última actualización del W4W: <b>${ULT ? `${p2(ULT.getHours())}:${p2(ULT.getMinutes())} (hace ${esc(haceTxt(Date.now() - ULT))})` : 'sin datos'}</b>. Si entran, quedan como <b>pendiente de W4W</b> y se completan solas cuando aparezcan.</div>
          ${atr ? `<div class="aviso er" style="margin-top:8px">⚠ El W4W no se actualiza hace ${esc(ULT ? haceTxt(Date.now() - ULT) : 'mucho')}. Es posible que estas OTs sí existan y la carga no las haya traído.</div>` : ''}</div>` : '');
      const r = await confirmar('Hay OTs que necesitan tu confirmación', html + `<div><b>¿Deseas agregarlas igual al plan?</b></div>`, 'Sí, agregarlas igual', 'No, solo las demás');
      if (r === null) return;
      conLiq = conPen = r;
      if (!r && !v.some(e => ['ok','wa'].includes(e.c))) return;
    }
    btn.disabled = true; btn.textContent = 'Aplicando…';
    const filas = G.filter(r => r.ot).map(r => ({pedido:r.ot, fecha:r.fecha && r.fecha !== 'x' ? r.fecha : d, hora:hNorm(r.hora) === 'x' ? r.hora : (hNorm(r.hora) || ''), ruta:r.ruta}));
    const r = await rpc('plan_aplicar', {p_fecha:d, p_filas:filas, p_con_liquidadas:conLiq, p_con_pend_w4w:conPen});
    limpiarPanel();
    $('#pVal').innerHTML = `<div class="aviso ok">✓ Listo: ${[r.nuevas && `${r.nuevas} agregadas`, r.movidas && `${r.movidas} movidas`, r.cambiadas && `${r.cambiadas} con hora/ruta cambiada`].filter(Boolean).join(' · ') || 'sin cambios'}. Queda en el historial.</div>`;
    await refrescar();
  } catch(e){ $('#pVal').insertAdjacentHTML('afterbegin', `<div class="aviso er">${esc(errTxt(e))}</div>`); pintarPie(); }
};

// ============ pestañas Plan del día / Planes pasados ============
$('#secPlan').addEventListener('change', e => { const z = e.target.closest('[data-zonas]'); if (!z) return; const V = VISTA[z.dataset.zonas]; V.zonas = z.checked;
  try { localStorage.setItem('plan_zonas', z.checked ? '1' : '0'); } catch(er){} if (z.dataset.zonas === 'dia') pintar(); else pintarRevision(); });
$('#secPlan').addEventListener('click', e => {
  const t = e.target.closest('[data-tab]'); if (t){ $('#tabs').querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed', b === t));
    const pas = t.dataset.tab === 'pas'; $('#secPas').hidden = !pas; $('#secDia').hidden = pas;
    $('#secPas').style.display = pas ? 'flex' : 'none'; $('#secDia').style.display = pas ? 'none' : '';
    ['#dPrev','#dias','#dNext','#fDia'].forEach(s => $(s).style.visibility = pas ? 'hidden' : ''); if (pas) cargarPasados(); return; }
  const r = e.target.closest('[data-pas]'); if (r){ PAS_SEL = r.dataset.pas; cargarPasado().catch(er => aviso('#pasDet', er)); return; }
  const pf = e.target.closest('[data-pf]'); if (pf){ PAS_FILTRO = pf.dataset.pf; pintarPasados(); return; }
  if (e.target.closest('#pasXls')){
    descargar(`plan_${PAS_SEL}.csv`, [['OT','Cliente','Fecha despacho','Hora','Ruta','Pedido','Liquidado ese día','Liquidado después','Pendiente','Estado','Replanificada'],
      ...PAS_DET.map(o => [o.pedido, o.cliente, PAS_SEL, o.hora, o.ruta, o.pedido_u, o.liq_dia, o.liq_despues, o.pendiente, o.estado, o.replanificada || ''])]); return; }
  if (e.target.closest('[data-cerrar]')) e.target.closest('dialog').close();
});

setInterval(() => { if (APP.pestana() === 'Plan' && !document.hidden){ pintarCarga(); } }, 60000);
window.PLAN = {mostrar(){ if (!LISTO){ LISTO = true; $('#fDia').value = HOY(); $('[data-md="agregar"]').click(); } refrescar(); }};
}
