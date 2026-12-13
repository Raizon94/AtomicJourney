// Modo demo: datos inventados en memoria. Se usa si config.js está vacío o con ?demo.
// ?demo&idle=5 simula que el rival lleva 5 días sin registrar (con 8, descalificado).
AJ.createDemoApi = () => {
  const now = AJ.today();
  const idle = Number(new URLSearchParams(location.search).get('idle') ?? 0);
  const start = AJ.add(now, -45);
  const end = now < '2027-03-31' ? '2027-03-31' : AJ.add(now, 60);
  const profiles = [
    { id: 'a', name: 'Álex', joined_on: start },
    { id: 'b', name: 'Dani', joined_on: start },
  ];
  const noise = (n) => ((Math.sin(n * 12.9898) * 43758.5453) % 1);
  const entries = [];
  for (let i = 0; i <= 45; i++) {
    const day = AJ.add(start, i);
    const push = (user_id, weight, skip) => {
      if (skip) return;
      entries.push({
        user_id, day, weight: Math.round(weight * 10) / 10,
        has_front: i % 3 === 0 || i === 44, has_side: i % 3 === 0 || i === 44,
      });
    };
    push('a', 88.6 - i * 0.105 + noise(i + 1) * 0.5, i === 45 || i % 11 === 5);
    push('b', 94.2 - i * 0.085 - Math.sin(i / 7) * 0.7 + noise(i + 90) * 0.5, i > 45 - idle || i % 8 === 6);
  }

  const uploads = new Map();
  const figure = (path) => {
    const [user, day, pose] = path.split('/');
    const tone = user === 'a' ? ['#d9d4f2', '#8f83c9'] : ['#f6dccd', '#cf8f6c'];
    const w = (pose.startsWith('front') ? 46 : 30) - AJ.diff(start, day) * 0.12;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 200"><rect width="150" height="200" fill="${tone[0]}"/><g fill="${tone[1]}"><circle cx="75" cy="52" r="17"/><rect x="${75 - w / 2}" y="76" width="${w}" height="80" rx="15"/><rect x="${75 - w / 2 + 3}" y="135" width="${w / 2 - 5}" height="70"/><rect x="77" y="135" width="${w / 2 - 5}" height="70"/></g></svg>`;
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  };

  return {
    demo: true,
    session: async () => 'a',
    signIn: async () => {},
    signOut: async () => {},
    load: async () => ({
      userId: 'a',
      challenge: { start_date: start, end_date: end },
      profiles: structuredClone(profiles),
      entries: structuredClone(entries),
    }),
    photoUrls: async (paths) => new Map(paths.map((p) => [p, uploads.get(p) ?? figure(p)])),
    async saveEntry(day, { weight, front, side }) {
      let row = entries.find((e) => e.user_id === 'a' && e.day === day);
      if (!row) entries.push((row = { user_id: 'a', day, weight: null, has_front: false, has_side: false }));
      if (weight != null) row.weight = weight;
      for (const [pose, blob] of Object.entries({ front, side })) {
        if (!blob) continue;
        row['has_' + pose] = true;
        uploads.set(AJ.photoPath('a', day, pose), URL.createObjectURL(blob));
      }
    },
    async setName(name) { profiles[0].name = name; },
    async setPassword() {},
  };
};
