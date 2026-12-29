/* Shared Git database client. Uses the public Supabase key and RPC only. */
(function () {
  function cfg() {
    return window.HNP_SUPABASE || {};
  }

  function ready() {
    return Boolean(cfg().url && cfg().key);
  }

  function rpcError(data, fallback) {
    const raw = String(data?.message || data?.error || data?.hint || data?.details || '').trim();
    const cleaned = raw.replace(/^.*ERROR:\s*/i, '').replace(/\s+CONTEXT:[\s\S]*$/, '').trim();
    return cleaned || fallback || 'دیتابیس جواب نداد';
  }

  async function rpc(name, args) {
    if (!ready()) throw new Error('دیتابیس تست وصل نیست');
    const { url, key } = cfg();
    const response = await fetch(`${String(url).replace(/\/$/, '')}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args || {}),
    });
    const text = await response.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch { data = { message: text.slice(0, 180) }; }
    }
    if (!response.ok) {
      const message = rpcError(data, 'دیتابیس حساب هنوز آماده نیست');
      if (/could not find the function|schema cache|does not exist|PGRST202|PGRST205/i.test(message + String(data?.code || ''))) {
        throw new Error('دیتابیس حساب هنوز ساخته نشده. فایل server/supabase-app.sql را در Supabase اجرا کن.');
      }
      throw new Error(message);
    }
    return data;
  }

  window.HNP_DB = {
    ready,
    rpc,
    register: (email, password, name, phone, role) => rpc('hnp_register', {
      p_email: email,
      p_password: password,
      p_name: name || '',
      p_phone: phone || '',
      p_role: role === 'coach' ? 'coach' : 'athlete',
    }),
    login: (email, password, phone) => rpc('hnp_login', {
      p_email: email || '',
      p_password: password,
      p_phone: phone || '',
    }),
    me: (token) => rpc('hnp_me', { p_token: token }),
    logout: (token) => rpc('hnp_logout', { p_token: token }),
    setCoachDesk: (token, deskId) => rpc('hnp_set_coach_desk', { p_token: token, p_desk_id: deskId || '' }),
    requestCoach: (token, coachId) => rpc('hnp_request_coach', { p_token: token, p_coach_id: coachId }),
    clearCoach: (token) => rpc('hnp_clear_coach', { p_token: token }),
    coachDesk: (token, coachIds) => rpc('hnp_coach_desk', { p_token: token, p_coach_ids: coachIds || [] }),
    acceptRequest: (token, athleteId, coachIds) => rpc('hnp_accept_request', {
      p_token: token,
      p_athlete_id: athleteId,
      p_coach_ids: coachIds || [],
    }),
    rejectRequest: (token, athleteId, coachIds, reason) => rpc('hnp_reject_request', {
      p_token: token,
      p_athlete_id: athleteId,
      p_coach_ids: coachIds || [],
      p_reason: reason || '',
    }),
    setCapacity: (token, coachId, capacity) => rpc('hnp_set_capacity', {
      p_token: token,
      p_coach_id: coachId,
      p_capacity: capacity,
    }),
    capacity: (coachId) => rpc('hnp_capacity', { p_coach_id: coachId }),
    syncSubscription: (token, premium, until) => rpc('hnp_sync_subscription', {
      p_token: token,
      p_premium: Boolean(premium),
      p_until: until == null || until === '' ? null : Number(until),
    }),
    saveProfile: (token, profile) => rpc('hnp_save_profile', {
      p_token: token,
      p_profile: profile && typeof profile === 'object' ? profile : {},
    }),
    saveMyDiet: (token, dietRequests, athletePlans, specializedDiet) => rpc('hnp_save_my_diet', {
      p_token: token,
      p_diet_requests: dietRequests && typeof dietRequests === 'object' ? dietRequests : {},
      p_athlete_plans: athletePlans && typeof athletePlans === 'object' ? athletePlans : {},
      p_specialized_diet: specializedDiet && typeof specializedDiet === 'object' ? specializedDiet : {},
    }),
    coachSaveAthleteDiet: (token, athleteId, coachIds, dietRequests, athletePlans) => rpc('hnp_coach_save_athlete_diet', {
      p_token: token,
      p_athlete_id: athleteId,
      p_coach_ids: coachIds || [],
      p_diet_requests: dietRequests && typeof dietRequests === 'object' ? dietRequests : {},
      p_athlete_plans: athletePlans && typeof athletePlans === 'object' ? athletePlans : {},
    }),
  };
})();
