# Keefie Control Plane

The team analytics dashboard for Keefie on Android. Six pages, all in plain words:

| Page | Answers |
|---|---|
| **Today** | How far this week's new installs got, what needs attention, today against this time yesterday, what is happening now |
| **Onboarding** | Every setup screen: reached, stopped, time spent; accessibility by phone brand; where installs come from |
| **Overlay** | Bubble taps, failures and why, replies used, how often each person uses it, speed, cost, by app, by person |
| **In-app** | Chats with Keefie and which screens people open |
| **Retention** | Who comes back, by joining day; active today, in 7 days and in 30 days |
| **Users** | One group per person, the last thing they did, and their steps in order |

It never shows chats, typed text, emails, phone numbers or cities. Do not add them.

## How it is built

- **Page:** Vite + React + TypeScript, plain CSS (`src/styles.css`).
- **API:** one Vercel function, `api/index.js`, bundled from `server/` by `npm run build`. Commit the bundle.
- **Data:** the backend's `/api/admin/analytics/v2` (accounts, chat, overlay calls), `/v2/events` (every app and overlay event), `/v2/live` and `/v2/truth`. PostHog only fills in time before the backend kept its own records.

| File | Job |
|---|---|
| `server/dataset.ts` | Reads the sources; decides who is real, team or excluded |
| `server/count-from.ts` | Starts everything from zero at the start moment |
| `server/visits.ts` | Turns events into bubble taps |
| `server/installs.ts` | Turns events into installs and setup steps |
| `server/board.ts` | Every number on the pages |
| `server/problems.ts` | The limits behind "What needs you". Change them here |
| `server/screens.ts` | Setup screens in order, and plain names |

## What the numbers mean

| Word | Meaning |
|---|---|
| Bubble tap | One opening of the bubble. It ends one way: reply, failed, no answer needed (Keefie asked which message, or there was nothing to answer), or closed. The four always add up to the taps. |
| Used | The reply was copied, or put in the chat box. An insert the phone says did not reach the box is not used. |
| First try | Used without asking for another reply first. |
| New install | A phone that sent `first_open`. Someone whose account is older is reinstalling, not new. |
| Stopped here | The last setup screen of someone who never reached Home. People active in the last 30 minutes are still going, not stopped. |
| People in all | On Users: people with an account, plus installs that never signed in. |
| Source: Link had no name | The Play Store answered, but the link had no `utm_source`, `utm_campaign` or `utm_content`. |
| Source: Not known | The phone sent no install source at all. |
| Usual, slowest 1 in 20 | The median and the 95th percentile. |
| Active | Did anything in the app or the bubble that day. |

Days are India days. "30 days" is the last 30 days, not the calendar month.

**Who counts:** current accounts, except `EXCLUDED_USER_IDS` and test traffic. `TEAM_USER_IDS`, internal traffic and test phones appear only under **Our team**.

**Install source** (sidebar) shows one source only, or everyone but that source, on every page. It only changes the view: nothing is deleted. "Happening now" always shows everyone. Someone from before the start counts as "Not known".

**Problems** need at least 20 people, so a few people cannot raise a false alarm.

## Starting from zero

`STARTS_AT` in `server/config.ts` is the moment counting starts. To start again later, set `COUNT_FROM` in Vercel to a later time (`2027-01-05T10:00:00+05:30`). An earlier value is ignored. Nothing is deleted. Accounts made before the start still count when they use Keefie, but never as new.

## Signing in

With Google only; there is no password. The email must be on the list in `server/auth.ts` or in `CONTROL_ALLOWED_EMAILS`. Every web address the dashboard runs on must be under **Authorized JavaScript origins** of the Google web client.

## Settings (Vercel)

| Name | Purpose |
|---|---|
| `V2_SPARKEEFY_BACKEND_URL`, `V2_SPARKEEFY_BACKEND_ADMIN_KEY` | Backend analytics (secret key) |
| `SPARKEEFY_SESSION_SECRET` | Signs the sign-in cookie (secret) |
| `CONTROL_ALLOWED_EMAILS` | Optional: more Google emails that may sign in |
| `GOOGLE_CLIENT_ID` | Optional: another Google web client |
| `TEAM_USER_IDS`, `EXCLUDED_USER_IDS` | Team accounts; accounts never counted |
| `COUNT_FROM` | Optional: a later start |
| `POSTHOG_PERSONAL_API_KEY`, `POSTHOG_PROJECT_ID`, `POSTHOG_PROJECT_API_KEY` | Older history, and marking real accounts in PostHog |

The page refreshes every 2 minutes and "Happening now" every 15 seconds. Keep it that way: faster reads go over the database's free limit.

## Develop

```bash
npm ci
npm run dev        # http://localhost:5173, needs the settings above
npm test
npm run build      # api/index.js + dist/
```

This repository is public: no keys, real names or user data in code, tests or screenshots. A merge to `main` goes live.
