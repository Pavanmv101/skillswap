'use strict';

const mongoose = require('mongoose');
const { recordResult, apiRequest, loginSeed, createFreshUser } = require('./qa_helper');

async function runSectionH() {
  console.log('\n==================================================');
  console.log('--- SECTION H: ADMIN TESTING ---');
  console.log('==================================================\n');

  try {
    const admin = await loginSeed('admin@skillswap.com');
    const student = await loginSeed('aarav@skillswap.com');

    // H1: Frontend AdminRoute guard logic inspection
    const fs = require('fs');
    const appJsx = fs.readFileSync('/Users/pavanmv/Downloads/backend/frontend/src/App.jsx', 'utf8');
    const hasAdminRoute = /function AdminRoute/.test(appJsx);
    const checksToken = /if \(!token\) return <Navigate to="\/login"/.test(appJsx);
    const checksRole = /if \(user\?\.role !== 'admin'\) return <Navigate to="\/dashboard"/.test(appJsx);
    const routeProtected = /<Route path="\/admin"\s+element={<AdminRoute>/.test(appJsx);

    recordResult({
      id: 'H1',
      feature: 'Admin',
      testCase: 'Frontend AdminRoute guard architecture inspection',
      input: 'frontend/src/App.jsx source inspection',
      expected: 'AdminRoute redirects unauthenticated users to /login and non-admin users to /dashboard',
      actual: `hasAdminRoute: ${hasAdminRoute}, checksToken: ${checksToken}, checksRole: ${checksRole}, routeProtected: ${routeProtected}`,
      status: (hasAdminRoute && checksToken && checksRole && routeProtected) ? 'PASS' : 'FAIL'
    });

    // H2: Every admin endpoint rejects non-admin token (403)
    const endpoints = [
      { method: 'GET', path: '/api/admin/verifications' },
      { method: 'GET', path: '/api/admin/verifications/6ae55ba9a5188fee333ff3de' },
      { method: 'PUT', path: '/api/admin/verifications/6ae55ba9a5188fee333ff3de/approve' },
      { method: 'PUT', path: '/api/admin/verifications/6ae55ba9a5188fee333ff3de/reject' }
    ];

    let allRejected = true;
    const rejections = [];
    for (const ep of endpoints) {
      const res = await apiRequest(ep.path, { method: ep.method, token: student.token });
      const is403 = res.status === 403;
      if (!is403) allRejected = false;
      rejections.push(`${ep.method} ${ep.path} -> ${res.status}`);
    }

    recordResult({
      id: 'H2',
      feature: 'Admin',
      testCase: 'Every /api/admin endpoint rejects student/non-admin tokens with HTTP 403',
      input: 'Student token on all /api/admin endpoints',
      expected: 'HTTP 403 Forbidden for all endpoints',
      actual: rejections.join('; '),
      status: allRejected ? 'PASS' : 'FAIL'
    });

    // H3: Unauthenticated request to /api/admin endpoints returns 401
    const resNoToken = await apiRequest('/api/admin/verifications');
    recordResult({
      id: 'H3',
      feature: 'Admin',
      testCase: 'Unauthenticated requests to admin API return HTTP 401',
      input: 'GET /api/admin/verifications without token',
      expected: 'HTTP 401 "Not authorized, no token"',
      actual: `HTTP ${resNoToken.status}: ${JSON.stringify(resNoToken.data?.message)}`,
      status: resNoToken.status === 401 ? 'PASS' : 'FAIL'
    });

    // H4: Admin token successfully lists verifications & returns structured counts
    const resAdminList = await apiRequest('/api/admin/verifications', { token: admin.token });
    const is200 = resAdminList.status === 200;
    const hasCounts = resAdminList.data?.counts && typeof resAdminList.data.counts.pending === 'number';
    const hasList = Array.isArray(resAdminList.data?.verifications);

    recordResult({
      id: 'H4',
      feature: 'Admin',
      testCase: 'Admin lists verifications with counts (pending, verified, rejected)',
      input: 'GET /api/admin/verifications with Admin token',
      expected: 'HTTP 200, array of verifications, counts object',
      actual: `HTTP ${resAdminList.status}, total: ${resAdminList.data?.total}, pending: ${resAdminList.data?.counts?.pending}, verified: ${resAdminList.data?.counts?.verified}`,
      status: (is200 && hasCounts && hasList) ? 'PASS' : 'FAIL'
    });

    // H5: Admin filters & search on verifications
    const resSearch = await apiRequest('/api/admin/verifications?status=pending', { token: admin.token });
    const filterWorking = resSearch.status === 200 && Array.isArray(resSearch.data?.verifications);

    recordResult({
      id: 'H5',
      feature: 'Admin',
      testCase: 'Admin verification filtering (status query parameter)',
      input: 'GET /api/admin/verifications?status=pending',
      expected: 'HTTP 200, filtered verifications array returned',
      actual: `HTTP ${resSearch.status}, count: ${resSearch.data?.verifications?.length}`,
      status: filterWorking ? 'PASS' : 'FAIL'
    });

  } catch (err) {
    recordResult({
      id: 'H_ERR',
      feature: 'Admin',
      testCase: 'Section H execution',
      input: 'Full section H',
      expected: 'All tests pass cleanly',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }
}

module.exports = { runSectionH };

if (require.main === module) {
  require('dotenv').config();
  mongoose.connect(process.env.MONGO_URI).then(async () => {
    await runSectionH();
    await mongoose.disconnect();
    process.exit(0);
  }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
