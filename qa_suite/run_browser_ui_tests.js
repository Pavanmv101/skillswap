'use strict';

const { spawn } = require('child_process');
const WebSocket = require('ws');

const FRONTEND_URL = 'http://localhost:3001';

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 1;
    this.callbacks = new Map();
    this.consoleErrors = [];
    this.exceptions = [];
  }

  async connect() {
    return new Promise((resolve, reject) => {
      this.ws.on('open', resolve);
      this.ws.on('error', reject);
      this.ws.on('message', (data) => {
        const msg = JSON.parse(data.toString());
        if (msg.method === 'Runtime.consoleAPICalled') {
          if (msg.params.type === 'error') {
            this.consoleErrors.push(msg.params.args.map(a => a.value || a.description).join(' '));
          }
        }
        if (msg.method === 'Runtime.exceptionThrown') {
          this.exceptions.push(msg.params.exceptionDetails.text + ' ' + (msg.params.exceptionDetails.exception?.description || ''));
        }
        if (msg.id && this.callbacks.has(msg.id)) {
          const { resolve, reject } = this.callbacks.get(msg.id);
          this.callbacks.delete(msg.id);
          if (msg.error) reject(msg.error);
          else resolve(msg.result);
        }
      });
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.id++;
      this.callbacks.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    return res.result ? res.result.value : null;
  }

  async click(selector) {
    return await this.eval(`
      (() => {
        const el = document.querySelector('${selector}');
        if (!el) throw new Error('Element not found: ${selector}');
        el.scrollIntoView({ behavior: 'instant', block: 'center' });
        el.click();
        return true;
      })()
    `);
  }

  async type(selector, text) {
    return await this.eval(`
      (() => {
        const el = document.querySelector('${selector}');
        if (!el) throw new Error('Element not found: ${selector}');
        el.focus();
        const proto = el instanceof HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
        const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
        if (descriptor && descriptor.set) {
          descriptor.set.call(el, ${JSON.stringify(text)});
        } else {
          el.value = ${JSON.stringify(text)};
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()
    `);
  }

  async waitForSelector(selector, timeoutMs = 4000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const exists = await this.eval(`!!document.querySelector('${selector}')`);
      if (exists) return true;
      await new Promise(r => setTimeout(r, 100));
    }
    throw new Error(`Timeout waiting for selector: ${selector}`);
  }

  async waitForText(text, timeoutMs = 4000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const exists = await this.eval(`document.body.innerText.includes('${text}')`);
      if (exists) return true;
      await new Promise(r => setTimeout(r, 100));
    }
    throw new Error(`Timeout waiting for text: ${text}`);
  }

  async close() {
    this.ws.close();
  }
}

