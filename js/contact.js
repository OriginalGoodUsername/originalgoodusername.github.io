const button = document.querySelector('[data-copy-email]');
const status = document.querySelector('[data-copy-status]');

if (button && status && navigator.clipboard?.writeText) {
  button.hidden = false;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copyEmail);
      status.textContent = 'Copied';
    } catch {
      status.textContent = 'Select the email to copy it.';
    }
  });
}
