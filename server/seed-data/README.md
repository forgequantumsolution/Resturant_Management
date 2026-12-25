# Demo data dump

A ready-made copy of the demo data that `npm run seed` generates: 2 branches, 13 users, 954 orders and about three weeks of trading. Loading it takes a few seconds, where running the seed takes one to two minutes.

`collections/` holds one file per MongoDB collection, in `mongoexport` format (one Extended JSON document per line). Sessions, login activity and audit logs are not included.

## Load it

```bash
./import.sh "mongodb://localhost:27018/rms?replicaSet=rs0"
```

This needs `mongoimport` from MongoDB Database Tools. It **drops and replaces** every collection in the dump, so do not point it at a database that holds real data.

## Accounts

Every account uses the password `Password@123`. The list is in the main README. This is synthetic demo data: the names, phone numbers and emails are generated, and the password is public, so never use these accounts in production.

## Refresh the dump

Run `npm run seed` against a local database, then export each collection again with `mongoexport --sort '{_id:1}'`.
