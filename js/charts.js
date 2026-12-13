// Gráficas en SVG. Cada una se dibuja al ancho real de su contenedor.
(() => {
  const nf = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const signed = new Intl.NumberFormat('es-ES', {
    minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero',
  });
  const shortDay = (d) =>
    new Date(d + 'T00:00:00Z').toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  AJ.fmt = { kg: (n) => nf.format(n), signed: (n) => signed.format(n), shortDay };
  AJ.esc = esc;

  function scale(min, max) {
    const raw = Math.max(max - min, 1) / 4;
    const step = [0.5, 1, 2, 5, 10, 20, 50].find((s) => s >= raw) ?? 100;
    const lo = Math.floor(min / step) * step;
    const hi = Math.max(Math.ceil(max / step) * step, lo + step);
    const ticks = [];
    for (let v = lo; v <= hi + 1e-9; v += step) ticks.push(v);
    return { lo, hi, ticks, digits: step < 1 ? 1 : 0 };
  }

  const tick = (v, digits) =>
    new Intl.NumberFormat('es-ES', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);

  const tipRows = (stats, values) =>
    stats.map((s, i) => `<span class="key p${i}"></span><span>${esc(s.profile.name)}</span><b>${values[i]}</b>`).join('');

  function hover(box, pick) {
    const tip = box.querySelector('.tip');
    const svg = box.querySelector('svg');
    const show = (event) => {
      const rect = svg.getBoundingClientRect();
      const hit = pick(event.clientX - rect.left);
      tip.innerHTML = hit.html;
      tip.hidden = false;
      const left = hit.x - tip.offsetWidth / 2;
      tip.style.left = Math.max(0, Math.min(rect.width - tip.offsetWidth, left)) + 'px';
    };
    svg.addEventListener('pointerdown', show);
    svg.addEventListener('pointermove', show);
    svg.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') return; // en el móvil se queda visible al levantar el dedo
      tip.hidden = true;
      pick(null);
    });
  }

  // mode: 'change' (kilos respecto al primer peso) o 'weight' (peso real)
  AJ.lineChart = (box, stats, challenge, until, mode) => {
    const isChange = mode === 'change';
    const series = stats.map((s) =>
      s.weights.map((e) => ({ day: e.day, v: isChange ? e.weight - s.first.weight : e.weight })));
    const all = series.flat();
    if (!all.length) {
      box.innerHTML = '<p class="empty">La gráfica aparecerá con el primer peso.</p>';
      return;
    }
    const W = box.clientWidth, H = 230, L = 34, R = 44, T = 12, B = 24;
    const from = all.reduce((m, p) => (p.day < m ? p.day : m), challenge.start_date);
    const span = Math.max(AJ.diff(from, until), 6);
    const values = all.map((p) => p.v).concat(isChange ? [0] : []);
    const s = scale(Math.min(...values), Math.max(...values));
    const x = (d) => L + (AJ.diff(from, d) / span) * (W - L - R);
    const y = (v) => T + ((s.hi - v) / (s.hi - s.lo)) * (H - T - B);
    const fmt = isChange ? signed : nf;

    const grid = s.ticks.map((v) =>
      `<line class="${isChange && Math.abs(v) < 1e-9 ? 'axis' : 'grid'}" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>
       <text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${tick(v, s.digits)}</text>`).join('');
    const xTicks = ['start', 'middle', 'end'].map((anchor, i) => {
      const d = AJ.add(from, Math.round((span * i) / 2));
      return `<text x="${x(d)}" y="${H - 5}" text-anchor="${anchor}">${shortDay(d)}</text>`;
    }).join('');
    const lines = series.map((pts, i) => (pts.length
      ? `<polyline class="line p${i}" points="${pts.map((p) => `${x(p.day)},${y(p.v)}`).join(' ')}"/>
         <circle class="dot p${i}" r="5" cx="${x(pts.at(-1).day)}" cy="${y(pts.at(-1).v)}"/>` : '')).join('');
    // Valor al final de cada línea, salvo que se pisen (entonces, leyenda y toque).
    const ends = series.map((pts) => pts.at(-1)).filter(Boolean);
    const apart = ends.length < 2 || Math.abs(y(ends[0].v) - y(ends[1].v)) >= 15;
    const labels = apart
      ? ends.map((p) => `<text class="end" x="${x(p.day) + 9}" y="${y(p.v) + 4}">${fmt.format(p.v)}</text>`).join('') : '';

    box.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Evolución del peso de los dos. Los datos están en la pestaña Historial.">
      ${grid}${xTicks}<line class="cross" y1="${T}" y2="${H - B}" hidden/>${lines}${labels}</svg><div class="tip" hidden></div>`;

    const days = [...new Set(all.map((p) => p.day))];
    const cross = box.querySelector('.cross');
    hover(box, (px) => {
      cross.toggleAttribute('hidden', px == null);
      if (px == null) return null;
      const day = days.reduce((best, d) => (Math.abs(x(d) - px) < Math.abs(x(best) - px) ? d : best));
      cross.setAttribute('x1', x(day));
      cross.setAttribute('x2', x(day));
      const rows = series.map((pts) => {
        const p = pts.find((q) => q.day === day);
        return p ? fmt.format(p.v) + ' kg' : 'sin peso';
      });
      return { x: x(day), html: `<strong>${shortDay(day)}</strong>${tipRows(stats, rows)}` };
    });
  };

  AJ.weeklyChart = (box, stats, weeks) => {
    const shown = weeks.slice(-8);
    const values = shown.flatMap((w) => w.values).filter((v) => v != null);
    if (!values.length) {
      box.innerHTML = '<p class="empty">Hacen falta al menos dos pesajes para comparar semanas.</p>';
      return;
    }
    const W = box.clientWidth, H = 190, L = 34, R = 4, T = 10, B = 24;
    const s = scale(Math.min(0, ...values), Math.max(0, ...values));
    const band = (W - L - R) / shown.length;
    const bar = Math.min(16, (band - 10) / 2);
    const y = (v) => T + ((s.hi - v) / (s.hi - s.lo)) * (H - T - B);
    const cx = (i) => L + band * (i + 0.5);

    const grid = s.ticks.map((v) =>
      `<line class="${Math.abs(v) < 1e-9 ? 'axis' : 'grid'}" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>
       <text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${tick(v, s.digits)}</text>`).join('');
    const bars = shown.map((w, i) => w.values.map((v, p) => {
      if (!v) return '';
      const x0 = cx(i) + (p ? 1 : -bar - 1);
      const h = Math.abs(y(v) - y(0)), r = Math.min(4, h), dir = v < 0 ? 1 : -1;
      return `<path class="bar p${p}" d="M${x0},${y(0)}v${dir * (h - r)}q0,${dir * r} ${r},${dir * r}h${bar - 2 * r}q${r},0 ${r},${-dir * r}v${-dir * (h - r)}z"/>`;
    }).join('')).join('');
    const names = shown.map((w, i) => `<text x="${cx(i)}" y="${H - 5}" text-anchor="middle">S${w.n}</text>`).join('');

    box.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Cambio de peso de cada uno por semana de reto.">
      <rect class="band" y="${T}" width="${band}" height="${H - T - B}" hidden/>${grid}${bars}${names}</svg><div class="tip" hidden></div>`;
    const highlight = box.querySelector('.band');
    hover(box, (px) => {
      highlight.toggleAttribute('hidden', px == null);
      if (px == null) return null;
      const i = Math.max(0, Math.min(shown.length - 1, Math.floor((px - L) / band)));
      highlight.setAttribute('x', L + band * i);
      const rows = shown[i].values.map((v) => (v == null ? 'sin datos' : signed.format(v) + ' kg'));
      return { x: cx(i), html: `<strong>${shortDay(shown[i].from)} a ${shortDay(shown[i].to)}</strong>${tipRows(stats, rows)}` };
    });
  };
})();
