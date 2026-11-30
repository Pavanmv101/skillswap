'use strict';

const BASE_URL = 'http://localhost:5001';
const FRONTEND_URL = 'http://localhost:3001';

const results = [];

function recordResult({ id, feature, testCase, input, expected, actual, status }) {
  const item = {
    id,
    feature,
    testCase,
    input: typeof input === 'object' ? JSON.stringify(input) : String(input),
    expected: typeof expected === 'object' ? JSON.stringify(expected) : String(expected),
    actual: typeof actual === 'object' ? JSON.stringify(actual) : String(actual),
    status: status || 'PASS'
  };
  results.push(item);
  const icon = item.status === 'PASS' ? '✅' : item.status === 'MANUAL-REQUIRED' ? 'ℹ️' : item.status.includes('FIXED') ? '🔧' : '❌';
  console.log(`${icon} [${item.id}] ${item.feature} - ${item.testCase}: ${item.status}`);
  if (item.status === 'FAIL') {
    console.log(`    Expected: ${item.expected}`);
    console.log(`    Actual:   ${item.actual}`);
  }
  return item;
}

async function apiRequest(endpoint, { method = 'GET', body = null, token = null, headers = {} } = {}) {
  const url = endpoint.startsWith('http') ? endpoint : `${BASE_URL}${endpoint}`;
  const randomIp = `10.0.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200) + 1}`;
  const reqHeaders = {
    'Content-Type': 'application/json',
    'X-Forwarded-For': randomIp,
    ...headers
  };
  if (token) {
    reqHeaders['Authorization'] = `Bearer ${token}`;
  }

  const options = {
    method,
    headers: reqHeaders
  };

  if (body !== null) {
    options.body = typeof body === 'string' ? body : JSON.stringify(body);
  }

  try {
    const res = await fetch(url, options);
    let data;
    const text = await res.text();
    try {
      data = JSON.parse(text);
    } catch (_) {
      data = text;
    }
    return {
      status: res.status,
      headers: res.headers,
      ok: res.ok,
      data
    };
  } catch (err) {
    return {
      status: 0,
      ok: false,
      error: err.message
    };
  }
}

async function loginSeed(email = 'aarav@skillswap.com', password = 'password123') {
  const res = await apiRequest('/api/auth/login', {
    method: 'POST',
    body: { email, password }
  });
  if (!res.ok) {
    throw new Error(`Seed login failed for ${email}: ${JSON.stringify(res.data)}`);
  }
  return res.data;
}

async function createFreshUser(prefix = 'testX') {
  const timestamp = Date.now() + '_' + Math.floor(Math.random() * 10000);
  const email = `${prefix}_${timestamp}@example.com`;
  const password = 'Password123!';
  const name = `Test User ${timestamp}`;

  const res = await apiRequest('/api/auth/register', {
    method: 'POST',
    body: { name, email, password }
  });

  if (!res.ok) {
    throw new Error(`Fresh user creation failed: ${JSON.stringify(res.data)}`);
  }

  return {
    email,
    password,
    name,
    token: res.data.token,
    user: res.data.user
  };
}

module.exports = {
  BASE_URL,
  FRONTEND_URL,
  results,
  recordResult,
  apiRequest,
  loginSeed,
  createFreshUser
};
