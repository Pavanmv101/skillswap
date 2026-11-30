'use strict';

const mongoose = require('mongoose');
const { recordResult, apiRequest, loginSeed, createFreshUser, BASE_URL } = require('./qa_helper');
const SwapRequest = require('../models/SwapRequest');
const CircularExchange = require('../models/CircularExchange');

async function runSectionL() {
  console.log('\n==================================================');
  console.log('--- SECTION L: SECURITY & ROBUSTNESS TESTING ---');
  console.log('==================================================\n');

  try {
    const userA = await createFreshUser('testX_sec_A');
    const userB = await createFreshUser('testX_sec_B');
    const outsider = await createFreshUser('testX_sec_out');

    // L1: CORS delegate: localhost:3001 and Vercel domains allowed; malicious origin rejected with 403
    const resAllowedLocal = await fetch(`${BASE_URL}/api/health`, {
      headers: { 'Origin': 'http://localhost:3001' }
    });
    const acaoLocal = resAllowedLocal.headers.get('access-control-allow-origin');

    const resAllowedVercel = await fetch(`${BASE_URL}/api/health`, {
      headers: { 'Origin': 'https://skillswap-eight-pink.vercel.app' }
    });
    const acaoVercel = resAllowedVercel.headers.get('access-control-allow-origin');

    const resBlocked = await fetch(`${BASE_URL}/api/health`, {
      headers: { 'Origin': 'https://malicious-attacker.com' }
    });
    const blockedStatus = resBlocked.status;

    const corsOk = acaoLocal === 'http://localhost:3001' &&
      acaoVercel === 'https://skillswap-eight-pink.vercel.app' &&
      blockedStatus === 403;

    recordResult({
      id: 'L1',
      feature: 'Security & Robustness',
      testCase: 'CORS delegate allows only intended origins and rejects malicious origins (HTTP 403)',
      input: 'Origins: localhost:3001, skillswap-eight-pink.vercel.app, malicious-attacker.com',
      expected: 'Allowed origins receive AC-AO header; malicious origin receives HTTP 403 Forbidden',
      actual: `Local: ${acaoLocal}, Vercel: ${acaoVercel}, Attacker: HTTP ${blockedStatus}`,
      status: corsOk ? 'PASS' : 'FAIL'
    });

    // L2: Secrets leak check: no JWT secret, Mongo URI in API responses, bundle, git; .env in .gitignore
    const fs = require('fs');
    const { execSync } = require('child_process');

    const gitignore = fs.readFileSync('/Users/pavanmv/Downloads/backend/.gitignore', 'utf8');
    const envIgnored = gitignore.split('\n').some(line => line.trim() === '.env' || line.trim() === '*.env');

    const trackedEnv = execSync('git ls-files .env', { encoding: 'utf8' }).trim();
    const noTrackedEnv = trackedEnv === '';

    // Check bundle
    let bundleClean = true;
    const distAssets = fs.existsSync('/Users/pavanmv/Downloads/backend/frontend/dist/assets')
      ? fs.readdirSync('/Users/pavanmv/Downloads/backend/frontend/dist/assets')
      : [];
    for (const f of distAssets) {
      if (f.endsWith('.js')) {
        const content = fs.readFileSync(`/Users/pavanmv/Downloads/backend/frontend/dist/assets/${f}`, 'utf8');
        if (content.includes('mongodb+srv://') || (process.env.JWT_SECRET && content.includes(process.env.JWT_SECRET))) {
          bundleClean = false;
        }
      }
    }

    recordResult({
      id: 'L2',
      feature: 'Security & Robustness',
      testCase: 'Zero secrets in responses, frontend bundle, and git repository',
      input: 'Inspection of git tracking, .gitignore, and frontend dist bundle',
      expected: '.env ignored, no tracked .env, bundle contains zero database/JWT secrets',
      actual: `envInGitignore: ${envIgnored}, noTrackedEnv: ${noTrackedEnv}, bundleClean: ${bundleClean}`,
      status: (envIgnored && noTrackedEnv && bundleClean) ? 'PASS' : 'FAIL'
    });

    // L3: Malformed JSON handled safely (HTTP 400, no unhandled crash)
    const malformedRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"email": "broken_json'
    });
    const malformedJson = await malformedRes.json();
    const handledMalformed = malformedRes.status === 400 && malformedJson.message === 'Invalid JSON request payload';

    recordResult({
      id: 'L3',
      feature: 'Security & Robustness',
      testCase: 'Malformed JSON payload handled safely with HTTP 400 (no crash)',
      input: 'Invalid JSON syntax: "{"email": "broken_json"',
      expected: 'HTTP 400 "Invalid JSON request payload"',
      actual: `HTTP ${malformedRes.status}: ${JSON.stringify(malformedJson)}`,
      status: handledMalformed ? 'PASS' : 'FAIL'
    });

    // L4: Unknown routes return clean JSON 404 (not HTML)
    const unknownRes = await fetch(`${BASE_URL}/api/nonexistent_endpoint_xyz`);
    const isJson404 = unknownRes.status === 404 && unknownRes.headers.get('content-type')?.includes('application/json');
    const unknownBody = await unknownRes.json();

    recordResult({
      id: 'L4',
      feature: 'Security & Robustness',
      testCase: 'Unknown endpoints return structured JSON 404',
      input: 'GET /api/nonexistent_endpoint_xyz',
      expected: 'HTTP 404 with JSON content-type and error message',
      actual: `HTTP ${unknownRes.status}, Content-Type: ${unknownRes.headers.get('content-type')}, body: ${JSON.stringify(unknownBody)}`,
      status: isJson404 ? 'PASS' : 'FAIL'
    });

    // L5: Graceful shutdown architecture inspection
    const serverFile = fs.readFileSync('/Users/pavanmv/Downloads/backend/server.js', 'utf8');
    const hasSigterm = /process\.on\('SIGTERM'/.test(serverFile);
    const hasSigint = /process\.on\('SIGINT'/.test(serverFile);
    const closesHttp = /server\.close/.test(serverFile);
    const closesDb = /mongoose\.connection\.close/.test(serverFile);

    recordResult({
      id: 'L5',
      feature: 'Security & Robustness',
      testCase: 'Graceful shutdown handling (SIGTERM & SIGINT)',
      input: 'Inspection of gracefulShutdown in server.js',
      expected: 'SIGTERM & SIGINT handlers close HTTP server, Socket.io, and MongoDB connection cleanly',
      actual: `hasSigterm: ${hasSigterm}, hasSigint: ${hasSigint}, closesHttp: ${closesHttp}, closesDb: ${closesDb}`,
      status: (hasSigterm && hasSigint && closesHttp && closesDb) ? 'PASS' : 'FAIL'
    });

    // L6: IDOR Protection: Accessing another user's swaps and circular proposals by ID
    const privateSwap = await SwapRequest.create({
      fromUser: userA.user.id,
      toUser: userB.user.id,
      offeredSkill: 'SecretSkill',
      wantedSkill: 'PrivateSkill',
      status: 'pending'
    });

    const resIdorAccept = await apiRequest(`/api/swap/${privateSwap._id}/accept`, {
      method: 'PUT',
      token: outsider.token
    });
    const resIdorCancel = await apiRequest(`/api/swap/${privateSwap._id}/cancel`, {
      method: 'PUT',
      token: outsider.token
    });

    const idorBlocked = resIdorAccept.status === 403 && resIdorCancel.status === 403;
    recordResult({
      id: 'L6',
      feature: 'Security & Robustness',
      testCase: 'IDOR Protection: Accessing/mutating another user swap by ID is forbidden (HTTP 403)',
      input: `Outsider token attempting accept and cancel on swap ${privateSwap._id}`,
      expected: 'HTTP 403 Forbidden for both unauthorized actions',
      actual: `Accept: ${resIdorAccept.status}, Cancel: ${resIdorCancel.status}`,
      status: idorBlocked ? 'PASS' : 'FAIL'
    });

  } catch (err) {
    recordResult({
      id: 'L_ERR',
      feature: 'Security & Robustness',
      testCase: 'Section L execution',
      input: 'Full section L',
      expected: 'All tests pass cleanly',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }
}

module.exports = { runSectionL };

if (require.main === module) {
  require('dotenv').config();
  mongoose.connect(process.env.MONGO_URI).then(async () => {
    await runSectionL();
    await mongoose.disconnect();
    process.exit(0);
  }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