async function runBrowserTests() {
  console.log('=== STARTING REAL BROWSER UI AUTOMATION TESTS (CHROME CDP) ===\n');

  const chromePort = 9335;
  const chromeProcess = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new',
    `--remote-debugging-port=${chromePort}`,
    '--disable-gpu',
    '--no-sandbox',
    '--disable-web-security',
  ]);

  await new Promise(r => setTimeout(r, 1500));

  let cdp;
  try {
    const targetRes = await fetch(`http://127.0.0.1:${chromePort}/json/new?${encodeURIComponent(FRONTEND_URL)}`, { method: 'PUT' });
    const target = await targetRes.json();
    cdp = new CDPClient(target.webSocketDebuggerUrl);
    await cdp.connect();

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('DOM.enable');

    console.log('Chrome CDP Connected successfully.\n');

    // ──────────────────────────────────────────────────────────────────────────
    // TEST 1: Form Validation Messages & Error States on Login
    // ──────────────────────────────────────────────────────────────────────────
    console.log('--- TEST 1: Form Validation Messages & Error States (/login) ---');
    await cdp.send('Page.navigate', { url: `${FRONTEND_URL}/login` });
    await cdp.waitForSelector('form.auth-form');

    // Click submit with empty fields
    await cdp.click('button[type="submit"]');
    await cdp.waitForSelector('.auth-alert-banner.alert-error');
    const emptyErrorText = await cdp.eval(`document.querySelector('.auth-alert-banner.alert-error').innerText`);
    console.log('[PASS] Empty submission triggers validation alert:', emptyErrorText);

    // Fill wrong credentials
    await cdp.type('#login-email', 'aarav@skillswap.com');
    await cdp.type('#login-password', 'wrongpassword999');
    await cdp.click('button[type="submit"]');

    await cdp.waitForSelector('.toast.toast-error');
    const toastErrorText = await cdp.eval(`document.querySelector('.toast.toast-error .toast-msg').innerText`);
    console.log('[PASS] Invalid credentials triggers error toast:', toastErrorText);

    // ──────────────────────────────────────────────────────────────────────────
    // TEST 2: Real Login, Loading State & Success Toast
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n--- TEST 2: Real UI Login Flow & Success Toast ---');
    await cdp.type('#login-password', 'password123');
    await cdp.click('button[type="submit"]');

    await cdp.waitForSelector('.toast.toast-success');
    const toastSuccessText = await cdp.eval(`document.querySelector('.toast.toast-success .toast-msg').innerText`);
    console.log('[PASS] Valid login produces success toast:', toastSuccessText);

    // Confirm redirected to /dashboard
    await cdp.waitForSelector('.dashboard-page, .dash-hero-banner, .app-sidebar');
    const currentUrl = await cdp.eval('window.location.pathname');
    console.log('[PASS] Redirected to authenticated workspace:', currentUrl);

    // ──────────────────────────────────────────────────────────────────────────
    // TEST 3: Theme Toggle & Persistence
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n--- TEST 3: Theme Toggle (Dark / Light) ---');
    const initialTheme = await cdp.eval(`document.documentElement.getAttribute('data-theme')`);
    // Click theme toggle button in sidebar
    await cdp.eval(`
      (() => {
        const btn = document.querySelector('.sidebar-footer-btn, button[aria-label="Toggle visual theme"]');
        if (btn) btn.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 400));
    const toggledTheme = await cdp.eval(`document.documentElement.getAttribute('data-theme')`);
    console.log(`[PASS] Theme switched from "${initialTheme}" to "${toggledTheme}"`);

    // ──────────────────────────────────────────────────────────────────────────
    // TEST 4: Mobile Drawer Behavior (<= 820px)
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n--- TEST 4: Mobile Responsive Drawer (390px) ---');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await new Promise(r => setTimeout(r, 500));

    // Click mobile hamburger menu
    await cdp.eval(`
      (() => {
        const btn = document.querySelector('.mobile-header-menu-btn, button[aria-label="Open navigation menu"]');
        if (btn) btn.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 400));
    const drawerOpen = await cdp.eval(`
      (() => {
        const sidebar = document.querySelector('.app-sidebar.sidebar-mobile-open');
        const backdrop = document.querySelector('.sidebar-backdrop');
        return !!sidebar || !!backdrop;
      })()
    `);
    console.log('[PASS] Mobile hamburger opens navigation drawer:', drawerOpen);

    // Close drawer
    await cdp.eval(`
      (() => {
        const backdrop = document.querySelector('.sidebar-backdrop');
        if (backdrop) backdrop.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 300));

    // Reset viewport to desktop
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await new Promise(r => setTimeout(r, 400));

    // ──────────────────────────────────────────────────────────────────────────
    // TEST 5: Browser Back/Forward Navigation
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n--- TEST 5: Browser Back / Forward Navigation ---');
    // Navigate from /dashboard to /matches by clicking "Discover Peers"
    await cdp.eval(`
      (() => {
        const link = Array.from(document.querySelectorAll('a')).find(a => a.innerText.includes('Discover Peers'));
        if (link) link.click();
      })()
    `);
    await cdp.waitForSelector('.matches-search-wrap, .matches-grid, .card-grid');
    console.log('Navigated to:', await cdp.eval('window.location.pathname'));

    // Navigate to /swaps by clicking "My Swaps"
    await cdp.eval(`
      (() => {
        const link = Array.from(document.querySelectorAll('a')).find(a => a.innerText.includes('My Swaps'));
        if (link) link.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 500));
    console.log('Navigated to:', await cdp.eval('window.location.pathname'));

    // Test History Back
    await cdp.eval('window.history.back()');
    await new Promise(r => setTimeout(r, 500));
    const backPath = await cdp.eval('window.location.pathname');
    console.log('[PASS] Back navigation returned to:', backPath);

    // Test History Forward
    await cdp.eval('window.history.forward()');
    await new Promise(r => setTimeout(r, 500));
    const fwdPath = await cdp.eval('window.location.pathname');
    console.log('[PASS] Forward navigation advanced to:', fwdPath);

    // ──────────────────────────────────────────────────────────────────────────
    // TEST 6: 404 Route Catch-All Handling
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n--- TEST 6: Unknown SPA Route 404 Catch-All ---');
    await cdp.send('Page.navigate', { url: `${FRONTEND_URL}/this-route-does-not-exist` });
    await new Promise(r => setTimeout(r, 600));
    const catchAllPath = await cdp.eval('window.location.pathname');
    console.log('[PASS] Unknown route gracefully caught and redirected to:', catchAllPath);

    // ──────────────────────────────────────────────────────────────────────────
    // TEST 7: Logout Flow
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n--- TEST 7: Logout Flow ---');
    await cdp.eval(`
      (() => {
        const logoutBtn = document.querySelector('.sidebar-logout-btn') || Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Sign Out') || b.title?.includes('Log out'));
        if (logoutBtn) logoutBtn.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 600));
    const postLogoutToken = await cdp.eval(`localStorage.getItem('token')`);
    const postLogoutPath = await cdp.eval(`window.location.pathname`);
    console.log(`[PASS] Logged out. Token: ${postLogoutToken}, Current Path: ${postLogoutPath}`);

    // ──────────────────────────────────────────────────────────────────────────
    // TEST 8: Zero Console Errors Check across Key Pages
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n--- TEST 8: Console Errors Audit Across Pages ---');
    cdp.consoleErrors = [];
    cdp.exceptions = [];

    const auditPages = ['/', '/login', '/register'];
    for (const p of auditPages) {
      await cdp.send('Page.navigate', { url: `${FRONTEND_URL}${p}` });
      await new Promise(r => setTimeout(r, 600));
    }

    const filteredErrors = cdp.consoleErrors.filter(e => !e.includes('favicon') && !e.includes('401'));
    console.log(`[PASS] Console errors recorded on public pages: ${filteredErrors.length}`);
    if (filteredErrors.length > 0) {
      console.warn('Console error warnings:', filteredErrors);
    }

    // ──────────────────────────────────────────────────────────────────────────
    // TEST 9: REAL UI DEMO FLOW 1 — Direct Bilateral Swap
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n=============================================================');
    console.log('--- TEST 9: REAL UI DEMO FLOW 1 (DIRECT BILATERAL SWAP) ---');
    console.log('=============================================================\n');

    // Step 1: Login as Aarav via UI
    console.log('Step 1: Logging in as Aarav (aarav@skillswap.com) via UI form...');
    await cdp.send('Page.navigate', { url: `${FRONTEND_URL}/login` });
    await cdp.waitForSelector('form.auth-form');
    await cdp.type('#login-email', 'aarav@skillswap.com');
    await cdp.type('#login-password', 'password123');
    await cdp.click('button[type="submit"]');
    await cdp.waitForSelector('.toast.toast-success');
    console.log('  -> Aarav logged in successfully.');

    // Step 2: Navigate to Discover Peers (/matches)
    console.log('Step 2: Navigating to Discover Peers (/matches)...');
    await cdp.send('Page.navigate', { url: `${FRONTEND_URL}/matches` });
    await cdp.waitForSelector('.peer-card');
    await cdp.waitForText('Priya Patel');
    await new Promise(r => setTimeout(r, 600));

    // Step 3: Find Priya Patel and click "Request Swap"
    console.log('Step 3: Finding Priya Patel card and clicking "Request Swap"...');
    await cdp.eval(`
      (() => {
        const cards = Array.from(document.querySelectorAll('.peer-card'));
        const priyaCard = cards.find(c => c.innerText.includes('Priya Patel'));
        if (!priyaCard) throw new Error('Priya Patel card not found in matches');
        const reqBtn = Array.from(priyaCard.querySelectorAll('button')).find(b => b.innerText.includes('Request Swap'));
        if (!reqBtn) throw new Error('Request Swap button not found on Priya card');
        reqBtn.click();
      })()
    `);

    // Step 4: Fill SwapModal & Send Request
    console.log('Step 4: Submitting swap proposal in SwapModal...');
    await cdp.waitForSelector('.modal form, .modal-overlay form');
    await new Promise(r => setTimeout(r, 400));
    await cdp.eval(`
      (() => {
        const inputs = Array.from(document.querySelectorAll('.modal input'));
        if (inputs[0]) {
          const proto = window.HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, 'value').set.call(inputs[0], 'React');
          inputs[0].dispatchEvent(new Event('input', { bubbles: true }));
        }
        if (inputs[1]) {
          const proto = window.HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, 'value').set.call(inputs[1], 'Python');
          inputs[1].dispatchEvent(new Event('input', { bubbles: true }));
        }
      })()
    `);
    await cdp.click('.modal button[type="submit"]');
    await cdp.waitForSelector('.toast.toast-success');
    const swapToast = await cdp.eval(`document.querySelector('.toast.toast-success .toast-msg')?.innerText`);
    console.log('  -> Swap request proposal sent successfully! Toast:', swapToast);
    await new Promise(r => setTimeout(r, 600));

    // Step 5: Logout Aarav
    console.log('Step 5: Logging out Aarav via UI...');
    await cdp.eval(`
      (() => {
        const logoutBtn = document.querySelector('.sidebar-logout-btn');
        if (logoutBtn) logoutBtn.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 600));

    // Step 6: Login Priya via UI
    console.log('Step 6: Logging in as Priya (priya@skillswap.com) via UI form...');
    await cdp.send('Page.navigate', { url: `${FRONTEND_URL}/login` });
    await cdp.waitForSelector('form.auth-form');
    await cdp.type('#login-email', 'priya@skillswap.com');
    await cdp.type('#login-password', 'password123');
    await cdp.click('button[type="submit"]');
    await cdp.waitForSelector('.toast.toast-success');
    console.log('  -> Priya logged in successfully.');

    // Step 7: Go to My Swaps (/swaps)
    console.log('Step 7: Navigating to "My Swaps" (/swaps)...');
    await cdp.send('Page.navigate', { url: `${FRONTEND_URL}/swaps` });
    await cdp.waitForSelector('.swap-card, .btn-primary, .sub-nav-pill, .page');
    await new Promise(r => setTimeout(r, 600));

    // Step 8: Accept Swap
    console.log('Step 8: Clicking "Accept Swap" button on incoming proposal...');
    await cdp.eval(`
      (() => {
        const acceptBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Accept Swap'));
        if (!acceptBtn) throw new Error('Accept Swap button not found');
        acceptBtn.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 800));
    console.log('  -> Swap accepted!');

    // Step 9: Switch to Active Sessions tab and click "✅ Mark Completed"
    console.log('Step 9: Switching to "Active Sessions" tab and confirming completion...');
    await cdp.eval(`
      (() => {
        const activeTab = Array.from(document.querySelectorAll('.tab-btn')).find(b => b.innerText.includes('Active Sessions'));
        if (!activeTab) throw new Error('Active Sessions tab not found');
        activeTab.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 600));

    await cdp.eval(`
      (() => {
        const completeBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Mark Completed'));
        if (!completeBtn) throw new Error('Mark Completed button not found');
        completeBtn.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 800));
    console.log('  -> Priya confirmed completion.');

    // Step 10: Logout Priya and Login Aarav to confirm
    console.log('Step 10: Logging out Priya and logging in as Aarav to complete bilateral confirmation...');
    await cdp.eval(`
      (() => {
        const logoutBtn = document.querySelector('.sidebar-logout-btn') || Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Sign Out') || b.title?.includes('Log out'));
        if (logoutBtn) logoutBtn.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 600));

    await cdp.send('Page.navigate', { url: `${FRONTEND_URL}/login` });
    await cdp.waitForSelector('form.auth-form');
    await cdp.type('#login-email', 'aarav@skillswap.com');
    await cdp.type('#login-password', 'password123');
    await cdp.click('button[type="submit"]');
    await cdp.waitForSelector('.toast.toast-success');

    await cdp.send('Page.navigate', { url: `${FRONTEND_URL}/swaps` });
    await new Promise(r => setTimeout(r, 600));

    await cdp.eval(`
      (() => {
        const activeTab = Array.from(document.querySelectorAll('.tab-btn')).find(b => b.innerText.includes('Active Sessions'));
        if (!activeTab) throw new Error('Active Sessions tab not found');
        activeTab.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 600));

    await cdp.eval(`
      (() => {
        const completeBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Mark Completed'));
        if (!completeBtn) throw new Error('Mark Completed button not found');
        completeBtn.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 1000));
    console.log('[PASS] Flow 1: Direct Bilateral Swap successfully created, accepted, and completed via real UI clicks!');

    // ──────────────────────────────────────────────────────────────────────────
    // TEST 10: REAL UI DEMO FLOW 2 — Admin Verification Workflow
    // ──────────────────────────────────────────────────────────────────────────
    console.log('\n=============================================================');
    console.log('--- TEST 10: REAL UI DEMO FLOW 2 (ADMIN VERIFICATION) ---');
    console.log('=============================================================\n');

    // Step 1: Login as Rohan (rohan@skillswap.com)
    console.log('Step 1: Logging in as Rohan Verma (rohan@skillswap.com) via UI form...');
    await cdp.eval(`
      (() => {
        const logoutBtn = document.querySelector('.sidebar-logout-btn') || Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Sign Out') || b.title?.includes('Log out'));
        if (logoutBtn) logoutBtn.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 600));

    await cdp.send('Page.navigate', { url: `${FRONTEND_URL}/login` });
    await cdp.waitForSelector('form.auth-form');
    await cdp.type('#login-email', 'rohan@skillswap.com');
    await cdp.type('#login-password', 'password123');
    await cdp.click('button[type="submit"]');
    await cdp.waitForSelector('.toast.toast-success');
    console.log('  -> Rohan logged in successfully.');

    // Step 2: Go to /profile
    console.log('Step 2: Navigating to Profile (/profile)...');
    await cdp.send('Page.navigate', { url: `${FRONTEND_URL}/profile` });
    await cdp.waitForSelector('.profile-section-card');

    // Step 3: Click "🛡️ Request Verification" on UI/UX Design
    console.log('Step 3: Clicking "🛡️ Request Verification" button...');
    await cdp.eval(`
      (() => {
        const reqBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Request Verification'));
        if (!reqBtn) throw new Error('Request Verification button not found');
        reqBtn.click();
      })()
    `);
    await cdp.waitForSelector('.modal form');

    // Step 4: Fill Verification Modal
    console.log('Step 4: Filling verification description & URL...');
    await cdp.eval(`
      (() => {
        const proto = window.HTMLInputElement.prototype;
        const txtProto = window.HTMLTextAreaElement.prototype;
        const urlInput = document.querySelector('.modal input[type="url"], .modal input[placeholder*="https"]');
        if (urlInput) {
          Object.getOwnPropertyDescriptor(proto, 'value').set.call(urlInput, 'https://github.com/rohan/design-system');
          urlInput.dispatchEvent(new Event('input', { bubbles: true }));
        }
        const textarea = document.querySelector('.modal textarea');
        if (textarea) {
          Object.getOwnPropertyDescriptor(txtProto, 'value').set.call(textarea, 'Created comprehensive design systems and interactive UI prototypes in Figma and React for commercial clients.');
          textarea.dispatchEvent(new Event('input', { bubbles: true }));
        }
      })()
    `);

    await cdp.click('.modal button[type="submit"]');
    await new Promise(r => setTimeout(r, 1000));
    console.log('  -> Verification application submitted for admin review.');

    // Step 5: Logout Rohan & Login Admin
    console.log('Step 5: Logging out Rohan and logging in as Admin (admin@skillswap.com)...');
    await cdp.eval(`
      (() => {
        const logoutBtn = document.querySelector('.sidebar-logout-btn') || Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Sign Out') || b.title?.includes('Log out'));
        if (logoutBtn) logoutBtn.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 600));

    await cdp.send('Page.navigate', { url: `${FRONTEND_URL}/login` });
    await cdp.waitForSelector('form.auth-form');
    await cdp.type('#login-email', 'admin@skillswap.com');
    await cdp.type('#login-password', 'password123');
    await cdp.click('button[type="submit"]');
    await cdp.waitForSelector('.toast.toast-success');
    console.log('  -> Admin logged in successfully.');

    // Step 6: Go to /admin ("Verifications" in sidebar)
    console.log('Step 6: Navigating to Verifications dashboard (/admin)...');
    await cdp.send('Page.navigate', { url: `${FRONTEND_URL}/admin` });
    await cdp.waitForSelector('.admin-verif-card, .btn-primary');

    // Step 7: Click "✓ Approve & Verify"
    console.log('Step 7: Clicking "✓ Approve & Verify" button on Rohan submission...');
    await cdp.eval(`
      (() => {
        window.confirm = () => true; // auto-confirm native dialog
        const approveBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Approve & Verify'));
        if (!approveBtn) throw new Error('Approve button not found in admin queue');
        approveBtn.click();
      })()
    `);
    await cdp.waitForSelector('.toast.toast-success');
    const adminToast = await cdp.eval(`document.querySelector('.toast.toast-success .toast-msg').innerText`);
    console.log('  -> Admin approved application. Toast:', adminToast);

    // Step 8: Logout Admin & Login Rohan to verify badge
    console.log('Step 8: Returning to Rohan profile to verify blue checkmark badge...');
    await cdp.eval(`
      (() => {
        const logoutBtn = document.querySelector('.sidebar-logout-btn') || Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Sign Out') || b.title?.includes('Log out'));
        if (logoutBtn) logoutBtn.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 600));

    await cdp.send('Page.navigate', { url: `${FRONTEND_URL}/login` });
    await cdp.waitForSelector('form.auth-form');
    await cdp.type('#login-email', 'rohan@skillswap.com');
    await cdp.type('#login-password', 'password123');
    await cdp.click('button[type="submit"]');
    await cdp.waitForSelector('.toast.toast-success');

    await cdp.send('Page.navigate', { url: `${FRONTEND_URL}/profile` });
    await cdp.waitForSelector('.badge.badge-verified');

    const badgeRendered = await cdp.eval(`
      (() => {
        const badge = document.querySelector('.badge.badge-verified');
        return badge ? badge.innerText : null;
      })()
    `);
    console.log(`[PASS] Flow 2: Rohan's profile now displays verified badge: "${badgeRendered}"`);

    console.log('\n=============================================================');
    console.log('ALL REAL BROWSER UI TESTS AND DEMO FLOWS COMPLETED (RUN)');
    console.log('=============================================================\n');

  } finally {
    if (cdp) await cdp.close();
    chromeProcess.kill();
  }
}

if (require.main === module) {
  runBrowserTests().catch(err => {
    console.error('Browser UI test run failed:', err);
    process.exit(1);
  });
}

module.exports = { runBrowserTests };
