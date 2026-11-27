'use strict';

/* ============ Utilidades ============ */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clp = n => (n < 0 ? '-' : '') + '$' + Math.abs(Math.round(n)).toLocaleString('es-CL');
const hoyISO = () => {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
};
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MESES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const mesNombre = m => { const [y, mm] = m.split('-'); return MESES[+mm - 1] + ' ' + y; };
const mesCorto = m => { const [y, mm] = m.split('-'); return MESES[+mm - 1] + ' ' + y.slice(2); };
const mesLargo = m => { const [y, mm] = m.split('-'); return MESES_LARGO[+mm - 1] + ' de ' + y; };
const FUENTES = ['Sueldo', 'Honorarios', 'Bono', 'Arriendo', 'Otro'];
const MEDIOS = ['Efectivo', 'Débito', 'Crédito', 'Transferencia'];
const COLORES_PERSONA = ['#2F6F73', '#D9758F', '#E0A030', '#6B7FD7'];
const COLORES_AHORRO = ['#4A86B8', '#2F6F73', '#E0A030', '#8E7CC3', '#D9758F', '#7BA05B', '#B8743A'];

const S = {
  users: [], user: null, pin: null, nombre: '', cats: [], destinos: ['DAP', 'Racional', 'Otro'],
  puedeCerrar: false, hogar: 'Los Watos',
  mes: null, mesActual: null, data: null, tab: 'inicio', modo: 'gasto', filtro: '', charts: []
};

const colorDe = id => {
  const i = S.users.findIndex(u => String(u.id_usuario) === String(id));
  return COLORES_PERSONA[(i < 0 ? 0 : i) % COLORES_PERSONA.length];
};
const avatar = (id, nombre, chico) =>
  `<span class="av${chico ? ' chico' : ''}" style="background:${colorDe(id)}" aria-hidden="true">${esc(String(nombre || '?').charAt(0).toUpperCase())}</span>`;

function toast(msg, error) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (error ? ' err' : '');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.className = ''; }, 3600);
}

// Hoja de confirmación: devuelve el valor del botón elegido
function elegir(titulo, texto, botones) {
  return new Promise(resolve => {
    $('#mTitulo').textContent = titulo;
    $('#mTexto').textContent = texto || '';
    const m = $('#modal'), cont = $('#mBtns');
    cont.innerHTML = botones.map((b, i) => `<button type="button" class="btn ${b.clase || ''}" data-i="${i}">${esc(b.texto)}</button>`).join('');
    m.hidden = false;
    const fin = v => { m.hidden = true; m.onclick = null; cont.onclick = null; resolve(v); };
    cont.onclick = ev => { const b = ev.target.closest('button'); if (b) fin(botones[+b.dataset.i].valor); };
    m.onclick = ev => { if (ev.target === m) fin(false); };
    const primero = cont.querySelector('button:last-child'); if (primero) primero.focus();
  });
}
const confirmar = (titulo, texto, si, clase) =>
  elegir(titulo, texto, [{ texto: 'Mejor no', valor: false, clase: 'suave' }, { texto: si, valor: true, clase: clase || '' }]);

/* ============ API ============ */
async function api(accion, extra = {}) {
  if (!CONFIG.API_URL || CONFIG.API_URL.includes('PEGAR')) {
    throw new Error('Falta pegar la URL de Apps Script en config.js');
  }
  const ctl = new AbortController();
  const corte = setTimeout(() => ctl.abort(), 30000);
  let r;
  try {
    r = await fetch(CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // evita preflight CORS
      body: JSON.stringify({ accion, id_usuario: S.user, pin: S.pin, ...extra }),
      signal: ctl.signal
    });
  } catch (e) {
    throw new Error(e.name === 'AbortError'
      ? 'La hoja tardó demasiado en responder. Inténtalo de nuevo.'
      : 'No hay conexión con la hoja. Revisa tu internet e inténtalo de nuevo.');
  } finally { clearTimeout(corte); }
  let j;
  try { j = await r.json(); } catch (e) {
    throw new Error('La hoja respondió algo inesperado. Revisa que el Apps Script esté publicado con acceso para "Cualquier usuario".');
  }
  if (!j.ok) throw new Error(j.error || 'Error desconocido');
  return j;
}

// Siempre hay una sola pantalla visible: splash, login, app o fallo
function pantalla(cual) {
  ['splash', 'login', 'app', 'fallo'].forEach(id => { $('#' + id).hidden = id !== cual; });
}
function mostrarFallo(e) {
  $('#falloTexto').textContent = e.message;
  pantalla('fallo');
}
$('#btnReintentar').onclick = () => init();

/* ============ Entrada ============ */
async function init() {
  pantalla('splash');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  let guardada = null;
  try { guardada = JSON.parse(localStorage.getItem('fh_sesion') || 'null'); } catch (e) { /* ignorar */ }
  if (guardada) {
    // Con sesión guardada se entra directo (una sola llamada a la hoja)
    S.user = guardada.user; S.pin = guardada.pin;
    try { await entrar(); return; } catch (e) {
      if (/PIN incorrecto/.test(e.message)) {
        // Cambiaron el PIN: hay que volver a entrar. Un corte de internet NO borra la sesión.
        try { localStorage.removeItem('fh_sesion'); } catch (_) { /* ignorar */ }
        S.user = S.pin = null;
      } else { mostrarFallo(e); return; }
    }
  }
  try { S.users = (await api('usuarios')).usuarios; } catch (e) { mostrarFallo(e); return; }
  mostrarLogin();
}

