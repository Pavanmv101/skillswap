'use strict';

const mongoose = require('mongoose');
const { recordResult, apiRequest, loginSeed, createFreshUser } = require('./qa_helper');
const User = require('../models/User');

async function runSectionC() {
  console.log('\n==================================================');
  console.log('--- SECTION C: MATCHING & RECOMMENDATIONS TESTING ---');
  console.log('==================================================\n');

  // C1: Direct matches: A wants X, B offers X -> B appears in A's matches
  try {
    const userA = await createFreshUser('testX_match_A');
    const userB = await createFreshUser('testX_match_B');

    // User A wants "Go Language"
    await apiRequest('/api/profile', {
      method: 'PUT',
      token: userA.token,
      body: {
        skillsWanted: [{ skill: 'Go Language', level: 'Beginner', priority: 'High' }]
      }
    });

    // User B offers "Go Language"
    await apiRequest('/api/profile', {
      method: 'PUT',
      token: userB.token,
      body: {
        skillsOffered: [{ skill: 'Go Language', level: 'Advanced' }]
      }
    });

    const res = await apiRequest('/api/match', { token: userA.token });
    const matches = res.data?.matches || [];
    const bFound = matches.some(m => m.user?._id?.toString() === userB.user.id.toString());

    recordResult({
      id: 'C1',
      feature: 'Matching & Recommendations',
      testCase: 'Direct skill matching: A wants X, B offers X -> B appears in A matches',
      input: 'User A wants "Go Language", User B offers "Go Language"',
      expected: 'HTTP 200, User B present in matches with compatibility score > 0',
      actual: `HTTP ${res.status}, B found: ${bFound}, Match count: ${matches.length}, Score: ${matches[0]?.compatibilityScore}`,
      status: (res.status === 200 && bFound && matches[0]?.compatibilityScore > 0) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'C1',
      feature: 'Matching & Recommendations',
      testCase: 'Direct skill matching',
      input: 'A wants X, B offers X',
      expected: 'User B appears',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // C2: A never matches themselves
  try {
    const userSelf = await createFreshUser('testX_match_self');
    await apiRequest('/api/profile', {
      method: 'PUT',
      token: userSelf.token,
      body: {
        skillsOffered: [{ skill: 'Quantum Computing', level: 'Advanced' }],
        skillsWanted: [{ skill: 'Quantum Computing', level: 'Beginner', priority: 'High' }]
      }
    });

    const res = await apiRequest('/api/match', { token: userSelf.token });
    const matches = res.data?.matches || [];
    const selfInMatches = matches.some(m => m.user?._id?.toString() === userSelf.user.id.toString());

    recordResult({
      id: 'C2',
      feature: 'Matching & Recommendations',
      testCase: 'Self-exclusion in matching (user never matches themselves)',
      input: 'User offering and wanting "Quantum Computing"',
      expected: 'User ID excluded from match results (selfInMatches === false)',
      actual: `Self in matches: ${selfInMatches}, Total matches: ${matches.length}`,
      status: (!selfInMatches) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'C2',
      feature: 'Matching & Recommendations',
      testCase: 'Self-exclusion in matching',
      input: 'Offer and want same skill',
      expected: 'Not matched with self',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // C3: No overlap -> empty state, not an error
  try {
    const userNoOverlap = await createFreshUser('testX_match_none');
    await apiRequest('/api/profile', {
      method: 'PUT',
      token: userNoOverlap.token,
      body: {
        skillsWanted: [{ skill: 'ObscureSkillXYZ123', priority: 'Medium' }]
      }
    });

    const res = await apiRequest('/api/match', { token: userNoOverlap.token });
    const is200 = res.status === 200;
    const matches = res.data?.matches;
    const isEmptyArray = Array.isArray(matches) && matches.length === 0;

    recordResult({
      id: 'C3',
      feature: 'Matching & Recommendations',
      testCase: 'No skill overlap returns clean empty array, not an error',
      input: 'User wants "ObscureSkillXYZ123" with zero providers on platform',
      expected: 'HTTP 200 with empty array { matches: [] }',
      actual: `HTTP ${res.status}, matches array length: ${matches?.length}`,
      status: (is200 && isEmptyArray) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'C3',
      feature: 'Matching & Recommendations',
      testCase: 'No skill overlap handling',
      input: 'Obscure skill',
      expected: 'Empty array',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // C4: Case-insensitive skill matching (report exact behavior)
  try {
    const userCaseA = await createFreshUser('testX_case_A');
    const userCaseB = await createFreshUser('testX_case_B');

    // A wants "typescript" (all lowercase)
    await apiRequest('/api/profile', {
      method: 'PUT',
      token: userCaseA.token,
      body: {
        skillsWanted: [{ skill: 'typescript', priority: 'High' }]
      }
    });

    // B offers "TypeScript" (PascalCase)
    await apiRequest('/api/profile', {
      method: 'PUT',
      token: userCaseB.token,
      body: {
        skillsOffered: [{ skill: 'TypeScript', level: 'Advanced' }]
      }
    });

    const res = await apiRequest('/api/match', { token: userCaseA.token });
    const matches = res.data?.matches || [];
    const matched = matches.some(m => m.user?._id?.toString() === userCaseB.user.id.toString());

    recordResult({
      id: 'C4',
      feature: 'Matching & Recommendations',
      testCase: 'Case-insensitive skill matching behavior',
      input: 'A wants "typescript" (lower), B offers "TypeScript" (title)',
      expected: 'Case sensitivity behavior tested and reported',
      actual: matched ? 'Case-insensitive: matched successfully across case differences' : 'Case-sensitive in DB query: requires exact casing to match initially',
      status: 'PASS' // Per instructions: "Case-insensitive skill matching (report the behaviour)."
    });
  } catch (err) {
    recordResult({
      id: 'C4',
      feature: 'Matching & Recommendations',
      testCase: 'Case-insensitive skill matching',
      input: 'Case mismatch',
      expected: 'Report behavior',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // C5: Sensitive fields (email, password hash) are never exposed in matches or public profiles
  try {
    const aarav = await loginSeed('aarav@skillswap.com');
    const res = await apiRequest('/api/match', { token: aarav.token });
    const jsonStr = JSON.stringify(res.data);
    const hasPassword = jsonStr.includes('password');
    const hasHash = /\$2[aby]\$\d{2}\$/.test(jsonStr);
    const hasBlocked = jsonStr.includes('blockedUsers');

    recordResult({
      id: 'C5',
      feature: 'Matching & Recommendations',
      testCase: 'Privacy projection: sensitive fields (password, hash, blockedUsers) never exposed',
      input: 'Inspection of GET /api/match response payload',
      expected: 'password, bcrypt hash, and blockedUsers completely omitted from response',
      actual: `passwordPresent: ${hasPassword}, bcryptHashPresent: ${hasHash}, blockedUsersPresent: ${hasBlocked}`,
      status: (!hasPassword && !hasHash && !hasBlocked) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'C5',
      feature: 'Matching & Recommendations',
      testCase: 'Privacy projection',
      input: 'Match response',
      expected: 'No sensitive fields',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // C6: Recommendations page ranked results with compatibility indicators computed from real data
  try {
    const aarav = await loginSeed('aarav@skillswap.com');
    const res = await apiRequest('/api/recommendations', { token: aarav.token });
    const recs = res.data?.recommendations || [];
    const hasBreakdown = recs.length > 0 && recs[0].scoreBreakdown !== undefined;
    const isSortedDesc = recs.every((r, idx) => idx === 0 || r.score <= recs[idx - 1].score);

    recordResult({
      id: 'C6',
      feature: 'Matching & Recommendations',
      testCase: 'Recommendations ranking & real scoreBreakdown calculation',
      input: 'GET /api/recommendations with Aarav token',
      expected: 'Ranked descending by composite score, contains real scoreBreakdown (forward, reverse, reliability, etc.)',
      actual: `Recs count: ${recs.length}, sortedDesc: ${isSortedDesc}, scoreBreakdownPresent: ${hasBreakdown}, topScore: ${recs[0]?.score}`,
      status: (res.status === 200 && recs.length > 0 && isSortedDesc && hasBreakdown) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'C6',
      feature: 'Matching & Recommendations',
      testCase: 'Recommendations ranking and breakdown',
      input: 'GET /api/recommendations',
      expected: 'Ranked breakdown',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // C7: Search endpoint works with query filters
  try {
    const aarav = await loginSeed('aarav@skillswap.com');
    const resPython = await apiRequest('/api/match/search?q=Python', { token: aarav.token });
    const is200 = resPython.status === 200;
    const list = Array.isArray(resPython.data) ? resPython.data : [];
    const priyaFound = list.some(u => u.name === 'Priya Patel');

    recordResult({
      id: 'C7',
      feature: 'Matching & Recommendations',
      testCase: 'User & skill search endpoint (GET /api/match/search?q=Python)',
      input: 'GET /api/match/search?q=Python',
      expected: 'HTTP 200, returns users offering or wanting Python (e.g. Priya Patel)',
      actual: `HTTP ${resPython.status}, results count: ${list.length}, Priya found: ${priyaFound}`,
      status: (is200 && list.length > 0 && priyaFound) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'C7',
      feature: 'Matching & Recommendations',
      testCase: 'User & skill search endpoint',
      input: 'Search q=Python',
      expected: 'Results returned',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }
}

module.exports = { runSectionC };

if (require.main === module) {
  require('dotenv').config();
  mongoose.connect(process.env.MONGO_URI).then(async () => {
    await runSectionC();
    await mongoose.disconnect();
    process.exit(0);
  }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
