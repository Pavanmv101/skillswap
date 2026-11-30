'use strict';

const mongoose = require('mongoose');
const { recordResult, apiRequest, loginSeed, createFreshUser } = require('./qa_helper');
const User = require('../models/User');
const SwapRequest = require('../models/SwapRequest');
const Rating = require('../models/Rating');

async function runSectionJ() {
  console.log('\n==================================================');
  console.log('--- SECTION J: LEARNING DASHBOARD & DASHBOARD TESTING ---');
  console.log('==================================================\n');

  try {
    const aarav = await loginSeed('aarav@skillswap.com');

    // J1: Cross-check API metrics against DB state for Aarav
    const [profileRes, swapsRes, learningRes] = await Promise.all([
      apiRequest('/api/profile', { token: aarav.token }),
      apiRequest('/api/swap', { token: aarav.token }),
      apiRequest('/api/learning/dashboard', { token: aarav.token })
    ]);

    const dbUser = await User.findOne({ email: 'aarav@skillswap.com' });
    const dbSwaps = await SwapRequest.find({
      $or: [{ fromUser: dbUser._id }, { toUser: dbUser._id }]
    });

    const apiOffered = profileRes.data?.skillsOffered?.length || 0;
    const dbOffered = dbUser.skillsOffered?.length || 0;
    const apiWanted = profileRes.data?.skillsWanted?.length || 0;
    const dbWanted = dbUser.skillsWanted?.length || 0;
    const apiSwapsCount = Array.isArray(swapsRes.data) ? swapsRes.data.length : 0;
    const dbSwapsCount = dbSwaps.length;

    const metricsMatch = apiOffered === dbOffered && apiWanted === dbWanted && apiSwapsCount === dbSwapsCount;
    recordResult({
      id: 'J1',
      feature: 'Dashboards & Metrics',
      testCase: 'Data integrity: dashboard KPI cards match actual DB records exactly',
      input: 'Cross-check profile skills and swap counts between API and MongoDB',
      expected: 'API metrics equal DB records with zero mock/hardcoded values',
      actual: `Offered: API ${apiOffered} === DB ${dbOffered}; Wanted: API ${apiWanted} === DB ${dbWanted}; Swaps: API ${apiSwapsCount} === DB ${dbSwapsCount}`,
      status: metricsMatch ? 'PASS' : 'FAIL'
    });

    // J2: Empty states for brand-new users
    const brandNewUser = await createFreshUser('testX_newbie');
    const [newProfile, newSwaps, newLearning, newRecs] = await Promise.all([
      apiRequest('/api/profile', { token: brandNewUser.token }),
      apiRequest('/api/swap', { token: brandNewUser.token }),
      apiRequest('/api/learning/dashboard', { token: brandNewUser.token }),
      apiRequest('/api/recommendations/dashboard', { token: brandNewUser.token })
    ]);

    const emptyOffered = (newProfile.data?.skillsOffered || []).length === 0;
    const emptySwaps = (newSwaps.data || []).length === 0;
    const emptyTracks = (newLearning.data?.learning || []).length === 0;
    const emptyRecs = (newRecs.data?.recommendations || []).length === 0;

    const emptyClean = emptyOffered && emptySwaps && emptyTracks && emptyRecs;
    recordResult({
      id: 'J2',
      feature: 'Dashboards & Metrics',
      testCase: 'Empty states for brand-new users (clean zero states, no exceptions)',
      input: 'Brand-new user inspecting dashboard endpoints',
      expected: 'All collections empty, 200 OK responses, zero fabricated stats',
      actual: `emptyOffered: ${emptyOffered}, emptySwaps: ${emptySwaps}, emptyTracks: ${emptyTracks}, emptyRecs: ${emptyRecs}`,
      status: emptyClean ? 'PASS' : 'FAIL'
    });

    // J3: Verification of absence of simulated/fake growth percentages in source code
    const fs = require('fs');
    const dashJsx = fs.readFileSync('/Users/pavanmv/Downloads/backend/frontend/src/pages/Dashboard.jsx', 'utf8');
    const learningJsx = fs.readFileSync('/Users/pavanmv/Downloads/backend/frontend/src/pages/LearningDashboard.jsx', 'utf8');

    const fakeGrowthRegex = /\+\d+%\s*this\s*month|fakeGrowth|simulatedTrend|Math\.random\(\)\s*\*/i;
    const hasFakeGrowth = fakeGrowthRegex.test(dashJsx) || fakeGrowthRegex.test(learningJsx);

    recordResult({
      id: 'J3',
      feature: 'Dashboards & Metrics',
      testCase: 'Zero hardcoded/simulated growth percentages in frontend dashboard code',
      input: 'Static analysis of Dashboard.jsx and LearningDashboard.jsx',
      expected: 'No fake growth percentage strings or Math.random() metrics found',
      actual: `Fake growth patterns detected: ${hasFakeGrowth}`,
      status: (!hasFakeGrowth) ? 'PASS' : 'FAIL'
    });

  } catch (err) {
    recordResult({
      id: 'J_ERR',
      feature: 'Dashboards & Metrics',
      testCase: 'Section J execution',
      input: 'Full section J',
      expected: 'All tests pass cleanly',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }
}

module.exports = { runSectionJ };

if (require.main === module) {
  require('dotenv').config();
  mongoose.connect(process.env.MONGO_URI).then(async () => {
    await runSectionJ();
    await mongoose.disconnect();
    process.exit(0);
  }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
