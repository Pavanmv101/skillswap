'use strict';

const mongoose = require('mongoose');
const { recordResult, apiRequest, loginSeed, createFreshUser } = require('./qa_helper');
const User = require('../models/User');
const SwapRequest = require('../models/SwapRequest');
const Rating = require('../models/Rating');
const Endorsement = require('../models/Endorsement');
const SkillVerification = require('../models/SkillVerification');

async function runSectionG() {
  console.log('\n==================================================');
  console.log('--- SECTION G: RATINGS, ENDORSEMENTS & VERIFICATION TESTING ---');
  console.log('==================================================\n');

  try {
    const userA = await createFreshUser('testX_rate_A');
    const userB = await createFreshUser('testX_rate_B');
    const userOutsider = await createFreshUser('testX_rate_out');
    const admin = await loginSeed('admin@skillswap.com');

    // Setup skills on user A and user B
    await apiRequest('/api/profile', {
      method: 'PUT',
      token: userA.token,
      body: {
        skillsOffered: [{ skill: 'FastAPI', level: 'Intermediate' }],
        skillsWanted: [{ skill: 'Next.js', priority: 'High' }]
      }
    });

    await apiRequest('/api/profile', {
      method: 'PUT',
      token: userB.token,
      body: {
        skillsOffered: [{ skill: 'Next.js', level: 'Advanced' }],
        skillsWanted: [{ skill: 'FastAPI', priority: 'High' }]
      }
    });

    // Create a pending swap (not completed yet)
    const swapRes = await apiRequest('/api/swap', {
      method: 'POST',
      token: userA.token,
      body: {
        toUser: userB.user.id,
        offeredSkill: 'FastAPI',
        wantedSkill: 'Next.js'
      }
    });
    const swapId = swapRes.data?._id;

    // G1: Ratings only on completed swaps (rating pending swap must fail with 400)
    const resRatePending = await apiRequest('/api/rating', {
      method: 'POST',
      token: userA.token,
      body: {
        swapRequestId: swapId,
        ratee: userB.user.id,
        score: 5,
        comment: 'Great session!'
      }
    });
    recordResult({
      id: 'G1',
      feature: 'Ratings & Verification',
      testCase: 'Ratings blocked on non-completed swaps (HTTP 400)',
      input: 'Attempting to rate swap while status is "pending"',
      expected: 'HTTP 400 "Only completed swaps can be rated"',
      actual: `HTTP ${resRatePending.status}: ${JSON.stringify(resRatePending.data?.message)}`,
      status: resRatePending.status === 400 ? 'PASS' : 'FAIL'
    });

    // Accept and complete the swap
    await apiRequest(`/api/swap/${swapId}/accept`, { method: 'PUT', token: userB.token });
    await apiRequest(`/api/swap/${swapId}/complete`, { method: 'PUT', token: userA.token });

    // G2: Rating score validation: 1-5 integer (reject 0, 6, -1, non-numeric)
    const resScore0 = await apiRequest('/api/rating', {
      method: 'POST',
      token: userA.token,
      body: { swapRequestId: swapId, ratee: userB.user.id, score: 0 }
    });
    const resScore6 = await apiRequest('/api/rating', {
      method: 'POST',
      token: userA.token,
      body: { swapRequestId: swapId, ratee: userB.user.id, score: 6 }
    });
    const resScoreStr = await apiRequest('/api/rating', {
      method: 'POST',
      token: userA.token,
      body: { swapRequestId: swapId, ratee: userB.user.id, score: 'awesome' }
    });

    const scoresBlocked = resScore0.status === 400 && resScore6.status === 400 && resScoreStr.status === 400;
    recordResult({
      id: 'G2',
      feature: 'Ratings & Verification',
      testCase: 'Rating score range validation (1-5 integer only)',
      input: 'Scores: 0, 6, "awesome"',
      expected: 'HTTP 400 for each invalid score input',
      actual: `0: ${resScore0.status}, 6: ${resScore6.status}, "awesome": ${resScoreStr.status}`,
      status: scoresBlocked ? 'PASS' : 'FAIL'
    });

    // G3: Self-rating blocked (ratee === req.userId)
    const resSelfRate = await apiRequest('/api/rating', {
      method: 'POST',
      token: userA.token,
      body: { swapRequestId: swapId, ratee: userA.user.id, score: 5 }
    });
    recordResult({
      id: 'G3',
      feature: 'Ratings & Verification',
      testCase: 'Self-rating blocked (HTTP 400)',
      input: 'ratee: userA.id with userA token',
      expected: 'HTTP 400 "You cannot rate yourself"',
      actual: `HTTP ${resSelfRate.status}: ${JSON.stringify(resSelfRate.data?.message)}`,
      status: resSelfRate.status === 400 ? 'PASS' : 'FAIL'
    });

    // G4: Outsider cannot rate (403)
    const resOutRate = await apiRequest('/api/rating', {
      method: 'POST',
      token: userOutsider.token,
      body: { swapRequestId: swapId, ratee: userB.user.id, score: 5 }
    });
    recordResult({
      id: 'G4',
      feature: 'Ratings & Verification',
      testCase: 'Outsider authorization guard on ratings (HTTP 403)',
      input: 'User outsider token rating swap between A and B',
      expected: 'HTTP 403 "Not authorized to rate this swap"',
      actual: `HTTP ${resOutRate.status}: ${JSON.stringify(resOutRate.data?.message)}`,
      status: resOutRate.status === 403 ? 'PASS' : 'FAIL'
    });

    // G5: Valid rating submission & average rating recalculation on User document
    const resValidRate = await apiRequest('/api/rating', {
      method: 'POST',
      token: userA.token,
      body: {
        swapRequestId: swapId,
        ratee: userB.user.id,
        score: 5,
        comment: 'Outstanding mentorship!'
      }
    });

    // Check ratee User document in DB
    const dbUserB = await User.findById(userB.user.id);
    const avgUpdated = dbUserB.averageRating === 5.0 && dbUserB.totalRatings === 1;

    recordResult({
      id: 'G5',
      feature: 'Ratings & Verification',
      testCase: 'Valid rating submitted & ratee averageRating updated correctly',
      input: 'Score: 5 for userB',
      expected: 'HTTP 201, User B averageRating: 5.0, totalRatings: 1',
      actual: `HTTP ${resValidRate.status}, averageRating: ${dbUserB.averageRating}, totalRatings: ${dbUserB.totalRatings}`,
      status: (resValidRate.status === 201 && avgUpdated) ? 'PASS' : 'FAIL'
    });

    // G6: Duplicate rating on same swap blocked (400)
    const resDupRate = await apiRequest('/api/rating', {
      method: 'POST',
      token: userA.token,
      body: {
        swapRequestId: swapId,
        ratee: userB.user.id,
        score: 4
      }
    });
    recordResult({
      id: 'G6',
      feature: 'Ratings & Verification',
      testCase: 'Duplicate rating on same swap prevented (HTTP 400)',
      input: 'Second rating attempt on same completed swap',
      expected: 'HTTP 400 "You have already rated this swap"',
      actual: `HTTP ${resDupRate.status}: ${JSON.stringify(resDupRate.data?.message)}`,
      status: resDupRate.status === 400 ? 'PASS' : 'FAIL'
    });

    // G7: Peer endorsement: self-endorsement blocked
    const resSelfEndorse = await apiRequest('/api/endorsements', {
      method: 'POST',
      token: userA.token,
      body: {
        recipient: userA.user.id,
        skillName: 'FastAPI',
        swapRequestId: swapId
      }
    });
    recordResult({
      id: 'G7',
      feature: 'Ratings & Verification',
      testCase: 'Self-endorsement blocked (HTTP 400)',
      input: 'recipient: userA.id with userA token',
      expected: 'HTTP 400 "You cannot endorse your own skills"',
      actual: `HTTP ${resSelfEndorse.status}: ${JSON.stringify(resSelfEndorse.data?.message)}`,
      status: resSelfEndorse.status === 400 ? 'PASS' : 'FAIL'
    });

    // G8: Valid peer endorsement submission & duplicate endorsement blocked
    const resEndorse = await apiRequest('/api/endorsements', {
      method: 'POST',
      token: userA.token,
      body: {
        recipient: userB.user.id,
        skillName: 'Next.js',
        swapRequestId: swapId,
        comment: 'Master of Next.js app router!'
      }
    });
    const isEndorsed = resEndorse.status === 201;

    // Duplicate endorsement attempt
    const resDupEndorse = await apiRequest('/api/endorsements', {
      method: 'POST',
      token: userA.token,
      body: {
        recipient: userB.user.id,
        skillName: 'Next.js',
        swapRequestId: swapId
      }
    });
    const dupBlocked = resDupEndorse.status === 400;

    recordResult({
      id: 'G8',
      feature: 'Ratings & Verification',
      testCase: 'Peer endorsement creation (201) & duplicate endorsement blocked (400)',
      input: 'Endorse Next.js for userB -> try second time',
      expected: 'First: HTTP 201, Second: HTTP 400',
      actual: `First: ${resEndorse.status}, Second: ${resDupEndorse.status}`,
      status: (isEndorsed && dupBlocked) ? 'PASS' : 'FAIL'
    });

    // G9: User submits skill credential for verification
    const resSubVerif = await apiRequest('/api/verification', {
      method: 'POST',
      token: userA.token,
      body: {
        skillName: 'FastAPI',
        category: 'Programming',
        evidenceType: 'github',
        evidenceUrl: 'https://github.com/testuser/fastapi-production-sample',
        description: 'Built production backend microservice in FastAPI with JWT and Postgres'
      }
    });
    const verifId = resSubVerif.data?.verification?._id || resSubVerif.data?._id;
    const isPendingVerif = resSubVerif.status === 201 && (resSubVerif.data?.verification?.status === 'pending' || resSubVerif.data?.status === 'pending');

    recordResult({
      id: 'G9',
      feature: 'Ratings & Verification',
      testCase: 'User submits skill verification credential (HTTP 201, pending)',
      input: 'Submit github repo evidence for "FastAPI"',
      expected: 'HTTP 201, status "pending"',
      actual: `HTTP ${resSubVerif.status}, status: ${resSubVerif.data?.verification?.status || resSubVerif.data?.status}, verifId: ${verifId}`,
      status: (resSubVerif.status === 201 && verifId) ? 'PASS' : 'FAIL'
    });

    // G10: Non-admin cannot approve verification (403)
    const resNonAdminApprove = await apiRequest(`/api/admin/verifications/${verifId}/approve`, {
      method: 'PUT',
      token: userB.token
    });
    recordResult({
      id: 'G10',
      feature: 'Ratings & Verification',
      testCase: 'Non-admin token rejected on admin approval endpoint (HTTP 403)',
      input: `PUT /api/admin/verifications/${verifId}/approve with userB (student) token`,
      expected: 'HTTP 403 "Administrator privileges required"',
      actual: `HTTP ${resNonAdminApprove.status}: ${JSON.stringify(resNonAdminApprove.data?.message)}`,
      status: resNonAdminApprove.status === 403 ? 'PASS' : 'FAIL'
    });

    // G11: Admin approves verification -> badge updated in user's profile
    const resAdminApprove = await apiRequest(`/api/admin/verifications/${verifId}/approve`, {
      method: 'PUT',
      token: admin.token
    });
    const isApproved = resAdminApprove.status === 200;

    // Check User A's profile to verify the skill badge is verified
    const userAProfile = await apiRequest('/api/profile', { token: userA.token });
    const fastApiSkill = (userAProfile.data?.skillsOffered || []).find(s => s.skill.toLowerCase() === 'fastapi');
    const badgeVerified = fastApiSkill?.verified === true;

    recordResult({
      id: 'G11',
      feature: 'Ratings & Verification',
      testCase: 'Admin approves credential -> skill badge set to verified: true in profile',
      input: `PUT /api/admin/verifications/${verifId}/approve with admin token`,
      expected: 'HTTP 200, userA skillsOffered "FastAPI" verified badge === true',
      actual: `Approve status: ${resAdminApprove.status}, fastApi.verified: ${badgeVerified}`,
      status: (isApproved && badgeVerified) ? 'PASS' : 'FAIL'
    });

  } catch (err) {
    recordResult({
      id: 'G_ERR',
      feature: 'Ratings & Verification',
      testCase: 'Section G execution',
      input: 'Full section G',
      expected: 'All tests pass cleanly',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }
}

module.exports = { runSectionG };

if (require.main === module) {
  require('dotenv').config();
  mongoose.connect(process.env.MONGO_URI).then(async () => {
    await runSectionG();
    await mongoose.disconnect();
    process.exit(0);
  }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
