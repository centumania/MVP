#!/usr/bin/env bash
# Uploads the original class videos (public/day0-local/*.mp4) to the Bunny storage zone under /classes/.
# Reads BUNNY_STORAGE_* from .env.production.local. Skips a file already there with the same size.
cd "$(dirname "$0")/.." || exit 1
set -a; . <(grep '^BUNNY_' .env.production.local | tr -d '\r'); set +a
base="https://$BUNNY_STORAGE_HOST/$BUNNY_STORAGE_ZONE/classes"
have=$(curl -s -H "AccessKey: $BUNNY_STORAGE_PASSWORD" "$base/")
for f in public/day0-local/*.mp4; do
  n=$(basename "$f"); size=$(stat -c %s "$f")
  if echo "$have" | grep -q "\"ObjectName\":\"$n\"[^}]*\|\"Length\":$size[^}]*\"ObjectName\":\"$n\"" && echo "$have" | grep -o "{[^}]*\"ObjectName\":\"$n\"[^}]*}" | grep -q "\"Length\":$size"; then echo "SKIP $n"; continue; fi
  code=$(curl -s -o /dev/null -w "%{http_code}" -X PUT -H "AccessKey: $BUNNY_STORAGE_PASSWORD" -H "Content-Type: video/mp4" --data-binary "@$f" "$base/$n")
  echo "$code $n $((size/1048576))MB"
done
