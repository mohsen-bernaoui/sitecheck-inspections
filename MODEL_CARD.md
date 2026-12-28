# Model card: similar past defects

**Use.** While an inspector describes a defect, the app can list up to three past defects that mean the same
thing, with the fix that was used. The inspector decides whether to take it. Nothing is filled in by itself.

**Model.** [all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2), 8-bit, run on
the server's CPU with Transformers.js. Defect notes are not sent to any outside service. The model turns a
sentence into 384 numbers, and PostgreSQL with pgvector finds the closest ones in the same organisation.

**Measured** by [`similar.eval.test.ts`](server/test/similar.eval.test.ts): 18 descriptions written in words
different from the past defect they refer to, and 12 sentences that no past defect answers.

| | Result |
| --- | --- |
| Right defect ranked first, by meaning | 16 of 18 |
| Right defect ranked first, by shared words | 4 of 18 |
| Right defect among the three shown (cut-off 0.37) | 15 of 18 |
| Off-topic sentences given a suggestion | 0 of 12 |

**Read these numbers with care.** The cut-off was chosen using these same sentences, so the last two rows are
optimistic. The past defects are 20 invented examples, far fewer than a real register holds, and all of it is
in English.

**Where it fails.** Three of the 18 descriptions get no useful suggestion. With more past defects, close but
wrong ones would compete. The model was not trained on building safety.

**When there is no signal.** The search needs the server. Everything else in the app works without it.
