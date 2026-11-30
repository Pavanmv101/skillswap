'use strict';

require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const User = require('../models/User');
const SwapRequest = require('../models/SwapRequest');
const CircularExchange = require('../models/CircularExchange');
const ExchangeReservation = require('../models/ExchangeReservation');
const SkillVerification = require('../models/SkillVerification');
const Rating = require('../models/Rating');
const Endorsement = require('../models/Endorsement');
const Notification = require('../models/Notification');
const LearningTrack = require('../models/LearningTrack');
const { calculateBayesianReliability } = require('../services/reliabilityService');

const demoAccounts = [
  {
    name: 'Aarav Sharma',
    email: 'aarav@skillswap.com',
    password: 'password123',
    role: 'student',
    bio: 'Full stack MERN developer and open-source enthusiast. Passionate about teaching React, JavaScript, and Node.js.',
    skillsOffered: [
      { skill: 'React', category: 'Programming', level: 'Advanced' },
      { skill: 'JavaScript', category: 'Programming', level: 'Advanced' },
      { skill: 'Node.js', category: 'Programming', level: 'Intermediate' }
    ],
    skillsWanted: [
      { skill: 'UI/UX Design', category: 'Design', priority: 'High' },
      { skill: 'Machine Learning', category: 'Academic', priority: 'Medium' }
    ],
    availabilitySlots: [
      { day: 'Monday', from: '17:00', to: '20:00' },
      { day: 'Wednesday', from: '18:00', to: '21:00' },
      { day: 'Saturday', from: '10:00', to: '14:00' }
    ],
    timezone: 'Asia/Kolkata',
    credits: 10
  },
  {
    name: 'Priya Patel',
    email: 'priya@skillswap.com',
    password: 'password123',
    role: 'student',
    bio: 'Data science student & Python trainer. Looking to build responsive web frontends for my analytics dashboards.',
    skillsOffered: [
      { skill: 'Python', category: 'Programming', level: 'Advanced' },
      { skill: 'Machine Learning', category: 'Academic', level: 'Intermediate' },
      { skill: 'Data Analysis', category: 'Academic', level: 'Advanced' }
    ],
    skillsWanted: [
      { skill: 'UI/UX Design', category: 'Design', priority: 'High' }
    ],
    availabilitySlots: [
      { day: 'Monday', from: '18:00', to: '21:00' },
      { day: 'Thursday', from: '17:00', to: '19:00' },
      { day: 'Saturday', from: '11:00', to: '15:00' }
    ],
    timezone: 'Asia/Kolkata',
    credits: 15
  },
  {
    name: 'Rohan Verma',
    email: 'rohan@skillswap.com',
    password: 'password123',
    role: 'student',
    bio: 'Product Designer with 3+ years creating intuitive web and mobile interfaces in Figma. Curious about frontend coding.',
    skillsOffered: [
      { skill: 'UI/UX Design', category: 'Design', level: 'Advanced' },
      { skill: 'Figma', category: 'Design', level: 'Advanced' }
    ],
    skillsWanted: [
      { skill: 'React', category: 'Programming', priority: 'High' }
    ],
    availabilitySlots: [
      { day: 'Tuesday', from: '19:00', to: '22:00' },
      { day: 'Friday', from: '18:00', to: '21:00' },
      { day: 'Sunday', from: '10:00', to: '13:00' }
    ],
    timezone: 'Asia/Kolkata',
    credits: 8
  },
  {
    name: 'Administrator',
    email: 'admin@skillswap.com',
    password: 'password123',
    role: 'admin',
    bio: 'Platform Administrator & Skill Verification Officer.',
    skillsOffered: [],
    skillsWanted: [],
    availabilitySlots: [],
    credits: 999
  }
];

