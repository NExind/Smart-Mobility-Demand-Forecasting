(function initRegisterPage() {
  const { api, ui } = window.SM;

  document.addEventListener('DOMContentLoaded', async () => {
    ui.renderHeader(null, '/register');
    const redirected = await ui.redirectIfAuthenticated();
    if (redirected) return;

    const form = document.getElementById('register-form');
    const alertBox = document.getElementById('register-alert');
    const submitBtn = document.getElementById('register-submit');

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      ui.hideAlert(alertBox);

      const name = form.name.value.trim();
      const email = form.email.value.trim();
      const password = form.password.value;
      const confirmPassword = form.confirmPassword.value;

      if (name.length < 2) {
        ui.showAlert(alertBox, 'Full name must be at least 2 characters.', 'error');
        return;
      }
      if (!email) {
        ui.showAlert(alertBox, 'Please provide a valid email address.', 'error');
        return;
      }
      if (password.length < 8) {
        ui.showAlert(alertBox, 'Password must be at least 8 characters long.', 'error');
        return;
      }
      if (password !== confirmPassword) {
        ui.showAlert(alertBox, 'Passwords do not match.', 'error');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Creating account...';

      try {
        await api.register({ name, email, password });
        window.location.href = '/rider';
      } catch (err) {
        ui.showAlert(alertBox, err.message, 'error', err.details);
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Register';
      }
    });
  });
})();
