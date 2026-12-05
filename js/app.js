// ============ armazón: sesión, roles, pestañas, usuarios ============
// La clave de abajo es la PÚBLICA de Supabase: sola no da acceso a nada (todo pasa por login y roles).
const APP = (() => {
  const SUPABASE_URL = 'https://ffluoxqupzhgbisshvlx.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_ESwViVldLbQsdcvWfr-Jqg_zvyBoSuN';
  const DOMINIO = 'dinet.avance';   // "jperez" -> jperez@dinet.avance
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {db:{schema:'web'}, auth:{persistSession:true, autoRefreshToken:true}});
  const $ = s => document.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const nf = new Intl.NumberFormat('es-PE');
  const p2 = n => String(n).padStart(2,'0');
  const iso = d => `${d.getFullYear()}-${p2(d.getMonth()+1)}-${p2(d.getDate())}`;
  const hoy = () => iso(new Date());
  const masDias = (base, n) => { const d = new Date((base || hoy()) + 'T12:00'); d.setDate(d.getDate() + n); return iso(d); };
  const fd = s => s ? `${s.slice(8,10)}/${s.slice(5,7)}` : '';
  const DIAS = ['dom','lun','mar','mié','jue','vie','sáb'];
  const dia = f => f ? `${DIAS[new Date(f + 'T12:00').getDay()]} ${fd(f)}` : '';
  const aCorreo = u => { u = u.trim().toLowerCase(); return u.includes('@') ? u : `${u}@${DOMINIO}`; };
  const aUsuario = e => (e || '').endsWith('@' + DOMINIO) ? e.slice(0, -(DOMINIO.length + 1)) : (e || '');
  const ROLES = {admin:'Admin', planificacion:'Planificación', visualizacion:'Visualización', aco_supervisor:'ACO supervisor', aco_operario:'ACO operario'};
  const errTxt = e => /permiso|42501/i.test(e?.message || '') ? 'No tienes permiso para esto.' : (e?.message || String(e));
  const msg = (el, t, ok) => { $(el).innerHTML = t ? `<div class="msg ${ok ? 'ok' : 'err'}">${esc(t)}</div>` : ''; };
  // Supabase devuelve máximo 1000 filas por consulta: se pide por páginas
  async function todo(armar){ const out = [];
    for (let i = 0;; i += 1000){ const {data, error} = await armar().range(i, i + 999); if (error) throw error; out.push(...data); if (data.length < 1000) return out; } }
  function descargar(nombre, filas){
    const q = v => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + filas.map(f => f.map(q).join(';')).join('\r\n')], {type:'text/csv;charset=utf-8'}));
    a.download = nombre; document.body.append(a); a.click(); a.remove();
  }
  const usuario = () => aUsuario(PERFIL?.email);

  // ---------- sesión ----------
  let PERFIL = null;
  async function iniciar(){
    const {data:{session}} = await sb.auth.getSession();
    if (!session){ mostrar('login'); return; }
    const {data, error} = await sb.rpc('mi_perfil');
    if (error || !data){
      $('#srTxt').textContent = error ? 'No se pudo revisar tu acceso.' : 'Tu usuario existe, pero aún no tiene un rol asignado. Pide al administrador que te habilite.';
      $('#srErr').textContent = error ? `Detalle técnico: ${error.code || ''} ${error.message || ''} (${aUsuario(session.user.email)})` : `Usuario: ${aUsuario(session.user.email)}`;
      mostrar('sinrol'); return;
    }
    PERFIL = data;
    $('#yo').textContent = `${data.nombre || aUsuario(data.email)} · ${ROLES[data.rol]}`;
    document.querySelectorAll('[data-rol]').forEach(b => b.hidden = !b.dataset.rol.split(' ').includes(data.rol));
    mostrar('app'); tab({aco_operario:'Escaner'}[data.rol] || 'Avance');
  }
  function mostrar(v){ $('#vLogin').hidden = v !== 'login'; $('#vSinRol').hidden = v !== 'sinrol'; $('#vApp').hidden = v !== 'app'; }
  $('#vLogin').addEventListener('submit', async e => {
    e.preventDefault(); $('#lBtn').disabled = true; msg('#lMsg');
    const {error} = await sb.auth.signInWithPassword({email: aCorreo($('#lEmail').value), password: $('#lPass').value});
    $('#lBtn').disabled = false;
    if (error) msg('#lMsg', /invalid/i.test(error.message) ? 'Usuario o contraseña incorrectos.' : error.message);
    else { $('#lPass').value = ''; iniciar(); }
  });
  let actual = null;
  function tab(t){
    actual = t;
    document.querySelectorAll('[data-t]').forEach(b => b.setAttribute('aria-selected', b.dataset.t === t));
    for (const s of ['Avance','Plan','Usuarios','Aco','Escaner','Maestros']) $('#sec' + s).hidden = s !== t;
    window.ACO?.mostrar(['Aco','Escaner','Maestros'].includes(t) ? t : null);   // al salir apaga la cámara y los refrescos
    if (t === 'Avance') window.AVANCE?.mostrar();
    if (t === 'Plan') window.PLAN?.mostrar();
    if (t === 'Usuarios') verUsuarios();
  }
  document.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.t && b.closest('.tabs')) tab(b.dataset.t);
    else if (b.dataset.a === 'salir'){ await sb.auth.signOut(); location.reload(); }
    else if (b.dataset.a === 'reintentar') iniciar();
    else if (b.dataset.a === 'clave') cambiarClave();
    else if (b.dataset.a === 'uguardar') guardarUsuario(b.closest('tr'));
  });

  // ---------- usuarios (admin) ----------
  async function verUsuarios(){
    const {data, error} = await sb.rpc('usuarios');
    if (error){ $('#uTabla').innerHTML = `<p class="sub">${esc(errTxt(error))}</p>`; return; }
    $('#uTabla').innerHTML = `<div style="overflow:auto"><table><thead><tr><th>Usuario</th><th>Nombre</th><th>Rol</th><th>Activo</th><th>Último ingreso</th><th></th></tr></thead><tbody>${
      data.map(u => `<tr data-u="${esc(u.user_id)}"><td>${esc(aUsuario(u.email))}</td><td><input data-c="nombre" value="${esc(u.nombre || '')}"></td>
        <td><select data-c="rol"><option value="">Sin acceso</option>${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${u.rol === k ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
        <td style="text-align:center"><input type="checkbox" data-c="activo" ${u.activo ? 'checked' : ''} style="min-height:0;width:18px;height:18px"></td>
        <td>${esc(u.ultimo_ingreso ? new Date(u.ultimo_ingreso).toLocaleString('es-PE') : 'nunca')}</td>
        <td><button data-a="uguardar">Guardar</button></td></tr>`).join('')}</tbody></table></div>`;
  }
  async function guardarUsuario(tr){
    const g = c => tr.querySelector(`[data-c=${c}]`);
    const {error} = await sb.rpc('usuario_actualizar', {p_user: tr.dataset.u, p_rol: g('rol').value, p_activo: g('activo').checked, p_nombre: g('nombre').value});
    if (error) msg('#uMsg', errTxt(error)); else { msg('#uMsg', 'Usuario actualizado.', true); verUsuarios(); }
  }

  // ---------- cambiar contraseña ----------
  function cambiarClave(){
    $('#dlgF').innerHTML = `<h2>Cambiar contraseña</h2><label>Nueva contraseña<input type="password" id="c1" minlength="8" autocomplete="new-password"></label>
      <label>Repítela<input type="password" id="c2" autocomplete="new-password"></label><div id="cMsg"></div>
      <div class="grp"><button class="pri" id="cOk" type="button">Guardar</button><button value="no">Cancelar</button></div>`;
    $('#dlg').showModal();
    $('#cOk').onclick = async () => {
      if ($('#c1').value.length < 8) return msg('#cMsg', 'Mínimo 8 caracteres.');
      if ($('#c1').value !== $('#c2').value) return msg('#cMsg', 'No coinciden.');
      const {error} = await sb.auth.updateUser({password: $('#c1').value});
      if (error) msg('#cMsg', error.message); else { msg('#cMsg', 'Contraseña cambiada.', true); setTimeout(() => $('#dlg').close(), 1200); }
    };
  }

  setTimeout(iniciar, 0);
  return {sb, $, esc, nf, p2, iso, hoy, masDias, fd, dia, errTxt, msg, todo, descargar, usuario, aUsuario, rol: () => PERFIL?.rol, pestana: () => actual};
})();
