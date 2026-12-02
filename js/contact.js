// One copy button per email address; each reports in its own status line.
if (navigator.clipboard?.writeText) {
  for (const button of document.querySelectorAll('[data-copy-email]')) {
    const status = button.parentElement.querySelector('[data-copy-status]');
    if (!status) continue;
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
}
