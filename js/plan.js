// ============ pestaña Plan de despachos (solo admin y planificación) ============
{
const {$, esc, nf, p2, fd, dia, sb, errTxt, descargar} = APP;
const RUTAS_BASE = ['Ruta 1 - Lima','Ruta 2 - Lima','Ruta 3 - Lima','Ruta Provincia','Ripley','Ruta Taller','Ruta Institucional','Ruta Online Dinet'];
const HOY = () => APP.hoy();
const rpc = async (fn, args) => { const {data, error} = await sb.rpc(fn, args); if (error) throw error; return data; };
const aviso = (el, e) => { $(el).insertAdjacentHTML('beforeend', `<div class="alerta er"><div>${esc(errTxt(e))}</div></div>`); };

// ============ datos (vienen de Supabase) ============
let PLAN = [], HIST = [], PP = [], RUTAS = RUTAS_BASE.slice(), LISTO = false;
const fila = r => ({id:r.id, ot:r.pedido, fdesp:r.fecha, hora:r.hora || '', ruta:r.ruta || '', corte:r.corte || 1, zona:r.zona, parcial:!!r.parcial,
  cliente:r.cliente || '(pendiente de W4W)', motivo:r.motivo || '(pendiente)', canal:r.canal, unidades:+r.unidades || 0, pend:!r.existe, liquidada:!!r.liquidada,
  por:APP.aUsuario(r.actualizado_por), en:r.actualizado_en});
async function cargarDia(){
  const d = $('#fDia').value;
  const [pl, h, pp] = await Promise.all([APP.todo(() => sb.rpc('plan_listar', {p_desde:d, p_hasta:d}).order('id')), rpc('historial', {p_limite:200}), APP.todo(() => sb.rpc('para_planificar').order('pedido'))]);   // máx. 1000 filas por pedido: por páginas
  PLAN = pl.map(fila); HIST = h; PP = pp;
  RUTAS = [...new Set([...RUTAS_BASE, ...PLAN.map(p => p.ruta), ...PP.map(p => p.antes_ruta)].filter(Boolean))];
  for (const s of ['#aRuta', '#mRuta']){ const v = $(s).value; $(s).innerHTML = RUTAS.map(r => `<option>${esc(r)}</option>`).join(''); if (v) $(s).value = v; }
}
// pone una ruta en un <select>; si no existe en la lista, la agrega
const ponerRuta = (sel, v) => { if (!v) return; const el = $(sel); if (![...el.options].some(o => o.value === v)) el.add(new Option(v, v)); el.value = v; };
async function refrescar(){
  try { await cargarDia(); pintar(); }
  catch(e){ $('#estado').className = 'estado no'; $('#estado').innerHTML = `<b>No se pudo leer el plan</b><span class="sub">${esc(errTxt(e))}</span>`; }
}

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
  const sel = `<div class="acc" style="justify-content:space-between;margin-bottom:10px"><div class="vsel" role="group" aria-label="Vista del plan" data-cont="${cont}">${[['td','Como la tabla dinámica'],['mx','Hora × Ruta'],['tj','Tarjetas por ruta']]
    .map(([k,t]) => `<button data-modo="${k}" aria-pressed="${V.modo===k}">${t}</button>`).join('')}</div>${V.modo==='td' ? `<div class="acc"><div class="vsel" role="group" aria-label="Agrupar" data-cont="${cont}">${[['cz','Canal › Zona › Cliente'],['dh','Despacho › Hora › Ruta']].map(([k,t]) => `<button data-agr="${k}" aria-pressed="${V.agr===k}">${t}</button>`).join('')}</div><button class="btn" data-cont="${cont}" data-abrir="1">Abrir todo</button><button class="btn" data-cont="${cont}" data-abrir="0">Cerrar todo</button></div>` : ''}</div>`;
  if (!filas.length) return sel + '<div class="vacio">Sin OTs</div>';
  const mots = [...new Set(filas.map(f => f.motivo))].sort(), sum = l => l.reduce((a,f) => a + f.unidades, 0);
  const porMot = l => mots.map(m => { const u = l.filter(f => f.motivo === m).reduce((a,f) => a + f.unidades, 0); return `<td class="n">${u ? nf.format(u) : ''}</td>`; }).join('');
  const agrupa = (l, k) => { const m = new Map(); l.forEach(f => { if (!m.has(f[k])) m.set(f[k], []); m.get(f[k]).push(f); }); return [...m.entries()].sort((x,y) => String(x[0]).localeCompare(String(y[0]))); };
  const ck = o => conSel && o.id ? `<input type="checkbox" data-s="${o.id}" ${SEL.has(o.id)?'checked':''} aria-label="Seleccionar ${esc(o.ot)}" style="min-height:0;width:18px;height:18px">` : '';
  const marcas = o => `${o.parcial ? ' <span class="tag t-in">parcial</span>' : ''}${o.pend ? ' <span class="tag t-wa">pendiente W4W</span>' : ''}${o.liquidada ? ' <span class="tag t-ok">liquidada</span>' : ''}`;
  if (V.modo === 'td' && V.agr === 'cz'){
    const cols = l => `<td class="n">${nf.format(l.length)}</td><td class="n">${nf.format(sum(l))}</td>`;
    const fs = filas.map(f => ({...f, _canal: canalDe(f), _zona: zonaDe(f)}));
    const canales = agrupa(fs, '_canal').sort((a,b) => ((ORD_CANAL.indexOf(a[0])+1)||99) - ((ORD_CANAL.indexOf(b[0])+1)||99));
    const tg = (ab, claro) => `<span class="cv"${claro ? ' style="color:#c8d3e6"' : ''}>${ab ? '⊟' : '⊞'}</span>`;
    let h = '';
    for (const [c, lc] of canales){
      const kc = 'c|'+c, abc = V.todo || !V.cerrados.has(kc);
      h += `<tr class="f0 ru" data-cont="${cont}" data-k="${esc(kc)}" data-niv="c"><td></td><td colspan="2">${tg(abc,1)}${esc(c)}</td>${cols(lc)}</tr>`;
      if (!abc) continue;
      for (const [z, lz] of agrupa(lc, '_zona')){
        const kz = kc+'|'+z, abz = V.todo || !V.cerrados.has(kz);
        h += `<tr class="f1 ru" data-cont="${cont}" data-k="${esc(kz)}" data-niv="z"><td></td><td colspan="2" style="padding-left:30px">${tg(abz)}<span class="zona">${esc(z.toUpperCase())}</span></td>${cols(lz)}</tr>`;
        if (!abz) continue;
        for (const [cl, lcl] of agrupa(lz, 'cliente')){
          const k = kz+'|'+cl, ab = V.todo || V.abiertos.has(k);
          h += `<tr class="ru" data-cont="${cont}" data-k="${esc(k)}"><td></td><td colspan="2" style="padding-left:56px">${tg(ab)}${esc(cl)}</td>${cols(lcl)}</tr>`;
          if (ab) for (const o of lcl.slice().sort((x,y) => x.ot.localeCompare(y.ot)))
            h += `<tr><td>${ck(o)}</td><td style="padding-left:86px"><b>${esc(o.ot)}</b>${marcas(o)}</td><td class="sub">${esc(dia(o.fdesp))} · ${esc(o.hora)} · ${esc(o.ruta)}</td>${cols([o])}</tr>`;
        }
      }
    }
    h += `<tr class="tt"><td colspan="3">Total general</td>${cols(fs)}</tr>`;
    return sel + `<div style="overflow:auto;border:1px solid var(--line);border-radius:12px"><table class="td"><thead><tr><th style="width:34px"></th><th>Canal / Zona / Cliente / Pedido</th><th>Despacho · hora · ruta</th><th class="n">Pedidos</th><th class="n">Unidades</th></tr></thead><tbody>${h}</tbody></table></div>`;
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
let REV = null, FILAS = null, NOMBRE = '', ALERTA = null; const ABIERTOS_REP = new Set();
function paso(n){ document.querySelectorAll('#pasos span').forEach((s,i) => s.classList.toggle('on', i === n-1)); }
function paso1(){
  paso(1); REV = null;
  $('#cuerpo').innerHTML = `<div class="drop" id="drop"><b style="font-size:16px">Arrastra aquí el Excel del plan</b><span class="sub">Una fila por OT con 4 columnas: <b>N° Pedido · Fecha de despacho · Hora despacho · Ruta</b>. Cliente, motivo, canal y unidades salen del W4W.</span>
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
    NOMBRE = file.name; const filas = leerHoja(XLSX.utils.sheet_to_json(ws, {header:1, raw:true, defval:null}));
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
    ${fechas.some(f => f < HOY()) ? `<div class="alerta wa"><div><b>Ojo: hay fechas de despacho pasadas (${esc(fechas.filter(f => f < HOY()).map(fd).join(', '))})</b></div></div>` : ''}`;
  $('#pie').innerHTML = `<button class="btn" id="bVolver">← Elegir otro archivo</button><div class="acc"><span class="sub">${pend ? `Falta decidir ${pend} OT(s) parciales (planificadas antes)` : `Reemplaza el plan que hubiera para ${esc(fechas.map(fd).join(', '))}`}</span><button class="btn pri" id="bOk" ${pend || !entra.length ? 'disabled' : ''}>OK, guardar plan (${entra.length} OTs)</button></div>`;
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
    if (fechas[0]) $('#fDia').value = fechas[0];
    SEL.clear(); refrescar();
  } catch(e){ $('#bOk').disabled = false; $('#bOk').textContent = 'OK, guardar plan'; aviso('#cuerpo', e); $('#cuerpo').scrollTop = 1e6; }
}

// ============ agregar OTs ============
let REV_A = null;
$('#bAgregar').onclick = () => { $('#aFecha').value = $('#fDia').value; $('#aOts').value = ''; $('#aRev').innerHTML = ''; $('#aOk').disabled = true; REV_A = null; $('#dAgregar').showModal(); };
async function revisarAgregar(decidirSi){
  const ots = [...new Set($('#aOts').value.split(/[\s,;]+/).map(s => s.trim().toUpperCase()).filter(Boolean))];
  if (!ots.length){ $('#aRev').innerHTML = '<div class="sub">Pega al menos una OT.</div>'; return; }
  const f0 = $('#aFecha').value, filas = ots.map(ot => ({ot, fdesp:f0, hora:$('#aHora').value, ruta:$('#aRuta').value, corte:+$('#aCorte').value}));
  $('#aRev').innerHTML = '<div class="sub">Revisando en el W4W…</div>'; $('#aOk').disabled = true;
  try {
    const ya = f0 === $('#fDia').value ? PLAN : (await APP.todo(() => sb.rpc('plan_listar', {p_desde:f0, p_hasta:f0}).order('id'))).map(fila);
    const yaHoy = filas.filter(f => ya.some(p => p.ot === f.ot));
    REV_A = await revisar(filas.filter(f => !yaHoy.includes(f))); REV_A.yaHoy = yaHoy;
    if (decidirSi) REV_A.repetidas.forEach(r => r.decision = 'si');
    pintarAgregar();
  } catch(e){ $('#aRev').innerHTML = ''; aviso('#aRev', e); }
}
function pintarAgregar(){
  const R = REV_A, pend = R.repetidas.filter(r => r.decision === null).length, entra = [...R.ok, ...R.repetidas.filter(r => r.decision === 'si')];
  const lin = (cls, t, l) => l.length ? `<div class="alerta ${cls}"><div><b>${t}</b> <span class="tag ${cls==='wa'?'t-wa':'t-er'}">${l.length}</span></div><div style="padding:0 16px 12px" class="sub">${esc(l.map(f => f.ot).join(', '))}</div></div>` : '';
  $('#aRev').innerHTML = (R.ok.length ? `<div class="alerta"><div><b>Listas para agregar</b> <span class="tag t-ok">${R.ok.length}</span></div>${tablaOT(R.ok)}</div>` : '') +
    (R.repetidas.length ? `<div class="alerta wa"><div><div><b>Ya planificadas antes: son parciales</b> <span class="tag t-wa">${R.repetidas.length}</span><div class="sub">El plan anterior no cambia.</div></div><div class="dec"><button class="si" data-todas="si">Incluir todas</button><button class="no" data-todas="no">No incluir</button></div></div>${tablaOT(R.repetidas,
      {th:'<th>Estaba el</th><th>¿Incluir?</th>', td:(f,i) => `<td>${esc(fd(f.antes.fdesp))} · ${esc(f.antes.ruta)}</td><td><span class="dec"><button class="si" data-r="${i}" data-d="si" aria-pressed="${f.decision==='si'}">Incluir</button><button class="no" data-r="${i}" data-d="no" aria-pressed="${f.decision==='no'}">No</button></span></td>`})}</div>` : '') +
    lin('er', 'Ya están en el plan de ese día', R.yaHoy) + lin('wa', 'Todavía no están en el W4W (entran como pendientes)', R.noW4W) + lin('er', 'Ya liquidadas (no entran)', R.liquidadas) + lin('er', 'Repetidas', R.dupArchivo) + lin('er', 'Falta fecha, hora o ruta', R.errores);
  $('#aOk').disabled = pend > 0 || !entra.length; $('#aOk').textContent = `Agregar al plan (${entra.length})`;
}
$('#aRevisar').onclick = () => revisarAgregar(false);
$('#aRev').addEventListener('click', e => { const b = e.target.closest('[data-r],[data-todas]'); if (!b || !REV_A) return;
  if (b.dataset.todas) REV_A.repetidas.forEach(r => r.decision = b.dataset.todas); else REV_A.repetidas[+b.dataset.r].decision = b.dataset.d; pintarAgregar(); });
$('#aOk').onclick = async () => {
  const R = REV_A, entra = [...R.ok, ...R.repetidas.filter(r => r.decision === 'si')];
  $('#aOk').disabled = true;
  try {
    await rpc('plan_agregar', {p_pedidos: entra.map(f => f.ot), p_fecha: $('#aFecha').value, p_hora: $('#aHora').value, p_ruta: $('#aRuta').value, p_corte: +$('#aCorte').value});
    $('#dAgregar').close(); $('#fDia').value = $('#aFecha').value; SEL.clear(); refrescar();
  } catch(e){ $('#aOk').disabled = false; aviso('#aRev', e); }
};

// ============ quitar y mover OTs ============
$('#bQuitar').onclick = () => { $('#qTxt').textContent = `${SEL.size} OT(s) seleccionada(s) del ${fd($('#fDia').value)}. No se borran: quedan en el historial con el motivo.`; $('#dQuitar').showModal(); };
$('#qOk').onclick = async () => {
  try { await rpc('plan_quitar', {p_ids:[...SEL], p_motivo:$('#qMot').value}); SEL.clear(); $('#dQuitar').close(); refrescar(); }
  catch(e){ $('#qTxt').textContent = errTxt(e); }
};
$('#bMover').onclick = () => { const l = PLAN.filter(p => SEL.has(p.id)); if (!l.length) return;
  $('#mTxt').textContent = `${l.length} OT(s): ${l.slice(0,6).map(p => p.ot).join(', ')}${l.length > 6 ? '…' : ''}`;
  $('#mFecha').value = l[0].fdesp; $('#mHora').value = l[0].hora; ponerRuta('#mRuta', l[0].ruta); $('#dMover').showModal(); };
$('#mOk').onclick = async () => {
  try { await rpc('plan_mover', {p_ids:[...SEL], p_fecha:$('#mFecha').value, p_hora:$('#mHora').value, p_ruta:$('#mRuta').value});
    SEL.clear(); $('#dMover').close(); refrescar(); }
  catch(e){ $('#mTxt').textContent = errTxt(e); }
};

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

// ============ para planificar ============
let PP_TAB = 'pend'; const PP_SEL = new Set();
const ppPend = () => PP.filter(p => p.tipo === 'pend'), ppNue = () => PP.filter(p => p.tipo === 'nueva');
function pintarPorPlan(){
  const pa = ppPend(), nu = ppNue(), d = $('#fDia').value;
  [...PP_SEL].forEach(o => { if (!PP.some(p => p.pedido === o)) PP_SEL.delete(o); });
  const lista = PP_TAB === 'pend' ? pa : nu;
  const ck = o => `<input type="checkbox" data-pp="${esc(o)}" ${PP_SEL.has(o)?'checked':''} aria-label="Elegir ${esc(o)}" style="min-height:0;width:18px;height:18px">`;
  const filas = PP_TAB === 'pend'
    ? lista.map(p => `<tr><td>${ck(p.pedido)}</td><td><b>${esc(p.pedido)}</b></td><td>${esc(p.cliente || '')}</td><td class="sub">${esc(p.motivo || '')}</td><td>${esc(fd(p.antes_fecha))} · ${esc(p.antes_hora || '')} · ${esc(p.antes_ruta || '')}</td><td class="n">${nf.format(p.unidades || 0)}</td><td class="n"><b style="color:var(--bad)">${nf.format(p.pendiente || 0)}</b></td><td><span class="tag ${COL_EST[p.estado] || ''}">${esc(p.estado)}</span></td></tr>`).join('')
    : lista.map(n => `<tr><td>${ck(n.pedido)}</td><td><b>${esc(n.pedido)}</b></td><td>${esc(n.cliente || '')}</td><td class="sub">${esc(n.motivo || '')}</td><td>${n.registrada ? `${esc(fd(n.registrada.slice(0,10)))} ${esc(n.registrada.slice(11,16))}` : ''}</td><td class="n">${nf.format(n.unidades || 0)}</td><td><span class="tag ${/liber/i.test(n.estado || '') ? 't-ok' : 't-in'}">${esc(n.estado || '')}</span></td></tr>`).join('');
  const th = PP_TAB === 'pend' ? '<th></th><th>OT</th><th>Cliente</th><th>Motivo</th><th>Estaba en</th><th class="n">Pedido</th><th class="n">Pendiente</th><th>Estado</th>'
                               : '<th></th><th>OT</th><th>Cliente</th><th>Motivo</th><th>Registrada en W4W</th><th class="n">Unid.</th><th>W4W</th>';
  $('#porPlan').hidden = !pa.length && !nu.length;
  $('#porPlan').innerHTML = `<div class="cab"><div><h2>Para planificar</h2><div class="sub">OTs que todavía no tienen plan. Márcalas y agrégalas al plan del ${esc(fd(d))}.</div></div>
      <div class="pp-tabs" role="group" aria-label="Lista"><button data-pp-tab="pend" aria-pressed="${PP_TAB==='pend'}">Quedaron pendientes<span class="cnt">${pa.length}</span></button><button data-pp-tab="nue" aria-pressed="${PP_TAB==='nue'}">Nuevas en W4W sin plan<span class="cnt" style="background:var(--navy)">${nu.length}</span></button></div></div>
    <div style="padding:6px 18px 14px">${lista.length ? `<div style="overflow:auto;max-height:280px"><table><thead><tr>${th}</tr></thead><tbody>${filas}</tbody></table></div>` : '<div class="vacio">Nada pendiente aquí</div>'}
      <div class="acc" style="justify-content:space-between;margin-top:10px"><span class="sub">${PP_TAB==='pend' ? 'No salieron completas en su plan (últimos 7 días) y no están en ningún plan posterior.' : 'Registradas en el W4W los últimos 7 días, sin liquidar y sin plan.'}</span>
      <div class="acc"><button class="btn" data-pp-todas="1">Marcar todas</button><button class="btn pri" id="ppAdd" ${PP_SEL.size ? '' : 'disabled'}>Agregar ${PP_SEL.size || ''} al plan del ${esc(fd(d))}</button></div></div></div>`;
}
$('#secPlan').addEventListener('change', e => { const c = e.target.closest('[data-pp]'); if (!c) return; c.checked ? PP_SEL.add(c.dataset.pp) : PP_SEL.delete(c.dataset.pp); pintarPorPlan(); });
$('#secPlan').addEventListener('click', e => {
  const t = e.target.closest('[data-tab]'); if (t){ $('#tabs').querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed', b === t));
    const pas = t.dataset.tab === 'pas'; $('#secPas').hidden = pas ? false : true; $('#secDia').hidden = pas;
    $('#secPas').style.display = pas ? 'flex' : 'none'; $('#secDia').style.display = pas ? 'none' : 'flex';
    document.querySelectorAll('#bCargar,#bAgregar,#bMover,#bQuitar,#fDia').forEach(x => x.closest('label') ? x.closest('label').hidden = pas : x.hidden = pas); if (pas) cargarPasados(); return; }
  const r = e.target.closest('[data-pas]'); if (r){ PAS_SEL = r.dataset.pas; cargarPasado().catch(er => aviso('#pasDet', er)); return; }
  const pf = e.target.closest('[data-pf]'); if (pf){ PAS_FILTRO = pf.dataset.pf; pintarPasados(); return; }
  if (e.target.closest('#pasXls')){
    descargar(`plan_${PAS_SEL}.csv`, [['OT','Cliente','Fecha despacho','Hora','Ruta','Pedido','Liquidado ese día','Liquidado después','Pendiente','Estado','Replanificada'],
      ...PAS_DET.map(o => [o.pedido, o.cliente, PAS_SEL, o.hora, o.ruta, o.pedido_u, o.liq_dia, o.liq_despues, o.pendiente, o.estado, o.replanificada || ''])]); return; }
  const tt = e.target.closest('[data-pp-tab]'); if (tt){ PP_TAB = tt.dataset.ppTab; PP_SEL.clear(); pintarPorPlan(); return; }
  if (e.target.closest('[data-pp-todas]')){ (PP_TAB === 'pend' ? ppPend() : ppNue()).forEach(o => PP_SEL.add(o.pedido)); pintarPorPlan(); return; }
  if (e.target.closest('#ppAdd')){ $('#bAgregar').click(); $('#aOts').value = [...PP_SEL].join('\n');
    const prev = PP_TAB === 'pend' && ppPend().find(p => PP_SEL.has(p.pedido));
    if (prev){ ponerRuta('#aRuta', prev.antes_ruta); if (prev.antes_hora) $('#aHora').value = prev.antes_hora; }   // propone la ruta y hora que tenía
    PP_SEL.clear(); revisarAgregar(true); return; }
  if (e.target.closest('[data-cerrar]')) e.target.closest('dialog').close();
});

// ============ plan del día ============
const ACC = {SUBIDA:'Cargó el plan', AGREGAR:'Agregó OTs', MOVER:'Movió OTs', QUITAR:'Quitó OTs', EDITAR:'Editó'};
function txtHist(h){
  const d = h.despues || {}, a = h.antes;
  if (h.accion === 'SUBIDA') return `Cargó el plan (${(d.fechas || []).map(fd).join(', ')}): ${d.insertadas} OTs${d.reemplazadas ? `, reemplazó ${d.reemplazadas}` : ''}${d.parciales ? `, ${d.parciales} parciales` : ''}`;
  if (h.accion === 'AGREGAR') return `Agregó ${d.insertadas ?? (d.pedidos || []).length} OT(s) al ${fd(h.fecha)} · ${d.ruta || ''} ${d.hora || ''}: ${(d.pedidos || []).slice(0,8).join(', ')}${(d.pedidos || []).length > 8 ? '…' : ''}`;
  const ots = (a || []).map(x => x.pedido);
  if (h.accion === 'MOVER') return `Movió ${d.n ?? ots.length} OT(s) a ${fd(d.fecha)} ${d.hora || ''} · ${d.ruta || ''}: ${ots.slice(0,8).join(', ')}${ots.length > 8 ? '…' : ''}`;
  if (h.accion === 'QUITAR') return `Quitó ${d.n ?? ots.length} OT(s) (${d.motivo || ''}): ${ots.slice(0,8).join(', ')}${ots.length > 8 ? '…' : ''}`;
  return ACC[h.accion] || h.accion;
}
const enLima = t => { const x = new Date(t); return {f: APP.iso(x), h: `${p2(x.getHours())}:${p2(x.getMinutes())}`}; };
function pintar(){
  const d = $('#fDia').value, b = $('#pfBus').value.trim().toUpperCase();
  [...SEL].forEach(id => { if (!PLAN.some(p => p.id === id)) SEL.delete(id); });
  const l = PLAN.filter(p => !b || p.ot.includes(b) || p.cliente.toUpperCase().includes(b));
  const zl = PLAN.filter(p => zonaDe(p) === 'Lima').length;
  $('#pTitulo').textContent = `Plan del ${dia(d)}`;
  $('#pkpis').innerHTML = [['OTs planificadas', PLAN.length], ['Unidades', nf.format(PLAN.reduce((a,p)=>a+p.unidades,0))], ['Rutas', new Set(PLAN.map(p=>p.ruta)).size],
    ['Lima / Provincia', `${zl} / ${PLAN.length - zl}`], ['Parciales · pend. W4W', `${PLAN.filter(p => p.parcial).length} · ${PLAN.filter(p => p.pend).length}`]]
    .map(([t,v]) => `<div class="kpi"><div class="sub">${t}</div><b>${esc(v)}</b></div>`).join('');
  $('#plan').innerHTML = !PLAN.length
    ? `<div class="vacio">No hay plan para el ${esc(fd(d))}.<br><br><button class="btn pri" data-ir="cargar">Cargar plan</button></div>`
    : `<div style="padding:14px 18px">${vista('dia', l, true)}<div class="sub" style="margin-top:8px">Para mover o quitar OTs: abre el cliente (o la ruta) y marca las OTs.</div></div>`;
  const ult = PLAN.slice().sort((x,y) => String(y.en).localeCompare(String(x.en)))[0], npa = ppPend().length;
  $('#estado').className = 'estado' + (PLAN.length ? '' : ' no');
  $('#estado').innerHTML = PLAN.length
    ? `<b>✔ Plan del ${esc(fd(d))} cargado</b><span class="sub">${PLAN.length} OTs · ${nf.format(PLAN.reduce((a,p)=>a+p.unidades,0))} u. · ${new Set(PLAN.map(p=>p.ruta)).size} rutas</span>${ult?.en ? `<span class="sub">último cambio: <b>${esc(ult.por)}</b> ${esc(fd(enLima(ult.en).f))} ${esc(enLima(ult.en).h)}</span>` : ''}<span class="sub" style="margin-left:auto">${npa ? `<b style="color:var(--mid)">${npa} OTs pendientes de días anteriores sin planificar</b>` : 'sin pendientes de días anteriores'}</span>`
    : `<b>Todavía no hay plan para el ${esc(fd(d))}</b><span class="sub">Carga el Excel o agrega OTs desde "Para planificar".</span><button class="btn pri" style="margin-left:auto" data-ir="cargar">Cargar plan</button>`;
  pintarPorPlan();
  $('#bMover').disabled = !SEL.size; $('#bMover').textContent = SEL.size ? `Mover OTs (${SEL.size})` : 'Mover OTs';
  $('#bQuitar').disabled = !SEL.size; $('#bQuitar').textContent = SEL.size ? `Quitar OTs (${SEL.size})` : 'Quitar OTs';
  $('#pcTodo').checked = PLAN.length > 0 && PLAN.every(p => SEL.has(p.id));
  $('#hist').innerHTML = HIST.map(h => { const t = enLima(h.en); return `<li><div class="sub">${esc(fd(t.f))} ${esc(t.h)} · <b>${esc(APP.aUsuario(h.usuario))}</b></div><div>${esc(txtHist(h))}</div></li>`; }).join('') || '<li class="sub">Sin cambios</li>';
}
$('#plan').addEventListener('change', e => { const c = e.target.closest('[data-s]'); if (!c) return; c.checked ? SEL.add(+c.dataset.s) : SEL.delete(+c.dataset.s); pintar(); });
$('#secPlan').addEventListener('click', e => { if (e.target.closest('[data-ir="cargar"]')) $('#bCargar').click(); });
$('#pcTodo').onchange = e => { PLAN.forEach(p => e.target.checked ? SEL.add(p.id) : SEL.delete(p.id)); pintar(); };
$('#fDia').onchange = () => { SEL.clear(); refrescar(); };
$('#pfBus').oninput = pintar;
$('#bCargar').onclick = () => { paso1(); $('#dCarga').showModal(); };

window.PLAN = {mostrar(){ if (!LISTO){ LISTO = true; $('#fDia').value = HOY(); } refrescar(); }};
}
