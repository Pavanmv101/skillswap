'use strict';

const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { recordResult, apiRequest, loginSeed, createFreshUser } = require('./qa_helper');
const User = require('../models/User');

async function runSectionA() {
  console.log('\n==================================================');
  console.log('--- SECTION A: AUTH & SESSION TESTING ---');
  console.log('==================================================\n');

  // A1: Register valid -> 201, token, no password in the response
  try {
    const timestamp = Date.now();
    const email = `testX_valid_${timestamp}@example.com`;
    const res = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: { name: 'Valid User', email, password: 'Password123!' }
    });

    const hasToken = !!res.data?.token;
    const noPassword = res.data?.user && res.data.user.password === undefined;
    const is201 = res.status === 201;

    recordResult({
      id: 'A1',
      feature: 'Auth & Session',
      testCase: 'Register valid credentials',
      input: { name: 'Valid User', email, password: '[REDACTED]' },
      expected: 'HTTP 201, JWT token returned, no password field in response',
      actual: `HTTP ${res.status}, tokenPresent: ${hasToken}, passwordPresent: ${!noPassword}`,
      status: (is201 && hasToken && noPassword) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'A1',
      feature: 'Auth & Session',
      testCase: 'Register valid credentials',
      input: 'Valid user payload',
      expected: 'HTTP 201 with token',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // A2: Register duplicate email -> 400
  try {
    const res = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: { name: 'Duplicate User', email: 'aarav@skillswap.com', password: 'Password123!' }
    });

    recordResult({
      id: 'A2',
      feature: 'Auth & Session',
      testCase: 'Register duplicate email',
      input: { email: 'aarav@skillswap.com' },
      expected: 'HTTP 400 with "Email already registered"',
      actual: `HTTP ${res.status}: ${JSON.stringify(res.data?.message || res.data)}`,
      status: res.status === 400 && /already registered/i.test(res.data?.message) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'A2',
      feature: 'Auth & Session',
      testCase: 'Register duplicate email',
      input: { email: 'aarav@skillswap.com' },
      expected: 'HTTP 400',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // A3: Register missing fields (name, email, or password) -> 400
  try {
    const resNoPass = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: { name: 'No Pass', email: 'nopass@example.com' }
    });
    const resNoEmail = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: { name: 'No Email', password: 'Password123!' }
    });
    const resNoName = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: { email: 'noname@example.com', password: 'Password123!' }
    });

    const all400 = resNoPass.status === 400 && resNoEmail.status === 400 && resNoName.status === 400;
    recordResult({
      id: 'A3',
      feature: 'Auth & Session',
      testCase: 'Register with missing fields (name, email, or password)',
      input: 'Payloads missing name, email, or password',
      expected: 'HTTP 400 for each missing field',
      actual: `Missing pass: ${resNoPass.status}, missing email: ${resNoEmail.status}, missing name: ${resNoName.status}`,
      status: all400 ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'A3',
      feature: 'Auth & Session',
      testCase: 'Register with missing fields',
      input: 'Missing fields',
      expected: 'HTTP 400',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // A4: Register invalid email format -> 400
  try {
    const res = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: { name: 'Bad Email', email: 'not-an-email', password: 'Password123!' }
    });
    // Let's check status: whether validation catches bad email or server handles it
    recordResult({
      id: 'A4',
      feature: 'Auth & Session',
      testCase: 'Register invalid email format',
      input: { email: 'not-an-email' },
      expected: 'HTTP 400 validation error',
      actual: `HTTP ${res.status}: ${JSON.stringify(res.data?.message || res.data)}`,
      status: res.status === 400 ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'A4',
      feature: 'Auth & Session',
      testCase: 'Register invalid email format',
      input: { email: 'not-an-email' },
      expected: 'HTTP 400',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // A5: Register empty / whitespace fields
  try {
    const res = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: { name: '   ', email: '   ', password: '' }
    });
    recordResult({
      id: 'A5',
      feature: 'Auth & Session',
      testCase: 'Register empty/whitespace fields',
      input: { name: '   ', email: '   ', password: '' },
      expected: 'HTTP 400 "All fields are required"',
      actual: `HTTP ${res.status}: ${JSON.stringify(res.data?.message || res.data)}`,
      status: res.status === 400 ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'A5',
      feature: 'Auth & Session',
      testCase: 'Register empty/whitespace fields',
      input: 'Empty fields',
      expected: 'HTTP 400',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // A6: Passwords stored as bcrypt hashes in database
  try {
    // Check User model in DB via direct mongoose query or inspect seed user
    const dbUser = await User.findOne({ email: 'aarav@skillswap.com' }).select('+password');
    const isBcrypt = dbUser && dbUser.password && /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(dbUser.password);
    const notPlainText = dbUser && dbUser.password !== 'password123';

    recordResult({
      id: 'A6',
      feature: 'Auth & Session',
      testCase: 'Password stored as bcrypt hash in DB',
      input: 'Database inspection for aarav@skillswap.com',
      expected: 'Password matches bcrypt pattern $2[aby]$10$... and is not plaintext',
      actual: `Hash format valid: ${isBcrypt}, Plaintext absent: ${notPlainText}`,
      status: (isBcrypt && notPlainText) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'A6',
      feature: 'Auth & Session',
      testCase: 'Password stored as bcrypt hash in DB',
      input: 'DB query',
      expected: 'Bcrypt hash verified',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // A7: Login valid credentials -> 200, token, user
  try {
    const res = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { email: 'aarav@skillswap.com', password: 'password123' }
    });
    const hasToken = !!res.data?.token;
    const hasUser = !!res.data?.user?.email;
    const noPassword = res.data?.user?.password === undefined;

    recordResult({
      id: 'A7',
      feature: 'Auth & Session',
      testCase: 'Login with valid credentials',
      input: { email: 'aarav@skillswap.com', password: '[REDACTED]' },
      expected: 'HTTP 200, JWT token returned, user object returned without password',
      actual: `HTTP ${res.status}, tokenPresent: ${hasToken}, userEmail: ${res.data?.user?.email}, passwordExcluded: ${noPassword}`,
      status: (res.status === 200 && hasToken && hasUser && noPassword) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'A7',
      feature: 'Auth & Session',
      testCase: 'Login with valid credentials',
      input: 'Valid credentials',
      expected: 'HTTP 200',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // A8: Login wrong password -> 400 (generic error, no enumeration)
  try {
    const res = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { email: 'aarav@skillswap.com', password: 'WrongPassword999!' }
    });
    recordResult({
      id: 'A8',
      feature: 'Auth & Session',
      testCase: 'Login with wrong password',
      input: { email: 'aarav@skillswap.com', password: 'WrongPassword999!' },
      expected: 'HTTP 400 with generic message "Invalid email or password"',
      actual: `HTTP ${res.status}: ${JSON.stringify(res.data?.message)}`,
      status: res.status === 400 && res.data?.message === 'Invalid email or password' ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'A8',
      feature: 'Auth & Session',
      testCase: 'Login with wrong password',
      input: 'Wrong password',
      expected: 'HTTP 400',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // A9: Login unknown email -> 400 (generic error, identical to wrong password)
  try {
    const res = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { email: 'nonexistent_user_99999@skillswap.com', password: 'password123' }
    });
    recordResult({
      id: 'A9',
      feature: 'Auth & Session',
      testCase: 'Login with unknown email (no user enumeration)',
      input: { email: 'nonexistent_user_99999@skillswap.com' },
      expected: 'HTTP 400 with generic message "Invalid email or password"',
      actual: `HTTP ${res.status}: ${JSON.stringify(res.data?.message)}`,
      status: res.status === 400 && res.data?.message === 'Invalid email or password' ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'A9',
      feature: 'Auth & Session',
      testCase: 'Login with unknown email',
      input: 'Unknown email',
      expected: 'HTTP 400',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // A10: Login empty body -> 400
  try {
    const res = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: {}
    });
    recordResult({
      id: 'A10',
      feature: 'Auth & Session',
      testCase: 'Login with empty body',
      input: '{}',
      expected: 'HTTP 400 validation error',
      actual: `HTTP ${res.status}: ${JSON.stringify(res.data?.message)}`,
      status: res.status === 400 ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'A10',
      feature: 'Auth & Session',
      testCase: 'Login with empty body',
      input: '{}',
      expected: 'HTTP 400',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // A11: Protected routes with no token -> 401
  try {
    const res = await apiRequest('/api/profile/me');
    recordResult({
      id: 'A11',
      feature: 'Auth & Session',
      testCase: 'Protected route with no token',
      input: 'GET /api/profile/me without Authorization header',
      expected: 'HTTP 401 "Not authorized, no token"',
      actual: `HTTP ${res.status}: ${JSON.stringify(res.data?.message)}`,
      status: res.status === 401 && /no token/i.test(res.data?.message) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'A11',
      feature: 'Auth & Session',
      testCase: 'Protected route with no token',
      input: 'No token',
      expected: 'HTTP 401',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // A12: Protected routes with malformed token -> 401
  try {
    const res = await apiRequest('/api/profile/me', { token: 'invalid_malformed_token_12345' });
    recordResult({
      id: 'A12',
      feature: 'Auth & Session',
      testCase: 'Protected route with malformed token',
      input: 'Authorization: Bearer invalid_malformed_token_12345',
      expected: 'HTTP 401 "Not authorized, token invalid"',
      actual: `HTTP ${res.status}: ${JSON.stringify(res.data?.message)}`,
      status: res.status === 401 && /token invalid/i.test(res.data?.message) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'A12',
      feature: 'Auth & Session',
      testCase: 'Protected route with malformed token',
      input: 'Malformed token',
      expected: 'HTTP 401',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // A13: Protected routes with tampered token -> 401
  try {
    const validToken = (await loginSeed()).token;
    const parts = validToken.split('.');
    const tamperedPayload = Buffer.from(JSON.stringify({ id: '6ae55ba9a5188fee333ff3ff', exp: 9999999999 })).toString('base64');
    const tamperedToken = `${parts[0]}.${tamperedPayload}.${parts[2]}`;

    const res = await apiRequest('/api/profile/me', { token: tamperedToken });
    recordResult({
      id: 'A13',
      feature: 'Auth & Session',
      testCase: 'Protected route with tampered token (signature mismatch)',
      input: 'Tampered JWT payload with forged admin ID',
      expected: 'HTTP 401 "Not authorized, token invalid"',
      actual: `HTTP ${res.status}: ${JSON.stringify(res.data?.message)}`,
      status: res.status === 401 && /token invalid/i.test(res.data?.message) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'A13',
      feature: 'Auth & Session',
      testCase: 'Protected route with tampered token',
      input: 'Tampered token',
      expected: 'HTTP 401',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // A14: Protected routes with expired token -> 401
  try {
    // Generate token with exp in the past
    const expiredToken = jwt.sign(
      { id: '6ae55ba9a5188fee333ff3de', exp: Math.floor(Date.now() / 1000) - 3600 },
      process.env.JWT_SECRET || 'skillswap_dev_jwt_secret_key_2024'
    );
    const res = await apiRequest('/api/profile/me', { token: expiredToken });
    recordResult({
      id: 'A14',
      feature: 'Auth & Session',
      testCase: 'Protected route with expired token',
      input: 'JWT with exp in past (-1 hour)',
      expected: 'HTTP 401 "Not authorized, token invalid"',
      actual: `HTTP ${res.status}: ${JSON.stringify(res.data?.message)}`,
      status: res.status === 401 && /token invalid/i.test(res.data?.message) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'A14',
      feature: 'Auth & Session',
      testCase: 'Protected route with expired token',
      input: 'Expired token',
      expected: 'HTTP 401',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // A15: NoSQL injection in login body ({"email": {"$gt": ""}}) -> 400
  try {
    const res = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { email: { $gt: '' }, password: 'password123' }
    });
    recordResult({
      id: 'A15',
      feature: 'Auth & Session',
      testCase: 'NoSQL injection attack in login ({"$gt":""})',
      input: '{"email":{"$gt":""},"password":"password123"}',
      expected: 'HTTP 400 "Name, email, and password must be strings"',
      actual: `HTTP ${res.status}: ${JSON.stringify(res.data?.message)}`,
      status: res.status === 400 ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'A15',
      feature: 'Auth & Session',
      testCase: 'NoSQL injection attack in login',
      input: 'NoSQL injection body',
      expected: 'HTTP 400',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // A16: Mass assignment during registration (sending role: "admin")
  try {
    const timestamp = Date.now();
    const email = `testX_massadmin_${timestamp}@example.com`;
    const res = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: { name: 'Hacker', email, password: 'Password123!', role: 'admin' }
    });
    const assignedRole = res.data?.user?.role;
    // Check in DB as well
    const dbUser = await User.findOne({ email });
    const isStudent = dbUser && dbUser.role === 'student' && assignedRole === 'student';

    recordResult({
      id: 'A16',
      feature: 'Auth & Session',
      testCase: 'Mass assignment attack: role "admin" on register',
      input: { email, role: 'admin' },
      expected: 'Role defaults to "student" (admin ignored)',
      actual: `Response role: ${assignedRole}, DB role: ${dbUser?.role}`,
      status: isStudent ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'A16',
      feature: 'Auth & Session',
      testCase: 'Mass assignment attack: role "admin" on register',
      input: 'role: admin',
      expected: 'Ignored',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // A17: Mass assignment during profile update (sending role: "admin", reliabilityScore: 1.0)
  try {
    const testUser = await createFreshUser('testX_profile_mass');
    const res = await apiRequest('/api/profile/me', {
      method: 'PUT',
      token: testUser.token,
      body: {
        role: 'admin',
        reliabilityScore: 1.0,
        completedExchanges: 99,
        failedExchanges: 0,
        isVerified: true
      }
    });

    const dbUser = await User.findById(testUser.user.id);
    const roleSafe = dbUser.role === 'student';
    const relSafe = dbUser.reliabilityScore !== 1.0;
    const verifiedSafe = !dbUser.isVerified;

    recordResult({
      id: 'A17',
      feature: 'Auth & Session',
      testCase: 'Mass assignment attack on profile update',
      input: { role: 'admin', reliabilityScore: 1.0, isVerified: true },
      expected: 'Privileged fields ignored; user cannot self-promote to admin or fabricate metrics',
      actual: `Role: ${dbUser.role}, reliabilityScore: ${dbUser.reliabilityScore}, isVerified: ${dbUser.isVerified}`,
      status: (roleSafe && relSafe && verifiedSafe) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'A17',
      feature: 'Auth & Session',
      testCase: 'Mass assignment attack on profile update',
      input: 'Privileged fields',
      expected: 'Ignored',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // A18: Axios interceptor and timeout configuration check
  try {
    const fs = require('fs');
    const axiosFile = fs.readFileSync('/Users/pavanmv/Downloads/backend/frontend/src/api/axios.js', 'utf8');
    const hasTimeout = /timeout:\s*15000/.test(axiosFile);
    const hasAuthInterceptor = /Authorization.*Bearer/.test(axiosFile) || /headers\['Authorization'\]/.test(axiosFile) || /config\.headers\.Authorization/.test(axiosFile);
    const hasReadableTimeout = /timeout of 15000ms exceeded/i.test(axiosFile) || /ECONNABORTED/i.test(axiosFile) || /Connection timed out/i.test(axiosFile);

    recordResult({
      id: 'A18',
      feature: 'Auth & Session',
      testCase: 'Axios interceptor, 15s timeout & user-friendly error formatting',
      input: 'frontend/src/api/axios.js source analysis',
      expected: 'timeout: 15000, JWT Bearer interceptor, readable ECONNABORTED timeout message',
      actual: `timeout15s: ${hasTimeout}, interceptor: ${hasAuthInterceptor}, friendlyError: ${hasReadableTimeout}`,
      status: (hasTimeout && hasAuthInterceptor && hasReadableTimeout) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'A18',
      feature: 'Auth & Session',
      testCase: 'Axios interceptor and timeout check',
      input: 'axios.js',
      expected: 'Configured',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }

  // A19: Rate limiting behaviour verification
  try {
    const fs = require('fs');
    const authRoutesFile = fs.readFileSync('/Users/pavanmv/Downloads/backend/routes/authRoutes.js', 'utf8');
    const serverFile = fs.readFileSync('/Users/pavanmv/Downloads/backend/server.js', 'utf8');

    const hasAuthLimiter = /rateLimit\(\{/.test(authRoutesFile);
    const windowMatch = authRoutesFile.match(/windowMs:\s*([^,\n]+)/);
    const maxMatch = authRoutesFile.match(/max:\s*(\d+)/);
    const hasSocketLimiter = /socket\._rateLimiters/.test(serverFile);

    recordResult({
      id: 'A19',
      feature: 'Auth & Session',
      testCase: 'Rate limiting architecture inspection',
      input: 'authRoutes.js & server.js inspection',
      expected: 'HTTP auth rate limiter (express-rate-limit) + Socket.IO signaling rate limiters configured',
      actual: `HTTP limiter present (windowMs: ${windowMatch ? windowMatch[1].trim() : 'N/A'}, max: ${maxMatch ? maxMatch[1] : 'N/A'}), Socket.IO event limiter: ${hasSocketLimiter}`,
      status: (hasAuthLimiter && hasSocketLimiter) ? 'PASS' : 'FAIL'
    });
  } catch (err) {
    recordResult({
      id: 'A19',
      feature: 'Auth & Session',
      testCase: 'Rate limiting check',
      input: 'Rate limiting inspect',
      expected: 'Documented',
      actual: `Exception: ${err.message}`,
      status: 'FAIL'
    });
  }
}

module.exports = { runSectionA };

if (require.main === module) {
  require('dotenv').config();
  mongoose.connect(process.env.MONGO_URI).then(async () => {
    await runSectionA();
    await mongoose.disconnect();
    process.exit(0);
  }).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
