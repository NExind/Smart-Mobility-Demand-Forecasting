document.addEventListener('DOMContentLoaded', async () => {
  const { api, escapeHtml, formatDate, renderHeader, showAlert, hideAlert } = window.SM;
  renderHeader('/admin/users');

  const alertBox = document.getElementById('admin-alert');
  const createForm = document.getElementById('create-user-form');
  const createBtn = document.getElementById('create-user-btn');
  const editCard = document.getElementById('edit-user-card');
  const editForm = document.getElementById('edit-user-form');
  const editSaveBtn = document.getElementById('edit-save-btn');
  const filterForm = document.getElementById('user-filter-form');
  const tableWrap = document.getElementById('users-table-wrap');
  const pagBar = document.getElementById('users-pagination');
  const pageInfo = document.getElementById('users-page-info');
  const prevBtn = document.getElementById('u-prev');
  const nextBtn = document.getElementById('u-next');

  let currentPage = 1;
  let currentUsers = [];

  async function loadUsers(page = 1, keepAlert = false) {
    currentPage = page;
    if (!keepAlert) hideAlert(alertBox);

    const params = new URLSearchParams({ page: String(currentPage), limit: '15' });
    if (filterForm.search.value.trim()) params.set('search', filterForm.search.value.trim());
    if (filterForm.role.value) params.set('role', filterForm.role.value);
    if (filterForm.isActive.value) params.set('isActive', filterForm.isActive.value);

    try {
      const { data: users, pagination: pag } = await api(`/api/admin/users?${params}`);
      if (!users.length && pag.total > 0 && currentPage > pag.totalPages) {
        return loadUsers(pag.totalPages, keepAlert);
      }
      currentUsers = users;

      if (!users.length) {
        pagBar.classList.add('hidden');
        tableWrap.innerHTML = '<div class="empty-state">No matching users found.</div>';
        return;
      }

      const rowsHtml = users.map((u) => {
        const roleOpts = ['Rider', 'Operator', 'Admin']
          .map((r) => `<option value="${r}"${u.role === r ? ' selected' : ''}>${r}</option>`)
          .join('');
        return `
          <tr>
            <td>${escapeHtml(u.name)}</td>
            <td>${escapeHtml(u.email)}</td>
            <td><select class="role-select" data-id="${u.id}" data-prev="${escapeHtml(u.role)}">${roleOpts}</select></td>
            <td><span class="badge ${u.isActive ? 'badge-success' : 'badge-danger'}">${u.isActive ? 'Active' : 'Deactivated'}</span></td>
            <td>${escapeHtml(formatDate(u.createdAt))}</td>
            <td>
              <div class="btn-row">
                <button type="button" class="btn btn-secondary btn-sm edit-btn" data-id="${u.id}">Edit</button>
                <button type="button" class="btn ${u.isActive ? 'btn-danger' : 'btn-primary'} btn-sm toggle-btn" data-id="${u.id}" data-active="${u.isActive}">
                  ${u.isActive ? 'Deactivate' : 'Reactivate'}
                </button>
              </div>
            </td>
          </tr>`;
      }).join('');

      tableWrap.innerHTML = `
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>`;

      pagBar.classList.remove('hidden');
      pageInfo.textContent = `Page ${pag.page} of ${pag.totalPages} (${pag.total} users)`;
      prevBtn.disabled = !pag.hasPrevPage;
      nextBtn.disabled = !pag.hasNextPage;
    } catch (err) {
      showAlert(alertBox, err.message, 'error');
    }
  }

  tableWrap.addEventListener('change', async (e) => {
    const sel = e.target.closest('.role-select');
    if (!sel) return;
    try {
      const { data } = await api(`/api/admin/users/${sel.dataset.id}/role`, {
        method: 'PATCH',
        body: { role: sel.value }
      });
      showAlert(alertBox, `Updated role for ${data.user.email} to ${sel.value}.`, 'success');
      await loadUsers(currentPage, true);
    } catch (err) {
      showAlert(alertBox, err.message, 'error');
      sel.value = sel.dataset.prev;
    }
  });

  tableWrap.addEventListener('click', async (e) => {
    const editBtn = e.target.closest('.edit-btn');
    if (editBtn) {
      const user = currentUsers.find((u) => String(u.id) === editBtn.dataset.id);
      if (!user) return;
      document.getElementById('edit-id').value = user.id;
      document.getElementById('edit-name').value = user.name;
      document.getElementById('edit-email').value = user.email;
      document.getElementById('edit-role').value = user.role;
      editCard.classList.remove('hidden');
      document.getElementById('edit-name').focus();
      return;
    }

    const toggleBtn = e.target.closest('.toggle-btn');
    if (!toggleBtn) return;
    const nextActive = toggleBtn.dataset.active !== 'true';
    try {
      const { data } = await api(`/api/admin/users/${toggleBtn.dataset.id}/status`, {
        method: 'PATCH',
        body: { isActive: nextActive }
      });
      showAlert(alertBox, `${nextActive ? 'Reactivated' : 'Deactivated'} account ${data.user.email}.`, 'success');
      await loadUsers(currentPage, true);
    } catch (err) {
      showAlert(alertBox, err.message, 'error');
    }
  });

  createForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert(alertBox);
    createBtn.disabled = true;
    createBtn.textContent = 'Creating...';
    try {
      const { data } = await api('/api/admin/users', {
        method: 'POST',
        body: {
          name: createForm.name.value.trim(),
          email: createForm.email.value.trim(),
          role: createForm.role.value,
          isActive: createForm.isActive.value === 'true'
        }
      });
      createForm.reset();
      showAlert(alertBox, `Created user ${data.user.email}.`, 'success');
      await loadUsers(1, true);
    } catch (err) {
      showAlert(alertBox, err.message, 'error', err.details);
    } finally {
      createBtn.disabled = false;
      createBtn.textContent = '+ Create User';
    }
  });

  document.getElementById('edit-cancel-btn').addEventListener('click', () => {
    editForm.reset();
    editCard.classList.add('hidden');
  });

  editForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert(alertBox);
    editSaveBtn.disabled = true;
    editSaveBtn.textContent = 'Saving...';
    try {
      const { data } = await api(`/api/admin/users/${editForm.id.value}`, {
        method: 'PATCH',
        body: {
          name: editForm.name.value.trim(),
          email: editForm.email.value.trim(),
          role: editForm.role.value
        }
      });
      editForm.reset();
      editCard.classList.add('hidden');
      showAlert(alertBox, `Updated user ${data.user.email}.`, 'success');
      await loadUsers(currentPage, true);
    } catch (err) {
      showAlert(alertBox, err.message, 'error', err.details);
    } finally {
      editSaveBtn.disabled = false;
      editSaveBtn.textContent = 'Save Changes';
    }
  });

  filterForm.addEventListener('submit', (e) => {
    e.preventDefault();
    loadUsers(1);
  });
  document.getElementById('u-reset').addEventListener('click', () => {
    filterForm.reset();
    loadUsers(1);
  });
  prevBtn.addEventListener('click', () => { if (currentPage > 1) loadUsers(currentPage - 1); });
  nextBtn.addEventListener('click', () => loadUsers(currentPage + 1));

  await loadUsers(1);
});
