// Reglas del reto. Funciones puras: sin DOM ni red. Los días son 'AAAA-MM-DD'.
const AJ = (window.AJ = {});

AJ.MAX_IDLE = 7; // más de 7 días sin registrar nada = descalificación

(() => {
  const DAY = 86400000;
  const ms = (d) => Date.parse(d + 'T00:00:00Z');
  const round1 = (n) => Math.round(n * 10) / 10;

  const diff = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
  const add = (d, n) => new Date(ms(d) + n * DAY).toISOString().slice(0, 10);
  const today = () =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date());

  // Último peso registrado en `day` o antes.
  const weightAt = (weights, day) => weights.findLast((e) => e.day <= day) ?? null;

  function playerStats(profile, allEntries, challenge, now) {
    const entries = allEntries
      .filter((e) => e.user_id === profile.id && e.day <= challenge.end_date)
      .sort((a, b) => (a.day < b.day ? -1 : 1));
    const weights = entries.filter((e) => e.weight != null);
    const start = profile.joined_on > challenge.start_date ? profile.joined_on : challenge.start_date;
    const until = now < challenge.end_date ? now : challenge.end_date;

    // Es definitiva: volver a registrar después de un hueco largo no la quita.
    let prev = start;
    let dqDay = null;
    for (const day of [...entries.map((e) => e.day).filter((d) => d >= start), until]) {
      if (diff(prev, day) > AJ.MAX_IDLE) {
        dqDay = add(prev, AJ.MAX_IDLE + 1);
        break;
      }
      prev = day;
    }
    const lastDay = entries.at(-1)?.day ?? null;
    const idle = Math.max(0, diff(lastDay && lastDay > start ? lastDay : start, until));

    const days = new Set(entries.map((e) => e.day));
    let streak = 0;
    for (let d = days.has(until) ? until : add(until, -1); days.has(d); d = add(d, -1)) streak++;

    const first = weights[0] ?? null;
    const last = weights.at(-1) ?? null;
    const change = first ? round1(last.weight - first.weight) : null;
    const span = first ? diff(first.day, last.day) : 0;
    const weekAgo = last && weightAt(weights, add(last.day, -7));

    return {
      profile, entries, weights, days, start, dqDay, idle, lastDay, first, last, change, streak,
      daysLeft: AJ.MAX_IDLE - idle,
      pct: first ? (change / first.weight) * 100 : null,
      week: weekAgo ? round1(last.weight - weekAgo.weight) : null,
      rate: span >= 7 ? change / (span / 7) : null,
      min: first ? Math.min(...weights.map((e) => e.weight)) : null,
      possible: Math.max(1, diff(start, until) + 1),
      photos: entries.reduce((n, e) => n + (e.has_front ? 1 : 0) + (e.has_side ? 1 : 0), 0),
    };
  }

  // Quién va por delante entre los que siguen en el reto.
  function standing(stats, challenge, now) {
    const ended = now > challenge.end_date;
    const alive = stats.filter((s) => !s.dqDay);
    const out = stats.filter((s) => s.dqDay);
    if (stats.length < 2) return { type: 'waiting', ended, out };
    if (alive.length === 0) return { type: 'allOut', ended, out };
    if (alive.length === 1) return { type: 'walkover', ended, out, leader: alive[0] };
    if (stats.some((s) => s.change == null)) return { type: 'noData', ended, out };
    const [a, b] = [...stats].sort((x, y) => x.change - y.change);
    if (a.change === b.change) return { type: 'tie', ended, out };
    return { type: 'lead', ended, out, leader: a, gap: round1(b.change - a.change) };
  }

  // Cambio de peso por semana de reto; null si esa semana no hubo pesaje.
  function weekly(stats, challenge, now) {
    const until = now < challenge.end_date ? now : challenge.end_date;
    const count = Math.max(0, Math.floor(diff(challenge.start_date, until) / 7)) + 1;
    return Array.from({ length: count }, (_, i) => {
      const from = add(challenge.start_date, i * 7);
      const to = add(from, 6);
      return {
        n: i + 1, from, to,
        values: stats.map(({ weights }) => {
          const inWeek = weights.filter((e) => e.day >= from && e.day <= to);
          if (!inWeek.length) return null;
          const base = weightAt(weights, add(from, -1)) ?? inWeek[0];
          return base === inWeek.at(-1) ? null : round1(inWeek.at(-1).weight - base.weight);
        }),
      };
    });
  }

  // "82,4" o "82.4" -> 82.4; null si no es un peso creíble.
  function parseWeight(text) {
    const t = text.trim().replace(',', '.');
    if (!/^\d{2,3}(\.\d+)?$/.test(t)) return null;
    const n = round1(Number(t));
    return n >= 30 && n <= 300 ? n : null;
  }

  Object.assign(AJ, { diff, add, today, weightAt, playerStats, standing, weekly, parseWeight });
})();