function mostrarLogin() {
  pantalla('login');
  const cont = $('#quien');
  cont.innerHTML = S.users.map(u =>
    `<button type="button" class="persona" data-id="${esc(u.id_usuario)}">${avatar(u.id_usuario, u.nombre)}<span>${esc(u.nombre)}</span></button>`).join('');
  let elegido = null;
  cont.onclick = ev => {
    const b = ev.target.closest('button'); if (!b) return;
    elegido = b.dataset.id;
    cont.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    $('#pin').focus();
  };
  $('#fLogin').onsubmit = async ev => {
    ev.preventDefault();
    if (!elegido) return toast('Toca tu nombre para entrar', true);
    S.user = elegido; S.pin = $('#pin').value.trim();
    try {
      await entrar();
      try { localStorage.setItem('fh_sesion', JSON.stringify({ user: S.user, pin: S.pin })); } catch (e) { /* ignorar */ }
      $('#pin').value = '';
    } catch (e) { toast(e.message, true); }
  };
}

async function entrar() {
  const j = await api('login');
  S.nombre = j.usuario.nombre;
  S.users = j.usuarios;
  S.cats = j.categorias;
  S.destinos = j.destinos && j.destinos.length ? j.destinos : S.destinos;
  S.puedeCerrar = !!j.puede_cerrar;
  S.hogar = j.nombre_hogar || 'Los Watos';
  S.mesActual = j.mes_actual;
  S.mes = S.mes || j.mes_actual;
  pantalla('app');
  $('#hTitulo').textContent = S.hogar;
  $('#btnSalir').innerHTML = avatar(S.user, S.nombre, true);
  await cargar();
}

$('#btnSalir').onclick = async () => {
  if (!await confirmar('¿Cerrar sesión?', 'Saldrás de la cuenta de ' + S.nombre + ' en este dispositivo.', 'Cerrar sesión')) return;
  try { localStorage.removeItem('fh_sesion'); } catch (e) { /* ignorar */ }
  S.user = S.pin = null; S.mes = null;
  mostrarLogin();
};

$('#mesSel').onchange = async ev => { S.mes = ev.target.value; await cargar(); };

// Botón de actualizar, y actualización automática al volver a la app (si pasó más de 1 minuto).
// No se refresca mientras se está llenando un formulario, para no borrar lo escrito.
$('#btnActualizar').onclick = async () => { if (await cargar(true)) toast('Datos actualizados ✓'); };
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.user && S.data && S.tab !== 'registrar' &&
      Date.now() - (S.ultimaCarga || 0) > 60000) cargar(true);
});

document.querySelectorAll('nav button').forEach(b => {
  b.onclick = () => { S.tab = b.dataset.t; render(); window.scrollTo(0, 0); };
});

// silencioso = actualización en segundo plano: si falla, solo avisa y deja lo que ya se ve
async function cargar(silencioso) {
  try {
    S.data = await api('dashboard', { mes: S.mes });
    S.mes = S.data.mes;
    S.ultimaCarga = Date.now();
    render();
    return true;
  } catch (e) {
    toast(e.message, true);
    if (silencioso) return false;
    $('#view').innerHTML = `<div class="card"><h2>No se pudo cargar</h2><p class="suave">${esc(e.message)}</p><button class="btn" onclick="cargar()">Reintentar</button></div>`;
  }
}

/* ============ Render ============ */
function render() {
  const d = S.data;
  $('#mesSel').innerHTML = d.meses.map(m => `<option value="${m}" ${m === S.mes ? 'selected' : ''}>${mesNombre(m)}</option>`).join('');
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.t === S.tab));
  S.charts.forEach(c => c.destroy());
  S.charts = [];
  const v = $('#view');
  v.onclick = null;
  if (S.tab === 'inicio') { v.innerHTML = vInicio(); bindInicio(); }
  else if (S.tab === 'graficos') { v.innerHTML = vGraficos(); dibujarGraficos(); }
  else if (S.tab === 'ahorro') { v.innerHTML = vAhorro(); bindAhorroVista(); dibujarAhorro(); }
  else if (S.tab === 'registrar') { v.innerHTML = vRegistrar(); bindRegistrar(); }
  else { v.innerHTML = vHistorial(); bindHistorial(); }
}

