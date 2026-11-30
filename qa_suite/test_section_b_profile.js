'use strict';

const mongoose = require('mongoose');
const { recordResult, apiRequest, loginSeed, createFreshUser } = require('./qa_helper');
const User = require('../models/User');

async function runSectionB() {
  console.log('\n==================================================');
  console.log('--- SECTION B: PROFILE & SKILLS TESTING ---');
  console.log('==================================================\n');

  // B1: View profile (GET /api/profile)
  try {
    const aarav = await loginSeed('aarav@skillswap.com');
    const res = await apiRequest('/api/profile', { token: aarav.token });
    const is200 = res.status === 200;
    const hasSkillsOffered = Array.isArray(res.data?.skillsOffered);
    const hasSkillsWanted = Array.isArray(res.data?.skillsWanted);
    const noPassword = res.data?.password === undefined;

    recordResult({
      id: 'B1',
      feature: 'Profile & Skills',
      testCase: 'View own profile via GET /api/profile',
      input: 'GET /api/profile with Aarav token',
      expected: 'HTTP 200, skillsOffered & skillsWanted arrays returned, password excluded',
      actual: `HTTP ${res.status}, skillsOffered count: ${res.data?.skillsOffered?.length}, passwordExcluded: ${noPassword}`,
      status: (is200 && hasSkillsOffered && hasSkillsWanted && noPassword) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'B1',
      feature: 'Profile & Skills',
      testCase: 'View own profile',
      input: 'GET /api/profile',
      expected: 'HTTP 200',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // B2: Edit profile; skills offered/wanted persist after re-fetching
  let testUser;
  try {
    testUser = await createFreshUser('testX_prof_persist');
    const newSkillsOffered = [{ skill: 'Rust Systems', category: 'Programming', level: 'Intermediate' }];
    const newSkillsWanted = [{ skill: 'Docker Containerization', category: 'DevOps', level: 'Beginner', priority: 'High' }];

    const putRes = await apiRequest('/api/profile', {
      method: 'PUT',
      token: testUser.token,
      body: {
        bio: 'Rust enthusiast learning DevOps.',
        skillsOffered: newSkillsOffered,
        skillsWanted: newSkillsWanted
      }
    });

    // Re-fetch profile to simulate page refresh
    const getRes = await apiRequest('/api/profile', { token: testUser.token });
    const offeredPersisted = getRes.data?.skillsOffered?.some(s => s.skill === 'Rust Systems');
    const wantedPersisted = getRes.data?.skillsWanted?.some(s => s.skill === 'Docker Containerization');
    const bioPersisted = getRes.data?.bio === 'Rust enthusiast learning DevOps.';

    recordResult({
      id: 'B2',
      feature: 'Profile & Skills',
      testCase: 'Edit profile & verify skills offered/wanted persist across fetch',
      input: { skillsOffered: ['Rust Systems'], skillsWanted: ['Docker Containerization'] },
      expected: 'HTTP 200 on PUT, and GET /api/profile returns updated offered & wanted skills',
      actual: `PUT: ${putRes.status}, GET: ${getRes.status}, offeredPersisted: ${offeredPersisted}, wantedPersisted: ${wantedPersisted}, bioPersisted: ${bioPersisted}`,
      status: (putRes.status === 200 && getRes.status === 200 && offeredPersisted && wantedPersisted && bioPersisted) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'B2',
      feature: 'Profile & Skills',
      testCase: 'Edit profile and persistence',
      input: 'Update profile',
      expected: 'HTTP 200',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // B3: Invalid skill levels handled (e.g. level: "Grandmaster" rejected by enum validation)
  try {
    const res = await apiRequest('/api/profile', {
      method: 'PUT',
      token: testUser.token,
      body: {
        skillsOffered: [{ skill: 'Rust', level: 'Grandmaster' }],
        skillsWanted: [{ skill: 'Docker', level: 'Archwizard' }]
      }
    });
    // Either rejected with 400/500 or fallback applied
    const handled = res.status >= 400 || res.data?.skillsOffered?.[0]?.level === 'Intermediate';
    recordResult({
      id: 'B3',
      feature: 'Profile & Skills',
      testCase: 'Invalid skill level enum handling',
      input: { level: 'Grandmaster' },
      expected: 'Handled gracefully (validation error or fallback, no server crash)',
      actual: `HTTP ${res.status}: ${JSON.stringify(res.data?.message || res.data?.skillsOffered?.[0]?.level)}`,
      status: handled ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'B3',
      feature: 'Profile & Skills',
      testCase: 'Invalid skill level enum handling',
      input: 'Invalid level',
      expected: 'Handled',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // B4: Empty, very long (e.g. bio > 300 chars), or special-character values
  try {
    const longBio = 'A'.repeat(500); // User schema has maxlength: 300
    const res = await apiRequest('/api/profile', {
      method: 'PUT',
      token: testUser.token,
      body: { bio: longBio }
    });
    // Schema should reject bio > 300
    const rejected = res.status >= 400;
    recordResult({
      id: 'B4',
      feature: 'Profile & Skills',
      testCase: 'Oversized bio field (> 300 characters)',
      input: 'bio string of 500 characters',
      expected: 'Rejected by schema validation (>300 chars)',
      actual: `HTTP ${res.status}: ${JSON.stringify(res.data?.message || res.data?.error)}`,
      status: rejected ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'B4',
      feature: 'Profile & Skills',
      testCase: 'Oversized bio field',
      input: '500 chars',
      expected: 'Handled',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // B5: XSS payloads (<script>alert(1)</script>) stored safely, never executed
  try {
    const xssPayload = '<script>alert("XSS")</script>';
    const putRes = await apiRequest('/api/profile', {
      method: 'PUT',
      token: testUser.token,
      body: {
        bio: xssPayload,
        skillsOffered: [{ skill: xssPayload, level: 'Beginner' }]
      }
    });
    const getRes = await apiRequest('/api/profile', { token: testUser.token });
    const storedBio = getRes.data?.bio;
    const isStoredAsLiteralString = storedBio === xssPayload;

    recordResult({
      id: 'B5',
      feature: 'Profile & Skills',
      testCase: 'XSS script tags stored safely as plain text',
      input: { bio: xssPayload },
      expected: 'Stored safely as verbatim string (React auto-escapes in JSX, no HTML injection)',
      actual: `PUT: ${putRes.status}, Stored verbatim: ${isStoredAsLiteralString}`,
      status: (putRes.status === 200 && isStoredAsLiteralString) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'B5',
      feature: 'Profile & Skills',
      testCase: 'XSS script tags handling',
      input: 'XSS string',
      expected: 'Stored as literal',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // B6: A user cannot edit another user's profile
  try {
    const userA = await createFreshUser('testX_user_a');
    const userB = await createFreshUser('testX_user_b');

    // Attempt to update userB's profile using userA's token (by sending userB's ID or similar)
    const res = await apiRequest(`/api/profile/${userB.user.id}`, {
      method: 'PUT',
      token: userA.token,
      body: { bio: 'Hacked by User A!' }
    });

    // Check if userB's profile in DB was modified
    const dbUserB = await User.findById(userB.user.id);
    const unmodified = dbUserB.bio !== 'Hacked by User A!';
    const denied = res.status === 404 || res.status === 405 || res.status === 403;

    recordResult({
      id: 'B6',
      feature: 'Profile & Skills',
      testCase: 'Cross-user profile modification forbidden (IDOR protection)',
      input: `PUT /api/profile/${userB.user.id} with User A token`,
      expected: 'Request rejected (404/405/403) and User B profile remains unchanged',
      actual: `HTTP ${res.status}, Target user profile untouched: ${unmodified}`,
      status: (denied && unmodified) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'B6',
      feature: 'Profile & Skills',
      testCase: 'Cross-user profile modification forbidden',
      input: 'Cross user PUT',
      expected: 'Denied',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // B7: Reliability, ratings, and verification status cannot be edited by the user
  try {
    const res = await apiRequest('/api/profile', {
      method: 'PUT',
      token: testUser.token,
      body: {
        reliabilityScore: 0.99,
        averageRating: 5.0,
        totalRatings: 100,
        isVerified: true
      }
    });

    const dbUser = await User.findById(testUser.user.id);
    const relUnchanged = dbUser.reliabilityScore !== 0.99;
    const ratingUnchanged = dbUser.averageRating !== 5.0;
    const verifUnchanged = !dbUser.isVerified;

    recordResult({
      id: 'B7',
      feature: 'Profile & Skills',
      testCase: 'Tamper protection: reliability, rating, and verified status uneditable via profile update',
      input: { reliabilityScore: 0.99, averageRating: 5.0, isVerified: true },
      expected: 'User-submitted metrics ignored, DB fields unchanged',
      actual: `reliabilityScore: ${dbUser.reliabilityScore}, averageRating: ${dbUser.averageRating}, isVerified: ${dbUser.isVerified}`,
      status: (relUnchanged && ratingUnchanged && verifUnchanged) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'B7',
      feature: 'Profile & Skills',
      testCase: 'Tamper protection on user metrics',
      input: 'Metrics tamper',
      expected: 'Ignored',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }
}

module.exports = { runSectionB };

if (require.main === module) {
  require('dotenv').config();
  mongoose.connect(process.env.MONGO_URI).then(async () => {
    await runSectionB();
    await mongoose.disconnect();
    process.exit(0);
  }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
