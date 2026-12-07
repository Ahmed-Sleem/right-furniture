const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dashboard = fs.readFileSync(path.resolve(__dirname, '../../../runtime/dashboard.html'), 'utf8');

function assertPreviewConsultationContract(source) {
  assert.match(source, /const DASHBOARD_PREVIEW_MODE=true;/);
  assert.match(source, /Static workflow preview/);
  assert.match(source, /not a staff sign-in/);
  assert.match(source, /No live operations here\./);
  assert.match(source, /id="previewEnter"/);
  assert.match(source, /function enterPreview\(\)/);
  assert.match(source, /function leavePreview\(\)/);
  assert.doesNotMatch(source, /API\.login/);
  assert.doesNotMatch(source, /rf-admin/);
  assert.doesNotMatch(source, /localStorage/);
  assert.doesNotMatch(source, /type="password"/);
  assert.doesNotMatch(source, /function logout\(/);

  assert.match(source, /const CONSULTATION_ST=\{requested:"New request",contacting:"Contacting",follow_up:"Follow up",booked:"Call booked",closed_won:"Converted",closed_lost:"Closed"\}/);
  assert.match(source, /const NAV=\[\["overview","Overview","grid"\],\["consultations","Custom calls","phone"\]/);
  assert.match(source, /async consultations\(\)\{await wait\(\);return CONSULTATIONS\}/);
  assert.match(source, /async consultation\(id\)\{await wait\(\);return CONSULTATIONS\.find/);
  assert.match(source, /async updateConsultation\(id,patch\)/);
  assert.match(source, /async addConsultationNote\(id,body\)/);
  assert.match(source, /async function vConsultations\(\)/);
  assert.match(source, /async function vConsultation\(id\)/);
  assert.match(source, /Custom Furniture & Spaces/);

  assert.match(source, /id:"CF-1007"[\s\S]*?status:"requested"[\s\S]*?appointmentAt:null/);
  assert.match(source, /id:"CF-1004"[\s\S]*?status:"booked"[\s\S]*?appointmentAt:NOW\+2\*DAY/);
  assert.match(source, /Request ≠ booking\./);
  assert.match(source, /No call time is booked\. Set a date and time below only after staff agrees it with the customer\./);
  assert.match(source, /statusChoices=Object\.entries\(CONSULTATION_ST\)\.filter\(\(\[value\]\)=>value!="booked"\|\|value==l\.status\)/);
  assert.match(source, /if\(status=="booked"\)return toast\("Use call scheduling to book a call"\)/);
  assert.match(source, /id="lbs">Save booked call/);
  assert.match(source, /appointmentAt,status:"booked",followUpAt:null/);
  assert.match(source, /id="lbc">Clear booking/);
  assert.match(source, /appointmentAt:null,status:"follow_up"/);
}

test('dashboard is visibly a sample workflow, not a browser-only staff login', () => {
  assertPreviewConsultationContract(dashboard);
});

test('dashboard sample records do not contradict the fixed shipping policy', () => {
  assert.match(dashboard, /ship=1000/);
  assert.doesNotMatch(dashboard, /ship=sub>=30000\?0:450/);
  assert.match(dashboard, /<span>Fixed shipping<\/span><span>EGP 1,000<\/span>/);
});

test('Custom calls contract cannot describe a request as booked without the scheduling path', () => {
  const broken = dashboard
    .replace('Request ≠ booking.', 'Request confirmed.')
    .replace('if(status=="booked")return toast("Use call scheduling to book a call");', '')
    .replace('appointmentAt,status:"booked",followUpAt:null', 'appointmentAt:null,status:"booked",followUpAt:null');
  assert.throws(() => assertPreviewConsultationContract(broken), /booking|scheduling|appointment/i);
});
