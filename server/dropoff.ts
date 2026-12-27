import type { PhoneEvent } from './types';

/** Why someone left setup, as far as the app recorded it. `sure` = it recorded a problem or a no, not just that they left. */
export interface Left { far: string; why: string; sure: boolean; about: 'login' | 'accessibility' | 'back' | null }

const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const LOGIN = new Set(['StartJourney', 'PhoneLogin', 'Otp']);

/**
 * The app never asks people why they leave, so this only repeats what it recorded around the end: a failed login, a
 * no to accessibility, going back. Without any of those it says so.
 * `seen` = setup screens in the order they were first seen, `last` = the one they were on last. Events in time order.
 */
export function whyLeft(events: PhoneEvent[], seen: string[], last: string): Left {
  const far = seen[seen.length - 1] ?? last;
  const back = far !== last ? 'Went back and left. No problem was recorded' : null;
  const near = (screens: Set<string>) => screens.has(far) || screens.has(last);
  const latest = (names: string[]) => events.reduce<string | null>((a, e) => (names.includes(e.event) ? e.event : a), null);
  // Someone who had been further, then tried accessibility again and still failed, left because of that.
  const reachedFar = events.findIndex((e) => e.screen === far);
  const triedAfter = events.some((e, i) => i > reachedFar && (e.event === 'accessibility_permission_not_granted' || e.event === 'accessibility_consent_declined'));
  const signedIn = events.some((e) => e.event === 'login_completed' || e.event === 'signup_completed');

  if (near(LOGIN) && !signedIn) {
    const failed = events.filter((e) => e.event === 'auth_failed').map((e) => String(e.d.error_category ?? e.d.reason ?? 'unknown')).filter((r) => r !== 'cancelled');
    const wrong = failed.filter((r) => r === 'wrong_code').length;
    if (failed.length > 0) {
      const kind = failed[failed.length - 1];
      return {
        far, sure: true, about: 'login',
        why: wrong > 0 && wrong === failed.length ? `Typed a wrong login code ${times(wrong)}`
          : kind === 'otp_send_failed' ? 'The login code could not be sent'
            : kind === 'network' ? 'Login failed: no internet'
              : `Login failed ${times(failed.length)}${wrong > 0 ? `, ${times(wrong)} with a wrong code` : ''}`,
      };
    }
    const asked = events.filter((e) => e.event === 'signup_started').pop();
    if (last === 'Otp') return { far, sure: true, about: 'login', why: 'Asked for a login code, never finished typing it' };
    if (asked?.screen === 'StartJourney') return { far, sure: true, about: 'login', why: 'Opened Google sign-in, didn’t finish it' };
    if (far === 'PhoneLogin') return { far, sure: true, about: 'login', why: 'Got to the phone number screen, never asked for a code' };
    if (far === 'StartJourney' && !back) return { far, sure: true, about: 'login', why: 'Saw the login choices, didn’t pick one' };
  }
  if ((near(new Set(['Permissions'])) || (seen.includes('Permissions') && triedAfter)) && !events.some((e) => e.event === 'accessibility_permission_granted')) {
    const end = latest(['accessibility_consent_declined', 'accessibility_permission_not_granted', 'accessibility_settings_opened', 'accessibility_permission_cta_clicked']);
    return {
      far, sure: true, about: 'accessibility',
      why: end === 'accessibility_consent_declined' ? 'Said no to turning on accessibility'
        : end === 'accessibility_permission_not_granted' ? 'Opened Android settings, but didn’t turn accessibility on'
          : end === 'accessibility_settings_opened' ? 'Opened Android settings and never came back'
            : end ? 'Tapped Enable, but didn’t go on' : 'Never tapped Enable for accessibility',
    };
  }
  if (back) return { far, sure: false, about: 'back', why: back };
  return { far, sure: false, about: null, why: 'Left the app here. No problem was recorded' };
}