/* ============ Inicio ============ */
function vInicio() {
  const d = S.data, t = d.totales;
  const pct = t.ingresos > 0 ? Math.min(100, Math.round(t.gastos / t.ingresos * 100)) : (t.gastos > 0 ? 100 : 0);
  const totalCuotas = d.cuotasFuturas.reduce((a, c) => a + c.monto, 0);
  const futuro = S.mes > S.mesActual ? ' Es un mes que aún no empieza.' : '';

  const cats = d.categorias.map(c => {
    const p = c.presupuesto > 0 ? c.monto / c.presupuesto * 100 : 0;
    const col = !c.presupuesto ? c.color : (p >= 100 ? '#C94A34' : p >= 90 ? '#E0A030' : c.color);
    return `<div class="cat">
      <div class="row"><span><i style="background:${esc(c.color)}"></i>${esc(c.categoria)}</span>
      <strong>${clp(c.monto)}${c.presupuesto ? ` <small>de ${clp(c.presupuesto)}</small>` : ''}</strong></div>
      ${c.presupuesto ? `<div class="bar" style="margin-top:6px;color:${esc(col)}"><b style="width:${Math.min(100, p)}%"></b></div>` : ''}
    </div>`;
  }).join('') || '<p class="vacio">Todavía no hay gastos este mes. Anota el primero con el botón +.</p>';

  return `
  <section class="casa ${t.disponible < 0 ? 'neg' : ''}">
    <div class="techo"></div>
    <div class="cuerpo">
      <p class="saludo">Hola, ${esc(S.nombre)}. Esto te queda en ${esc(MESES_LARGO[+S.mes.split('-')[1] - 1])}</p>
      <div class="monto">${clp(t.disponible)}</div>
      <div class="bar"><b style="width:${pct}%"></b></div>
      <small>Ya usaste el ${pct}% de tus ingresos.${futuro}</small>
      ${d.cerrado ? '<span class="sello">Mes cerrado</span>' : ''}
    </div>
  </section>
  <div class="grid">
    <div class="stat entra"><span>Ingresos</span><strong>${clp(t.ingresos)}</strong></div>
    <div class="stat sale"><span>Gastos propios</span><strong>${clp(t.propios)}</strong></div>
    <div class="stat sale"><span>Tu parte de lo compartido</span><strong>${clp(t.compartido)}</strong></div>
    <div class="stat sale"><span>Cuotas que vienen</span><strong>${clp(totalCuotas)}</strong></div>
    <div class="stat guarda"><span>Ahorrado este mes</span><strong>${clp(t.ahorrado)}</strong></div>
    <div class="stat guarda"><span>Ahorro total</span><strong>${clp(d.ahorro.total)}</strong></div>
  </div>
  ${vCuentas()}
  <div class="card"><h2>En qué se va la plata</h2>${cats}</div>
  ${vCierre()}`;
}

const FLECHA = '<svg viewBox="0 0 100 14" preserveAspectRatio="none" aria-hidden="true"><path d="M2 7h90M84 2l8 5-8 5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function vCuentas() {
  const c = S.data.cuentas;
  if (!c || !c.pares.length) return '';
  const pagado = c.pagadoCompartido.map(p =>
    `<div class="row" style="margin:4px 0"><span>${esc(p.nombre)} adelantó</span><strong>${clp(p.monto)}</strong></div>`).join('');

  const pares = c.pares.map(p => {
    const cruce = `${esc(p.aNombre)} debe ${clp(p.debeAaB)} a ${esc(p.bNombre)} y ${esc(p.bNombre)} debe ${clp(p.debeBaA)} a ${esc(p.aNombre)}.`;
    if (p.bruto === 0) {
      return `<p class="paga" style="margin-top:14px">Están a mano, no hay que transferir nada.</p><p class="cruce"><small>${cruce}</small></p>`;
    }
    const soyDeudor = p.deudor === String(S.user);
    const accion = p.pendiente === 0
      ? '<span class="hecho">✓ Ya está transferido</span>'
      : `${p.pendiente < p.bruto ? `<p class="cruce"><small>Falta transferir ${clp(p.pendiente)}</small></p>` : ''}
         <button class="btn liq" data-mes="${esc(c.mes)}" data-de="${esc(p.deudor)}" data-a="${esc(p.acreedor)}" data-monto="${p.pendiente}">${soyDeudor ? 'Ya transferí' : 'Ya me llegó'} (${clp(p.pendiente)})</button>`;
    return `
      <div class="duo">${avatar(p.deudor, p.deudorNombre)}
        <div class="puente"><b style="color:${soyDeudor ? 'var(--tomate)' : 'var(--verde)'}">${clp(p.bruto)}</b>${FLECHA}</div>
        ${avatar(p.acreedor, p.acreedorNombre)}</div>
      <p class="paga">${esc(p.deudorNombre)} le transfiere a ${esc(p.acreedorNombre)}</p>
      <p class="cruce"><small>${cruce}</small></p>${accion}`;
  }).join('');

  const pagos = c.pagos.map(g => `
    <div class="pago"><small>${esc(g.de)} transfirió ${clp(g.monto)} a ${esc(g.a)} el ${esc(g.fecha)}</small>
    ${g.mio ? `<button class="mini delpago" data-id="${esc(g.id)}">Quitar</button>` : ''}</div>`).join('');

  return `<div class="card"><h2>Cuentas de la casa en ${esc(MESES_LARGO[+c.mes.split('-')[1] - 1])}</h2>
    <small>Se reparten solo los gastos compartidos.</small>
    <div style="margin-top:8px">${pagado}</div>${pares}${pagos}</div>`;
}

