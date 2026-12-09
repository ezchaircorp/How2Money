// Shared nav behaviour for every page.
// Plain classic script, loaded with a relative path like the others.
//
// When someone is signed in, the page's Log in / Sign up button is replaced
// by a round avatar with the first letter of their username. Clicking it
// opens an account menu (name, email, Dashboard, Log out). Signed-out
// visitors keep the normal button. With no server running, nothing changes.
// Styles live in nav.css.

// First letter or digit of a name, uppercased ("jane" -> "J", "_99x" -> "9").
// Shared with dashboard.js for the profile card avatar.
window.h2mAvatarLetter = function avatarLetter(name) {
  const match = String(name || '').trim().match(/[\p{L}\p{N}]/u);
  return match ? match[0].toLocaleUpperCase() : '?';
};

(async function showSignedInNav() {
  const button = document.querySelector('nav .nav-cta');
  if (!button) return;

  let user = null;
  try {
    const res = await fetch('/api/me', { credentials: 'same-origin' });
    if (!res.ok) return;
    const data = await res.json();
    user = data.ok ? data.user : null;
  } catch {
    return;
  }
  if (!user) return;

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const letter = window.h2mAvatarLetter(user.name);

  // The avatar button.
  const account = el('div', 'h2m-account');
  const avatar = el('button', 'h2m-avatar', letter);
  avatar.type = 'button';
  avatar.title = `${user.name} (${user.email})`;
  avatar.setAttribute('aria-label', `Account menu for ${user.name}`);
  avatar.setAttribute('aria-haspopup', 'menu');
  avatar.setAttribute('aria-expanded', 'false');
  avatar.setAttribute('aria-controls', 'h2mAccountMenu');

  // The menu it opens.
  const menu = el('div', 'h2m-menu');
  menu.id = 'h2mAccountMenu';
  menu.setAttribute('role', 'menu');
  menu.hidden = true;

  const head = el('div', 'h2m-menu-head');
  const small = el('span', 'h2m-avatar small', letter);
  small.setAttribute('aria-hidden', 'true');
  const who = el('div', 'h2m-menu-who');
  who.append(el('div', 'h2m-menu-name', user.name), el('div', 'h2m-menu-email', user.email));
  head.append(small, who);

  const dashboard = el('a', 'h2m-menu-item', 'Dashboard');
  dashboard.href = 'dashboard.html';
  dashboard.setAttribute('role', 'menuitem');

  const logout = el('button', 'h2m-menu-item', 'Log out');
  logout.type = 'button';
  logout.setAttribute('role', 'menuitem');

  menu.append(head, dashboard, logout);
  account.append(avatar, menu);
  button.replaceWith(account);

  // Opening and closing.
  const items = [dashboard, logout];
  const setOpen = (open, focusFirst = false) => {
    menu.hidden = !open;
    avatar.setAttribute('aria-expanded', String(open));
    if (open && focusFirst) items[0].focus();
  };

  avatar.addEventListener('click', () => setOpen(menu.hidden));
  avatar.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true, true);
    }
  });
  menu.addEventListener('keydown', (event) => {
    const index = items.indexOf(document.activeElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      items[(index + step + items.length) % items.length].focus();
    }
  });
  document.addEventListener('click', (event) => {
    if (!menu.hidden && !account.contains(event.target)) setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !menu.hidden) {
      setOpen(false);
      avatar.focus();
    }
  });

  logout.addEventListener('click', async () => {
    try {
      await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {
      // Even if the request fails, send them home; the next page re-checks.
    }
    window.location.href = 'index.html';
  });

  // Tell the page, so it can show the person's own details.
  document.dispatchEvent(new CustomEvent('h2m:signed-in', { detail: user }));
})();
