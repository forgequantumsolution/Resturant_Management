#!/usr/bin/env bash
# Loads the demo data dump in ./collections into a MongoDB database.
# Usage:  ./import.sh "mongodb://localhost:27018/rms?replicaSet=rs0"
# WARNING: every collection in the dump is dropped and replaced.
set -euo pipefail

URI="${1:?Usage: import.sh <mongodb-connection-string>}"
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/collections"

command -v mongoimport >/dev/null || { echo "mongoimport not found: install MongoDB Database Tools"; exit 1; }

read -r -p "This REPLACES the data in the target database. Type 'yes' to continue: " answer
[ "$answer" = "yes" ] || { echo "Cancelled"; exit 1; }

for file in "$DIR"/*.json; do
  name="$(basename "$file" .json)"
  mongoimport --quiet --uri "$URI" --collection "$name" --drop --file "$file"
  echo "imported $name"
done
echo "Done. The app recreates its indexes the next time the API starts."