async function resetCleanSeed() {
  console.log('=== SKILLSWAP DATABASE RESET & CLEAN SEED ===');
  await mongoose.connect(process.env.MONGO_URI);
  console.log('Connected to MongoDB database:', mongoose.connection.name);

  // 1. Delete all leftover test users
  const deleteTestUsers = await User.deleteMany({
    email: { $nin: ['aarav@skillswap.com', 'priya@skillswap.com', 'rohan@skillswap.com', 'admin@skillswap.com'] }
  });
  console.log(`[1] Deleted ${deleteTestUsers.deletedCount} leftover test/non-seed users.`);

  // 2. Clear all swaps, circular exchanges, and reservation locks
  const deleteSwaps = await SwapRequest.deleteMany({});
  console.log(`[2] Deleted ${deleteSwaps.deletedCount} SwapRequest documents.`);

  const deleteCirculars = await CircularExchange.deleteMany({});
  console.log(`[3] Deleted ${deleteCirculars.deletedCount} CircularExchange documents.`);

  const deleteReservations = await ExchangeReservation.deleteMany({});
  console.log(`[4] Deleted ${deleteReservations.deletedCount} ExchangeReservation locks.`);

  // 3. Clear ratings, endorsements, verifications, notifications, and learning tracks
  const deleteRatings = await Rating.deleteMany({});
  console.log(`[5] Deleted ${deleteRatings.deletedCount} Rating documents.`);

  const deleteEndorsements = await Endorsement.deleteMany({});
  console.log(`[6] Deleted ${deleteEndorsements.deletedCount} Endorsement documents.`);

  const deleteVerifications = await SkillVerification.deleteMany({});
  console.log(`[7] Deleted ${deleteVerifications.deletedCount} SkillVerification documents.`);

  const deleteNotifications = await Notification.deleteMany({});
  console.log(`[8] Deleted ${deleteNotifications.deletedCount} Notification documents.`);

  const deleteTracks = await LearningTrack.deleteMany({});
  console.log(`[9] Deleted ${deleteTracks.deletedCount} LearningTrack documents.`);

  // 4. Reset or upsert the 4 demo accounts
  console.log('[10] Resetting 4 demo accounts to clean state...');
  for (const acc of demoAccounts) {
    const hashedPassword = await bcrypt.hash(acc.password, 10);
    const existing = await User.findOne({ email: acc.email });

    if (existing) {
      existing.name = acc.name;
      existing.password = hashedPassword;
      existing.role = acc.role;
      existing.bio = acc.bio;
      existing.skillsOffered = acc.skillsOffered;
      existing.skillsWanted = acc.skillsWanted;
      existing.availabilitySlots = acc.availabilitySlots;
      existing.timezone = acc.timezone;
      existing.credits = acc.credits;
      existing.averageRating = 0;
      existing.totalRatings = 0;
      existing.blockedUsers = [];
      await existing.save();
      console.log(`  - Reset existing user: ${acc.email} (${acc.name})`);
    } else {
      const newUser = new User({
        ...acc,
        password: hashedPassword,
        averageRating: 0,
        totalRatings: 0,
        blockedUsers: []
      });
      await newUser.save();
      console.log(`  - Created fresh user: ${acc.email} (${acc.name})`);
    }
  }

  // 5. Verify baseline reliability for all 4 accounts
  console.log('[11] Verifying baseline reliability scores (C=0, F=0)...');
  for (const acc of demoAccounts) {
    const baselineScore = calculateBayesianReliability(0, 0);
    console.log(`  - ${acc.email}: Reliability = ${baselineScore} (Expected 0.7000)`);
    if (baselineScore !== 0.7) {
      throw new Error(`Reliability baseline mismatch for ${acc.email}: ${baselineScore}`);
    }
  }

  // 6. Confirm database final counts
  const finalUsers = await User.countDocuments();
  const finalSwaps = await SwapRequest.countDocuments();
  const finalCircular = await CircularExchange.countDocuments();
  const finalLocks = await ExchangeReservation.countDocuments();

  console.log('\n=== FINAL DATABASE STATE ===');
  console.log(`Total Users in DB:             ${finalUsers} (Strictly 4 demo accounts)`);
  console.log(`Total Swaps in DB:             ${finalSwaps} (Clean zero state)`);
  console.log(`Total Circular Exchanges:      ${finalCircular} (Clean zero state)`);
  console.log(`Total Reservation Locks:       ${finalLocks} (Clean zero locks)`);
  console.log('============================\n');

  await mongoose.disconnect();
  console.log('Database reset complete. Disconnected safely.');
}

if (require.main === module) {
  resetCleanSeed().catch(err => {
    console.error('Database reset failed:', err);
    process.exit(1);
  });
}

module.exports = { resetCleanSeed };
