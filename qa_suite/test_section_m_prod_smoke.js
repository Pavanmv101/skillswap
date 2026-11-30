'use strict';

const { recordResult } = require('./qa_helper');

async function runSectionM() {
  console.log('\n==================================================');
  console.log('--- SECTION M: PRODUCTION SMOKE TEST ---');
  console.log('==================================================\n');

  // M1: Production Frontend loads (Vercel)
  try {
    const res = await fetch('https://skillswap-eight-pink.vercel.app');
    const is200 = res.status === 200;
    const html = await res.text();
    const hasSkillSwapTitle = /<title>SkillSwap<\/title>|<div id="root">/i.test(html);

    recordResult({
      id: 'M1',
      feature: 'Production Smoke',
      testCase: 'Production Frontend (Vercel) loads successfully',
      input: 'GET https://skillswap-eight-pink.vercel.app',
      expected: 'HTTP 200, HTML document containing root mount point',
      actual: `HTTP ${res.status}, rootMountPresent: ${hasSkillSwapTitle}`,
      status: (is200 && hasSkillSwapTitle) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'M1',
      feature: 'Production Smoke',
      testCase: 'Production Frontend loads',
      input: 'Vercel URL',
      expected: 'HTTP 200',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // M2: Production Backend Health (Render)
  try {
    const start = Date.now();
    const res = await fetch('https://skillswap-api-23ag.onrender.com/api/health');
    const elapsed = Date.now() - start;
    const data = await res.json();
    const isOk = res.status === 200 && data.status === 'ok' && data.service === 'skillswap-backend';

    recordResult({
      id: 'M2',
      feature: 'Production Smoke',
      testCase: 'Production Backend (Render) health check & latency measurement',
      input: 'GET https://skillswap-api-23ag.onrender.com/api/health',
      expected: 'HTTP 200 { status: "ok", service: "skillswap-backend" }',
      actual: `HTTP ${res.status}, status: ${data.status}, uptime: ${data.uptime}s, responseTime: ${elapsed}ms`,
      status: isOk ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'M2',
      feature: 'Production Smoke',
      testCase: 'Production Backend Health',
      input: 'Render health URL',
      expected: 'HTTP 200',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // M3: SPA deep routes refresh (vercel.json rewrite rule)
  try {
    const resDeep = await fetch('https://skillswap-eight-pink.vercel.app/swaps');
    const is200 = resDeep.status === 200;
    const html = await resDeep.text();
    const servesIndex = html.includes('<div id="root">');

    recordResult({
      id: 'M3',
      feature: 'Production Smoke',
      testCase: 'Vercel SPA routing fallback: deep route refresh (/swaps -> index.html rewrite)',
      input: 'GET https://skillswap-eight-pink.vercel.app/swaps',
      expected: 'HTTP 200, rewrites cleanly to index.html SPA shell without 404',
      actual: `HTTP ${resDeep.status}, SPA root container present: ${servesIndex}`,
      status: (is200 && servesIndex) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'M3',
      feature: 'Production Smoke',
      testCase: 'Vercel SPA routing fallback',
      input: 'Deep route /swaps',
      expected: 'HTTP 200',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // M4: Production seed account authentication (read-only verification)
  try {
    const resLogin = await fetch('https://skillswap-api-23ag.onrender.com/api/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Origin': 'https://skillswap-eight-pink.vercel.app'
      },
      body: JSON.stringify({ email: 'aarav@skillswap.com', password: 'password123' })
    });
    const loginData = await resLogin.json();
    const hasToken = !!loginData.token;
    const correctUser = loginData.user?.email === 'aarav@skillswap.com';

    let profileOk = false;
    if (hasToken) {
      const resProfile = await fetch('https://skillswap-api-23ag.onrender.com/api/profile', {
        headers: {
          'Authorization': `Bearer ${loginData.token}`,
          'Origin': 'https://skillswap-eight-pink.vercel.app'
        }
      });
      const profData = await resProfile.json();
      profileOk = resProfile.status === 200 && profData.name === 'Aarav Sharma';
    }

    recordResult({
      id: 'M4',
      feature: 'Production Smoke',
      testCase: 'Production seed account authentication & read-only profile access',
      input: 'Login with aarav@skillswap.com / [REDACTED] on Render backend',
      expected: 'HTTP 200, JWT returned, profile loads cleanly (0 destructive operations)',
      actual: `Login: HTTP ${resLogin.status}, Profile: ${profileOk}, User: ${loginData.user?.name}`,
      status: (resLogin.status === 200 && hasToken && profileOk) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'M4',
      feature: 'Production Smoke',
      testCase: 'Production seed authentication',
      input: 'Seed login',
      expected: 'HTTP 200',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }
}

module.exports = { runSectionM };

if (require.main === module) {
  runSectionM().then(() => process.exit(0)).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
