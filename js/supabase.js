(function () {
  const EDIT_KEY = 'hnp-coach-edit-keys';
  const SELECT = 'id,name,title,photo,rating,specialty,style,audience,bio,plan_file,plan_name,videos,reviews,athlete_count';
  const SELECT_PRICE = 'id,name,title,photo,rating,specialty,style,audience,bio,plan_file,plan_name,plan_price,videos,reviews,athlete_count';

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
      planPrice: Number(row.plan_price) > 0 ? Number(row.plan_price) : 99000,
      videos: Array.isArray(row.videos) ? row.videos : [],
      reviews: Array.isArray(row.reviews) ? row.reviews : [],
      athleteCount: Number(row.athlete_count) || 0,
    };
  }

  async function listCoaches() {
    if (!ready()) return [];
    let { response, data } = await request(`/rest/v1/coaches?select=${SELECT_PRICE}`, {});
    if (!response.ok) {
      ({ response, data } = await request(`/rest/v1/coaches?select=${SELECT}`, {}));
    }
    if (!response.ok || !Array.isArray(data)) return [];
    return data.map(fromRow).filter(Boolean);
  }

  async function findCoach(email) {
    if (!ready()) return null;
    const id = await coachIdFromEmail(email);
    let { response, data } = await request(
      `/rest/v1/coaches?id=eq.${encodeURIComponent(id)}&select=${SELECT_PRICE}`,
      {}
    );
    if (!response.ok) {
      ({ response, data } = await request(
        `/rest/v1/coaches?id=eq.${encodeURIComponent(id)}&select=${SELECT}`,
        {}
      ));
    }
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

  function fileToDataUrl(file, maxSide = 720, quality = 0.72) {
    return new Promise((resolve, reject) => {
      if (!file || typeof file === 'string') {
        resolve('');
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('خواندن عکس نشد'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('عکس خراب است'));
        img.onload = () => {
          const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
          const width = Math.max(1, Math.round((img.width || 1) * scale));
          const height = Math.max(1, Math.round((img.height || 1) * scale));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  async function saveCoach(id, form) {
    const editKey = editMap()[id];
    if (!editKey) {
      return { ok: false, error: 'این مرورگر اجازهٔ ویرایش این مربی را ندارد. یک‌بار از همین مرورگر به‌عنوان مربی ثبت‌نام کن.' };
    }
    let videos = [];
    try {
      videos = JSON.parse(form.get('videos') || '[]');
    } catch {
      videos = [];
    }
    const payload = {
      name: form.get('name') || '',
      title: form.get('title') || '',
      specialty: form.get('specialty') || '',
      style: form.get('style') || '',
      audience: form.get('audience') || '',
      bio: form.get('bio') || '',
      plan_name: form.get('planName') || '',
      plan_price: Math.max(0, Math.round(Number(String(form.get('planPrice') || '99000').replace(/\D/g, '')) || 99000)),
      videos,
    };
    const photoFile = form.get('photo');
    if (photoFile && typeof photoFile !== 'string' && photoFile.size) {
      try {
        payload.photo = await fileToDataUrl(photoFile);
      } catch (err) {
        return { ok: false, error: err.message || 'عکس ذخیره نشد' };
      }
    }
    const planTableRaw = form.get('planTable');
    if (planTableRaw) {
      try {
        const table = JSON.parse(String(planTableRaw));
        const lines = [String(form.get('planName') || payload.plan_name || 'رژیم مربی').trim(), ''];
        const labels = {
          breakfast: 'صبحانه',
          snackAm: 'میان وعده ۱',
          lunch: 'ناهار',
          snackPm: 'میان وعده ۲',
          dinner: 'شام',
          snackNight: 'در طول روز 2 واحد میوه',
        };
        ['breakfast', 'snackAm', 'lunch', 'snackPm', 'dinner', 'snackNight'].forEach((slot) => {
          const choices = (table?.slots?.[slot] || []).map((item) => String(item || '').trim()).filter(Boolean);
          if (!choices.length) return;
          lines.push(`${labels[slot]}:`);
          choices.forEach((choice, index) => {
            if (index) lines.push('یا');
            lines.push(choice);
          });
          lines.push('');
        });
        const text = lines.join('\n').trim() + '\n';
        payload.plan_file = `data:text/plain;charset=utf-8,${encodeURIComponent(text)}`;
      } catch {
        /* ignore bad table */
      }
    }
    let { response, data } = await request(`/rest/v1/coaches?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
        'x-edit-key': editKey,
      },
      body: JSON.stringify(payload),
    });
    if (!response.ok && Object.prototype.hasOwnProperty.call(payload, 'plan_price')) {
      const { plan_price, ...withoutPrice } = payload;
      ({ response, data } = await request(`/rest/v1/coaches?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
          'x-edit-key': editKey,
        },
        body: JSON.stringify(withoutPrice),
      }));
      if (response.ok) {
        try {
          const map = JSON.parse(localStorage.getItem('hnp-coach-prices') || '{}');
          map[id] = plan_price;
          localStorage.setItem('hnp-coach-prices', JSON.stringify(map));
        } catch { /* ignore */ }
      }
    }
    if (!response.ok) {
      const message = String(data?.message || data?.error || data?.hint || '');
      return { ok: false, error: message || 'ذخیره نشد' };
    }
    const row = Array.isArray(data) ? data[0] : data;
    const coach = fromRow(row);
    if (coach && payload.plan_price != null) coach.planPrice = payload.plan_price;
    return { ok: true, coach };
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