function vCierre() {
  if (!S.puedeCerrar || S.data.cerrado || S.mes !== S.mesActual) return '';
  return `<div class="card"><h2>Cerrar ${esc(MESES_LARGO[+S.mes.split('-')[1] - 1])}</h2>
    <p class="suave" style="margin:0">Guarda el balance, calcula las transferencias y le avisa a todos que ${esc(S.hogar)} emitieron un nuevo balance mensual. Después se abre el mes siguiente.</p>
    <button class="btn" id="btnCerrar">Cerrar mes y avisar</button></div>`;
}

function bindInicio() {
  $('#view').onclick = async ev => {
    const b = ev.target.closest('button'); if (!b) return;
    try {
      if (b.classList.contains('liq')) {
        const soyDeudor = b.dataset.de === String(S.user);
        const ok = await confirmar(soyDeudor ? '¿Ya hiciste la transferencia?' : '¿Ya te llegó la plata?',
          `Se registrará ${clp(+b.dataset.monto)} como transferido y se le avisará a la otra persona.`, 'Sí, registrar');
        if (!ok) return;
        b.disabled = true;
        await api('addLiquidacion', { mes: b.dataset.mes, id_deudor: b.dataset.de, id_acreedor: b.dataset.a });
        toast('Transferencia registrada ✓');
        await cargar();
      } else if (b.classList.contains('delpago')) {
        if (!await confirmar('¿Quitar este registro?', 'La transferencia volverá a figurar como pendiente.', 'Quitar', 'aviso')) return;
        await api('delLiquidacion', { id: b.dataset.id });
        toast('Registro quitado');
        await cargar();
      } else if (b.id === 'btnCerrar') {
        const mes = S.mes;
        const aun = hoyISO().slice(0, 7) <= mes;
        const texto = aun
          ? `${mesLargo(mes)} todavía no termina. Si lo cierras ahora, nadie podrá agregar ni borrar movimientos de ese mes.`
          : 'Se guardará el balance y se avisará a todos en el celular. Nadie podrá agregar ni borrar movimientos de ese mes.';
        if (!await confirmar('¿Cerrar ' + mesLargo(mes) + '?', texto, 'Cerrar y avisar')) return;
        b.disabled = true;
        const j = await api('cerrarMes');
        S.mesActual = j.mes_actual; S.mes = j.cerrado;
        toast('Balance emitido. Ya se avisó a todos ✓');
        await cargar();
      }
    } catch (e) { toast(e.message, true); render(); }
  };
}

/* ============ Gráficos ============ */
function vGraficos() {
  return `
  <div class="card"><h2>Gastos por categoría en ${esc(MESES_LARGO[+S.mes.split('-')[1] - 1])}</h2><div class="chart"><canvas id="c1"></canvas></div></div>
  <div class="card"><h2>Mis gastos mes a mes</h2><small>Lo personal más tu parte de lo compartido.</small><div class="chart pie"><canvas id="c2"></canvas></div></div>
  <div class="card"><h2>Gastos compartidos de la casa</h2><small>Cada barra es el total de la casa; los colores muestran la parte de cada uno. Los gastos personales siguen siendo privados.</small><div class="chart pie"><canvas id="c3"></canvas></div></div>
  <div class="card"><h2>Ingresos y gastos, últimos 6 meses</h2><div class="chart"><canvas id="c4"></canvas></div></div>
  <div class="card"><h2>Cuotas que vienen</h2><div class="chart"><canvas id="c5"></canvas></div></div>`;
}

function configChart() {
  const cs = getComputedStyle(document.body);
  Chart.defaults.color = cs.color;
  Chart.defaults.font.family = '"Nunito",system-ui,sans-serif';
  Chart.defaults.font.weight = 600;
  const grid = { color: 'rgba(128,128,128,.18)' };
  const k = { callback: v => Math.abs(v) >= 1e6 ? '$' + (v / 1e6).toLocaleString('es-CL', { maximumFractionDigits: 1 }) + ' M' : '$' + (v / 1000).toLocaleString('es-CL') + ' mil' };
  return {
    ejes: { y: { ticks: k, grid }, x: { grid: { display: false } } },
    apilado: { y: { stacked: true, ticks: k, grid }, x: { stacked: true, grid: { display: false } } }
  };
}

