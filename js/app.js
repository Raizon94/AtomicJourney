(() => {
  const { esc, fmt } = AJ;
  const cfg = window.AJ_CONFIG;
  const demo = new URLSearchParams(location.search).has('demo') || !cfg.supabaseUrl || !cfg.supabaseKey;
  const api = demo ? AJ.createDemoApi() : AJ.createApi(cfg);

  const $ = (sel, root = document) => root.querySelector(sel);
  const app = $('#app');
  const sheet = $('#sheet');
  const viewer = $('#viewer');

  const ui = { tab: 'duelo', mode: 'change', pose: 'front', photoDay: null };
  let state = null;

  const POSES = { front: 'Frente', side: 'Perfil' };
  const longDay = (d) =>
    new Date(d + 'T00:00:00Z').toLocaleDateString('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const name = (s) => esc(s.profile.name);
  const key = (i) => `<span class="key p${i}"></span>`;

  const userError = (text) => Object.assign(new Error(text), { userMessage: text });
  function humanError(e) {
    if (e?.userMessage) return e.userMessage;
    const text = e?.message ?? '';
    if (/invalid login/i.test(text)) return 'El email o la contraseña no son correctos.';
    if (/fetch|network|load failed/i.test(text)) return 'No hay conexión. Revisa internet y vuelve a intentarlo.';
    if (/row-level security/i.test(text)) return 'Supabase no ha permitido guardar. Solo se puede registrar el día de hoy y mientras dure el reto.';
    if (/different from the old/i.test(text)) return 'La contraseña nueva tiene que ser distinta de la actual.';
    if (/schema cache|does not exist/i.test(text)) return 'La base de datos aún no está preparada. Falta ejecutar supabase/schema.sql en Supabase.';
    return 'Algo ha fallado: ' + (text || 'error desconocido');
  }

  // ---------- Carga ----------

  async function refresh() {
    const data = await api.load();
    const me = data.profiles.find((p) => p.id === data.userId);
    if (!me || !data.challenge) {
      state = null;
      renderMessage('Esta cuenta no está en el reto',
        'El reto es solo para los dos primeros usuarios creados en Supabase.', 'Cerrar sesión', logout);
      return;
    }
    const named = data.profiles.map((p, i) => ({ ...p, name: p.name ?? `Jugador ${i + 1}` }));
    const now = AJ.today();
    const stats = named.map((p) => AJ.playerStats(p, data.entries, data.challenge, now));
    state = {
      now, stats, challenge: data.challenge, needsName: !me.name,
      me: stats.find((s) => s.profile.id === data.userId),
      standing: AJ.standing(stats, data.challenge, now),
      ended: now > data.challenge.end_date,
    };
    render();
    if (state.needsName && !sheet.open) openSettings();
  }

  async function start() {
    try {
      if (await api.session()) await refresh();
      else renderLogin();
    } catch (e) {
      renderMessage('No se han podido cargar los datos', humanError(e), 'Reintentar', start);
    }
  }

  async function logout() {
    await api.signOut();
    state = null;
    sheet.close();
    renderLogin();
  }

  // ---------- Pantallas sin datos ----------

  function renderMessage(title, text, action, run) {
    app.innerHTML = `<main class="gate"><h1>${esc(title)}</h1><p>${esc(text)}</p><button class="primary">${esc(action)}</button></main>`;
    $('button', app).onclick = run;
  }

  function renderLogin() {
    app.innerHTML = `<main class="gate">
      <p class="brand">AtomicJourney</p>
      <h1>Entra en el reto</h1>
      <form>
        <label>Email<input name="email" type="email" autocomplete="username" required></label>
        <label>Contraseña<input name="password" type="password" autocomplete="current-password" required></label>
        <p class="error" role="alert" hidden></p>
        <button class="primary">Entrar</button>
      </form></main>`;
    onSubmit($('form', app), async (f) => {
      await api.signIn(f.email.value.trim(), f.password.value);
      await start();
    });
  }

  // Bloquea el botón mientras trabaja y enseña el error dentro del formulario.
  function onSubmit(form, work) {
    form.addEventListener('input', () => { $('.error', form).hidden = true; });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = $('button.primary', form);
      const error = $('.error', form);
      const label = button.textContent;
      error.hidden = true;
      button.disabled = true;
      button.textContent = 'Un momento…';
      try {
        await work(form.elements);
      } catch (e) {
        error.textContent = humanError(e);
        error.hidden = false;
      }
      button.disabled = false;
      button.textContent = label;
    });
  }

  // ---------- Duelo ----------

  function headline() {
    const { ended, standing: s } = state;
    switch (s.type) {
      case 'waiting': return 'Falta tu rival';
      case 'allOut': return 'Los dos estáis descalificados';
      case 'walkover': return `${name(s.leader)} gana por descalificación`;
      case 'noData': return ended ? 'El reto ha terminado' : 'Falta el primer peso';
      case 'tie': return ended ? 'Habéis empatado' : 'Vais empatados';
      default: return ended
        ? `${name(s.leader)} gana el reto por ${fmt.kg(s.gap)} kg`
        : `${name(s.leader)} va ganando por ${fmt.kg(s.gap)} kg`;
    }
  }

  function alerts() {
    const out = [];
    for (const s of state.stats) {
      const mine = s === state.me;
      if (s.dqDay) {
        out.push(`<div class="alert out"><b>${mine ? 'Estás descalificado' : `${name(s)}: descalificado`}</b>
          <span>Más de ${AJ.MAX_IDLE} días sin registrar peso ni fotos. Fuera desde el ${longDay(s.dqDay)}.</span></div>`);
      } else if (!state.ended && s.idle >= 4) {
        const left = s.daysLeft;
        const when = left <= 0 ? 'Hoy es el último día' : left === 1 ? 'Queda 1 día' : `Quedan ${left} días`;
        out.push(`<div class="alert warn"><b>${mine ? 'Estás en peligro' : `${name(s)} está en peligro`}</b>
          <span>${plural(s.idle, 'día', 'días')} sin registrar nada. ${when} para evitar la descalificación.</span></div>`);
      }
    }
    if (!state.ended && !state.me.days.has(state.now)) {
      out.push('<button class="alert todo" data-act="log"><b>Hoy aún no has registrado nada</b><span>Añade tu peso y tus fotos</span></button>');
    }
    return out.join('');
  }

  // La marca se desplaza hacia el lado de quien va ganando; a 5 kg llega al tope.
  function rope() {
    const { type, leader, gap } = state.standing;
    const side = leader && state.stats.indexOf(leader) === 0 ? -1 : 1;
    const pull = type === 'lead' ? Math.min(gap / 5, 1) * side : type === 'walkover' ? side : 0;
    return `<div class="rope" aria-hidden="true"><i style="left:${50 + pull * 46}%"></i></div>`;
  }

  function corner(s, i) {
    return `<div class="corner ${s.dqDay ? 'is-out' : ''}">
      <p class="who">${key(i)}${name(s)}</p>
      <p class="big">${s.change == null ? '–' : fmt.signed(s.change)}<small>kg</small></p>
      <p class="now">${s.last ? `Ahora ${fmt.kg(s.last.weight)} kg` : 'Sin peso todavía'}</p></div>`;
  }

  function comparison() {
    const kg = (v) => (v == null ? '–' : fmt.kg(v) + ' kg');
    const change = (v) => (v == null ? '–' : fmt.signed(v) + ' kg');
    // Último valor de cada fila: -1 gana el menor, 1 gana el mayor, 0 no se compara
    const rows = [
      ['Peso inicial', (s) => s.first?.weight, kg, 0],
      ['Peso actual', (s) => s.last?.weight, kg, 0],
      ['Peso mínimo', (s) => s.min, kg, 0],
      ['Cambio total', (s) => s.change, change, -1],
      ['Cambio en %', (s) => s.pct, (v) => (v == null ? '–' : fmt.signed(v) + ' %'), -1],
      ['Últimos 7 días', (s) => s.week, change, -1],
      ['Media por semana', (s) => s.rate, change, -1],
      ['Racha actual', (s) => s.streak, (v) => plural(v, 'día', 'días'), 1],
      ['Días registrados', (s) => s.days.size, (v, s) => `${v} de ${Math.max(v, s.possible)}`, 1],
      ['Fotos subidas', (s) => s.photos, String, 1],
      ['Último registro', (s) => s.lastDay, (v) => (v ? fmt.shortDay(v) : '–'), 0],
    ];
    const body = rows.map(([label, get, show, better]) => {
      const values = state.stats.map((s) => get(s) ?? null);
      const cells = state.stats.map((s, i) => {
        const mine = values[i], other = values[1 - i];
        const wins = better !== 0 && mine != null && other != null && (mine - other) * better > 0;
        return `<td class="${wins ? 'win' : ''}">${show(mine, s)}</td>`;
      });
      return `<tr><th scope="row">${label}</th>${cells.join('')}</tr>`;
    });
    return `<table class="compare"><thead><tr><th scope="col"><span class="sr">Métrica</span></th>
      ${state.stats.map((s, i) => `<th scope="col">${key(i)}${name(s)}</th>`).join('')}</tr></thead>
      <tbody>${body.join('')}</tbody></table>`;
  }

  function calendar() {
    const { challenge, now } = state;
    const total = AJ.diff(challenge.start_date, challenge.end_date) + 1;
    return state.stats.map((s, i) => {
      const cells = Array.from({ length: total }, (_, n) => {
        const d = AJ.add(challenge.start_date, n);
        const cls = s.days.has(d) ? `on p${i}` : d < now && d >= s.start ? 'miss' : '';
        return `<i class="${cls}${d === now ? ' today' : ''}"></i>`;
      }).join('');
      return `<div class="cal"><p>${key(i)}${name(s)}<span>${plural(s.days.size, 'día', 'días')}</span></p>
        <div class="cells" role="img" aria-label="${name(s)}: ${plural(s.days.size, 'día registrado', 'días registrados')}">${cells}</div></div>`;
    }).join('');
  }

  const legend = () =>
    `<p class="legend">${state.stats.map((s, i) => `<span>${key(i)}${name(s)}</span>`).join('')}</p>`;

  const segmented = (group, options, value, label) =>
    `<div class="seg" role="group" aria-label="${label}">${Object.entries(options).map(([k, text]) =>
      `<button data-set="${group}" data-value="${k}" aria-pressed="${k === value}">${text}</button>`).join('')}</div>`;

  const has = (pose) => (e) => e['has_' + pose];

  function photo(s, entry) {
    if (!entry) return '<div class="shot none"><span>Sin foto</span></div>';
    const caption = `${name(s)} · ${POSES[ui.pose].toLowerCase()} · ${longDay(entry.day)}`;
    return `<button class="shot" data-photo="${esc(AJ.photoPath(s.profile.id, entry.day, ui.pose))}" data-caption="${caption}">
      <img alt="${caption}"></button>`;
  }

  function photoPair(pick) {
    return `<div class="pair">${state.stats.map((s, i) => {
      const e = pick(s);
      return `<figure>${photo(s, e)}<figcaption>${key(i)}${name(s)}<span>${e ? fmt.shortDay(e.day) : ''}</span></figcaption></figure>`;
    }).join('')}</div>`;
  }

  function viewDuelo() {
    const { challenge, now, ended, stats } = state;
    const left = AJ.diff(now, challenge.end_date);
    const total = AJ.diff(challenge.start_date, challenge.end_date);
    const progress = Math.min(100, Math.max(0, ((total - left) / total) * 100));
    const countdown = ended ? 'Reto terminado'
      : left === 0 ? 'Hoy es el último día' : `${left === 1 ? 'Queda' : 'Quedan'} ${plural(left, 'día', 'días')}`;
    return `<section class="hero">
        <h1>${headline()}</h1>
        ${rope()}
        <div class="corners">${stats.map(corner).join('')}</div>
        <div class="time"><div class="bar-time"><i style="width:${progress}%"></i></div>
          <p><span>${countdown}</span><span>${longDay(challenge.end_date)}</span></p></div>
      </section>
      ${alerts()}
      <section><header><h2>Últimas fotos</h2>${segmented('pose', POSES, ui.pose, 'Tipo de foto')}</header>
        ${photoPair((s) => s.entries.findLast(has(ui.pose)))}</section>
      <section><header><h2>Evolución</h2>${segmented('mode', { change: 'Cambio', weight: 'Peso' }, ui.mode, 'Qué mostrar')}</header>
        <p class="unit">${ui.mode === 'change' ? 'Kilos respecto al primer peso' : 'Peso en kilos'}</p>
        ${legend()}<div class="chart" id="line"></div></section>
      <section><header><h2>Semana a semana</h2></header>
        <p class="unit">Kilos de cambio en cada semana. Hacia abajo es peso perdido.</p>
        ${legend()}<div class="chart" id="weeks"></div></section>
      <section><header><h2>Comparativa</h2></header>${comparison()}</section>
      <section><header><h2>Constancia</h2></header>
        <p class="unit">Un cuadro por cada día del reto</p>${calendar()}</section>`;
  }

  // ---------- Fotos ----------

  function viewFotos() {
    const days = [...new Set(state.stats.flatMap((s) => s.entries.filter(has(ui.pose)).map((e) => e.day)))].sort();
    const day = days.findLast((d) => d <= (ui.photoDay ?? state.now)) ?? days[0];
    const at = days.indexOf(day);
    const step = (to, label, icon) =>
      `<button class="step" data-day="${days[to] ?? ''}" aria-label="${label}" ${days[to] ? '' : 'disabled'}>${icon}</button>`;
    const byDay = !days.length ? '' : `<section><header>
        ${step(at - 1, 'Día anterior con fotos', '‹')}<h2>${longDay(day)}</h2>${step(at + 1, 'Día siguiente con fotos', '›')}</header>
        ${photoPair((s) => s.entries.find((e) => e.day === day && has(ui.pose)(e)))}</section>`;
    const progress = state.stats.map((s, i) => {
      const shots = s.entries.filter(has(ui.pose));
      const figure = (e) => {
        const w = AJ.weightAt(s.weights, e.day);
        return `<figure>${photo(s, e)}<figcaption>${fmt.shortDay(e.day)}<span>${w ? fmt.kg(w.weight) + ' kg' : ''}</span></figcaption></figure>`;
      };
      return `<section><header><h2>${key(i)}${name(s)}: antes y ahora</h2></header>
        ${shots.length < 2 ? '<p class="empty">Hacen falta fotos de dos días distintos.</p>'
          : `<div class="pair">${figure(shots[0])}${figure(shots.at(-1))}</div>`}</section>`;
    });
    return `<div class="title"><h1>Fotos</h1>${segmented('pose', POSES, ui.pose, 'Tipo de foto')}</div>${byDay}${progress.join('')}`;
  }

  // ---------- Historial ----------

  function viewHistorial() {
    const days = [...new Set(state.stats.flatMap((s) => s.entries.map((e) => e.day)))].sort().reverse();
    const cell = (s, day) => {
      const e = s.entries.find((x) => x.day === day);
      if (!e) return '<td class="none">–</td>';
      const prev = e.weight != null && AJ.weightAt(s.weights, AJ.add(day, -1));
      const shots = Number(e.has_front) + Number(e.has_side);
      const detail = [prev && fmt.signed(e.weight - prev.weight), shots && plural(shots, 'foto', 'fotos')].filter(Boolean);
      return `<td>${e.weight != null ? `<b>${fmt.kg(e.weight)}</b>` : 'Sin peso'}<small>${detail.join(' · ')}</small></td>`;
    };
    return `<div class="title"><h1>Historial</h1></div><section>${!days.length
      ? '<p class="empty">Aquí saldrá cada día que registréis.</p>'
      : `<p class="unit">Peso en kg y diferencia con el pesaje anterior</p>
        <table class="history"><thead><tr><th scope="col">Día</th>
        ${state.stats.map((s, i) => `<th scope="col">${key(i)}${name(s)}</th>`).join('')}</tr></thead>
        <tbody>${days.map((d) => `<tr><th scope="row">${fmt.shortDay(d)}</th>${state.stats.map((s) => cell(s, d)).join('')}</tr>`).join('')}</tbody></table>`}</section>`;
  }

  // ---------- Pintado ----------

  const VIEWS = { duelo: viewDuelo, fotos: viewFotos, historial: viewHistorial };
  const TABS = { duelo: 'Duelo', fotos: 'Fotos', historial: 'Historial' };

  function render() {
    app.innerHTML = `${api.demo ? '<p class="demo">Modo demo con datos inventados</p>' : ''}
      <div class="top"><span class="brand">AtomicJourney</span><button class="link" data-act="settings">Mi cuenta</button></div>
      <main>${VIEWS[ui.tab]()}</main>
      <nav>${Object.entries(TABS).map(([k, text]) =>
        `<button data-tab="${k}" ${k === ui.tab ? 'aria-current="page"' : ''}>${text}</button>`).join('')}
        <button class="primary" data-act="log" ${state.ended ? 'disabled' : ''}>Registrar</button></nav>`;
    drawCharts();
    loadPhotos();
  }

  function drawCharts() {
    if (!state || !$('#line')?.clientWidth) return;
    const { stats, challenge, now } = state;
    AJ.lineChart($('#line'), stats, challenge, now < challenge.end_date ? now : challenge.end_date, ui.mode);
    AJ.weeklyChart($('#weeks'), stats, AJ.weekly(stats, challenge, now));
  }

  async function loadPhotos() {
    const shots = [...app.querySelectorAll('[data-photo]')];
    if (!shots.length) return;
    try {
      const urls = await api.photoUrls(shots.map((b) => b.dataset.photo));
      for (const b of shots) {
        const url = urls.get(b.dataset.photo);
        if (url) $('img', b).src = url;
      }
    } catch (e) {
      toast(humanError(e));
    }
  }

  let toastTimer;
  function toast(text) {
    const t = $('#toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 4000);
  }

  app.addEventListener('click', (event) => {
    const b = event.target.closest('button');
    if (!b || !state) return;
    const d = b.dataset;
    if (d.tab) {
      ui.tab = d.tab;
      render();
      scrollTo(0, 0);
    } else if (d.set) {
      ui[d.set] = d.value;
      render();
      $(`[data-set="${d.set}"][data-value="${d.value}"]`, app)?.focus({ preventScroll: true });
    } else if (d.day) {
      ui.photoDay = d.day;
      render();
    } else if (d.photo) {
      const { src } = $('img', b);
      if (!src) return;
      Object.assign($('img', viewer), { src, alt: d.caption });
      $('p', viewer).textContent = d.caption;
      viewer.showModal();
    } else if (d.act === 'log') openLog();
    else if (d.act === 'settings') openSettings();
  });
  viewer.addEventListener('click', () => viewer.close());
  sheet.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) sheet.close();
  });

  // ---------- Registrar ----------

  // Reduce la foto y la pasa a JPEG; de paso desaparece la ubicación GPS del original.
  async function shrink(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const f = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * f);
      canvas.height = Math.round(img.naturalHeight * f);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((done) => { canvas.toBlob(done, 'image/jpeg', 0.82); });
      if (!blob) throw new Error('toBlob');
      return blob;
    } catch {
      throw userError('No se ha podido leer la foto. Prueba con otra en JPG o PNG.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function openLog() {
    const day = AJ.today();
    const saved = state.me.entries.find((e) => e.day === day);
    const picker = (pose) => `<label class="pick"><input type="file" name="${pose}" accept="image/*">
      <img alt="" hidden><span><b>${POSES[pose]}</b><small>${saved?.['has_' + pose] ? 'Subida. Toca para cambiarla' : 'Añadir foto'}</small></span></label>`;
    sheet.innerHTML = `<form novalidate><header><h2>Hoy, ${longDay(day)}</h2><button type="button" class="link" data-close>Cerrar</button></header>
      <label class="weigh">Peso<span><input name="weight" inputmode="decimal" autocomplete="off" maxlength="6"
        placeholder="${state.me.last ? fmt.kg(state.me.last.weight) : '80,0'}" value="${saved?.weight != null ? fmt.kg(saved.weight) : ''}">kg</span></label>
      <div class="picks">${picker('front')}${picker('side')}</div>
      <p class="hint">Puedes corregirlo hasta medianoche.</p>
      <p class="error" role="alert" hidden></p>
      <button class="primary">Guardar</button></form>`;
    for (const input of sheet.querySelectorAll('input[type=file]')) {
      input.onchange = () => {
        const file = input.files[0];
        const img = $('img', input.parentElement);
        if (img.src) URL.revokeObjectURL(img.src);
        img.hidden = !file;
        if (file) img.src = URL.createObjectURL(file);
        else img.removeAttribute('src');
        $('small', input.parentElement).textContent = file ? 'Lista para guardar' : 'Añadir foto';
      };
    }
    onSubmit($('form', sheet), async (f) => {
      if (AJ.today() !== day) throw userError('Ya es otro día. Cierra esta ventana y vuelve a abrirla.');
      const text = f.weight.value.trim();
      const weight = text ? AJ.parseWeight(text) : null;
      if (text && weight == null) throw userError('Escribe un peso entre 30 y 300 kg, por ejemplo 82,4.');
      const [front, side] = [f.front.files[0], f.side.files[0]];
      if (weight == null && !front && !side) throw userError('Pon tu peso o añade al menos una foto.');
      await api.saveEntry(day, {
        weight, front: front && (await shrink(front)), side: side && (await shrink(side)),
      });
      await finish('Registro guardado');
    });
    sheet.showModal();
  }

  async function finish(message) {
    sheet.close();
    toast(message);
    await refresh().catch((e) => toast(humanError(e)));
  }

  // ---------- Mi cuenta ----------

  function openSettings() {
    sheet.innerHTML = `<header><h2>${state.needsName ? '¿Cómo te llamas?' : 'Mi cuenta'}</h2><button type="button" class="link" data-close>Cerrar</button></header>
      <form id="f-name"><label>Nombre en el reto<input name="player" maxlength="20" required value="${state.needsName ? '' : name(state.me)}"></label>
        <p class="error" role="alert" hidden></p><button class="primary">Guardar nombre</button></form>
      <form id="f-pass"><label>Contraseña nueva<input name="password" type="password" minlength="8" autocomplete="new-password" required></label>
        <p class="error" role="alert" hidden></p><button class="primary quiet">Cambiar contraseña</button></form>
      <button class="link" id="logout">Cerrar sesión</button>`;
    onSubmit($('#f-name'), async (f) => {
      const value = f.player.value.trim();
      if (!value) throw userError('Escribe un nombre.');
      await api.setName(value);
      await finish('Nombre guardado');
    });
    onSubmit($('#f-pass'), async (f) => {
      await api.setPassword(f.password.value);
      sheet.close();
      toast('Contraseña cambiada');
    });
    $('#logout').onclick = logout;
    sheet.showModal();
  }

  // ---------- Arranque ----------

  let width = app.clientWidth;
  new ResizeObserver(() => {
    if (app.clientWidth === width) return;
    width = app.clientWidth;
    drawCharts();
  }).observe(app);
  // Al volver a la app se recargan los datos del rival.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state && !sheet.open && !viewer.open) refresh().catch(() => {});
  });
  start();
})();
