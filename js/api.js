// Acceso a datos con Supabase. js/demo.js ofrece la misma interfaz sin red.
AJ.photoPath = (userId, day, pose) => `${userId}/${day}/${pose}.jpg`;

AJ.createApi = ({ supabaseUrl, supabaseKey }) => {
  const sb = supabase.createClient(supabaseUrl, supabaseKey);
  const URL_TTL = 3600; // segundos que vale cada enlace firmado
  let urls = new Map();
  let userId = null;

  const ok = ({ data, error }) => {
    if (error) throw error;
    return data;
  };

  return {
    demo: false,

    async session() {
      const { session } = ok(await sb.auth.getSession());
      userId = session?.user.id ?? null;
      return userId;
    },
    async signIn(email, password) {
      ok(await sb.auth.signInWithPassword({ email, password }));
    },
    async signOut() {
      await sb.auth.signOut({ scope: 'local' });
      urls = new Map();
      userId = null;
    },

    async load() {
      const [challenge, profiles, entries] = await Promise.all([
        sb.from('challenge').select().maybeSingle().then(ok),
        sb.from('profiles').select().order('created_at').order('id').then(ok),
        sb.from('entries').select().order('day').then(ok),
      ]);
      return { userId, challenge, profiles, entries };
    },

    async photoUrls(paths) {
      const now = Date.now();
      const missing = [...new Set(paths)].filter((p) => !(urls.get(p)?.until > now));
      if (missing.length) {
        const signed = ok(await sb.storage.from('photos').createSignedUrls(missing, URL_TTL));
        for (const s of signed) {
          if (s.signedUrl) urls.set(s.path, { url: s.signedUrl, until: now + (URL_TTL - 300) * 1000 });
        }
      }
      return new Map(paths.map((p) => [p, urls.get(p)?.url]));
    },

    async saveEntry(day, { weight, front, side }) {
      const photos = Object.entries({ front, side }).filter(([, blob]) => blob);
      await Promise.all(photos.map(async ([pose, blob]) => {
        const path = AJ.photoPath(userId, day, pose);
        ok(await sb.storage.from('photos').upload(path, blob, { upsert: true, contentType: 'image/jpeg' }));
        urls.delete(path);
      }));
      const row = { user_id: userId, day };
      if (weight != null) row.weight = weight;
      if (front) row.has_front = true;
      if (side) row.has_side = true;
      ok(await sb.from('entries').upsert(row, { onConflict: 'user_id,day' }));
    },

    async setName(name) {
      ok(await sb.from('profiles').update({ name }).eq('id', userId));
    },
    async setPassword(password) {
      ok(await sb.auth.updateUser({ password }));
    },
  };
};