function dibujarGraficos() {
  if (typeof Chart === 'undefined') { toast('No se pudo cargar la librería de gráficos. Revisa tu conexión.', true); return; }
  const d = S.data, { ejes, apilado } = configChart();
  const lbl = c => ' ' + (c.dataset.label ? c.dataset.label + ': ' : '') + clp(c.parsed.y);
  const vacio = (id, txt) => { $(id).parentElement.innerHTML = `<p class="vacio">${txt}</p>`; };

  const conGasto = d.categorias.filter(c => c.monto > 0);
  if (conGasto.length) {
    S.charts.push(new Chart($('#c1'), {
      type: 'doughnut',
      data: { labels: conGasto.map(c => c.categoria), datasets: [{ data: conGasto.map(c => Math.round(c.monto)), backgroundColor: conGasto.map(c => c.color), borderWidth: 0 }] },
      options: { maintainAspectRatio: false, cutout: '62%', plugins: { legend: { position: 'bottom', labels: { boxWidth: 10 } }, tooltip: { callbacks: { label: c => ' ' + c.label + ': ' + clp(c.parsed) } } } }
    }));
  } else vacio('#c1', 'Todavía no hay gastos este mes.');

  const ev = d.evolucion;
  const etiquetas = ev.map(e => mesCorto(e.mes));
  S.charts.push(new Chart($('#c2'), {
    type: 'bar',
    data: { labels: etiquetas, datasets: [
      { label: 'Personales', data: ev.map(e => e.propios), backgroundColor: '#E0A030', borderRadius: 4 },
      { label: 'Mi parte de lo compartido', data: ev.map(e => e.miCompartido), backgroundColor: '#6FA8A0', borderRadius: 4 }
    ] },
    options: { maintainAspectRatio: false, scales: apilado, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10 } },
      tooltip: { callbacks: { label: lbl, footer: it => 'Total: ' + clp(it.reduce((a, i) => a + i.parsed.y, 0)) } } } }
  }));

  S.charts.push(new Chart($('#c3'), {
    type: 'bar',
    data: { labels: etiquetas, datasets: S.users.map(u => ({
      label: u.nombre, data: ev.map(e => e.partes[u.id_usuario] || 0), backgroundColor: colorDe(u.id_usuario), borderRadius: 4
    })) },
    options: { maintainAspectRatio: false, scales: apilado, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10 } },
      tooltip: { callbacks: { label: lbl, footer: it => 'Total de la casa: ' + clp(it.reduce((a, i) => a + i.parsed.y, 0)) } } } }
  }));

  S.charts.push(new Chart($('#c4'), {
    type: 'bar',
    data: { labels: d.serie.map(s => mesCorto(s.mes)), datasets: [
      { label: 'Ingresos', data: d.serie.map(s => Math.round(s.ingresos)), backgroundColor: '#2F6F73', borderRadius: 4 },
      { label: 'Gastos', data: d.serie.map(s => Math.round(s.gastos)), backgroundColor: '#D9758F', borderRadius: 4 }
    ] },
    options: { maintainAspectRatio: false, scales: ejes, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10 } }, tooltip: { callbacks: { label: lbl } } } }
  }));

  if (d.cuotasFuturas.length) {
    S.charts.push(new Chart($('#c5'), {
      type: 'bar',
      data: { labels: d.cuotasFuturas.map(c => mesCorto(c.mes)), datasets: [{ label: 'Cuotas', data: d.cuotasFuturas.map(c => Math.round(c.monto)), backgroundColor: '#B8743A', borderRadius: 4 }] },
      options: { maintainAspectRatio: false, scales: ejes, plugins: { legend: { display: false }, tooltip: { callbacks: { label: lbl } } } }
    }));
  } else vacio('#c5', 'No tienes cuotas pendientes en los próximos meses.');
}

/* ============ Anotar ============ */
function vRegistrar() {
  return `<div class="seg">
    <button data-m="gasto" class="${S.modo === 'gasto' ? 'on' : ''}">Gasto</button>
    <button data-m="ingreso" class="${S.modo === 'ingreso' ? 'on' : ''}">Ingreso</button>
    <button data-m="ahorro" class="${S.modo === 'ahorro' ? 'on' : ''}">Ahorro</button>
  </div>` + (S.modo === 'gasto' ? formGasto() : S.modo === 'ingreso' ? formIngreso() : formAhorro());
}

function formGasto() {
  const [a, b] = S.users;
  const compartible = S.users.length >= 2;
  const [p0, p1] = CONFIG.PCT_DEFECTO || [60, 40];
  return `<form id="fg" class="card" autocomplete="off">
    <label>Fecha</label><input type="date" name="fecha" value="${hoyISO()}" required>
    <label id="lblMonto">Monto</label><input type="number" name="monto" inputmode="numeric" min="1" step="1" required placeholder="0">
    <label>Categoría</label>
    <select class="f" name="categoria" required>${S.cats.map(c => `<option>${esc(c.categoria)}</option>`).join('')}</select>
    <label>Descripción</label><input type="text" name="descripcion" maxlength="120" placeholder="Ej: compra de la semana">
    <label>Cómo pagaste</label>
    <select class="f" name="medio">${MEDIOS.map(m => `<option>${m}</option>`).join('')}</select>
    <div id="boxCuotas" hidden>
      <label>Número de cuotas</label><input type="number" name="cuotas" min="1" max="48" step="1" value="1">
      <small id="hintCuota"></small>
    </div>
    ${compartible ? `
    <label class="chk"><input type="checkbox" name="compartido"> Es un gasto compartido (lo ven los dos)</label>
    <div id="boxReparto" hidden>
      <div class="dos">
        <div><label>${esc(a.nombre)} (%)</label><input type="number" name="pct0" min="0" max="100" step="1" value="${p0}"></div>
        <div><label>${esc(b.nombre)} (%)</label><input type="number" name="pct1" min="0" max="100" step="1" value="${p1}"></div>
      </div>
      <small id="hintReparto"></small>
    </div>` : ''}
    <button class="btn" type="submit">Guardar gasto</button>
  </form>`;
}

