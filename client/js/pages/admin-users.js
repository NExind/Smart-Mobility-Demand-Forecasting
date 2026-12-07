(function initAdminUsersPage() {
  const { api, ui } = window.SM;

  document.addEventListener('DOMContentLoaded', async () => {
    ui.renderAdminHeader('/admin/users');

    const alertBox = document.getElementById('admin-alert');
    const createForm = document.getElementById('create-user-form');
    const createBtn = document.getElementById('create-user-btn');
    const editCard = document.getElementById('edit-user-card');
    const editForm = document.getElementById('edit-user-form');
    const editCancelBtn = document.getElementById('edit-cancel-btn');
    const editSaveBtn = document.getElementById('edit-save-btn');
    const filterForm = document.getElementById('user-filter-form');
    const resetBtn = document.getElementById('u-reset');
    const tableWrap = document.getElementById('users-table-wrap');
    const paginationBar = document.getElementById('users-pagination');
    const pageInfo = document.getElementById('users-page-info');
    const prevBtn = document.getElementById('u-prev');
    const nextBtn = document.getElementById('u-next');

    let currentPage = 1;

    function openEditPanel(u) {
      document.getElementById('edit-id').value = String(u.id);
      document.getElementById('edit-name').value = u.name;
      document.getElementById('edit-email').value = u.email;
      document.getElementById('edit-role').value = u.role;
      editCard.classList.remove('hidden');
      document.getElementById('edit-name').focus();
    }

    function closeEditPanel() {
      editForm.reset();
      editCard.classList.add('hidden');
    }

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
          const roleSelect = ui.el(
            'select',
            { 'aria-label': `Change role for ${u.email}` },
            ['Rider', 'Operator', 'Admin'].map((r) => {
              const opt = ui.el('option', { value: r, text: r });
              if (u.role === r) opt.selected = true;
              return opt;
            })
          );

          roleSelect.addEventListener('change', async () => {
            try {
              await api.updateUserRole(u.id, roleSelect.value);
              ui.showAlert(
                alertBox,
                `Updated role for ${u.email} to ${roleSelect.value}.`,
                'success'
              );
              await loadUsers(currentPage, { preserveAlert: true });
            } catch (err) {
              ui.showAlert(alertBox, err.message, 'error');
              roleSelect.value = u.role;
            }
          });

          const editBtn = ui.el('button', {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            text: 'Edit'
          });
          editBtn.addEventListener('click', () => openEditPanel(u));

          const toggleBtn = ui.el('button', {
            type: 'button',
            className: u.isActive ? 'btn btn-danger btn-sm' : 'btn btn-primary btn-sm',
            text: u.isActive ? 'Deactivate' : 'Reactivate'
          });

          toggleBtn.addEventListener('click', async () => {
            try {
              await api.updateUserStatus(u.id, !u.isActive);
              ui.showAlert(
                alertBox,
                `${!u.isActive ? 'Reactivated' : 'Deactivated'} account ${u.email}.`,
                'success'
              );
              await loadUsers(currentPage, { preserveAlert: true });
            } catch (err) {
              ui.showAlert(alertBox, err.message, 'error');
            }
          });

          tbody.appendChild(
            ui.el('tr', {}, [
              ui.el('td', { text: u.name }),
              ui.el('td', { text: u.email }),
              ui.el('td', {}, [roleSelect]),
              ui.el('td', {}, [
                ui.el('span', {
                  className: u.isActive ? 'badge badge-success' : 'badge badge-danger',
                  text: u.isActive ? 'Active' : 'Deactivated'
                })
              ]),
              ui.el('td', { text: ui.formatDateTime(u.createdAt) }),
              ui.el('td', {}, [ui.el('div', { className: 'btn-row' }, [editBtn, toggleBtn])])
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

    createForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      ui.hideAlert(alertBox);

      const name = createForm.name.value.trim();
      const email = createForm.email.value.trim();
      const role = createForm.role.value;
      const isActive = createForm.isActive.value === 'true';

      createBtn.disabled = true;
      createBtn.textContent = 'Creating...';

      try {
        const res = await api.createUser({ name, email, role, isActive });
        createForm.reset();
        ui.showAlert(alertBox, `Created user ${res.data.user.email}.`, 'success');
        await loadUsers(1, { preserveAlert: true });
      } catch (err) {
        ui.showAlert(alertBox, err.message, 'error', err.details);
      } finally {
        createBtn.disabled = false;
        createBtn.textContent = '+ Create User';
      }
    });

    editCancelBtn.addEventListener('click', closeEditPanel);

    editForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      ui.hideAlert(alertBox);

      const id = editForm.id.value;
      const payload = {
        name: editForm.name.value.trim(),
        email: editForm.email.value.trim(),
        role: editForm.role.value
      };

      editSaveBtn.disabled = true;
      editSaveBtn.textContent = 'Saving...';

      try {
        const res = await api.updateUser(id, payload);
        closeEditPanel();
        ui.showAlert(alertBox, `Updated user ${res.data.user.email}.`, 'success');
        await loadUsers(currentPage, { preserveAlert: true });
      } catch (err) {
        ui.showAlert(alertBox, err.message, 'error', err.details);
      } finally {
        editSaveBtn.disabled = false;
        editSaveBtn.textContent = 'Save Changes';
      }
    });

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
