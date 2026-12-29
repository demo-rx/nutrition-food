const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = path.join(__dirname, 'data', 'app.json');

const SEED = {
  users: {},
  sessions: {},
  ads: [
    { slot: 'home-top', title: 'تمرین با مربی', href: 'coaches.html', image: 'assets/ad-home-top.jpg', text: 'برنامه ورزشی و تغذیه کنار هم' },
    { slot: 'home-banner', title: 'مربی ورزش و تغذیه', href: 'coaches.html', image: 'assets/ad-home-coach.jpg', text: 'برنامه تمرینی و رژیم شخصی از مربی‌های اپ' },
    {
      slot: 'plan-banner',
      title: 'مکمل و رستوران سالم',
      href: '#',
      image: 'assets/ad-plan-protein.jpg',
      text: 'اسلایدر تبلیغ پلنر',
      slides: [
        { title: 'پروتئین گیاهی', href: '#', image: 'assets/ad-plan-protein.jpg', text: 'مکمل بازیابی بعد از تمرین' },
        { title: 'ویتامین روزانه', href: '#', image: 'assets/ad-plan-vitamins.jpg', text: 'مکمل طبیعی برای انرژی' },
        { title: 'پوکه‌بول سالم', href: '#', image: 'assets/ad-plan-bowl.jpg', text: 'رستوران غذاهای هلثی' },
        { title: 'سالاد گریل', href: '#', image: 'assets/ad-plan-salad.jpg', text: 'غذای سالم بیرون از خانه' },
      ],
    },
    { slot: 'coach-banner', title: 'جایگاه تبلیغ مربی', href: '#', image: '', text: 'اسپانسر صفحه مربی' },
  ],
  coaches: [
    {
      id: 'coach-nima',
      name: 'نیما رضایی',
      title: 'مربی بدنسازی و تغذیه',
      photo: '/assets/coach-nima.jpg',
      rating: 4.8,
      specialty: 'بدنسازی و تغذیه ورزشی',
      style: 'پروتئین بالا، وعده‌های منظم و بازیابی بعد از تمرین',
      audience: 'مناسب کسی که تمرین قدرتی دارد و می‌خواهد بدون رژیم خیلی سخت عضله بسازد',
      bio: 'برنامه غذایی ورزشی با تمرکز روی پروتئین و بازیابی.',
      credentials: 'سابقه مربیگری بدنسازی و تغذیه ورزشی؛ تمرکز روی پروتئین، وعده منظم و بازیابی بعد از تمرین.',
      approved: true,
      active: true,
      studentCapacity: 0,
      planFile: '/assets/plans/nima-plan.txt',
      planName: 'رژیم پروتئین نیما',
      sportPlanFile: '/assets/plans/nima-sport.txt',
      sportPlanName: 'برنامه قدرتی نیما',
      sportPlanPrice: 129000,
      sportPlanPublished: true,
      videos: [
        { title: 'گرم‌کردن قبل تمرین', url: 'https://www.youtube.com/embed/2eA2KoM9NhU' },
        { title: 'حرکات قدرتی مبتدی', url: 'https://www.youtube.com/embed/IODxDxX7oi4' },
      ],
    },
    {
      id: 'coach-sara',
      name: 'سارا محمدی',
      title: 'مربی فیتنس',
      photo: '/assets/coach-sara.jpg',
      rating: 4.6,
      specialty: 'کاهش چربی و تناسب اندام',
      style: 'رژیم متعادل، حجم غذای کافی و بدون حذف کامل کربوهیدرات',
      audience: 'مناسب کسی که می‌خواهد چربی کم کند و وسط روز بی‌انرژی نشود',
      bio: 'رژیم متعادل برای کاهش چربی بدون افت انرژی.',
      credentials: 'سابقه مربیگری فیتنس و کاهش چربی؛ رژیم متعادل بدون حذف کامل کربوهیدرات.',
      approved: true,
      active: true,
      studentCapacity: 0,
      planFile: '/assets/plans/sara-plan.txt',
      planName: 'رژیم تعادل سارا',
      sportPlanFile: '/assets/plans/sara-sport.txt',
      sportPlanName: 'برنامه تناسب سارا',
      sportPlanPrice: 119000,
      sportPlanPublished: true,
      videos: [{ title: 'تمرین هوازی در خانه', url: 'https://www.youtube.com/embed/ml6cT4AZdqI' }],
    },
  ],
};

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.pbkdf2Sync(String(password), salt, 120000, 32, 'sha256').toString('hex');
  return { salt, hash };
}

function checkPassword(password, salt, hash) {
  return hashPassword(password, salt).hash === hash;
}

function catalogCoach(id) {
  return (SEED.coaches || []).find((coach) => coach.id === id) || null;
}

function ensureCoachMarketFields(data) {
  if (!Array.isArray(data.coaches)) return false;
  let changed = false;
  data.coaches.forEach((coach) => {
    const seed = catalogCoach(coach.id);
    if (!String(coach.credentials || '').trim()) {
      coach.credentials = String(seed?.credentials || coach.bio || '').trim();
      changed = true;
    }
    if (typeof coach.approved !== 'boolean') {
      coach.approved = Boolean(seed?.approved);
      changed = true;
    }
    if (typeof coach.active !== 'boolean') {
      coach.active = Boolean(coach.approved);
      changed = true;
    }
    if (coach.studentCapacity == null || coach.studentCapacity === '') {
      coach.studentCapacity = 0;
      changed = true;
    }
  });
  return changed;
}

