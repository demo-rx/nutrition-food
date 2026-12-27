const SLOT_FA = {
  breakfast: 'صبحانه',
  snackAm: 'میان‌وعده صبح',
  lunch: 'ناهار',
  snackPm: 'میان‌وعده عصر',
  dinner: 'شام',
  snackNight: 'قبل خواب',
};
const SEEN_KEY = 'hnp-notice-seen';

function readSeen() {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]');
  } catch {
    return [];
  }
}

function markSeen(ids) {
  localStorage.setItem(SEEN_KEY, JSON.stringify([...new Set(ids)]));
}

function faNum(n) {
  return Number(n || 0).toLocaleString('fa-IR');
}

function plannerHasUpcomingDiet() {
  if (typeof HNP === 'undefined' || typeof HNP.getCoachSlot !== 'function') return false;
  const today = HNP.dateKey(new Date());
  const slots = HNP.SLOT_ORDER || [];
  if (slots.some((slot) => HNP.getCoachSlot(today, slot)?.name)) return true;
  if (typeof HNP.getCoachPlan !== 'function') return false;
  const plan = HNP.getCoachPlan() || {};
  return Object.keys(plan).some((day) => day >= today && slots.some((slot) => plan[day]?.[slot]?.name));
}

function dietRevisionNotice(user, planOverride) {
  const coachId = String(user?.coachId || '');
  const plan = planOverride || (coachId && user?.athletePlans && typeof user.athletePlans === 'object' ? user.athletePlans[coachId] : null);
  if (!plan || plan.dietStatus !== 'pending') return null;
  if (!plan.dietBought) return null;
  if (!plannerHasUpcomingDiet()) return null;
  return {
    id: `diet-rev-${coachId}-${plan.dietAt || plan.at || ''}`,
    title: 'برنامه غذایی',
    text: 'مربی برنامه‌ات را تغییر داد. برای دیدن تغییر و انتخاب برو میز کار.',
    href: 'athlete-desk.html',
  };
}

function isStaticHost() {
  const host = String(location.hostname || '');
  return host.endsWith('github.io') || host.endsWith('workers.dev');
}

async function loadDietRevisionNotice(user) {
  const local = dietRevisionNotice(user);
  if (local || !user?.token || isStaticHost()) return local;
  try {
    const res = await fetch('/api/me/followup', { headers: { Authorization: 'Bearer ' + user.token } });
    const data = await res.json().catch(() => null);
    const plan = data && data.athletePlan;
    const coachId = String(user.coachId || (data && data.coach && data.coach.id) || '');
    if (plan && coachId && typeof HNP.saveAthletePlan === 'function') HNP.saveAthletePlan(coachId, plan);
    return dietRevisionNotice({ ...user, coachId }, plan);
  } catch {
    return null;
  }
}

function buildNotices() {
  const items = [];
  const user = typeof HNP !== 'undefined' ? HNP.currentUser() : null;
  if (!user) {
    items.push({
      id: 'guest-login',
      title: 'خوش آمدی',
      text: 'وارد شو تا برنامه و اعلان شخصی برایت بیاید.',
      href: 'login.html',
    });
  } else {
    const today = HNP.dateKey(new Date());
    const revision = dietRevisionNotice(user);
    if (revision) items.push(revision);
    const pending = (HNP.SLOT_ORDER || []).filter((slot) => {
      const st = HNP.slotStatus(today, slot);
      return st.status === 'missed';
    });
    if (pending.length) {
      items.push({
        id: `meals-${today}`,
        title: 'وعدهٔ امروز',
        text: `${faNum(pending.length)} وعده هنوز ثبت نشده: ${pending.map((s) => SLOT_FA[s] || s).join('، ')}`,
        href: 'plan.html',
      });
    } else {
      items.push({
        id: `done-${today}`,
        title: 'آفرین',
        text: 'وعده‌های برنامه‌ریزی‌شده امروز ثبت شده‌اند.',
        href: 'plan.html',
      });
    }
    const vitals = (() => {
      try {
        return JSON.parse(localStorage.getItem('hnp-vitals') || '{}');
      } catch {
        return {};
      }
    })();
    const steps = Number(vitals.days?.[today]?.steps) || 0;
    if (steps < 8000) {
      items.push({
        id: `steps-${today}`,
        title: 'قدم‌شمار',
        text: `تا حالا ${faNum(steps)} قدم. هدف امروز ۸۰۰۰ قدم است.`,
        href: 'goals.html',
      });
    }
    if (!user.premium && !user.subscriptionUntil) {
      items.push({
        id: 'sub',
        title: 'اشتراک',
        text: 'با اشتراک، رژیم مربی و امکانات کامل باز می‌شود.',
        href: 'subscribe.html',
      });
    }
  }
  items.push(
    {
      id: 'water',
      title: 'آب',
      text: 'بین وعده‌ها یک لیوان آب بنوش.',
      href: 'goals.html',
    },
    {
      id: 'scan',
      title: 'اسکن هوشمند',
      text: 'غذایت را اسکن کن تا کالری و قند را سریع ببینی.',
      href: 'scan.html',
    }
  );
  return items;
}

let paintedNotices = [];

function paintNoticeItems(items) {
  paintedNotices = items;
  const list = document.getElementById('notice-list');
  const dot = document.getElementById('notice-dot');
  const seen = readSeen();
  const unread = items.filter((item) => !seen.includes(item.id)).length;
  if (dot) dot.hidden = unread === 0;
  if (list) {
    list.innerHTML = items
      .map(
        (item) =>
          `<a class="notice-item" href="${item.href}"><strong>${item.title}</strong><span>${item.text}</span></a>`
      )
      .join('');
  }
}

async function paintNotices() {
  const items = buildNotices();
  paintNoticeItems(items);
  const user = typeof HNP !== 'undefined' ? HNP.currentUser() : null;
  if (!user || items.some((item) => String(item.id || '').startsWith('diet-rev-'))) return;
  const revision = await loadDietRevisionNotice(user);
  if (!revision) return;
  paintNoticeItems([revision, ...items.filter((item) => item.id !== revision.id)]);
}

document.getElementById('btn-notices')?.addEventListener('click', () => {
  const panel = document.getElementById('notice-panel');
  if (!panel) return;
  panel.hidden = !panel.hidden;
  document.getElementById('btn-notices')?.setAttribute('aria-expanded', panel.hidden ? 'false' : 'true');
  if (!panel.hidden) markSeen((paintedNotices.length ? paintedNotices : buildNotices()).map((item) => item.id));
  const dot = document.getElementById('notice-dot');
  if (dot && !panel.hidden) dot.hidden = true;
});

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', paintNotices);
} else {
  paintNotices();
}