function formIngreso() {
  return `<form id="fi" class="card" autocomplete="off">
    <label>Fecha</label><input type="date" name="fecha" value="${hoyISO()}" required>
    <label>Monto</label><input type="number" name="monto" inputmode="numeric" min="1" step="1" required placeholder="0">
    <label>Fuente</label>
    <select class="f" name="fuente">${FUENTES.map(f => `<option>${f}</option>`).join('')}</select>
    <label>Nota</label><input type="text" name="nota" maxlength="120" placeholder="Opcional">
    <label class="chk"><input type="checkbox" name="recurrente"> Se repite todos los meses</label>
    <small>Tus ingresos solo los ves tú.</small>
    <button class="btn" type="submit">Guardar ingreso</button>
  </form>`;
}

function formAhorro() {
  return `<form id="fa" class="card" autocomplete="off">
    <label>Fecha</label><input type="date" name="fecha" value="${hoyISO()}" required>
    <label>Monto</label><input type="number" name="monto" inputmode="numeric" min="1" step="1" required placeholder="0">
    <label>Dónde lo guardas</label>
    <select class="f" name="destino">${S.destinos.map(d => `<option>${esc(d)}</option>`).join('')}</select>
    <label>Movimiento</label>
    <select class="f" name="tipo">
      <option value="Aporte">Aporte: guardo plata</option>
      <option value="Retiro">Retiro: saco plata</option>
    </select>
    <label>Nota</label><input type="text" name="nota" maxlength="120" placeholder="Opcional">
    <small>El ahorro es personal. Un aporte baja lo que te queda en el mes y un retiro lo sube.</small>
    <button class="btn" type="submit">Guardar ahorro</button>
  </form>`;
}

function bindRegistrar() {
  document.querySelectorAll('.seg button').forEach(b => { b.onclick = () => { S.modo = b.dataset.m; render(); }; });
  if (S.modo === 'gasto') bindGasto(); else if (S.modo === 'ingreso') bindIngreso(); else bindAhorro();
}

function mesTrasGuardar(fecha) {
  const m = fecha.slice(0, 7);
  return m <= S.mesActual ? m : S.mesActual;
}

function bindGasto() {
  const f = $('#fg'); if (!f) return;
  const [a, b] = S.users;
  const actualizar = () => {
    const credito = f.medio.value === 'Crédito';
    $('#boxCuotas').hidden = !credito;
    $('#lblMonto').textContent = credito ? 'Monto total de la compra' : 'Monto';
    const n = Math.max(1, parseInt(f.cuotas.value, 10) || 1), m = Number(f.monto.value) || 0;
    $('#hintCuota').textContent = credito && n > 1 && m ? `${n} cuotas de ${clp(m / n)}, una por mes` : '';
    if (f.compartido) {
      $('#boxReparto').hidden = !f.compartido.checked;
      const s = (+f.pct0.value || 0) + (+f.pct1.value || 0);
      const h = $('#hintReparto');
      h.style.color = s === 100 ? '' : 'var(--tomate)';
      h.textContent = s !== 100 ? `El reparto suma ${s}% y debe sumar 100%`
        : (m ? `${a.nombre} pone ${clp(m * (+f.pct0.value || 0) / 100)} y ${b.nombre} pone ${clp(m * (+f.pct1.value || 0) / 100)}` : '');
    }
  };
  f.addEventListener('input', ev => {
    if (f.compartido) {
      const clamp = v => Math.max(0, Math.min(100, Math.round(+v || 0)));
      if (ev.target === f.pct0) f.pct1.value = 100 - clamp(f.pct0.value);
      if (ev.target === f.pct1) f.pct0.value = 100 - clamp(f.pct1.value);
    }
    actualizar();
  });
  f.addEventListener('change', actualizar);
  actualizar();

  f.onsubmit = async ev => {
    ev.preventDefault();
    const btn = f.querySelector('button[type=submit]');
    const comp = !!(f.compartido && f.compartido.checked);
    const pct = {};
    if (comp) { pct[a.id_usuario] = +f.pct0.value; pct[b.id_usuario] = +f.pct1.value; }
    btn.disabled = true;
    try {
      await api('addGasto', {
        fecha: f.fecha.value, monto: f.monto.value, categoria: f.categoria.value,
        descripcion: f.descripcion.value, medio_pago: f.medio.value, compartido: comp, pct,
        cuotas: f.medio.value === 'Crédito' ? f.cuotas.value : 1
      });
      toast('Gasto guardado ✓');
      S.mes = mesTrasGuardar(f.fecha.value); S.tab = 'inicio';
      await cargar();
    } catch (e) { toast(e.message, true); }
    btn.disabled = false;
  };
}

