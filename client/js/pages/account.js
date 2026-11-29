(function initAccountPage() {
  const { api, ui } = window.SM;

  function renderProfileDetails(user) {
    const kv = document.getElementById('account-kv');
    ui.clearEl(kv);
    const items = [
      ['Name', user.name],
      ['Email', user.email],
      ['Role', user.role],
      ['Status', user.isActive ? 'Active' : 'Deactivated'],
      ['Member Since', ui.formatDateTime(user.createdAt)],
      ['Last Updated', ui.formatDateTime(user.updatedAt)]
    ];
    items.forEach(([label, val]) => {
      kv.appendChild(
        ui.el('div', { className: 'kv-item' }, [
          ui.el('dt', { text: label }),
          ui.el('dd', { text: String(val) })
        ])
      );
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const user = await ui.requireAuth(null, '/account');
    if (!user) return;

    renderProfileDetails(user);
    document.getElementById('acc-name').value = user.name;

    const form = document.getElementById('profile-form');
    const alertBox = document.getElementById('account-alert');
    const saveBtn = document.getElementById('acc-save');

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      ui.hideAlert(alertBox);

      const payload = { name: form.name.value.trim() };
      const currentPassword = form.currentPassword.value;
      const newPassword = form.newPassword.value;

      if (newPassword || currentPassword) {
        if (!currentPassword || !newPassword) {
          ui.showAlert(
            alertBox,
            'Provide both current password and new password to change your password.',
            'error'
          );
          return;
        }
        payload.currentPassword = currentPassword;
        payload.newPassword = newPassword;
      }

      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving...';

      try {
        const res = await api.updateProfile(payload);
        renderProfileDetails(res.data.user);
        ui.renderHeader(res.data.user, '/account');
        form.currentPassword.value = '';
        form.newPassword.value = '';
        ui.showAlert(alertBox, 'Account updated successfully.', 'success');
      } catch (err) {
        ui.showAlert(alertBox, err.message, 'error', err.details);
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save Account Changes';
      }
    });
  });
})();
