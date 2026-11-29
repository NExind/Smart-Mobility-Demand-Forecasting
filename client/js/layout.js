(function initLayoutModule(global) {
  const { api } = global.SM;

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([key, value]) => {
      if (key === 'className') {
        node.className = value;
      } else if (key === 'text') {
        node.textContent = value;
      } else if (value !== undefined && value !== null) {
        node.setAttribute(key, String(value));
      }
    });

    const childList = Array.isArray(children) ? children : [children];
    childList.forEach((child) => {
      if (child === null || child === undefined) return;
      if (typeof child === 'string') {
        node.appendChild(document.createTextNode(child));
      } else {
        node.appendChild(child);
      }
    });
    return node;
  }

  function clearEl(node) {
    while (node && node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function showAlert(container, message, type = 'error', details = null) {
    if (!container) return;
    clearEl(container);
    container.className = `alert alert-${type}`;
    container.appendChild(el('div', { text: message }));

    if (Array.isArray(details) && details.length > 0) {
      const list = el('ul');
      list.style.margin = '0.4rem 0 0';
      list.style.paddingLeft = '1.2rem';
      details.forEach((item) => {
        const line = item.field ? `${item.field}: ${item.message}` : item.message;
        list.appendChild(el('li', { text: line }));
      });
      container.appendChild(list);
    }
    container.classList.remove('hidden');
  }

  function hideAlert(container) {
    if (!container) return;
    clearEl(container);
    container.classList.add('hidden');
  }

  function formatDateTime(isoString) {
    if (!isoString) return '-';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return String(isoString);
    return d.toLocaleString();
  }

  function getRecommendationBadgeClass(recommendation) {
    if (!recommendation) return 'badge';
    if (recommendation.startsWith('Increase')) return 'badge badge-warning';
    if (recommendation.startsWith('Reduce')) return 'badge badge-primary';
    return 'badge badge-success';
  }

  function getRoleBadgeClass(role) {
    if (role === 'Admin') return 'badge badge-danger';
    if (role === 'Operator') return 'badge badge-primary';
    return 'badge badge-success';
  }

  function renderHeader(user, activePath) {
    const header = document.getElementById('app-header');
    if (!header) return;
    clearEl(header);

    const navItems = [];
    if (user) {
      navItems.push({ href: '/dashboard', label: 'Dashboard' });
      if (user.role === 'Operator' || user.role === 'Admin') {
        navItems.push({ href: '/predict', label: 'Make Prediction' });
        navItems.push({ href: '/history', label: 'Prediction History' });
      }
      navItems.push({ href: '/rider', label: 'Rider Insights' });
      if (user.role === 'Admin') {
        navItems.push({ href: '/admin/users', label: 'Manage Users' });
      }
      navItems.push({ href: '/account', label: 'Account' });
    } else {
      navItems.push({ href: '/login', label: 'Login' });
      navItems.push({ href: '/register', label: 'Register' });
    }

    const brand = el('a', { href: user ? '/dashboard' : '/login', className: 'brand' }, [
      el('span', { className: 'brand-mark', text: 'SM' }),
      el('span', { text: 'Smart Mobility' })
    ]);

    const nav = el(
      'nav',
      { className: 'nav-links', 'aria-label': 'Primary Navigation' },
      navItems.map((item) =>
        el('a', {
          href: item.href,
          className: `nav-link${activePath === item.href ? ' active' : ''}`,
          text: item.label
        })
      )
    );

    const userArea = el('div', { className: 'header-user' });
    if (user) {
      userArea.appendChild(
        el('span', { className: getRoleBadgeClass(user.role), text: user.role })
      );
      const logoutBtn = el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        text: 'Log out'
      });
      logoutBtn.addEventListener('click', async () => {
        try {
          await api.logout();
        } catch {
          // Proceed cleanly to login regardless
        }
        window.location.href = '/login';
      });
      userArea.appendChild(logoutBtn);
    }

    header.appendChild(el('div', { className: 'header-inner' }, [brand, nav, userArea]));
  }

  async function requireAuth(allowedRoles = null, activePath = '') {
    try {
      const res = await api.getMe();
      const user = res.data.user;
      renderHeader(user, activePath);

      if (Array.isArray(allowedRoles) && !allowedRoles.includes(user.role)) {
        const container = document.getElementById('page-content') || document.querySelector('main');
        if (container) {
          clearEl(container);
          container.appendChild(
            el('div', { className: 'card' }, [
              el('h2', { className: 'card-title', text: 'Access Restricted' }),
              el('p', {
                text: `Your account role (${user.role}) does not have permission to open this page.`
              }),
              el('a', {
                href: user.role === 'Rider' ? '/rider' : '/dashboard',
                className: 'btn btn-primary',
                text: user.role === 'Rider' ? 'Go to Rider Insights' : 'Return to Dashboard'
              })
            ])
          );
        }
        return null;
      }

      return user;
    } catch {
      window.location.href = '/login';
      return null;
    }
  }

  async function redirectIfAuthenticated() {
    try {
      const res = await api.getMe();
      if (res && res.data && res.data.user) {
        const role = res.data.user.role;
        window.location.href = role === 'Rider' ? '/rider' : '/dashboard';
        return true;
      }
    } catch {
      // Not logged in; continue rendering auth page
    }
    return false;
  }

  global.SM.ui = {
    el,
    clearEl,
    showAlert,
    hideAlert,
    formatDateTime,
    getRecommendationBadgeClass,
    getRoleBadgeClass,
    renderHeader,
    requireAuth,
    redirectIfAuthenticated
  };
})(window);
