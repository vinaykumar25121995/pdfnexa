import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdfnexa-api-test-'));
process.env.PDFNEXA_DATA_DIR = tmpDir;
process.env.PDFNEXA_ADMIN_PASSWORD = 'TestAdminPass_OnlyForUnitTest';

const require = createRequire(import.meta.url);
const app = require('../dist/server.js').default;

function startServer() {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('backend health, unlimited online access, admin offline pass, auth + OTP, documents, and offline AI work', async () => {
  const { server, baseUrl } = await startServer();
  try {
    const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.service, 'PDFNexa Backend API');
    assert.equal(health.slogan, 'Next-generation PDF platform');

    const devId = `test-dev-${Date.now()}`;
    const q1 = await fetch(`${baseUrl}/api/quota/status?deviceId=${devId}`).then((r) => r.json());
    assert.equal(q1.unlimited, true);
    assert.equal(q1.freeOnline, true);

    const anyToolUse = await fetch(`${baseUrl}/api/quota/consume`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId: devId, tool: 'edit-text' }),
    }).then((r) => r.json());
    assert.equal(anyToolUse.allowed, true);
    assert.equal(anyToolUse.unlimited, true);

    // Register & Verify OTP
    const email = `vinay_${Date.now()}@pdfnexa.test`;
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, name: 'Vinay', password: 'password123' }),
    }).then((r) => r.json());
    assert.ok(reg.token);
    assert.ok(reg.devOtpPreview);

    // Regular user cannot fetch offline admin pass
    const userPassRes = await fetch(`${baseUrl}/api/admin/offline-pass`, {
      headers: { Authorization: `Bearer ${reg.token}` },
    });
    assert.equal(userPassRes.status, 403);

    // Admin login succeeds & issues offlineLicenseToken
    const admLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'vinay22y95@gmail.com', password: 'TestAdminPass_OnlyForUnitTest' }),
    }).then((r) => r.json());
    assert.ok(admLogin.offlineLicenseToken);
    assert.equal(admLogin.user.offlineAllowed, true);

    const ver = await fetch(`${baseUrl}/api/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, code: reg.devOtpPreview }),
    }).then((r) => r.json());
    assert.equal(ver.verified, true);

    // Document library create + list
    const docRes = await fetch(`${baseUrl}/api/documents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${reg.token}` },
      body: JSON.stringify({ title: 'Contract.pdf', folder: 'Work', tags: ['legal'], sizeBytes: 42000 }),
    }).then((r) => r.json());
    assert.equal(docRes.document.title, 'Contract.pdf');

    const docsList = await fetch(`${baseUrl}/api/documents`, {
      headers: { Authorization: `Bearer ${reg.token}` },
    }).then((r) => r.json());
    assert.equal(docsList.documents.length, 1);

    // AI Analyzer
    const aiRes = await fetch(`${baseUrl}/api/ai/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'Invoice #1024 from Acme Corp. Total amount due is $450.00. Contact billing@acme.example for support.',
        question: 'What is the total amount and contact email?',
      }),
    }).then((r) => r.json());
    assert.ok(aiRes.answer.includes('$450.00'));
    assert.ok(aiRes.extracted.emails.includes('billing@acme.example'));
  } finally {
    await new Promise((r) => server.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
