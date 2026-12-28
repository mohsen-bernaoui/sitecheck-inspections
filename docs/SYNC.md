# Sync protocol

A phone works from its own database. Syncing sends what it changed and brings back what changed elsewhere.
The rules below are enforced by [`store.ts`](../app/lib/sync/store.ts), [`merge.ts`](../server/src/sync/merge.ts)
and [`sync.service.ts`](../server/src/sync/sync.service.ts), and tested by
[`sync.test.ts`](../app/lib/sync/sync.test.ts) with two phones against a real server.

## On the phone

- Every edit is written to the phone first. The screen never waits for the network.
- The outbox holds one row per changed record: the fields that changed, and the values the person saw before
  changing them (`base`). Ten edits to one note are one change.
- Ids are made on the phone, so a record can be created, edited and linked with no server.

## One round

`POST /sync` with `{ cursor, changes: [{ kind, id, base, values }] }`, at most 100 changes. Inspections go
before their findings. Photos upload afterwards, one request each, once the server knows their finding.

The server answers each change on its own, then sends every inspection, finding and photo numbered above
`cursor`, plus the new cursor.

| Answer | Meaning | What the phone does |
| --- | --- | --- |
| `applied` | Saved, or already so | Removes it from the outbox |
| `conflict` | Someone else changed the same field, or deleted the record | Keeps both values and asks the person |
| `rejected` | Not valid, or not theirs | Shows the reason and keeps the edit |

One bad record never holds back the others.

## Merging

The server compares three values for each field: what the phone saw (`base`), what it has now, and what the
phone wants.

- Untouched since the phone saw it: the phone's value is applied.
- Already what the phone wants: nothing to do.
- Changed to something else: a conflict. The server never picks a winner.
- Deleting a record that changed since the phone saw it, or editing one that was deleted: a conflict.

## When the network drops

A request can be saved by the server while its answer is lost. The phone keeps each unanswered change exactly
as it was sent and sends that again, so the server recognises it. Edits made in the meantime go in the next
round, on top of it.

Numbers are handed out by one sequence, and writes take turns behind a database lock, so a phone cannot be
given number 12 while number 11 is still being saved.

## Known limits

- If an answer is lost and someone else then changes the same field, the phone asks about it even when the
  person did not edit again. Avoiding that needs the server to remember request ids.
- Every sync sends the full list of sites. It is short.
- Records are never removed, only marked deleted, and nothing cleans them up.
