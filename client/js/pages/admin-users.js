(function initAdminUsersPage() {
  const { api, ui } = window.SM;

  document.addEventListener('DOMContentLoaded', async () => {
    const currentUser = await ui.requireAuth(['Admin'], '/admin/users');
    if (!currentUser) return;

    const alertBox = document.getElementById('admin-alert');
    const filterForm = document.getElementById('user-filter-form');
    const resetBtn = document.getElementById('u-reset');
    const tableWrap = document.getElementById('users-table-wrap');
    const paginationBar = document.getElementById('users-pagination');
    const pageInfo = document.getElementById('users-page-info');
    const prevBtn = document.getElementById('u-prev');
    const nextBtn = document.getElementById('u-next');

    let currentPage = 1;

    async function loadUsers(page = 1, { preserveAlert = false } = {}) {
      currentPage = page;
      if (!preserveAlert) {
        ui.hideAlert(alertBox);
      }

      try {
        const res = await api.listUsers({
          page: currentPage,
          limit: 15,
          search: filterForm.search.value.trim(),
          role: filterForm.role.value,
          isActive: filterForm.isActive.value
        });

        const users = res.data || [];
        const pag = res.pagination;
        if (users.length === 0 && pag.total > 0 && currentPage > pag.totalPages) {
          return loadUsers(pag.totalPages, { preserveAlert });
        }
        ui.clearEl(tableWrap);

        if (users.length === 0) {
          paginationBar.classList.add('hidden');
          tableWrap.appendChild(
            ui.el('div', { className: 'empty-state', text: 'No matching users found.' })
          );
          return;
        }

        const table = ui.el('table');
        table.appendChild(
          ui.el('thead', {}, [
            ui.el('tr', {}, [
              ui.el('th', { text: 'Name' }),
              ui.el('th', { text: 'Email' }),
              ui.el('th', { text: 'Role' }),
              ui.el('th', { text: 'Status' }),
              ui.el('th', { text: 'Created' }),
              ui.el('th', { text: 'Actions' })
            ])
          ])
        );

        const tbody = ui.el('tbody');
        users.forEach((u) => {
          const isSelf = u.id === currentUser.id;
          const roleSelect = ui.el(
            'select',
            { 'aria-label': `Change role for ${u.email}`, ...(isSelf ? { disabled: 'disabled' } : {}) },
            ['Rider', 'Operator', 'Admin'].map((r) => {
              const opt = ui.el('option', { value: r, text: r });
              if (u.role === r) opt.selected = true;
              return opt;
            })
          );

          roleSelect.addEventListener('change', async () => {
            try {
              await api.updateUserRole(u.id, roleSelect.value);
              ui.showAlert(alertBox, `Updated role for ${u.email} to ${roleSelect.value}.`, 'success');
              await loadUsers(currentPage, { preserveAlert: true });
            } catch (err) {
              ui.showAlert(alertBox, err.message, 'error');
              roleSelect.value = u.role;
            }
          });

          const toggleBtn = ui.el('button', {
            type: 'button',
            className: u.isActive ? 'btn btn-danger btn-sm' : 'btn btn-primary btn-sm',
            text: u.isActive ? 'Deactivate' : 'Activate',
            ...(isSelf ? { disabled: 'disabled' } : {})
          });

          toggleBtn.addEventListener('click', async () => {
            try {
              await api.updateUserStatus(u.id, !u.isActive);
              ui.showAlert(
                alertBox,
                `${!u.isActive ? 'Activated' : 'Deactivated'} account ${u.email}.`,
                'success'
              );
              await loadUsers(currentPage, { preserveAlert: true });
            } catch (err) {
              ui.showAlert(alertBox, err.message, 'error');
            }
          });

          tbody.appendChild(
            ui.el('tr', {}, [
              ui.el('td', { text: isSelf ? `${u.name} (You)` : u.name }),
              ui.el('td', { text: u.email }),
              ui.el('td', {}, [roleSelect]),
              ui.el('td', {}, [
                ui.el('span', {
                  className: u.isActive ? 'badge badge-success' : 'badge badge-danger',
                  text: u.isActive ? 'Active' : 'Deactivated'
                })
              ]),
              ui.el('td', { text: ui.formatDateTime(u.createdAt) }),
              ui.el('td', {}, [toggleBtn])
            ])
          );
        });

        table.appendChild(tbody);
        tableWrap.appendChild(table);

        paginationBar.classList.remove('hidden');
        pageInfo.textContent = `Page ${pag.page} of ${pag.totalPages} (${pag.total} users)`;
        prevBtn.disabled = !pag.hasPrevPage;
        nextBtn.disabled = !pag.hasNextPage;
      } catch (err) {
        ui.showAlert(alertBox, err.message, 'error');
      }
    }

    filterForm.addEventListener('submit', (event) => {
      event.preventDefault();
      loadUsers(1);
    });

    resetBtn.addEventListener('click', () => {
      filterForm.reset();
      loadUsers(1);
    });

    prevBtn.addEventListener('click', () => {
      if (currentPage > 1) loadUsers(currentPage - 1);
    });

    nextBtn.addEventListener('click', () => {
      loadUsers(currentPage + 1);
    });

    await loadUsers(1);
  });
})();
