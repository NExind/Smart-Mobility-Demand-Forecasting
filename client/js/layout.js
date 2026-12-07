(function initLayoutModule(global) {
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

  function renderAdminHeader(activePath = '/dashboard') {
    const header = document.getElementById('app-header');
    if (!header) return;
    clearEl(header);

    const navItems = [
      { href: '/dashboard', label: 'Dashboard' },
      { href: '/predict', label: 'Make Prediction' },
      { href: '/history', label: 'Prediction History' },
      { href: '/admin/users', label: 'Manage Users' }
    ];

    const brand = el('a', { href: '/', className: 'brand' }, [
      el('span', { className: 'brand-mark', text: 'SM' }),
      el('span', { text: 'Smart Mobility' })
    ]);

    const nav = el(
      'nav',
      { className: 'nav-links', 'aria-label': 'Admin Navigation' },
      navItems.map((item) =>
        el('a', {
          href: item.href,
          className: `nav-link${activePath === item.href ? ' active' : ''}`,
          text: item.label
        })
      )
    );

    const adminBadge = el('div', { className: 'header-user' }, [
      el('span', { className: 'badge badge-danger', text: 'Admin Workspace' })
    ]);

    header.appendChild(el('div', { className: 'header-inner' }, [brand, nav, adminBadge]));
  }

  global.SM = global.SM || {};
  global.SM.ui = {
    el,
    clearEl,
    showAlert,
    hideAlert,
    formatDateTime,
    getRecommendationBadgeClass,
    getRoleBadgeClass,
    renderAdminHeader
  };
})(window);