function load() {
  try {
    const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (ensureCoachMarketFields(data)) save(data);
    return data;
  } catch {
    const seed = JSON.parse(JSON.stringify(SEED));
    ensureCoachMarketFields(seed);
    save(seed);
    return seed;
  }
}

function save(data) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
}

function isAdmin(user) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const adminEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  return Boolean(adminEmail) && String(user.email || '').trim().toLowerCase() === adminEmail;
}

function coachDeskId(user) {
  if (!user) return null;
  if (isAdmin(user)) return 'admin';
  const email = String(user.email || '').trim().toLowerCase();
  if (!email) return null;
  const data = load();
  const match = (data.coaches || []).find(
    (coach) => String(coach.accountEmail || '').trim().toLowerCase() === email
  );
  return match?.id || null;
}

function specializedDietOf(user) {
  const plans = user?.athletePlans && typeof user.athletePlans === 'object' ? user.athletePlans : {};
  const out = {};
  Object.keys(plans).forEach((coachId) => {
    const plan = plans[coachId] && typeof plans[coachId] === 'object' ? plans[coachId] : {};
    if (plan.dietBought || plan.dietStatus === 'accepted') out[coachId] = true;
  });
  return out;
}

function publicUser(user) {
  if (!user) return null;
  const profile = user.profile && typeof user.profile === 'object' ? user.profile : {};
  const name = [profile.firstName || user.name, profile.lastName].filter(Boolean).join(' ').trim() || user.name || '';
  return {
    id: user.id,
    email: user.email,
    phone: user.phone || '',
    name,
    role: user.role,
    admin: isAdmin(user),
    coachDeskId: coachDeskId(user),
    coachId: user.coachId || null,
    coachRequest: publicCoachRequest(user),
    planTaken: Boolean(user.planTaken),
    ownedDiet: user.ownedDiet && typeof user.ownedDiet === 'object' ? user.ownedDiet : {},
    ownedSport: user.ownedSport && typeof user.ownedSport === 'object' ? user.ownedSport : {},
    specializedDiet: specializedDietOf(user),
    dietRequests: user.dietRequests && typeof user.dietRequests === 'object' ? user.dietRequests : {},
    athletePlans: user.athletePlans && typeof user.athletePlans === 'object' ? user.athletePlans : {},
    subscriptionUntil: user.subscriptionUntil || null,
    subscribed: Boolean(user.subscriptionUntil && user.subscriptionUntil > Date.now()),
    profile,
  };
}

function publicCoachRequest(user) {
  const req = user?.coachRequest && typeof user.coachRequest === 'object' ? user.coachRequest : null;
  if (!req || !req.coachId || !req.status) return null;
  return {
    coachId: String(req.coachId),
    status: String(req.status),
    at: req.at || null,
    reason: String(req.reason || ''),
    rejectedAt: req.rejectedAt || null,
    acceptedAt: req.acceptedAt || null,
    endedAt: req.endedAt || null,
  };
}

function athleteCount(data, coachId) {
  return Object.values(data.users).filter(
    (user) => user.role !== 'coach' && user.coachId === coachId && user.planTaken
  ).length;
}

function connectedStudentCount(data, coachId) {
  return Object.values(data.users || {}).filter(
    (user) => user.role !== 'coach' && String(user.coachId || '') === String(coachId)
  ).length;
}

function studentCapacityOf(coach) {
  const n = Number(coach?.studentCapacity);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.max(Math.round(n), 1), 500);
}

function coachHasCapacity(coach, data) {
  const cap = studentCapacityOf(coach);
  if (!cap) return true;
  return connectedStudentCount(data, coach.id) < cap;
}

function ensureCoachRecord(data, user) {
  if (!user || user.role !== 'coach') return null;
  if (!Array.isArray(data.coaches)) data.coaches = [];
  const email = String(user.email || '').trim().toLowerCase();
  if (!email) return null;
  const found = data.coaches.find(
    (coach) => String(coach.accountEmail || '').trim().toLowerCase() === email
  );
  if (found) return found;
  const slug = String(user.id || Date.now()).replace(/[^a-z0-9-]/gi, '') || String(Date.now());
  const card = {
    id: `coach-${slug}`,
    name: user.name || 'مربی',
    title: 'مربی تغذیه',
    photo: '',
    rating: null,
    specialty: 'تغذیه ورزشی',
    style: '',
    audience: '',
    bio: 'این مربی خودش در اپ ثبت‌نام کرده است.',
    credentials: '',
    approved: false,
    active: false,
    studentCapacity: 0,
    planFile: '',
    planName: '',
    videos: [],
    reviews: [],
    accountEmail: email,
  };
  data.coaches.push(card);
  return card;
}

module.exports = {
  load,
  save,
  hashPassword,
  checkPassword,
  publicUser,
  isAdmin,
  athleteCount,
  connectedStudentCount,
  studentCapacityOf,
  coachHasCapacity,
  publicCoachRequest,
  ensureCoachRecord,
  ensureCoachMarketFields,
  SEED,
};
