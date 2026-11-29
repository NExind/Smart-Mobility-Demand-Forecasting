(function initLoginPage() {
  const { api, ui } = window.SM;

  document.addEventListener('DOMContentLoaded', async () => {
    ui.renderHeader(null, '/login');
    const redirected = await ui.redirectIfAuthenticated();
    if (redirected) return;

    const form = document.getElementById('login-form');
    const alertBox = document.getElementById('login-alert');
    const submitBtn = document.getElementById('login-submit');

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      ui.hideAlert(alertBox);

      const email = form.email.value.trim();
      const password = form.password.value;

      if (!email || !password) {
        ui.showAlert(alertBox, 'Please enter both your email address and password.', 'error');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Signing in...';

      try {
        const res = await api.login({ email, password });
        const role = res.data.user.role;
        window.location.href = role === 'Rider' ? '/rider' : '/dashboard';
      } catch (err) {
        ui.showAlert(alertBox, err.message, 'error', err.details);
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Sign In';
      }
    });
  });
})();
