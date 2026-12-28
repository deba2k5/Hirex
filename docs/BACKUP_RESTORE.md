# MongoDB backup and restore

Hirex keeps everything in one MongoDB database (`recruitix` by default): accounts, exams, answers, payments,
and two GridFS buckets for media. This runbook covers how to back it up, how to restore it, and how to prove
that a restore works.

## What has to be backed up

| Data | Where | Notes |
|---|---|---|
| Accounts, organizations, licences | `users`, `organizations` | include password hashes: treat backups as secret |
| Exams and question papers | `scheduledExams`, `questionBank`, `companies`, `codeTests` | `questionBank` includes answer keys |
| Attempts and results | `examSessions`, `examResponses`, `codeSubmissions`, `codeAssist`, `candidateCvs`, `voiceInterviewResponses`, `speakingRecordings` | |
| Proctoring | `violations`, `faceGateAttempts`, `faceEmbeddings` | `faceEmbeddings` is biometric data |
| Payments | `payments` | keep for accounting even after an account is deleted |
| Mail and scheduling | `mailOutbox`, `schedulerLocks` | `schedulerLocks` can be dropped on restore |
| **Snapshots** | GridFS bucket `snapshots` (`snapshots.files`, `snapshots.chunks`) | webcam stills linked from `violations.snapshotFileId` |
| **Recordings** | GridFS bucket `recordings` (`recordings.files`, `recordings.chunks`) | speaking and voice-interview media linked from `speakingRecordings.fileId` and `voiceInterviewResponses.fileId` |

Back up the **whole database** in one go, so every row and the files it points to come from the same moment.
A backup that skips the `*.files` / `*.chunks` collections restores sessions whose recordings and snapshots
are gone.

Not in the database, so not covered here: environment secrets (`JWT_SECRET`, Razorpay, Groq, mail keys). Keep
those in your secret manager. A restore needs the **same `JWT_SECRET`** for existing logins to stay valid;
with a new one, everybody signs in again and no data is lost.

## Recovery objectives

Starting targets for a pilot. Tighten them when an institution's contract needs it.

| | Target | How |
|---|---|---|
| RPO (data you can lose) | 24 h with nightly dumps; minutes with Atlas continuous backup | backup cadence below |
| RTO (time to be back) | 2 h for a database up to ~20 GB | restore steps below, practised monthly |
| Retention | 7 daily, 4 weekly, 3 monthly | prune older archives |

Avoid scheduling the nightly backup during a scheduled exam window. A dump during an exam is consistent but
adds load.

## Option A: MongoDB Atlas

- **M10 and larger:** turn on *Cloud Backup* (project → Backup), and turn on *Continuous Cloud Backup* if you
  want point-in-time restore. Set the snapshot schedule and retention to the table above. Atlas encrypts
  snapshots at rest.
- **M0 / M2 / M5 (shared tiers):** these have no restorable backups you control. Use Option B (`mongodump`)
  from a trusted machine or a scheduled CI job, against the Atlas URI.
- Restrict who can restore: Atlas *Project Backup Manager* or *Project Owner* only. Restore into a **new**
  cluster or a different database name first, never straight over production.

## Option B: `mongodump` (self-hosted compose stack or any MongoDB)

The `mongo:7.0` image in `docker-compose.yml` (profile `local-db`) already includes the database tools.

### Take a backup

```bash
STAMP=$(date -u +%Y%m%dT%H%MZ)
mkdir -p backups

# compose stack: dump from inside the mongo container
docker compose exec -T mongo mongodump --db recruitix --archive --gzip > "backups/hirex-$STAMP.archive.gz"

# any other server (Atlas, a VM): read the URI from the environment, never from the command line history
mongodump --uri "$MONGODB_URI" --db recruitix --archive="backups/hirex-$STAMP.archive.gz" --gzip
```

On a replica set (Atlas is always one), add `--oplog` when you dump the whole server, so the dump stays
consistent while writes continue. `--oplog` does not work together with `--db`. For a single database, run the
dump at a quiet time instead.

### Encrypt it and move it off the host

A backup holds password hashes, answer keys, candidate answers, face embeddings and recordings. Encrypt it
before it leaves the machine, then delete the plaintext:

```bash
# age (https://age-encryption.org): only the holder of the private key can read it
age -r "$BACKUP_AGE_RECIPIENT" -o "backups/hirex-$STAMP.archive.gz.age" "backups/hirex-$STAMP.archive.gz"
rm "backups/hirex-$STAMP.archive.gz"

# copy to storage with versioning and object lock / retention, in another account or region
aws s3 cp "backups/hirex-$STAMP.archive.gz.age" "s3://$BACKUP_BUCKET/hirex/" --storage-class STANDARD_IA
```