function bindIngreso() {
  const f = $('#fi'); if (!f) return;
  f.onsubmit = async ev => {
    ev.preventDefault();
    const btn = f.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      await api('addIngreso', { fecha: f.fecha.value, monto: f.monto.value, fuente: f.fuente.value, nota: f.nota.value, recurrente: f.recurrente.checked });
      toast('Ingreso guardado ✓');
      S.mes = mesTrasGuardar(f.fecha.value); S.tab = 'inicio';
      await cargar();
    } catch (e) { toast(e.message, true); }
    btn.disabled = false;
  };
}

function bindAhorro() {
  const f = $('#fa'); if (!f) return;
  f.onsubmit = async ev => {
    ev.preventDefault();
    const btn = f.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      await api('addAhorro', { fecha: f.fecha.value, monto: f.monto.value, destino: f.destino.value, tipo: f.tipo.value, nota: f.nota.value });
      toast('Ahorro guardado ✓');
      S.mes = mesTrasGuardar(f.fecha.value); S.tab = 'ahorro';
      await cargar();
    } catch (e) { toast(e.message, true); }
    btn.disabled = false;
  };
}

/* ============ Ahorro ============ */
function vAhorro() {
  const a = S.data.ahorro, t = S.data.totales;
  const max = Math.max(1, ...a.porDestino.map(d => d.saldo));
  const tasa = t.ingresos > 0 ? Math.round(a.delMes / t.ingresos * 100) : 0;
  const filas = a.porDestino.map((d, i) => {
    const col = COLORES_AHORRO[i % COLORES_AHORRO.length];
    return `<div class="cat">
      <div class="row"><span><i style="background:${col}"></i>${esc(d.destino)}</span><strong>${clp(d.saldo)}</strong></div>
      <div class="bar" style="margin-top:6px;color:${col}"><b style="width:${Math.max(0, d.saldo) / max * 100}%"></b></div>
      <small>Aportes ${clp(d.aportes)}${d.retiros ? ' y retiros ' + clp(d.retiros) : ''}</small>
    </div>`;
  }).join('');
  const movs = S.data.movimientos.filter(m => m.tipo === 'ahorro').map(m => `
    <div class="item"><div class="l"><div class="t">${esc(m.movimiento)} en ${esc(m.categoria)}${m.descripcion ? ': ' + esc(m.descripcion) : ''}</div>
      <small>${esc(m.fecha)}</small><br><button class="mini" data-tipo="ahorro" data-id="${esc(m.id)}">Eliminar</button></div>
      <div class="r">${m.movimiento === 'Retiro' ? '-' : ''}${clp(m.monto)}</div></div>`).join('');
  return `
  <div class="card" style="background:var(--cielo)">
    <small style="color:var(--tinta);opacity:.75">Ahorro total hasta ${esc(MESES_LARGO[+S.mes.split('-')[1] - 1])}</small>
    <div class="monto" style="color:var(--azulejo-osc)">${clp(a.total)}</div>
    <small style="color:var(--tinta);opacity:.75">Este mes ${a.delMes < 0 ? 'sacaste' : 'guardaste'} ${clp(Math.abs(a.delMes))}, el ${Math.abs(tasa)}% de tus ingresos.</small>
  </div>
  <div class="card"><h2>Dónde está tu ahorro</h2>${filas || '<p class="vacio">Todavía no guardas nada. Anota tu primer aporte con el botón +.</p>'}</div>
  <div class="card"><h2>Cómo se reparte</h2><div class="chart"><canvas id="a1"></canvas></div></div>
  <div class="card"><h2>Ahorro acumulado, últimos 6 meses</h2><div class="chart"><canvas id="a2"></canvas></div></div>
  <div class="card"><h2>Movimientos de ${esc(MESES_LARGO[+S.mes.split('-')[1] - 1])}</h2>${movs || '<p class="vacio">No hubo movimientos de ahorro este mes.</p>'}</div>
  <button class="btn" id="btnAhorrar">Anotar ahorro</button>`;
}

function bindAhorroVista() {
  const b = $('#btnAhorrar');
  if (b) b.onclick = () => { S.modo = 'ahorro'; S.tab = 'registrar'; render(); window.scrollTo(0, 0); };
  $('#view').onclick = async ev => {
    const d = ev.target.closest('.mini'); if (!d) return;
    if (!await confirmar('¿Eliminar este movimiento?', 'Se borrará de tu ahorro.', 'Eliminar', 'aviso')) return;
    try { await api('delAhorro', { id: d.dataset.id }); toast('Eliminado'); await cargar(); }
    catch (e) { toast(e.message, true); }
  };
}

