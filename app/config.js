// Both values are public by design. Row Level Security protects the data.
// Never put a secret or service_role key in this app.
module.exports = {
  url: 'https://fylqlenmittrkeksbmyw.supabase.co',
  key: 'sb_publishable_Y5QWrq6JsFb824tDzddhzQ_rqTtEWPU',
  // Must be listed in Supabase: Authentication > URL Configuration > Redirect URLs
  redirect: 'http://127.0.0.1:53682/callback',
};
