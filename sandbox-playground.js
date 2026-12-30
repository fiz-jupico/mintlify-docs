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
      return { username, password, row, endpoint: url.parentElement.textContent };
    }
  }

  const testMerchant = 'jpt-sim-md-1';
  const sale = server + '/v1/transactions/creditcard/sale';
  const conversion = server + '/v1/tokenization/converttopermanent';
  const exampleCard = '5dd19881-b437-42b0-9c9b-7773ebb598eb';
  const placeholder = '<one-time token>';

  async function testVisa(signal) {
    const response = await fetch('/api-reference/environments-testing-data.md', {
      credentials: 'omit', redirect: 'error', signal
    });
    if (!response.ok) throw new Error();
    const rows = (await response.text()).split(/^## Raw card test data\s*$/m)[1]?.split(/^## /m)[0];
    const read = label => rows?.split('\n').find(line => line.startsWith('| ' + label + ' |'))?.split('`')[1];
    const cardNumber = read('Visa');
    const expirationDate = read('Expiration date');
    const cvv = read('CVV');
    if (!/^4\d{15}$/.test(cardNumber) || !/^\d{2}\/\d{2}$/.test(expirationDate) || !/^\d{3}$/.test(cvv)) {
      throw new Error();
    }
    return { cardHolderName: 'Sandbox Test', cardNumber, expirationDate, cvv };
  }

  // Use the playground's request proxy for a fixed, card-only browser session.
  // Only the public test pair from the guide goes here, never the user's inputs.
  async function browserSession(pair, signal) {
    const result = await fetch('/_mintlify/api/request', {
      method: 'POST', credentials: 'omit', redirect: 'error', signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        method: 'post', url: server + '/v1/sessions/browser/authorize',
        header: {
          Authorization: 'Basic ' + btoa(pair.username + ':' + pair.password),
          'content-type': 'application/json'
        },
        query: {}, cookie: {},
        body: {
          subMerchantId: testMerchant, cardTokenization: { enabled: true },
          bankAccountTokenization: { enabled: false }, applePay: { enabled: false },
          googlePay: { enabled: false }
        }
      })
    });
    if (!result.ok) throw new Error();
    const { response } = await result.json();
    if (response?.status !== 200) throw new Error();
    const body = JSON.parse(atob(response.data));
    if (!body.success || !body.data?.sessions) throw new Error();
    return body.data.sessions;
  }

  let component;
  function loadCardForm() {
    if (!component) {
      component = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://sandbox-payments-hosted-pages.jupico.com/wc/tokenization-form.umd.js';
        const timer = setTimeout(() => script.onerror(), 10000);
        script.onload = () => {
          clearTimeout(timer);
          if (customElements.get('tokenization-form')) resolve();
          else reject();
        };
        script.onerror = () => {
          clearTimeout(timer);
          script.remove();
          reject();
        };
        document.head.append(script);
      }).catch(error => {
        component = undefined;
        throw error;
      });
    }
    return component;
  }

  // Fill only the published synthetic Visa in Jupico's component. No card
  // fields are collected from the developer or included in the sale request.
  async function tokenize(sessions, visa, signal) {
    signal.throwIfAborted();
    const form = document.createElement('tokenization-form');
    form.hidden = true;
    form.sessions = sessions;
    document.body.append(form);
    try {
      while (!form.shadowRoot?.getElementById('cvv')) {
        signal.throwIfAborted();
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      for (const [id, value] of Object.entries(visa)) {
        fill(form.shadowRoot.getElementById(id), value);
      }
      // Let the component update its field models before validation.
      await new Promise(resolve => setTimeout(resolve, 0));
      signal.throwIfAborted();
      return await new Promise((resolve, reject) => {
        form.submitSuccess = event => {
          const data = event?.oneTimeToken?.paymentToken?.data;
          if (typeof data === 'string' && data.trim()) resolve(data);
          else reject();
        };
        form.validationError = () => reject();
        signal.addEventListener('abort', () => reject(), { once: true });
        form._instance.exposed.validateForm();
      });
    } finally {
      form.remove();
    }
  }

  // Read the current request, not the selected example name. Developers can
  // switch token types or edit either view without selecting another example.
  function cardRequest(modal, endpoint) {
    const prefix = server + '/v1/transactions/creditcard/';
    if (endpoint !== conversion && !endpoint.startsWith(prefix)) return {};
    const json = modal.querySelector('textarea[aria-label="Request body JSON"]');
    let merchant, stored, oneTime, input;
    if (json) {
      let body;
      try { body = JSON.parse(json.value); } catch { return {}; }
      input = json;
      merchant = body?.subMerchantId;
      stored = body?.paymentToken?.token?.token;
      oneTime = body?.paymentToken?.data;
    } else {
      merchant = modal.querySelector('input[aria-label="Enter subMerchantId"]')?.value;
      if (modal.querySelector('[title="paymentToken.data"]')) {
        input = modal.querySelector('input[aria-label="Enter data"]');
        oneTime = input?.value ?? '';
      } else if (modal.querySelector('[title="paymentToken.token.token"]')) {
        stored = modal.querySelector('input[aria-label="Enter token"]')?.value;
      }
    }

    // Conversion takes only paymentToken. The browser session supplies the merchant.
    const canGenerate = (endpoint === sale && merchant === testMerchant) ||
      (endpoint === conversion && merchant === undefined);
    const target = canGenerate && input && typeof oneTime === 'string' && stored === undefined
      ? { endpoint, input, value: oneTime } : undefined;
    return { target, merchant, stored, oneTime };
  }

  function cardGuidance(endpoint, { target, merchant, stored, oneTime }) {
    if (endpoint === conversion) {
      if (!target) return '';
      return oneTime.trim() && oneTime !== placeholder
        ? 'Select Send once to get a stored card token. Each conversion requires a fresh one-time token.'
        : 'Use the shared sandbox credentials to generate a test Visa token, or enter an unused one-time token in paymentToken.data.';
    }
    const tokenNote = 'The shared sandbox credentials work with a fresh one-time token.';
    if (target) {
      return oneTime.trim() && oneTime !== placeholder
        ? 'Select Send only once per token. Generate a fresh token for another sale.'
        : 'Use the shared sandbox credentials to generate a test Visa token, or enter your own token in paymentToken.data.';
    }
    if (oneTime !== undefined) {
      const value = typeof oneTime === 'string' ? oneTime.trim() : '';
      if (merchant !== testMerchant) return 'Enter a fresh one-time token from your sandbox checkout for this merchant.';
      if (value === placeholder) {
        return tokenNote + ' Replace the placeholder in paymentToken.data with the token generated by your sandbox checkout.';
      }
      if (!value) return tokenNote + ' Enter the token generated by your sandbox checkout in paymentToken.data.';
      return 'Use a fresh one-time token from the same sandbox checkout. Each token works for one payment.';
    }
    // Only claim a prefill while the published sandbox example values match.
    if (merchant !== testMerchant || stored !== exampleCard) return '';
    const operation = endpoint.split('/').pop();
    const action = operation === 'sale' || operation === 'authorization'
      ? ' Select Send to test this ' + operation + '.' : '';
    const hint = endpoint === sale
      ? 'To generate a one-time token, select “Basic call with a one-time token”.'
      : tokenNote;
    return 'The sandbox merchant and test Visa are prefilled.' + action + '\n' + hint;
  }

  async function sharedCredentials(signal = AbortSignal.timeout(8000)) {
    // Reuse the public test pair. Never copy a developer's keys into storage.
    const response = await fetch('/api-reference/authentication.md', {
      credentials: 'omit', redirect: 'error', signal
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
    const setter = input instanceof HTMLTextAreaElement
      ? Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set : setValue;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  const salePage = '/api-reference/card-transactions/process-a-card-sale';
  const handoff = 'jupico:converted-card';

  function convertedCard(panel) {
    if (!/^200\b/.test(panel.firstElementChild?.textContent)) return;
    const code = panel.querySelector('.shiki');
    if (!code) return;
    let result;
    try { result = JSON.parse(code.textContent); } catch { return; }
    const payment = result?.data?.paymentToken;
    const token = payment?.token?.token;
    if (result?.success === true && String(result.code) === '0' && payment?.type === 'creditcard' &&
        payment.token?.provider === 'jupico' && typeof token === 'string' && token.trim()) {
      return token;
    }
  }

  // Only the new same-origin sale tab can request this result. Keep the
  // stored token out of URLs, history, storage and global message events.
  function openCardSale(token, status) {
    const tab = window.open(salePage + '?playground=open#converted-card', '_blank');
    if (!tab) {
      status.textContent = 'Allow pop-ups for this site and try again.';
      return;
    }
    const stop = () => window.removeEventListener('message', receive);
    const timeout = setTimeout(stop, 30000);
    function receive(event) {
      if (event.origin !== location.origin || event.source !== tab ||
          event.data !== handoff || !event.ports[0]) return;
      clearTimeout(timeout);
      stop();
      event.ports[0].postMessage(token);
      event.ports[0].close();
    }
    window.addEventListener('message', receive);
    status.textContent = 'Opened the card sale in a new tab.';
  }

  function saleActions(modal, endpoint) {
    // Mintlify renders separate response panels for desktop and mobile.
    const panels = new Set();
    if (endpoint === conversion) {
      for (const section of modal.querySelectorAll('select[aria-label="Select response section"]')) {
        const panel = section.parentElement?.parentElement?.parentElement;
        if (panel && section.value === 'body' && convertedCard(panel)) panels.add(panel);
      }
    }
    for (const action of modal.querySelectorAll('.jupico-sale-action')) {
      if (!panels.has(action.parentElement)) action.remove();
    }
    for (const panel of panels) {
      if (panel.querySelector('.jupico-sale-action')) continue;
      const action = document.createElement('div');
      action.className = 'jupico-sale-action jupico-playground-tools';
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Use this token for a card sale';
      const status = document.createElement('span');
      status.setAttribute('role', 'status');
      status.textContent = 'Opens a sandbox sale in a new tab.';
      button.onclick = () => {
        const token = convertedCard(panel);
        if (token && sandboxFields(modal)?.endpoint === conversion) openCardSale(token, status);
      };
      action.append(button, status);
      panel.append(action);
    }
  }

  // Only replace the untouched example. A developer may edit the request
  // while the new tab loads, or Mintlify may restore a different example.
  let expectingCard = location.pathname === salePage && location.hash === '#converted-card';
  let transferredCard;
  function requestConvertedCard(bar, modal) {
    expectingCard = false;
    bar.transferNotice = 'Waiting for the stored card token…';
    const { port1, port2 } = new MessageChannel();
    const fail = () => {
      port1.close();
      bar.transferNotice = 'Couldn’t fill the stored token. Copy it from the conversion response before sending.';
      sync();
    };
    if (!window.opener) return fail();
    const timeout = setTimeout(fail, 10000);
    port1.onmessage = ({ data: token }) => {
      clearTimeout(timeout);
      port1.close();
      if (!bar.isConnected || sandboxFields(modal)?.endpoint !== sale) return;
      const request = cardRequest(modal, sale);
      const json = modal.querySelector('textarea[aria-label="Request body JSON"]');
      const input = json || modal.querySelector('input[aria-label="Enter token"]');
      if (!input || typeof token !== 'string' || !token.trim() ||
          request.merchant !== testMerchant || request.stored !== exampleCard) return fail();
      delete bar.transferNotice;
      transferredCard = token;
      if (json) {
        const body = JSON.parse(json.value);
        body.paymentToken.token.token = token;
        fill(json, JSON.stringify(body, null, 2));
      } else {
        fill(input, token);
      }
    };
    window.opener.postMessage(handoff, location.origin, [port2]);
    window.opener = null;
  }

  function tokenControl(modal, bar, username, password) {
    const generate = document.createElement('button');
    generate.type = 'button';
    generate.textContent = 'Generate one-time token';
    generate.setAttribute('aria-describedby', 'jupico-card-guidance');
    const notice = document.createElement('span');
    notice.setAttribute('role', 'status');
    bar.append(generate, notice);
    let request, pending;
    const reset = () => {
      pending?.abort();
      pending = undefined;
      generate.disabled = false;
      if (notice.textContent) notice.textContent = '';
    };
    username.addEventListener('input', reset);
    password.addEventListener('input', reset);

    generate.onclick = async () => {
      if (!request || pending) return;
      const { endpoint, input, value } = request;
      if (value.trim() && value !== placeholder &&
          !window.confirm('Replace the current paymentToken.data with a fresh sandbox token?')) return;

      const attempt = new AbortController();
      pending = attempt;
      const signal = AbortSignal.any([attempt.signal, AbortSignal.timeout(20000)]);
      generate.disabled = true;
      notice.textContent = 'Generating a test Visa token…';
      try {
        const pair = await sharedCredentials(signal);
        signal.throwIfAborted();
        if (username.value !== pair.username || password.value !== pair.password) {
          notice.textContent = 'Select Use sandbox credentials first, then try again.';
          return;
        }
        const [visa, sessions] = await Promise.all([
          testVisa(signal), browserSession(pair, signal), loadCardForm()
        ]);
        const token = await tokenize(sessions, visa, signal);
        signal.throwIfAborted();
        const current = cardRequest(modal, sandboxFields(modal)?.endpoint ?? '').target;
        if (!bar.isConnected || current?.endpoint !== endpoint || current.input !== input || current.value !== value ||
            username.value !== pair.username || password.value !== pair.password) return;
        if (input instanceof HTMLTextAreaElement) {
          const body = JSON.parse(input.value);
          body.paymentToken.data = token;
          fill(input, JSON.stringify(body, null, 2));
        } else {
          fill(input, token);
        }
        notice.textContent = 'Filled paymentToken.data with a test Visa token.';
      } catch {
        if (!attempt.signal.aborted) {
          notice.textContent = 'Couldn’t generate a token. Try again or enter a fresh token from your sandbox checkout.';
        }
      } finally {
        if (pending === attempt) {
          pending = undefined;
          generate.disabled = false;
        }
      }
    };

    return next => {
      if (request?.endpoint !== next?.endpoint || request?.input !== next?.input || request?.value !== next?.value) reset();
      request = next;
      generate.hidden = !next;
    };
  }

  function mount(modal, { username, password, row }) {
    const bar = document.createElement('div');
    bar.className = control + ' jupico-playground-tools';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Use sandbox credentials';
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    const guidance = document.createElement('div');
    guidance.className = 'jupico-card-guidance';
    guidance.id = 'jupico-card-guidance';
    guidance.setAttribute('aria-live', 'polite');
    button.setAttribute('aria-describedby', guidance.id);
    bar.append(button, status, guidance);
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
    bar.updateToken = tokenControl(modal, bar, username, password);
    return bar;
  }

  let activeBar;
  function sync() {
    if (activeBar && !activeBar.isConnected) {
      activeBar.updateToken();
      activeBar = undefined;
    }
    const modal = document.querySelector(dialog);
    if (!modal) {
      transferredCard = undefined;
      return;
    }
    const fields = sandboxFields(modal);
    saleActions(modal, fields?.endpoint);
    let bar = modal.querySelector('.' + control);
    if (bar && (!fields || bar.nextElementSibling !== fields.row)) {
      bar.updateToken();
      bar.remove();
    }
    if (!fields) {
      transferredCard = undefined;
      return;
    }
    if (!bar?.isConnected) bar = mount(modal, fields);
    const guidance = bar.querySelector('.jupico-card-guidance');
    activeBar = bar;
    const request = cardRequest(modal, fields.endpoint);
    bar.updateToken(request.target);
    if (fields.endpoint === sale && expectingCard && request.stored !== undefined) {
      requestConvertedCard(bar, modal);
    }
    if (fields.endpoint !== sale || request.stored !== exampleCard) delete bar.transferNotice;
    if (fields.endpoint !== sale || request.stored !== transferredCard) transferredCard = undefined;
    const message = transferredCard
      ? 'Your stored card token is filled. Review the sandbox sale before selecting Send.'
      : bar.transferNotice || cardGuidance(fields.endpoint, request);
    if (guidance.textContent !== message) guidance.textContent = message;
  }

  document.addEventListener('input', event => {
    if (event.target.closest(dialog)) sync();
  });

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