Access controls:

- The dump user needs only the `backup` role (or `read` on `recruitix`). The restore user is separate, and is
  used only during restores.
- The bucket accepts writes from the backup job only. Reads are limited to the people on call for restores.
- Keep the age private key outside the bucket's account, for example in a password manager with two owners.
- **Never commit backups.** `backups/`, `dump/`, `*.archive*` and `*.bson` are in `.gitignore`. Backup
  credentials belong in your secret manager or CI secrets, never in `.env.example` or the repository.

### Schedule

Cron on the host (or a scheduled CI job with the secrets above):

```cron
# 02:30 UTC daily
30 2 * * * cd /opt/hirex && ./scripts/backup.sh >> /var/log/hirex-backup.log 2>&1
```

`scripts/backup.sh` is yours to write from the commands above: dump, encrypt, upload, remove the plaintext,
prune by the retention table. Alert when the job fails or when the newest object in the bucket is more than
26 hours old.

## Restore

Always restore into an **isolated** database or cluster first, check it, and only then switch the app to it.

```bash
# 1. fetch and decrypt
aws s3 cp "s3://$BACKUP_BUCKET/hirex/hirex-20261228T0230Z.archive.gz.age" .
age -d -i ~/.config/age/hirex.key -o restore.archive.gz hirex-20261228T0230Z.archive.gz.age

# 2. restore under a different name, so nothing touches production
mongorestore --uri "$RESTORE_MONGODB_URI" --archive=restore.archive.gz --gzip \
  --nsFrom 'recruitix.*' --nsTo 'recruitix_restore_check.*' --drop

# 3. verify: collections present, every recording and snapshot resolves with all chunks
npm run verify:restore -- --uri "$RESTORE_MONGODB_URI" --db recruitix_restore_check

# 4. delete the plaintext archive
rm restore.archive.gz
```

`--drop` replaces only collections inside `recruitix_restore_check`. Indexes come back from the dump. You can
also start the API once with `ENSURE_INDEXES=true` to recreate any that are missing.

`scripts/verify-restore.mjs` is read-only. It prints collection counts, checks every
`violations.snapshotFileId`, `speakingRecordings.fileId` and `voiceInterviewResponses.fileId` against its
GridFS bucket, checks that each file has all of its chunks, and exits `1` if anything is missing.

### Switch production to the restored data

Only after the check passes and the app works against the restored copy:

1. Pause writes: scale the API to zero (`docker compose up -d --scale api=0`), or put Vercel in maintenance.
2. Either point the app at the restored database with `MONGODB_DB=recruitix_restore_check`, or restore once
   more with `--nsTo 'recruitix.*'` into a clean production database.
3. Start the API, sign in as a recruiter, open a finished scheduled exam, and play one recording and one
   snapshot from a report.
4. Write down what was restored, from which backup, and how much data was lost (the RPO you actually got).

## Staging restore checklist

Run this every month, and after any change to the backup job:

- [ ] Pick the newest backup and note its timestamp.
- [ ] Decrypt it on a trusted machine. Confirm the key holder can do this without help.
- [ ] Restore into `recruitix_restore_check` on a staging server, never on production.
- [ ] `npm run verify:restore` prints `RESTORE OK`.
- [ ] Collection counts are close to production (`users`, `examSessions`, `payments`).
- [ ] Start a staging API with `MONGODB_DB=recruitix_restore_check` and the staging `JWT_SECRET`.
- [ ] Sign in as a recruiter. Open a submitted exam's report and play a recording and a snapshot.
- [ ] Sign in as a candidate. Past results and the billing history show.
- [ ] Time the whole restore and compare it with the RTO.
- [ ] Drop `recruitix_restore_check` and delete the decrypted archive.
- [ ] Record the date, the backup used, the time taken and any problems in the ops log.

## What a backup does not protect against

- **Data written after the last backup.** With nightly dumps, a failure loses up to a day of attempts. Use
  Atlas continuous backup if that is too much.
- **A leaked backup.** Encryption and access control are the protection. A stolen key plus the archive
  exposes everything, including biometric data.
- **Bad data that is copied into every backup.** A bug that corrupts scores is in every backup taken
  afterwards. Retention gives you older copies to compare against, but restoring an old one loses everything
  since.
- **Deletion requests.** A candidate deleted from production is still in older backups until they expire.
  Keep retention short and documented, and if you restore an old backup, delete those accounts again.
- **Secrets and third parties.** Razorpay payments, sent emails and Groq/Judge0 calls are not rolled back by
  a database restore. Reconcile payments with the Razorpay dashboard after restoring.
- **Media that never reached the database.** A recording whose upload failed was never stored, so no backup
  has it.
