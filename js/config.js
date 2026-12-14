/* Empty = same origin (localhost / Node). For GitHub Pages set the public API, e.g.
   window.HNP_API = 'https://your-server.example.com'; */
window.HNP_API = window.HNP_API || '';

/* Public test catalog. The publishable key is meant for the browser; never put service_role here. */
window.HNP_SUPABASE = window.HNP_SUPABASE || {
  url: 'https://gsxfhgbkpagfknpbncdj.supabase.co',
  key: 'sb_publishable_q6ni6OYpCK-ejhBFCIaL1Q_RFNDDr2n',
};

/* Client-side admin email for GitHub Pages demo. Server still uses ADMIN_EMAIL. */
window.HNP_ADMIN_EMAIL = window.HNP_ADMIN_EMAIL || 'roxanasa99@gmail.com';
window.HNP_ADMIN_NAME = window.HNP_ADMIN_NAME || 'رکسانا سقاییان';
