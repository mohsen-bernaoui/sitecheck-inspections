# SiteCheck

![SiteCheck: offline first.](docs/banner.gif)

[![CI](https://github.com/mohsen-bernaoui/sitecheck-inspections/actions/workflows/ci.yml/badge.svg)](https://github.com/mohsen-bernaoui/sitecheck-inspections/actions/workflows/ci.yml)

Site safety inspections that work with no signal. A React Native app for inspectors, on a NestJS and PostgreSQL API.

Inspections happen in basements, plant rooms and warehouses. SiteCheck saves every tap on the phone first and
sends it later. When two people changed the same thing, it asks instead of letting the last one win.

| Offline | Two people, one note | A fix from a past defect |
| --- | --- | --- |
| ![An item list with changes held on the phone](docs/offline.png) | ![Both versions of a note, with a choice between them](docs/conflict.png) | ![A suggested fix taken from similar past defects](docs/suggestion.png) |

| Sign in | Inspections | Dark theme |
| --- | --- | --- |
| ![Sign-in screen](docs/sign-in.png) | ![List of inspections with their results](docs/inspections.png) | ![An inspection in the dark theme](docs/inspection-dark.png) |

Taken by a script on the Android emulator with the demo data.

## What it does

- Start an inspection from a checklist, mark each item OK or defect, add notes, severity and photos, all offline.
- Sync when a connection returns. The bar at the top always says what is still only on the phone.
- Resolve a conflict field by field, seeing both versions and who wrote the other one.
- Ask what was done about similar defects before.
- Share the inspection as a PDF. It says so if anything had not been sent yet.

## The parts worth reading

**No silent overwrite.** The server merges each field against what the phone saw before changing it. A field
only one person touched is applied; a field both changed goes back to the person.
[`merge.ts`](server/src/sync/merge.ts) · [the protocol](docs/SYNC.md)

**A lost reply does not turn into a false conflict.** The server may save a change and the answer never arrive.
The phone resends exactly what it sent the first time, then sends newer edits on top.
[`store.ts`](app/lib/sync/store.ts) · [tests with two phones](app/lib/sync/sync.test.ts)

**Search by meaning, on your own server.** A small language model turns each defect into a vector, stored in
PostgreSQL with pgvector. On 18 descriptions worded differently from the past defect they refer to, it ranked
the right one first 16 times; matching shared words managed 4. The [model card](MODEL_CARD.md) gives the limits,
including that the data is small and invented.

**Organisations cannot see each other.** Every read and write is scoped to the signed-in person's organisation,
and another organisation's record gets the same answer as one that does not exist.

## Run it

You need Docker. The first build downloads the language model.

```sh
docker compose up -d --build --wait api
```

Install the APK from the [latest release](https://github.com/mohsen-bernaoui/sitecheck-inspections/releases/latest)
on an Android emulator and sign in. It is a demo build signed with a debug key.

| Account | Password |
| --- | --- |
| `inspector@sitecheck.test` | `demo1234` |
| `second@sitecheck.test` | `demo1234` |

The emulator finds the server by itself. A phone on USB needs `adb reverse tcp:8600 tcp:8600`, and
`http://127.0.0.1:8600` as the server address on the sign-in screen. Any other address must be HTTPS.

The demo accounts and database password are public and for local use only.

To build the app yourself (Node 24, Android SDK):

```sh
cd app
npm ci
npx expo run:android
```

## Tests

```sh
docker compose up -d --wait db
(cd server && npm ci && npm test)

docker compose up -d --build --wait api
(cd app && npm ci && npm test)
```

The server tests cover sign-in, organisation scoping, merging, photo checks and the search. The app tests run
the real sync engine as two phones against the running server, including lost replies and edits made while a
request is in the air. There is no iOS build and no test on a physical phone.

## Stack

React Native (Expo), React Native Reusables, NativeWind, expo-sqlite · NestJS, PostgreSQL 17 with pgvector,
Transformers.js · Docker, GitHub Actions

## Licence

[MIT](LICENSE)
