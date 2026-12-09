(function () {
  const EDIT_KEY = 'hnp-coach-edit-keys';
  const SELECT = 'id,name,title,photo,rating,specialty,style,audience,bio,plan_file,plan_name,videos,reviews,athlete_count';

  function cfg() {
    return window.HNP_SUPABASE || {};
  }

  function ready() {
    return Boolean(cfg().url && cfg().key);
  }

  function editMap() {
    try {
      return JSON.parse(localStorage.getItem(EDIT_KEY) || '{}');
    } catch {
      return {};
    }
  }

  function rememberEdit(id, key) {
    const all = editMap();
    all[id] = key;
    localStorage.setItem(EDIT_KEY, JSON.stringify(all));
  }

  function canEdit(id) {
    return Boolean(id && editMap()[id]);
  }

  async function coachIdFromEmail(email) {
    const data = new TextEncoder().encode(String(email || '').trim().toLowerCase());
    const buf = await crypto.subtle.digest('SHA-256', data);
    const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
    return `coach-${hex.slice(0, 16)}`;
  }

  async function request(path, options) {
    const { url, key } = cfg();
    const response = await fetch(`${String(url).replace(/\/$/, '')}${path}`, {
      method: options.method || 'GET',
      headers: Object.assign({
        apikey: key,
        Authorization: `Bearer ${key}`,
      }, options.headers || {}),
      body: options.body,
    });
    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { message: text.slice(0, 180) };
      }
    }
    return { response, data };
  }

  function fromRow(row) {
    if (!row || !row.id) return null;
    return {
      id: row.id,
      name: row.name || '',
      title: row.title || '',
      photo: row.photo || '',
      rating: row.rating,
      specialty: row.specialty || '',
      style: row.style || '',
      audience: row.audience || '',
      bio: row.bio || '',
      planFile: row.plan_file || '',
      planName: row.plan_name || '',
      videos: Array.isArray(row.videos) ? row.videos : [],
      reviews: Array.isArray(row.reviews) ? row.reviews : [],
      athleteCount: Number(row.athlete_count) || 0,
    };
  }

  async function listCoaches() {
    if (!ready()) return [];
    const { response, data } = await request(`/rest/v1/coaches?select=${SELECT}`, {});
    if (!response.ok || !Array.isArray(data)) return [];
    return data.map(fromRow).filter(Boolean);
  }

  async function findCoach(email) {
    if (!ready()) return null;
    const id = await coachIdFromEmail(email);
    const { response, data } = await request(
      `/rest/v1/coaches?id=eq.${encodeURIComponent(id)}&select=${SELECT}`,
      {}
    );
    if (!response.ok || !Array.isArray(data) || !data[0]) return null;
    return fromRow(data[0]);
  }

  async function publishCoach({ email, name }) {
    if (!ready()) throw new Error('دیتابیس تست وصل نیست');
    const id = await coachIdFromEmail(email);
    const existing = await findCoach(email);
    if (existing) return existing;
    const editKey = (crypto.randomUUID && crypto.randomUUID())
      || `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
    const { response, data } = await request('/rest/v1/coaches', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify({
        id,
        name: String(name || '').trim() || 'مربی',
        title: 'مربی تغذیه',
        specialty: 'تغذیه ورزشی',
        bio: 'این مربی خودش در اپ ثبت‌نام کرده است.',
        account_email: String(email || '').trim().toLowerCase(),
        edit_key: editKey,
        videos: [],
        reviews: [],
      }),
    });
    if (response.status === 409) {
      const again = await findCoach(email);
      if (again) return again;
    }
    if (!response.ok) {
      const message = String(data?.message || data?.error || data?.hint || '');
      if (/relation|schema cache|does not exist|PGRST205/i.test(message)) {
        throw new Error('جدول مربی در Supabase هنوز ساخته نشده.');
      }
      throw new Error('ثبت مربی در دیتابیس تست نشد');
    }
    rememberEdit(id, editKey);
    const row = Array.isArray(data) ? data[0] : data;
    return fromRow(row) || { id, name: String(name || '').trim() || 'مربی' };
  }

  async function saveCoach(id, form) {
    const editKey = editMap()[id];
    if (!editKey) return { ok: false, error: 'این مرورگر اجازهٔ ویرایش این مربی را ندارد' };
    let videos = [];
    try {
      videos = JSON.parse(form.get('videos') || '[]');
    } catch {
      videos = [];
    }
    const { response } = await request(`/rest/v1/coaches?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
        'x-edit-key': editKey,
      },
      body: JSON.stringify({
        name: form.get('name') || '',
        title: form.get('title') || '',
        specialty: form.get('specialty') || '',
        style: form.get('style') || '',
        audience: form.get('audience') || '',
        bio: form.get('bio') || '',
        plan_name: form.get('planName') || '',
        videos,
      }),
    });
    if (!response.ok) return { ok: false, error: 'ذخیره نشد' };
    return { ok: true };
  }

  window.HNP_SUPA = {
    ready,
    listCoaches,
    findCoach,
    publishCoach,
    saveCoach,
    canEdit,
  };
})();
