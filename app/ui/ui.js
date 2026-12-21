const $ = s => document.querySelector(s);
const say = (title, note = '') => { $('#title').textContent = title; $('#note').textContent = note; };

function signedIn(user) {
  document.body.className = 'in';
  $('#who').textContent = user.email || user.name;
  say(user.name ? `Hi, ${user.name}.` : 'Hi.', 'I’m listening.');
  $('#text').focus();
}

function signedOut(providers, note = 'Sign in to wake it up.') {
  document.body.className = '';
  for (const b of document.querySelectorAll('[data-provider]')) b.hidden = !providers.includes(b.dataset.provider);
  $('#retry').hidden = providers.length > 0;
  say('Moonwalk', note);
}

async function start() {
  document.body.className = 'loading';
  $('#retry').hidden = true;
  say('Moonwalk');
  const { user, providers, error } = await moonwalk.start();
  user ? signedIn(user) : signedOut(providers, error);
}

for (const button of document.querySelectorAll('[data-provider]')) {
  button.onclick = async () => {
    document.body.className = 'busy';
    $('#note').textContent = 'Finish signing in in your browser.';
    const { user, error, replaced } = await moonwalk.signIn(button.dataset.provider);
    if (replaced) return; // a newer click took over
    if (user) return signedIn(user);
    document.body.className = '';
    $('#note').textContent = error;
  };
}

$('#retry').onclick = start;
$('#out').onclick = async () => { await moonwalk.signOut(); start(); };
$('#ask').onsubmit = e => {
  e.preventDefault();
  const text = $('#text').value.trim();
  if (!text) return;
  $('#text').value = '';
  say(`“${text.length > 60 ? text.slice(0, 60) + '…' : text}”`, 'Got it, but I can’t use your computer yet. That’s the next step.');
};

start();
