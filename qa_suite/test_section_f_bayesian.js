'use strict';

const mongoose = require('mongoose');
const { recordResult, apiRequest, loginSeed, createFreshUser } = require('./qa_helper');
const { calculateBayesianReliability, getUserExchangeReliability } = require('../services/reliabilityService');
const SwapRequest = require('../models/SwapRequest');
const User = require('../models/User');

async function runSectionF() {
  console.log('\n==================================================');
  console.log('--- SECTION F: BAYESIAN RELIABILITY TESTING ---');
  console.log('==================================================\n');

  // Benchmark formula checks: R = (C + K*P0) / (C + F + K) with K=3.0, P0=0.70
  // F1: C=0, F=0 -> 0.70
  const r1 = calculateBayesianReliability(0, 0);
  recordResult({
    id: 'F1',
    feature: 'Bayesian Reliability',
    testCase: 'Benchmark verification C=0, F=0 -> 0.70',
    input: { C: 0, F: 0, K: 3.0, P0: 0.70 },
    expected: '0.7000',
    actual: r1.toFixed(4),
    status: Math.abs(r1 - 0.70) < 0.0001 ? 'PASS' : 'FAIL'
  });

  // F2: C=5, F=0 -> 0.8875
  const r2 = calculateBayesianReliability(5, 0);
  recordResult({
    id: 'F2',
    feature: 'Bayesian Reliability',
    testCase: 'Benchmark verification C=5, F=0 -> 0.8875',
    input: { C: 5, F: 0, K: 3.0, P0: 0.70 },
    expected: '0.8875',
    actual: r2.toFixed(4),
    status: Math.abs(r2 - 0.8875) < 0.0001 ? 'PASS' : 'FAIL'
  });

  // F3: C=2, F=1 -> 0.6833
  const r3 = calculateBayesianReliability(2, 1);
  recordResult({
    id: 'F3',
    feature: 'Bayesian Reliability',
    testCase: 'Benchmark verification C=2, F=1 -> 0.6833',
    input: { C: 2, F: 1, K: 3.0, P0: 0.70 },
    expected: '0.6833',
    actual: r3.toFixed(4),
    status: Math.abs(r3 - 0.6833) < 0.0001 ? 'PASS' : 'FAIL'
  });

  // F4: C=0, F=3 -> 0.35
  const r4 = calculateBayesianReliability(0, 3);
  recordResult({
    id: 'F4',
    feature: 'Bayesian Reliability',
    testCase: 'Benchmark verification C=0, F=3 -> 0.3500',
    input: { C: 0, F: 3, K: 3.0, P0: 0.70 },
    expected: '0.3500',
    actual: r4.toFixed(4),
    status: Math.abs(r4 - 0.35) < 0.0001 ? 'PASS' : 'FAIL'
  });

  // F5: C=10, F=0 -> 0.9308
  const r5 = calculateBayesianReliability(10, 0);
  recordResult({
    id: 'F5',
    feature: 'Bayesian Reliability',
    testCase: 'Benchmark verification C=10, F=0 -> 0.9308',
    input: { C: 10, F: 0, K: 3.0, P0: 0.70 },
    expected: '0.9308',
    actual: r5.toFixed(4),
    status: Math.abs(r5 - 0.9308) < 0.0001 ? 'PASS' : 'FAIL'
  });

  // F6: Edge cases: NaN, negative inputs, zero denominator, Infinity protection
  const rNan = calculateBayesianReliability(NaN, 'invalid');
  const rNeg = calculateBayesianReliability(-5, -10);
  const rHuge = calculateBayesianReliability(1000000, 0);

  const edgeCasesSafe = !isNaN(rNan) && !isNaN(rNeg) && rNan >= 0 && rNan <= 1 && rNeg >= 0 && rNeg <= 1 && rHuge <= 1.0;
  recordResult({
    id: 'F6',
    feature: 'Bayesian Reliability',
    testCase: 'Numerical safety: NaN, negative values, and extreme inputs handled gracefully',
    input: 'NaN, negative values, 1,000,000 completions',
    expected: 'Safe numbers in [0, 1], never NaN or Infinity',
    actual: `rNan: ${rNan}, rNeg: ${rNeg}, rHuge: ${rHuge}`,
    status: edgeCasesSafe ? 'PASS' : 'FAIL'
  });

  // F7: Score updates dynamically on completed swap
  try {
    const userA = await createFreshUser('testX_bayes_A');
    const userB = await createFreshUser('testX_bayes_B');

    // Baseline reliability for new user A (C=0, F=0 -> 0.70)
    const baseline = await getUserExchangeReliability(userA.user.id);
    const scoreBefore = baseline.score;

    // Create, accept, complete a swap between A and B
    const swap = await SwapRequest.create({
      fromUser: userA.user.id,
      toUser: userB.user.id,
      offeredSkill: 'Python',
      wantedSkill: 'Go',
      status: 'completed',
      completedAt: new Date()
    });

    // Check reliability after 1 completed swap (C=1, F=0 -> (1 + 2.1) / (1 + 3) = 3.1 / 4 = 0.775)
    const after = await getUserExchangeReliability(userA.user.id);
    const scoreAfter = after.score;
    const completedCount = after.completedCount;

    recordResult({
      id: 'F7',
      feature: 'Bayesian Reliability',
      testCase: 'Completed swap increments C and increases reliability score (0.7000 -> 0.7750)',
      input: 'Complete 1 bilateral swap',
      expected: 'completedCount: 1, reliabilityScore: 0.7750',
      actual: `before: ${scoreBefore.toFixed(4)}, after: ${scoreAfter.toFixed(4)}, completedCount: ${completedCount}`,
      status: (completedCount === 1 && Math.abs(scoreAfter - 0.775) < 0.001) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'F7',
      feature: 'Bayesian Reliability',
      testCase: 'Completed swap updates reliability',
      input: 'Swap completion',
      expected: 'Score updated',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // F8: Reliability score display in Recommendations scoreBreakdown
  try {
    const aarav = await loginSeed('aarav@skillswap.com');
    const recRes = await apiRequest('/api/recommendations/partners', { token: aarav.token });
    const recs = recRes.data?.recommendations || [];
    const firstRec = recs[0];
    const relScore = firstRec?.scoreBreakdown?.exchangeReliability;
    const hasRelScore = typeof relScore === 'number' && relScore >= 0 && relScore <= 15;

    recordResult({
      id: 'F8',
      feature: 'Bayesian Reliability',
      testCase: 'Reliability factor integrated into recommendations scoreBreakdown (max 15 pts)',
      input: 'GET /api/recommendations/partners for Aarav',
      expected: 'exchangeReliability component present in scoreBreakdown (0 <= pts <= 15)',
      actual: `exchangeReliability pts: ${relScore}, top candidate: ${firstRec?.user?.name}`,
      status: hasRelScore ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'F8',
      feature: 'Bayesian Reliability',
      testCase: 'Reliability factor in recommendations',
      input: 'Recommendations breakdown',
      expected: 'Integrated',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }
}

module.exports = { runSectionF };

if (require.main === module) {
  require('dotenv').config();
  mongoose.connect(process.env.MONGO_URI).then(async () => {
    await runSectionF();
    await mongoose.disconnect();
    process.exit(0);
  }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
