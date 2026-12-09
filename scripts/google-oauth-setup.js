'use strict';

/**
 * توليد Refresh Token لحساب Google مرة واحدة.
 * التشغيل: node scripts/google-oauth-setup.js
 * ثم سجّل الدخول بحساب الشركة ووافق على الصلاحيات.
 * النتيجة تُحفظ في credentials-google-oauth.json (مستثنى من git).
 */

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');
const { exec } = require('node:child_process');

const PORT = 53682;
const REDIRECT = `http://127.0.0.1:${PORT}`;
const SCOPE = 'https://www.googleapis.com/auth/drive';
const CRED_FILE = path.join(__dirname, '..', 'credentials-google-oauth.json');

const creds = JSON.parse(fs.readFileSync(CRED_FILE, 'utf8'));
if (!creds.client_id || !creds.client_secret) {
  console.error('credentials-google-oauth.json ينقصه client_id أو client_secret.');
  process.exit(1);
}

const verifier = crypto.randomBytes(48).toString('base64url');
const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
const state = crypto.randomBytes(16).toString('hex');

const authUrl = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
  client_id: creds.client_id,
  redirect_uri: REDIRECT,
  response_type: 'code',
  scope: SCOPE,
  access_type: 'offline',
  prompt: 'consent',
  state,
  code_challenge: challenge,
  code_challenge_method: 'S256',
  login_hint: 'baanazi@sraco.com.sa',
}).toString();

console.log('افتح الرابط التالي وسجّل الدخول بحساب الشركة baanazi@sraco.com.sa:');
console.log(authUrl);

exec(`start "" "${authUrl}"`, () => { /* المتصفح قد لا يفتح تلقائياً، الرابط أعلاه كافٍ */ });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, REDIRECT);
  if (url.pathname !== '/') { res.writeHead(404); res.end(); return; }
  const err = url.searchParams.get('error');
  const code = url.searchParams.get('code');
  const gotState = url.searchParams.get('state');

  if (err || !code || gotState !== state) {
    res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<h3 dir="rtl">فشل التفويض: ${err || 'رمز غير صالح'}</h3>`);
    console.error('فشل التفويض:', err || 'missing code / state mismatch');
    server.close();
    process.exitCode = 1;
    return;
  }

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: creds.client_id,
        client_secret: creds.client_secret,
        redirect_uri: REDIRECT,
        code_verifier: verifier,
      }),
    });
    const data = await tokenRes.json();
    if (!tokenRes.ok || !data.refresh_token) {
      throw new Error(data.error_description || data.error || `HTTP ${tokenRes.status}`);
    }
    creds.refresh_token = data.refresh_token;
    creds.saved_at = new Date().toISOString();
    fs.writeFileSync(CRED_FILE, JSON.stringify(creds, null, 2) + '\n');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<h3 dir="rtl">تم الربط بنجاح. يمكنك إغلاق هذه الصفحة.</h3>');
    console.log('تم حفظ refresh_token في credentials-google-oauth.json');
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<h3 dir="rtl">تعذر إتمام الربط.</h3>');
    console.error('تعذر إتمام الربط:', e.message);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`في انتظار الموافقة على ${REDIRECT} ...`);
});
