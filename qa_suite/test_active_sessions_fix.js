'use strict';

const { spawn } = require('child_process');
const WebSocket = require('ws');
const mongoose = require('mongoose');
require('dotenv').config();

async function run() {
  await mongoose.connect(process.env.MONGO_URI);
  const User = require('../models/User');
  const SwapRequest = require('../models/SwapRequest');
  const aarav = await User.findOne({ email: 'aarav@skillswap.com' });
  const priya = await User.findOne({ email: 'priya@skillswap.com' });

  await SwapRequest.deleteMany({});
  
  const swap = await SwapRequest.create({
    fromUser: aarav._id,
    toUser: priya._id,
    offeredSkill: 'React',
    wantedSkill: 'Python',
    status: 'accepted',
    roomId: 'test-room-123',
    scheduledAt: new Date(),
    compatibilityScore: 90
  });
  console.log('Created accepted swap with scheduledAt:', swap._id);
  await mongoose.disconnect();

  const chromePort = 9338;
  const chromeProcess = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new',
    '--remote-debugging-port=' + chromePort,
    '--no-sandbox',
    '--disable-web-security'
  ]);

  let target = null;
  for (let i = 0; i < 20; i++) {
    try {
      await new Promise(r => setTimeout(r, 300));
      const res = await fetch('http://127.0.0.1:' + chromePort + '/json/new?http://localhost:3001/login', { method: 'PUT' });
      target = await res.json();
      if (target?.webSocketDebuggerUrl) break;
    } catch (_) {}
  }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(r => ws.on('open', r));

  let id = 1;
  const send = (method, params = {}) => new Promise((resolve) => {
    const curId = id++;
    const handler = (data) => {
      const msg = JSON.parse(data.toString());
      if (msg.id === curId) {
        ws.off('message', handler);
        resolve(msg.result);
      }
    };
    ws.on('message', handler);
    ws.send(JSON.stringify({ id: curId, method, params }));
  });

  const errors = [];
  ws.on('message', (d) => {
    const msg = JSON.parse(d.toString());
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push(msg.params.args.map(a => a.value || a.description).join(' '));
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(msg.params.exceptionDetails.text + ' ' + (msg.params.exceptionDetails.exception?.description || ''));
    }
  });

  await send('Page.enable');
  await send('Runtime.enable');

  // Get Aarav's JWT token
  const jwt = require('jsonwebtoken');
  const token = jwt.sign({ id: aarav._id }, process.env.JWT_SECRET || 'fallback_secret', { expiresIn: '7d' });

  await send('Page.navigate', { url: 'http://localhost:3001/login' });
  await new Promise(r => setTimeout(r, 800));

  await send('Runtime.evaluate', {
    expression: `
      localStorage.setItem('token', '${token}');
      localStorage.setItem('user', JSON.stringify({ id: '${aarav._id}', name: 'Aarav Sharma', email: 'aarav@skillswap.com', role: 'student' }));
    `
  });

  await send('Page.navigate', { url: 'http://localhost:3001/swaps' });
  await new Promise(r => setTimeout(r, 1500));

  console.log('Clicking Active Sessions tab...');
  const clickResult = await send('Runtime.evaluate', {
    expression: `
      (() => {
        const tabs = Array.from(document.querySelectorAll('.tab-btn'));
        const activeTab = tabs.find(t => t.innerText.includes('Active Sessions'));
        if (!activeTab) return 'Tab not found';
        activeTab.click();
        return 'Clicked';
      })()
    `,
    returnByValue: true
  });
  console.log('Click result:', clickResult.result?.value);

  await new Promise(r => setTimeout(r, 1000));

  const domState = await send('Runtime.evaluate', {
    expression: `
      (() => {
        const cards = document.querySelectorAll('.swap-card');
        const bodyText = document.body.innerText;
        const scheduleMeta = document.querySelector('.meta-schedule');
        return {
          cardCount: cards.length,
          scheduleText: scheduleMeta ? scheduleMeta.innerText : null,
          hasBodyText: bodyText.length > 100,
          bodySnippet: bodyText.slice(0, 300)
        };
      })()
    `,
    returnByValue: true
  });
  console.log('DOM State on Active Sessions:', JSON.stringify(domState.result?.value, null, 2));
  console.log('Captured Console/Runtime Errors:', errors);

  ws.close();
  chromeProcess.kill();
}

run().catch(console.error);
