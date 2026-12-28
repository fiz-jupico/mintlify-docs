// Mintlify's Basic Auth inputs have no x-default support. Enhance only the
// standard sandbox dialog and leave manual entry intact if its markup changes.
(() => {
  const dialog = '[role="dialog"][aria-label="API playground"]';
  const server = 'https://sandbox-platform.jupico.com';
  const control = 'jupico-sandbox';
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;

  function sandboxFields(modal) {
    const url = [...modal.querySelectorAll('[data-component-part="scroll-area-content"] > :first-child')]
      .find(el => el.textContent.startsWith('https://'));
    if (url?.textContent !== server) return;

    const username = modal.querySelector('input[aria-label="Enter username"]');
    const password = modal.querySelector('input[aria-label="Enter password"]');
    if (!username || !password) return;

    // Find the common container of the two labeled authorization rows.
    let row = modal.querySelector('[title="Authorization.username"]');
    const other = modal.querySelector('[title="Authorization.password"]');
    if (!row || !other) return;
    while (row.parentElement !== modal && !row.parentElement.contains(other)) {
      row = row.parentElement;
    }
    if (row.parentElement !== modal && row.contains(username) && row.parentElement.contains(password)) {
      return { username, password, row };
    }
  }

  async function sharedCredentials() {
    // Reuse the public test pair. Never copy a developer's keys into storage.
    const response = await fetch('/api-reference/authentication.md', {
      credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error();
    const guide = await response.text();
    const section = guide.split(/^## Shared sandbox credentials\s*$/m)[1]?.split(/^## /m)[0];
    const username = section?.match(/^\|\s*Username\s*\|\s*`([^`\r\n]+)`\s*\|/m)?.[1];
    const password = section?.match(/^\|\s*Password\s*\|\s*`([^`\r\n]+)`\s*\|/m)?.[1];
    if (!username || !password) throw new Error();
    return { username, password };
  }

  function fill(input, value) {
    // Use the native setter so Mintlify's React state and code samples update.
    setValue.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function mount(modal, { username, password, row }) {
    const bar = document.createElement('div');
    bar.className = control;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Use sandbox credentials';
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    bar.append(button, status);
    row.before(bar);

    const reset = () => { status.textContent = ''; };
    username.addEventListener('input', reset);
    password.addEventListener('input', reset);
    button.onclick = async () => {
      const endpoint = location.pathname;
      button.disabled = true;
      status.textContent = 'Loading…';
      try {
        const pair = await sharedCredentials();
        const current = sandboxFields(modal);
        if (!bar.isConnected || location.pathname !== endpoint ||
            current?.username !== username || current.password !== password) {
          reset();
          return;
        }
        if ((username.value || password.value) &&
            (username.value !== pair.username || password.value !== pair.password) &&
            !window.confirm('Replace the current credentials with the shared sandbox credentials?')) {
          reset();
          return;
        }
        fill(username, pair.username);
        fill(password, pair.password);
        status.textContent = 'Shared sandbox credentials filled.';
      } catch {
        status.textContent = 'Couldn’t load credentials. Try again or enter them manually.';
      } finally {
        button.disabled = false;
      }
    };
  }

  function sync() {
    const modal = document.querySelector(dialog);
    if (!modal) return;
    const fields = sandboxFields(modal);
    const bar = modal.querySelector('.' + control);
    if (bar && bar.nextElementSibling !== fields?.row) bar.remove();
    if (fields && !bar?.isConnected) mount(modal, fields);
  }

  // Try it opens a portal without firing mintlify:navigate. Watch the portal
  // for endpoint switches and authorization section expansion, not the whole site.
  const observer = new MutationObserver(sync);
  function watchPortals() {
    observer.disconnect();
    for (const portal of document.querySelectorAll('body > [data-base-ui-portal]')) {
      observer.observe(portal, { childList: true, subtree: true, characterData: true });
    }
    sync();
  }
  new MutationObserver(watchPortals).observe(document.body, { childList: true });
  watchPortals();
})();
