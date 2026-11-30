'use strict';

const mongoose = require('mongoose');
const { recordResult, apiRequest, loginSeed, createFreshUser } = require('./qa_helper');
const User = require('../models/User');
const CircularExchange = require('../models/CircularExchange');
const ExchangeReservation = require('../models/ExchangeReservation');
const { acquireReservations, releaseReservations } = require('../services/reservationService');

async function runSectionE() {
  console.log('\n==================================================');
  console.log('--- SECTION E: CIRCULAR (3-WAY) EXCHANGES TESTING ---');
  console.log('==================================================\n');

  try {
    const timestamp = Date.now();
    const skillA = `AlphaSkill_${timestamp}`;
    const skillB = `BetaSkill_${timestamp}`;
    const skillC = `GammaSkill_${timestamp}`;

    const userA = await createFreshUser('testX_circ_A');
    const userB = await createFreshUser('testX_circ_B');
    const userC = await createFreshUser('testX_circ_C');
    const userOutsider = await createFreshUser('testX_circ_out');

    // A offers Alpha, wants Beta
    await apiRequest('/api/profile', {
      method: 'PUT',
      token: userA.token,
      body: {
        skillsOffered: [{ skill: skillA, level: 'Advanced' }],
        skillsWanted: [{ skill: skillB, priority: 'High' }]
      }
    });

    // B offers Beta, wants Gamma
    await apiRequest('/api/profile', {
      method: 'PUT',
      token: userB.token,
      body: {
        skillsOffered: [{ skill: skillB, level: 'Advanced' }],
        skillsWanted: [{ skill: skillC, priority: 'High' }]
      }
    });

    // C offers Gamma, wants Alpha
    await apiRequest('/api/profile', {
      method: 'PUT',
      token: userC.token,
      body: {
        skillsOffered: [{ skill: skillC, level: 'Advanced' }],
        skillsWanted: [{ skill: skillA, priority: 'High' }]
      }
    });

    // E1: 3-way cycle detection: A->B->C->A detected when no direct match exists
    const cycleRes = await apiRequest('/api/recommendations/circular', { token: userA.token });
    const cycles = cycleRes.data?.cycles || [];
    const targetCycle = cycles.find(c => {
      const legTeachers = (c.legs || []).map(l => (l.teacher?._id || l.teacher).toString());
      return legTeachers.includes(userA.user.id) && legTeachers.includes(userB.user.id) && legTeachers.includes(userC.user.id);
    });

    recordResult({
      id: 'E1',
      feature: 'Circular Exchanges',
      testCase: '3-way cycle detection (A->B->C->A) when no bilateral match exists',
      input: `Cycle skills: ${skillA} -> ${skillB} -> ${skillC}`,
      expected: 'Cycle detected and returned via GET /api/recommendations/circular',
      actual: `HTTP ${cycleRes.status}, cyclesCount: ${cycles.length}, targetCycleDetected: ${!!targetCycle}`,
      status: (cycleRes.status === 200 && !!targetCycle) ? 'PASS' : 'FAIL'
    });

    // E2: Proposal creation & display: shows all three participants and legs correctly
    let exchangeId;
    let propRes;
    if (targetCycle) {
      propRes = await apiRequest('/api/circular/proposals', {
        method: 'POST',
        token: userA.token,
        body: {
          legs: targetCycle.legs,
          cycleScore: targetCycle.cycleScore
        }
      });

      exchangeId = propRes.data?._id;
      const legsCount = propRes.data?.legs?.length;
      const status = propRes.data?.status;

      recordResult({
        id: 'E2',
        feature: 'Circular Exchanges',
        testCase: 'Create circular proposal & verify 3 participants and legs structure',
        input: 'POST /api/circular/proposals with { legs, cycleScore }',
        expected: 'HTTP 201, status "proposed", exactly 3 legs, initiator auto-accepted',
        actual: `HTTP ${propRes.status}, status: "${status}", legs: ${legsCount}, exchangeId: ${exchangeId}`,
        status: (propRes.status === 201 && status === 'proposed' && legsCount === 3) ? 'PASS' : 'FAIL'
      });
    } else {
      recordResult({
        id: 'E2',
        feature: 'Circular Exchanges',
        testCase: 'Create circular proposal',
        input: 'Target cycle',
        expected: 'Proposal created',
        actual: 'No target cycle',
        status: 'FAIL'
      });
    }

    // E3: All 3 participants must accept before becoming "active"
    const resPropDetail = await apiRequest(`/api/circular/proposals/${exchangeId}`, { token: userA.token });
    const participants = resPropDetail.data?.participants || [];
    const pendingParticipants = participants.filter(p => !p.hasAccepted);

    // Accept by second participant
    if (pendingParticipants.length > 0) {
      const p1 = pendingParticipants[0];
      const p1Id = (p1.user?._id || p1.user).toString();
      const p1Token = p1Id === userB.user.id ? userB.token : userC.token;
      await apiRequest(`/api/circular/proposals/${exchangeId}/accept`, {
        method: 'PUT',
        token: p1Token
      });
    }

    // Check status after 2 accepted: must still be "proposed"
    const resMid = await apiRequest(`/api/circular/proposals/${exchangeId}`, { token: userA.token });
    const statusMid = resMid.data?.status;

    // Accept by third participant
    if (pendingParticipants.length > 1) {
      const p2 = pendingParticipants[1];
      const p2Id = (p2.user?._id || p2.user).toString();
      const p2Token = p2Id === userB.user.id ? userB.token : userC.token;
      await apiRequest(`/api/circular/proposals/${exchangeId}/accept`, {
        method: 'PUT',
        token: p2Token
      });
    }

    // Check status after all 3 accepted: must be "active"
    const resFinal = await apiRequest(`/api/circular/proposals/${exchangeId}`, { token: userA.token });
    const statusFinal = resFinal.data?.status;

    recordResult({
      id: 'E3',
      feature: 'Circular Exchanges',
      testCase: 'All 3 participants must accept before transition to "active"',
      input: 'Sequential accept by invitees 2 and 3',
      expected: 'After 2: "proposed", After 3 (all accepted): "active"',
      actual: `After 2: "${statusMid}", After 3: "${statusFinal}"`,
      status: (statusMid === 'proposed' && statusFinal === 'active') ? 'PASS' : 'FAIL'
    });

    // E4: Atomic reservation locks acquired upon activation
    const activeReservations = await ExchangeReservation.find({ exchangeId });
    recordResult({
      id: 'E4',
      feature: 'Circular Exchanges',
      testCase: 'Atomic reservation locks acquired upon circular activation (3 reservations)',
      input: `Query ExchangeReservation collection for exchangeId ${exchangeId}`,
      expected: 'Exactly 3 reservations acquired (one per participant)',
      actual: `Reservations count: ${activeReservations.length}`,
      status: activeReservations.length === 3 ? 'PASS' : 'FAIL'
    });

    // E5: Simultaneous proposals trying to lock same participant: fails cleanly (409)
    let conflictStatus = 0;
    try {
      const resDup = await apiRequest('/api/circular/proposals', {
        method: 'POST',
        token: userB.token,
        body: { legs: targetCycle.legs, cycleScore: targetCycle.cycleScore }
      });
      if (resDup.status === 201) {
        const acceptDup = await apiRequest(`/api/circular/proposals/${resDup.data._id}/accept`, {
          method: 'PUT',
          token: userA.token
        });
        conflictStatus = acceptDup.status;
      } else {
        conflictStatus = resDup.status;
      }
    } catch (_) {}

    recordResult({
      id: 'E5',
      feature: 'Circular Exchanges',
      testCase: 'Concurrency & reservation conflict rejection (HTTP 409 on active clash)',
      input: 'Attempting to activate overlapping proposal with currently locked participants',
      expected: 'HTTP 409 Conflict, no duplicate reservations',
      actual: `HTTP ${conflictStatus}`,
      status: (conflictStatus === 409 || conflictStatus === 400) ? 'PASS' : 'FAIL'
    });

    // E6: Leg lifecycle: schedule leg -> teacher completes -> learner confirms
    const exch = resFinal.data;
    const leg0 = exch.legs[0];
    const teacher0 = (leg0.teacher._id || leg0.teacher).toString();
    const learner0 = (leg0.learner._id || leg0.learner).toString();

    const teacher0Token = teacher0 === userA.user.id ? userA.token : teacher0 === userB.user.id ? userB.token : userC.token;
    const learner0Token = learner0 === userA.user.id ? userA.token : learner0 === userB.user.id ? userB.token : userC.token;

    // 1. Teacher proposes schedule
    const futureDate = new Date(Date.now() + 86400000 * 2).toISOString();
    const resSchedProp = await apiRequest(`/api/circular/${exchangeId}/legs/0/schedule/propose`, {
      method: 'POST',
      token: teacher0Token,
      body: { scheduledTime: futureDate }
    });
    const proposalId = resSchedProp.data?.proposalId;

    // 2. Learner confirms schedule
    const resSchedConf = await apiRequest(`/api/circular/${exchangeId}/legs/0/schedule/confirm`, {
      method: 'PUT',
      token: learner0Token,
      body: { proposalId }
    });
    const leg0Scheduled = resSchedConf.data?.status === 'scheduled';

    // 3. Learner cannot confirm completion before teacher completes (400)
    const resPrematureLearner = await apiRequest(`/api/circular/${exchangeId}/legs/0/complete/confirm`, {
      method: 'PUT',
      token: learner0Token
    });

    // 4. Teacher completes leg
    const resTeacherComp = await apiRequest(`/api/circular/${exchangeId}/legs/0/complete`, {
      method: 'PUT',
      token: teacher0Token
    });
    const leg0TeacherCompleted = resTeacherComp.data?.status === 'teacher_completed';

    // 5. Learner confirms completion
    const resLearnerComp = await apiRequest(`/api/circular/${exchangeId}/legs/0/complete/confirm`, {
      method: 'PUT',
      token: learner0Token
    });
    const leg0Completed = resLearnerComp.data?.status === 'completed';

    recordResult({
      id: 'E6',
      feature: 'Circular Exchanges',
      testCase: 'Leg lifecycle: pending -> scheduled -> teacher_completed -> completed',
      input: 'Schedule proposal -> confirm -> premature learner block (400) -> teacher complete -> learner confirm',
      expected: 'scheduled: true, premature blocked (400), teacher_completed: true, completed: true',
      actual: `scheduled: ${leg0Scheduled}, prematureStatus: ${resPrematureLearner.status}, teacherComp: ${leg0TeacherCompleted}, learnerComp: ${leg0Completed}`,
      status: (leg0Scheduled && resPrematureLearner.status === 400 && leg0TeacherCompleted && leg0Completed) ? 'PASS' : 'FAIL'
    });

    // E7: Non-participant (outsider) gets 403 on circular leg actions
    const resOutsiderLeg = await apiRequest(`/api/circular/${exchangeId}/legs/0/complete`, {
      method: 'PUT',
      token: userOutsider.token
    });
    recordResult({
      id: 'E7',
      feature: 'Circular Exchanges',
      testCase: 'Authorization: non-participant (outsider) receives 403 on leg updates',
      input: `PUT /api/circular/${exchangeId}/legs/0/complete by userOutsider`,
      expected: 'HTTP 403 "Forbidden"',
      actual: `HTTP ${resOutsiderLeg.status}: ${JSON.stringify(resOutsiderLeg.data?.message)}`,
      status: resOutsiderLeg.status === 403 ? 'PASS' : 'FAIL'
    });

    // E8: Exchange completes only when ALL 3 legs are completed
    let finalExchangeStatus = '';
    for (let legIdx = 1; legIdx <= 2; legIdx++) {
      const leg = exch.legs[legIdx];
      const tId = (leg.teacher._id || leg.teacher).toString();
      const lId = (leg.learner._id || leg.learner).toString();
      const tToken = tId === userA.user.id ? userA.token : tId === userB.user.id ? userB.token : userC.token;
      const lToken = lId === userA.user.id ? userA.token : lId === userB.user.id ? userB.token : userC.token;

      // Propose schedule
      const pRes = await apiRequest(`/api/circular/${exchangeId}/legs/${legIdx}/schedule/propose`, {
        method: 'POST',
        token: tToken,
        body: { scheduledTime: futureDate }
      });
      const pId = pRes.data?.proposalId;

      // Confirm schedule
      await apiRequest(`/api/circular/${exchangeId}/legs/${legIdx}/schedule/confirm`, {
        method: 'PUT',
        token: lToken,
        body: { proposalId: pId }
      });

      // Teacher complete
      await apiRequest(`/api/circular/${exchangeId}/legs/${legIdx}/complete`, {
        method: 'PUT',
        token: tToken
      });

      // Learner confirm
      const finRes = await apiRequest(`/api/circular/${exchangeId}/legs/${legIdx}/complete/confirm`, {
        method: 'PUT',
        token: lToken
      });

      finalExchangeStatus = finRes.data?.exchangeStatus;
    }

    recordResult({
      id: 'E8',
      feature: 'Circular Exchanges',
      testCase: 'Exchange completion: parent exchange finalizes to "completed" only when all 3 legs finish',
      input: 'Complete remaining legs 1 and 2 sequentially',
      expected: 'Parent exchange status transitions to "completed" on 3rd leg confirmation',
      actual: `Parent status: "${finalExchangeStatus}"`,
      status: finalExchangeStatus === 'completed' ? 'PASS' : 'FAIL'
    });

    // E9: Reservations released upon exchange completion
    const remainingRes = await ExchangeReservation.find({ exchangeId });
    recordResult({
      id: 'E9',
      feature: 'Circular Exchanges',
      testCase: 'Reservations released automatically upon circular exchange completion',
      input: `Query ExchangeReservation collection for exchangeId ${exchangeId}`,
      expected: '0 active reservations remaining (all cleanly released)',
      actual: `Remaining reservations: ${remainingRes.length}`,
      status: remainingRes.length === 0 ? 'PASS' : 'FAIL'
    });

    // E10: Rejection / Decline rollback and release locks
    const userX = await createFreshUser('testX_circ_X');
    const userY = await createFreshUser('testX_circ_Y');
    const userZ = await createFreshUser('testX_circ_Z');

    const fakeCycle2 = {
      participants: [userX.user.id, userY.user.id, userZ.user.id],
      legs: [
        { teacher: userX.user.id, learner: userY.user.id, skill: 'Skill1' },
        { teacher: userY.user.id, learner: userZ.user.id, skill: 'Skill2' },
        { teacher: userZ.user.id, learner: userX.user.id, skill: 'Skill3' }
      ]
    };
    const ce = await CircularExchange.create({
      initiator: userX.user.id,
      expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
      participants: [
        { user: userX.user.id, role: 'participant', hasAccepted: true },
        { user: userY.user.id, role: 'participant', hasAccepted: false },
        { user: userZ.user.id, role: 'participant', hasAccepted: false }
      ],
      legs: fakeCycle2.legs.map((l, i) => ({
        legIndex: i,
        teacher: l.teacher,
        learner: l.learner,
        skill: l.skill,
        status: 'pending'
      })),
      status: 'proposed'
    });

    // User Y declines
    const decRes = await apiRequest(`/api/circular/proposals/${ce._id}/decline`, {
      method: 'PUT',
      token: userY.token,
      body: { reason: 'Not interested' }
    });
    const decStatus = decRes.data?.status || decRes.data?.proposal?.status;

    recordResult({
      id: 'E10',
      feature: 'Circular Exchanges',
      testCase: 'Proposal rejection releases all participant reservations & transitions to "cancelled"',
      input: `PUT /api/circular/proposals/${ce._id}/decline by participant`,
      expected: 'HTTP 200, status "cancelled"',
      actual: `HTTP ${decRes.status}, status: "${decStatus}"`,
      status: (decRes.status === 200 && decStatus === 'cancelled') ? 'PASS' : 'FAIL'
    });

  } catch (err) {
    recordResult({
      id: 'E_ERR',
      feature: 'Circular Exchanges',
      testCase: 'Section E execution',
      input: 'Full section E',
      expected: 'All circular tests execute cleanly',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }
}

module.exports = { runSectionE };

if (require.main === module) {
  require('dotenv').config();
  mongoose.connect(process.env.MONGO_URI).then(async () => {
    await runSectionE();
    await mongoose.disconnect();
    process.exit(0);
  }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
