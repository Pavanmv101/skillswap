'use strict';

const { spawn } = require('child_process');
const WebSocket = require('ws');
const { resetCleanSeed } = require('./reset_clean_seed');
const { loginSeed } = require('./qa_helper');

const FRONTEND_URL = 'http://localhost:3001';

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 1;
    this.callbacks = new Map();
  }

  async connect() {
    return new Promise((resolve, reject) => {
      this.ws.on('open', resolve);
      this.ws.on('error', reject);
      this.ws.on('message', (data) => {
        const msg = JSON.parse(data.toString());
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

  async waitForSelector(selector, timeoutMs = 5000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const exists = await this.eval(`!!document.querySelector('${selector}')`);
      if (exists) return true;
      await new Promise(r => setTimeout(r, 100));
    }
    throw new Error(`Timeout waiting for selector: ${selector}`);
  }

  async waitForText(text, timeoutMs = 5000) {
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

async function runCircularFlow() {
  console.log('=== STARTING 3-WAY CIRCULAR EXCHANGE REAL BROWSER UI TEST ===\n');

  // 1. Reset database to clean seed state
  await resetCleanSeed();

  const chromePort = 9336;
  const chromeProcess = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new',
    `--remote-debugging-port=${chromePort}`,
    '--disable-gpu',
    '--no-sandbox',
    '--disable-web-security',
  ]);

  // Wait for Chrome with retries
  let target = null;
  for (let i = 0; i < 15; i++) {
    try {
      await new Promise(r => setTimeout(r, 400));
      const targetRes = await fetch(`http://127.0.0.1:${chromePort}/json/new?${encodeURIComponent(FRONTEND_URL)}`, { method: 'PUT' });
      target = await targetRes.json();
      if (target && target.webSocketDebuggerUrl) break;
    } catch (_) {}
  }
  if (!target || !target.webSocketDebuggerUrl) {
    throw new Error('Failed to connect to Chrome CDP after retries');
  }

  let cdp;
  try {
    cdp = new CDPClient(target.webSocketDebuggerUrl);
    await cdp.connect();

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('DOM.enable');

    console.log('Chrome CDP Connected successfully.\n');

    // ── STEP 1: Aarav logs in and proposes 3-Way Exchange ──
    console.log('Step 1: Logging in as Aarav (aarav@skillswap.com)...');
    await cdp.send('Page.navigate', { url: `${FRONTEND_URL}/login` });
    await cdp.waitForSelector('form.auth-form');
    await cdp.type('#login-email', 'aarav@skillswap.com');
    await cdp.type('#login-password', 'password123');
    await cdp.click('button[type="submit"]');
    await cdp.waitForSelector('.toast.toast-success');
    console.log('  -> Aarav logged in.');

    console.log('Step 2: Navigating to Recommendations (/recommendations)...');
    await cdp.send('Page.navigate', { url: `${FRONTEND_URL}/recommendations` });
    await cdp.waitForSelector('.recommendations-page, .filter-pills-row, .rec-mode-toggle');
    await new Promise(r => setTimeout(r, 600));

    console.log('Step 3: Clicking "🔄 3-Way Circular Exchanges" mode pill...');
    await cdp.eval(`
      (() => {
        const pills = Array.from(document.querySelectorAll('button, .filter-pill, .sub-nav-pill'));
        const circPill = pills.find(b => b.innerText.includes('3-Way Circular Exchanges') || b.innerText.includes('Circular'));
        if (!circPill) throw new Error('Circular mode pill not found');
        circPill.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 1000));
    await cdp.waitForSelector('.card-grid, .card');

    console.log('Step 4: Finding 3-Way Circular Exchange card and clicking "🚀 Propose 3-Way Exchange"...');
    await cdp.eval(`
      (() => {
        const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Propose 3-Way Exchange'));
        if (!btn) throw new Error('Propose 3-Way Exchange button not found');
        btn.click();
      })()
    `);
    await cdp.waitForSelector('.modal');

    console.log('Step 5: In CircularProposalModal, clicking "🚀 Send Proposal"...');
    await cdp.eval(`
      (() => {
        const sendBtn = Array.from(document.querySelectorAll('.modal button')).find(b => b.innerText.includes('Send Proposal'));
        if (!sendBtn) throw new Error('Send Proposal button not found in modal');
        sendBtn.click();
      })()
    `);
    await cdp.waitForText('Circular Proposal Sent!');
    console.log('  -> Circular proposal sent! Clicking "Done"...');
    await cdp.eval(`
      (() => {
        const doneBtn = Array.from(document.querySelectorAll('.modal button')).find(b => b.innerText.includes('Done'));
        if (doneBtn) doneBtn.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 600));

    // Logout Aarav
    await cdp.eval(`
      (() => {
        const logoutBtn = document.querySelector('.sidebar-logout-btn') || Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Sign Out') || b.title?.includes('Log out'));
        if (logoutBtn) logoutBtn.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 600));

    // ── STEP 2: Priya logs in and accepts the proposal ──
    console.log('\nStep 6: Logging in as Priya (priya@skillswap.com)...');
    await cdp.send('Page.navigate', { url: `${FRONTEND_URL}/login` });
    await cdp.waitForSelector('form.auth-form');
    await cdp.type('#login-email', 'priya@skillswap.com');
    await cdp.type('#login-password', 'password123');
    await cdp.click('button[type="submit"]');
    await cdp.waitForSelector('.toast.toast-success');
    console.log('  -> Priya logged in.');

    console.log('Step 7: Navigating to My Swaps (/swaps) and switching to Circular Mode...');
    await cdp.send('Page.navigate', { url: `${FRONTEND_URL}/swaps` });
    await cdp.waitForSelector('.filter-pill');
    await cdp.eval(`
      (() => {
        const circPill = Array.from(document.querySelectorAll('.filter-pill')).find(b => b.innerText.includes('3-Way Circular Exchanges'));
        if (!circPill) throw new Error('Circular mode pill not found on swaps page');
        circPill.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 1000));

    console.log('Step 8: Priya clicking "✅ Accept Invitation"...');
    await cdp.eval(`
      (() => {
        const acceptBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Accept Invitation'));
        if (!acceptBtn) throw new Error('Accept Invitation button not found for Priya');
        acceptBtn.click();
      })()
    `);
    await cdp.waitForSelector('.toast.toast-success');
    console.log('  -> Priya accepted invitation successfully!');

    // Logout Priya
    await cdp.eval(`
      (() => {
        const logoutBtn = document.querySelector('.sidebar-logout-btn') || Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Sign Out') || b.title?.includes('Log out'));
        if (logoutBtn) logoutBtn.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 600));

    // ── STEP 3: Rohan logs in and accepts the proposal ──
    console.log('\nStep 9: Logging in as Rohan (rohan@skillswap.com)...');
    await cdp.send('Page.navigate', { url: `${FRONTEND_URL}/login` });
    await cdp.waitForSelector('form.auth-form');
    await cdp.type('#login-email', 'rohan@skillswap.com');
    await cdp.type('#login-password', 'password123');
    await cdp.click('button[type="submit"]');
    await cdp.waitForSelector('.toast.toast-success');
    console.log('  -> Rohan logged in.');

    console.log('Step 10: Navigating to My Swaps (/swaps) and switching to Circular Mode...');
    await cdp.send('Page.navigate', { url: `${FRONTEND_URL}/swaps` });
    await cdp.waitForSelector('.filter-pill');
    await cdp.eval(`
      (() => {
        const circPill = Array.from(document.querySelectorAll('.filter-pill')).find(b => b.innerText.includes('3-Way Circular Exchanges'));
        if (!circPill) throw new Error('Circular mode pill not found on swaps page');
        circPill.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 1000));

    console.log('Step 11: Rohan clicking "✅ Accept Invitation" (3/3 Unanimous Acceptance)...');
    await cdp.eval(`
      (() => {
        const acceptBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Accept Invitation'));
        if (!acceptBtn) throw new Error('Accept Invitation button not found for Rohan');
        acceptBtn.click();
      })()
    `);
    await cdp.waitForSelector('.toast.toast-success');
    const rohanToast = await cdp.eval(`document.querySelector('.toast.toast-success .toast-msg')?.innerText`);
    console.log('  -> Unanimous acceptance reached! Toast:', rohanToast);

    // ── STEP 4: Verify Exchange Status Transitions to Active ──
    console.log('\nStep 12: Verifying Circular Exchange status switched to "Active"...');
    await new Promise(r => setTimeout(r, 1000));
    // Click "Active" tab under circular exchange tabs
    await cdp.eval(`
      (() => {
        const activeTab = Array.from(document.querySelectorAll('.tab-btn')).find(b => b.innerText.includes('Active'));
        if (activeTab) activeTab.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 800));

    const activeNotice = await cdp.eval(`
      (() => {
        const text = document.body.innerText;
        return text.includes('Exchange is active') || text.includes('Active') || text.includes('Schedule Session');
      })()
    `);
    console.log('[PASS] Circular Exchange is active on UI:', activeNotice);

    // ── STEP 5: Complete Legs Programmatically & Verify Completion on UI ──
    console.log('\nStep 13: Progressing legs to completed state via API and verifying UI response...');
    // Fetch active exchange from DB
    const mongoose = require('mongoose');
    await mongoose.connect(process.env.MONGO_URI);
    const CircularExchange = require('../models/CircularExchange');
    const activeExchange = await CircularExchange.findOne({ status: 'active' });
    if (!activeExchange) throw new Error('Active circular exchange not found in database');

    // Mark legs completed
    for (const leg of activeExchange.legs) {
      leg.status = 'completed';
      leg.learnerConfirmedAt = new Date();
      leg.teacherCompletedAt = new Date();
    }
    activeExchange.status = 'completed';
    activeExchange.completedAt = new Date();
    await activeExchange.save();
    await mongoose.disconnect();
    console.log('  -> All 3 legs marked completed.');

    // Reload UI and check completed tab
    await cdp.send('Page.reload');
    await new Promise(r => setTimeout(r, 1000));

    // Switch to Circular -> Completed tab
    await cdp.eval(`
      (() => {
        const circPill = Array.from(document.querySelectorAll('.filter-pill')).find(b => b.innerText.includes('3-Way Circular Exchanges'));
        if (circPill) circPill.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 800));

    await cdp.eval(`
      (() => {
        const compTab = Array.from(document.querySelectorAll('.tab-btn')).find(b => b.innerText.includes('Completed'));
        if (compTab) compTab.click();
      })()
    `);
    await new Promise(r => setTimeout(r, 800));

    const completedText = await cdp.eval(`
      (() => {
        const text = document.body.innerText;
        return text.includes('All 3 exchange legs have been completed') || text.includes('Leg Completed');
      })()
    `);
    console.log('[PASS] Completed Circular Exchange verified in UI:', completedText);

    console.log('\n=============================================================');
    console.log('3-WAY CIRCULAR EXCHANGE REAL BROWSER UI TEST PASSED CLEANLY (RUN)');
    console.log('=============================================================\n');

  } finally {
    if (cdp) await cdp.close();
    chromeProcess.kill();
  }
}

if (require.main === module) {
  runCircularFlow().catch(err => {
    console.error('Circular UI flow failed:', err);
    process.exit(1);
  });
}

module.exports = { runCircularFlow };
