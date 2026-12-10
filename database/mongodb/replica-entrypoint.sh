#!/bin/bash
set -eu

# A single local member uses an ephemeral key for MongoDB internal authentication.
keyfile="$(mktemp /tmp/capo-mongo-key.XXXXXX)"
head -c 256 /dev/urandom | base64 -w 0 > "$keyfile"
chown mongodb:mongodb "$keyfile"
chmod 400 "$keyfile"

exec /usr/local/bin/docker-entrypoint.sh mongod --replSet capo-rs --keyFile "$keyfile" --bind_ip_all