function dibujarAhorro() {
  if (typeof Chart === 'undefined') { toast('No se pudo cargar la librería de gráficos. Revisa tu conexión.', true); return; }
  const a = S.data.ahorro, { ejes } = configChart();
  const positivos = a.porDestino.map((d, i) => ({ ...d, color: COLORES_AHORRO[i % COLORES_AHORRO.length] })).filter(d => d.saldo > 0);
  if (positivos.length) {
    S.charts.push(new Chart($('#a1'), {
      type: 'doughnut',
      data: { labels: positivos.map(d => d.destino), datasets: [{ data: positivos.map(d => Math.round(d.saldo)), backgroundColor: positivos.map(d => d.color), borderWidth: 0 }] },
      options: { maintainAspectRatio: false, cutout: '62%', plugins: { legend: { position: 'bottom', labels: { boxWidth: 10 } }, tooltip: { callbacks: { label: c => ' ' + c.label + ': ' + clp(c.parsed) } } } }
    }));
  } else $('#a1').parentElement.innerHTML = '<p class="vacio">Aún no hay ahorro acumulado.</p>';
  S.charts.push(new Chart($('#a2'), {
    type: 'bar',
    data: { labels: S.data.serie.map(s => mesCorto(s.mes)), datasets: [{ label: 'Ahorro acumulado', data: S.data.serie.map(s => Math.round(s.saldoAhorro)), backgroundColor: '#4A86B8', borderRadius: 4 }] },
    options: { maintainAspectRatio: false, scales: ejes, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ' ' + clp(c.parsed.y) } } } }
  }));
}

/* ============ Historial ============ */
function vHistorial() {
  const lista = S.data.movimientos.filter(m => {
    const q = S.filtro.trim().toLowerCase();
    return !q || (m.categoria + ' ' + m.descripcion).toLowerCase().includes(q);
  });
  const items = lista.map(m => {
    if (m.tipo === 'ahorro') {
      return `<div class="item"><div class="l"><div class="t">${esc(m.movimiento)} en ${esc(m.categoria)}${m.descripcion ? ': ' + esc(m.descripcion) : ''}</div>
        <small>${esc(m.fecha)}</small> <span class="tag c">Ahorro</span><br>
        <button class="mini" data-tipo="ahorro" data-id="${esc(m.id)}">Eliminar</button></div>
        <div class="r">${m.movimiento === 'Retiro' ? '-' : ''}${clp(m.monto)}</div></div>`;
    }
    if (m.tipo === 'ingreso') {
      return `<div class="item"><div class="l"><div class="t">${esc(m.categoria)}${m.descripcion ? ': ' + esc(m.descripcion) : ''}</div>
        <small>${esc(m.fecha)}</small> ${m.recurrente ? '<span class="tag">Se repite</span>' : ''}<br>
        <button class="mini" data-tipo="ingreso" data-id="${esc(m.id)}">Eliminar</button></div>
        <div class="r ing">+${clp(m.monto)}</div></div>`;
    }
    const tags = (m.compartido ? `<span class="tag c">Compartido ${m.pctMio}%</span>` : '<span class="tag">Personal</span>')
      + (m.cuota ? `<span class="tag">Cuota ${esc(m.cuota)}</span>` : '')
      + (m.compartido && !m.propio ? `<span class="tag">Pagó ${esc(m.registradoPor)}</span>` : '');
    return `<div class="item"><div class="l"><div class="t">${esc(m.descripcion || m.categoria)}</div>
      <small>${esc(m.categoria)}, ${esc(m.fecha)}, ${esc(m.medio)}</small><br>${tags}
      ${m.propio ? `<br><button class="mini" data-tipo="gasto" data-id="${esc(m.id)}" data-cuota="${esc(m.cuota)}">Eliminar</button>` : ''}</div>
      <div class="r">${clp(m.miParte)}${m.compartido ? `<br><small style="font-family:var(--texto);font-weight:600">de ${clp(m.monto)}</small>` : ''}</div></div>`;
  }).join('') || '<p class="vacio">No hay movimientos para mostrar.</p>';

  return `<input type="search" id="q" placeholder="Buscar por categoría o descripción" value="${esc(S.filtro)}" style="margin-bottom:14px">
    <div class="card" style="padding:4px 18px">${items}</div>`;
}

function bindHistorial() {
  const q = $('#q');
  q.oninput = () => {
    S.filtro = q.value;
    const pos = q.selectionStart;
    render();
    const nq = $('#q'); nq.focus(); nq.setSelectionRange(pos, pos);
  };
  $('#view').onclick = async ev => {
    const b = ev.target.closest('.mini'); if (!b) return;
    try {
      const tipo = b.dataset.tipo;
      if (tipo === 'gasto' && b.dataset.cuota) {
        const r = await elegir('Esta compra tiene cuotas', '¿Qué quieres eliminar?', [
          { texto: 'Mejor no', valor: false, clase: 'suave' },
          { texto: 'Solo esta cuota', valor: 'una', clase: 'suave' },
          { texto: 'Todas las cuotas', valor: 'todas', clase: 'aviso' }
        ]);
        if (!r) return;
        await api('delGasto', { id: b.dataset.id, todaLaCompra: r === 'todas' });
      } else {
        if (!await confirmar('¿Eliminar este movimiento?', 'No se puede deshacer.', 'Eliminar', 'aviso')) return;
        await api(tipo === 'ahorro' ? 'delAhorro' : tipo === 'ingreso' ? 'delIngreso' : 'delGasto', { id: b.dataset.id });
      }
      toast('Eliminado');
      await cargar();
    } catch (e) { toast(e.message, true); }
  };
}

init();
