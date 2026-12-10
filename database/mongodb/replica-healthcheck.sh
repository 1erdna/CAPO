#!/bin/bash
set -eu

exec mongosh --quiet --host 127.0.0.1 --port 27017 \
  -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin \
  --eval '
    try {
      if (rs.status().myState === 1) quit(0);
    } catch (error) {
      if (error.code === 94) rs.initiate({_id: "capo-rs", members: [{_id: 0, host: "localhost:27017"}]});
    }
    quit(1);
  '
