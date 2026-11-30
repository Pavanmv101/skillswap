'use strict';

const mongoose = require('mongoose');
const { recordResult, apiRequest, loginSeed, createFreshUser } = require('./qa_helper');
const SwapRequest = require('../models/SwapRequest');

async function runSectionD() {
  console.log('\n==================================================');
  console.log('--- SECTION D: DIRECT SWAPS TESTING ---');
  console.log('==================================================\n');

  let userA, userB, userOutsider;
  try {
    userA = await createFreshUser('testX_swap_A');
    userB = await createFreshUser('testX_swap_B');
    userOutsider = await createFreshUser('testX_swap_out');

    // D1: Create valid swap request -> 201 pending
    const resD1 = await apiRequest('/api/swap', {
      method: 'POST',
      token: userA.token,
      body: {
        toUser: userB.user.id,
        offeredSkill: 'TypeScript Programming',
        wantedSkill: 'GraphQL APIs'
      }
    });

    const is201 = resD1.status === 201;
    const isPending = resD1.data?.status === 'pending';
    const swapId = resD1.data?._id;

    recordResult({
      id: 'D1',
      feature: 'Direct Swaps',
      testCase: 'Create valid swap request (offeredSkill/wantedSkill)',
      input: { toUser: userB.user.id, offeredSkill: 'TypeScript Programming', wantedSkill: 'GraphQL APIs' },
      expected: 'HTTP 201, status "pending"',
      actual: `HTTP ${resD1.status}, status: "${resD1.data?.status}", swapId: ${swapId}`,
      status: (is201 && isPending && swapId) ? 'PASS' : 'FAIL'
    });

    // D2: Request to self blocked -> 400
    const resD2 = await apiRequest('/api/swap', {
      method: 'POST',
      token: userA.token,
      body: {
        toUser: userA.user.id,
        offeredSkill: 'TypeScript Programming',
        wantedSkill: 'GraphQL APIs'
      }
    });
    recordResult({
      id: 'D2',
      feature: 'Direct Swaps',
      testCase: 'Request to self blocked',
      input: { toUser: userA.user.id },
      expected: 'HTTP 400 "You cannot propose a skill swap with yourself"',
      actual: `HTTP ${resD2.status}: ${JSON.stringify(resD2.data?.message)}`,
      status: resD2.status === 400 && /yourself/i.test(resD2.data?.message) ? 'PASS' : 'FAIL'
    });

    // D3: Request to non-existent user -> 404
    const fakeId = new mongoose.Types.ObjectId().toString();
    const resD3 = await apiRequest('/api/swap', {
      method: 'POST',
      token: userA.token,
      body: {
        toUser: fakeId,
        offeredSkill: 'TypeScript Programming',
        wantedSkill: 'GraphQL APIs'
      }
    });
    recordResult({
      id: 'D3',
      feature: 'Direct Swaps',
      testCase: 'Request to non-existent user blocked',
      input: { toUser: fakeId },
      expected: 'HTTP 404 "Target user does not exist"',
      actual: `HTTP ${resD3.status}: ${JSON.stringify(resD3.data?.message)}`,
      status: resD3.status === 404 ? 'PASS' : 'FAIL'
    });

    // D4: Missing fields blocked -> 400
    const resD4 = await apiRequest('/api/swap', {
      method: 'POST',
      token: userA.token,
      body: {
        toUser: userB.user.id,
        offeredSkill: 'TypeScript Programming'
        // missing wantedSkill
      }
    });
    recordResult({
      id: 'D4',
      feature: 'Direct Swaps',
      testCase: 'Missing required swap fields blocked',
      input: 'Missing wantedSkill field',
      expected: 'HTTP 400 "toUser, offeredSkill, and wantedSkill are required"',
      actual: `HTTP ${resD4.status}: ${JSON.stringify(resD4.data?.message)}`,
      status: resD4.status === 400 ? 'PASS' : 'FAIL'
    });

    // D5: Duplicate pending request between same users blocked -> 400
    const resD5 = await apiRequest('/api/swap', {
      method: 'POST',
      token: userA.token,
      body: {
        toUser: userB.user.id,
        offeredSkill: 'Another Skill',
        wantedSkill: 'Another Skill 2'
      }
    });
    recordResult({
      id: 'D5',
      feature: 'Direct Swaps',
      testCase: 'Duplicate pending request between same pair blocked',
      input: 'Second request while first is pending',
      expected: 'HTTP 400 "A pending swap request already exists between you and this user"',
      actual: `HTTP ${resD5.status}: ${JSON.stringify(resD5.data?.message)}`,
      status: resD5.status === 400 && /already exists/i.test(resD5.data?.message) ? 'PASS' : 'FAIL'
    });

    // D6: Receiver sees request as incoming, sender sees as sent
    const resA = await apiRequest('/api/swap', { token: userA.token });
    const resB = await apiRequest('/api/swap', { token: userB.token });
    const userASwaps = resA.data || [];
    const userBSwaps = resB.data || [];
    const foundInA = userASwaps.some(s => s._id.toString() === swapId.toString() && s.fromUser?._id?.toString() === userA.user.id);
    const foundInB = userBSwaps.some(s => s._id.toString() === swapId.toString() && s.toUser?._id?.toString() === userB.user.id);

    recordResult({
      id: 'D6',
      feature: 'Direct Swaps',
      testCase: 'Bidirectional visibility: sender sees sent, receiver sees incoming',
      input: `GET /api/swap for userA and userB`,
      expected: 'Swap present in both sender and receiver swap lists with correct roles',
      actual: `foundInA (sent): ${foundInA}, foundInB (incoming): ${foundInB}`,
      status: (foundInA && foundInB) ? 'PASS' : 'FAIL'
    });

    // D7: Only receiver can accept or reject; sender cannot accept own request (403)
    const resSenderAccept = await apiRequest(`/api/swap/${swapId}/accept`, {
      method: 'PUT',
      token: userA.token
    });
    recordResult({
      id: 'D7',
      feature: 'Direct Swaps',
      testCase: 'Authorization: sender cannot accept their own request (403)',
      input: `PUT /api/swap/${swapId}/accept by sender userA`,
      expected: 'HTTP 403 "Not authorized to accept this request"',
      actual: `HTTP ${resSenderAccept.status}: ${JSON.stringify(resSenderAccept.data?.message)}`,
      status: resSenderAccept.status === 403 ? 'PASS' : 'FAIL'
    });

    // D8: Outsider gets 403 on accept, reject, cancel, complete
    const resOutAccept = await apiRequest(`/api/swap/${swapId}/accept`, {
      method: 'PUT',
      token: userOutsider.token
    });
    const resOutCancel = await apiRequest(`/api/swap/${swapId}/cancel`, {
      method: 'PUT',
      token: userOutsider.token
    });
    recordResult({
      id: 'D8',
      feature: 'Direct Swaps',
      testCase: 'Authorization: outsider blocked with 403 on accept & cancel',
      input: `Outsider token on /api/swap/${swapId}/accept and cancel`,
      expected: 'HTTP 403 for both operations',
      actual: `Accept: ${resOutAccept.status}, Cancel: ${resOutCancel.status}`,
      status: (resOutAccept.status === 403 && resOutCancel.status === 403) ? 'PASS' : 'FAIL'
    });

    // D9: Receiver accepts request -> 200, status becomes accepted, roomId generated
    const resAccept = await apiRequest(`/api/swap/${swapId}/accept`, {
      method: 'PUT',
      token: userB.token
    });
    const isAccepted = resAccept.data?.status === 'accepted';
    const hasRoomId = !!resAccept.data?.roomId;
    recordResult({
      id: 'D9',
      feature: 'Direct Swaps',
      testCase: 'Receiver accepts request -> status "accepted" & WebRTC roomId created',
      input: `PUT /api/swap/${swapId}/accept by userB`,
      expected: 'HTTP 200, status "accepted", roomId generated (e.g. skillswap-<id>)',
      actual: `HTTP ${resAccept.status}, status: ${resAccept.data?.status}, roomId: ${resAccept.data?.roomId}`,
      status: (resAccept.status === 200 && isAccepted && hasRoomId) ? 'PASS' : 'FAIL'
    });

    // D10: Illegal transition: accepted -> accept again -> 400
    const resReAccept = await apiRequest(`/api/swap/${swapId}/accept`, {
      method: 'PUT',
      token: userB.token
    });
    recordResult({
      id: 'D10',
      feature: 'Direct Swaps',
      testCase: 'Illegal transition: re-accepting already accepted swap blocked',
      input: `PUT /api/swap/${swapId}/accept on accepted swap`,
      expected: 'HTTP 400 "Only pending requests can be accepted"',
      actual: `HTTP ${resReAccept.status}: ${JSON.stringify(resReAccept.data?.message)}`,
      status: resReAccept.status === 400 ? 'PASS' : 'FAIL'
    });

    // D11: Complete swap request -> 200, status becomes completed
    const resComplete = await apiRequest(`/api/swap/${swapId}/complete`, {
      method: 'PUT',
      token: userA.token
    });
    const isCompleted = resComplete.data?.status === 'completed';
    recordResult({
      id: 'D11',
      feature: 'Direct Swaps',
      testCase: 'Participant marks accepted swap as completed',
      input: `PUT /api/swap/${swapId}/complete by userA`,
      expected: 'HTTP 200, status "completed", reservations released',
      actual: `HTTP ${resComplete.status}, status: ${resComplete.data?.status}`,
      status: (resComplete.status === 200 && isCompleted) ? 'PASS' : 'FAIL'
    });

    // D12: Illegal transition: completed -> accepted or pending -> blocked
    const resCompToAccept = await apiRequest(`/api/swap/${swapId}/accept`, {
      method: 'PUT',
      token: userB.token
    });
    recordResult({
      id: 'D12',
      feature: 'Direct Swaps',
      testCase: 'Illegal transition: completed swap cannot be accepted (state immutability)',
      input: `PUT /api/swap/${swapId}/accept on completed swap`,
      expected: 'HTTP 400 "Only pending requests can be accepted"',
      actual: `HTTP ${resCompToAccept.status}: ${JSON.stringify(resCompToAccept.data?.message)}`,
      status: resCompToAccept.status === 400 ? 'PASS' : 'FAIL'
    });

    // D13: Cancel flow: create new swap, sender cancels -> status "cancelled"
    const userC = await createFreshUser('testX_swap_C');
    const userD = await createFreshUser('testX_swap_D');
    const resNew = await apiRequest('/api/swap', {
      method: 'POST',
      token: userC.token,
      body: {
        toUser: userD.user.id,
        offeredSkill: 'C++ Systems',
        wantedSkill: 'Embedded Linux'
      }
    });
    const newSwapId = resNew.data?._id;

    // Receiver cannot cancel (only sender can cancel)
    const resReceiverCancel = await apiRequest(`/api/swap/${newSwapId}/cancel`, {
      method: 'PUT',
      token: userD.token
    });
    // Sender cancels successfully
    const resSenderCancel = await apiRequest(`/api/swap/${newSwapId}/cancel`, {
      method: 'PUT',
      token: userC.token,
      body: { reason: 'Schedule conflict' }
    });
    const isCancelled = resSenderCancel.data?.status === 'cancelled';

    recordResult({
      id: 'D13',
      feature: 'Direct Swaps',
      testCase: 'Cancellation authorization & status transition (pending -> cancelled)',
      input: `Receiver attempt vs Sender cancel on /api/swap/${newSwapId}/cancel`,
      expected: 'Receiver receives 403, Sender receives 200 status "cancelled"',
      actual: `Receiver cancel: ${resReceiverCancel.status}, Sender cancel: ${resSenderCancel.status}, status: ${resSenderCancel.data?.status}`,
      status: (resReceiverCancel.status === 403 && resSenderCancel.status === 200 && isCancelled) ? 'PASS' : 'FAIL'
    });

    // D14: Malformed ObjectIds return clean 400 error, not 500
    const resMalformed = await apiRequest('/api/swap/not-a-valid-objectid/accept', {
      method: 'PUT',
      token: userA.token
    });
    recordResult({
      id: 'D14',
      feature: 'Direct Swaps',
      testCase: 'Malformed ObjectId error handling (clean 400, no 500)',
      input: 'PUT /api/swap/not-a-valid-objectid/accept',
      expected: 'HTTP 400 "Invalid swap ID"',
      actual: `HTTP ${resMalformed.status}: ${JSON.stringify(resMalformed.data?.message)}`,
      status: resMalformed.status === 400 && /invalid/i.test(resMalformed.data?.message) ? 'PASS' : 'FAIL'
    });

  } catch (err) {
    recordResult({
      id: 'D_ERR',
      feature: 'Direct Swaps',
      testCase: 'Section D execution',
      input: 'Full section D',
      expected: 'Execution without crashes',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }
}

module.exports = { runSectionD };

if (require.main === module) {
  require('dotenv').config();
  mongoose.connect(process.env.MONGO_URI).then(async () => {
    await runSectionD();
    await mongoose.disconnect();
    process.exit(0);
  }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
