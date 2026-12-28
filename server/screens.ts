/** The names people read for screens, checkpoints, failure reasons, phones and install sources. */

/** Setup in app 1.3.6, in order. [screen, checkpoint number, words]. */
export const SETUP: [string, number, string][] = [
  ['IntroVideo', 1, 'Intro video'], ['SoundedBetter', 1, 'Sounded better'], ['Welcome', 1, 'Welcome'], ['MeetKeefie', 1, 'Meet Keefie'],
  ['TryKeefie', 2, 'Try Keefie'], ['FavoriteApps', 2, 'Favourite apps'],
  ['PrivacyPromise', 3, 'Privacy promise'],
  ['Permissions', 4, 'Turn on accessibility'],
  ['YourName', 5, 'Your name'], ['NiceToMeetYou', 5, 'Nice to meet you'], ['YourGender', 5, 'Your gender'], ['YourTraits', 5, 'Your traits'],
  ['YourAvatar', 5, 'Your avatar'], ['PhotoUpload', 5, 'Photo upload'],
  ['StartJourney', 6, 'Start (choose login)'], ['PhoneLogin', 6, 'Phone number'], ['Otp', 6, 'Login code'], ['FoundAccount', 6, 'Found your account'], ['WelcomeBack', 6, 'Welcome back'],
  ['NotificationPermission', 7, 'Turn on notifications'],
  ['Pledge', 8, 'Pledge'], ['FounderNote', 8, 'Founder note'],
  ['Home', 9, 'Home'],
];
export const CHECKPOINTS: Record<number, string> = {
  1: 'Intro', 2: 'Demo', 3: 'Privacy', 4: 'Accessibility', 5: 'About them', 6: 'Login', 7: 'Notifications', 8: 'Pledge', 9: 'Home',
};
/** Screens only some people see, so a drop on the one before is not a loss. */
export const SOME_PEOPLE = new Set(['PhotoUpload', 'PhoneLogin', 'Otp', 'FoundAccount', 'WelcomeBack', 'FounderNote']);
/** Setup screens of older apps, gone from 1.3.6. Shown last, and only while such installs are being counted. */
const OLD: Record<string, string> = {
  OverlayVideo: 'Bubble video', RelationshipSelect: 'Relationship', PersonName: 'Their name', GenderSelect: 'Their gender', Traits: 'Their traits',
  OnboardingQuestion: 'Question', ProfilePicture: 'Their picture', Privacy: 'Privacy',
};
/** Those screens as one line on Onboarding: seven rows for the few people still on an old app hid the real path. */
export const OLD_APP = 'OldApp';
export const setupRow = (s: string) => (s in OLD ? OLD_APP : s);
/** Adding a person inside the app opens the same screens older apps had in setup. After Home they mean "Add a person". */
export const ADD_PERSON = new Set(['AddContactFlow', 'RelationshipSelect', 'PersonName', 'GenderSelect', 'Traits', 'OnboardingQuestion', 'ProfilePicture']);
const APP: Record<string, string> = {
  AIChat: 'Chat with Keefie', Settings: 'Settings', Profile: 'Their own profile', YourInfo: 'Their own info', PeopleProfile: 'A person’s profile', AllProfiles: 'All people',
  EditPerson: 'Edit a person', CalendarFull: 'Full calendar', CalendarAddSheet: 'Add or edit an event', UpcomingEvents: 'Upcoming events', ImportChats: 'Import chats', Notifications: 'Notifications',
};
const words = (s: string) => s.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const setupIndex = new Map(SETUP.map(([s], i) => [s, i]));
export const isSetupScreen = (s: string) => setupIndex.has(s) || s in OLD;
export const setupOrder = (s: string) => setupIndex.get(s) ?? SETUP.length;
export const checkpointOf = (s: string) => SETUP[setupIndex.get(s) ?? -1]?.[1] ?? null;
export const screenName = (s: string) => s === OLD_APP ? 'Setup in the old app' : SETUP[setupIndex.get(s) ?? -1]?.[2] ?? OLD[s] ?? APP[s] ?? capital(words(s).toLowerCase());

/** Failures: the tap gave the person nothing because something went wrong. */
const FAIL: Record<string, string> = {
  slow: 'Took too long', offline: 'No internet', sleeping: 'The server was waking up', no_text: 'Couldn’t read the chat', limit: 'Limit reached',
  rate_limited: 'Too many taps at once', parse_error: 'Reply came back broken', signed_out: 'They were signed out', stale_target: 'The chat changed while waiting',
  unsupported: 'App not supported', server: 'Keefie’s server couldn’t write it',
};
const NOT_PUT: Record<string, string> = { no_message_box: 'no message box found', not_chat_app: 'they had left the chat', set_text_refused: 'the app refused the text', unknown: 'reason not known' };
export const notPutName = (r: string) => NOT_PUT[r] ?? words(r).toLowerCase();
export const failName = (r: string) => FAIL[r] ?? capital(words(r).toLowerCase());

const MAKERS: Record<string, string> = { xiaomi: 'Xiaomi', redmi: 'Xiaomi', poco: 'Xiaomi', oppo: 'Oppo', vivo: 'Vivo', iqoo: 'Vivo', oneplus: 'OnePlus', realme: 'Realme', samsung: 'Samsung', hmd: 'HMD', hmd_global: 'HMD', google: 'Google', infinix: 'Infinix' };
export const makerName = (m: string) => MAKERS[m.toLowerCase()] ?? capital(words(m));

/** The Play Store answered, but the link carried no name. 'Not known' means the phone never told us anything. */
export const NO_LINK_NAME = 'Link had no name';

export function sourceName(d: Record<string, unknown>): string {
  const s = (k: string) => (typeof d[k] === 'string' ? (d[k] as string) : '');
  if (s('install_creator')) return `Creator: ${words(s('install_creator'))}`;
  if (s('install_campaign')) return `Campaign: ${words(s('install_campaign'))}`;
  const source = s('install_source').toLowerCase();
  if (source === 'google-play' || source === 'organic') return 'Play Store';
  return source ? capital(words(source)) : NO_LINK_NAME;
}
