import assert from 'node:assert/strict';
import { test } from 'node:test';
import { whyLeft } from '../server/dropoff';

const e = (event: string, screen: string | null = null, d: Record<string, unknown> = {}) => ({ id: null, install: 'i', ts: '', event, team: false, platform: 'android' as const, version: null, screen, permission: null, granted: null, d });
const why = (seen: string[], last: string, ...events: ReturnType<typeof e>[]) => { const r = whyLeft(events, seen, last); return [r.why, r.far, r.sure]; };

test('why someone left: only what the app recorded', () => {
  const bad = (r: string) => e('auth_failed', 'Otp', { error_category: r });
  const login = ['StartJourney', 'PhoneLogin', 'Otp'];
  assert.deepEqual(why(login, 'Otp', bad('wrong_code'), bad('wrong_code')), ['Typed a wrong login code twice', 'Otp', true]);
  assert.deepEqual(why(login, 'Otp', bad('wrong_code'), bad('unknown'), bad('unknown')), ['Login failed 3 times, once with a wrong code', 'Otp', true]);
  assert.equal(why(login, 'PhoneLogin', bad('otp_send_failed'))[0], 'The login code could not be sent');
  assert.equal(why(login, 'Otp', e('signup_started', 'PhoneLogin'))[0], 'Asked for a login code, never finished typing it');
  assert.equal(why(['StartJourney'], 'StartJourney', e('signup_started', 'StartJourney'))[0], 'Opened Google sign-in, didn’t finish it');
  assert.equal(why(['StartJourney'], 'StartJourney')[0], 'Saw the login choices, didn’t pick one');
  assert.equal(why(['StartJourney', 'PhoneLogin'], 'StartJourney')[0], 'Got to the phone number screen, never asked for a code');
  // A login problem that was solved is not why they left later.
  assert.deepEqual(why([...login, 'NotificationPermission'], 'NotificationPermission', bad('wrong_code'), e('login_completed')), ['Left the app here. No problem was recorded', 'NotificationPermission', false]);

  const perm = (...x: string[]) => why(['Welcome', 'Permissions'], 'Permissions', ...x.map((n) => e(n, 'Permissions')))[0];
  assert.equal(perm(), 'Never tapped Enable for accessibility');
  assert.equal(perm('accessibility_permission_cta_clicked', 'accessibility_consent_declined'), 'Said no to turning on accessibility');
  assert.equal(perm('accessibility_consent_declined', 'accessibility_settings_opened', 'accessibility_permission_not_granted'), 'Opened Android settings, but didn’t turn accessibility on');
  assert.equal(perm('accessibility_permission_cta_clicked', 'accessibility_settings_opened'), 'Opened Android settings and never came back');
  assert.equal(perm('accessibility_permission_granted'), 'Left the app here. No problem was recorded');

  // Had been past it, came back to it, tried again and failed: that is why they left.
  assert.equal(why(['Permissions', 'YourAvatar'], 'YourName', e('screen_viewed', 'YourAvatar'), e('accessibility_permission_not_granted', 'Permissions'))[0], 'Opened Android settings, but didn’t turn accessibility on');
  assert.equal(why(['Permissions', 'YourAvatar'], 'YourName', e('accessibility_permission_not_granted', 'Permissions'), e('screen_viewed', 'YourAvatar'))[0], 'Went back and left. No problem was recorded');

  assert.deepEqual(why(['Welcome', 'MeetKeefie', 'TryKeefie'], 'Welcome'), ['Went back and left. No problem was recorded', 'TryKeefie', false]);
  assert.deepEqual(why(['Welcome'], 'Welcome'), ['Left the app here. No problem was recorded', 'Welcome', false]);
});
