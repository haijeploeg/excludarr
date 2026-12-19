#!/bin/sh
set -e

if [ "$CRON_MODE" = "true" ]; then
  # crond needs root. Cron jobs do not inherit the container environment; the crontab
  # sources this file, which holds the API keys, so keep it private.
  (umask 077 && export -p > /etc/excludarr/env.sh)
  if [ -f /config/crontab ]; then
    cp /config/crontab /var/spool/cron/crontabs/root
  else
    cp /etc/excludarr/crontab /var/spool/cron/crontabs/root
  fi
  exec crond -f -l 8
fi

if [ "$#" -eq 0 ]; then
  # No command: serve the web interface (setup runs in the browser on first start).
  set -- web --host 0.0.0.0 --port 8484
fi

# Started as root (the default): hand /config to PUID:PGID and drop privileges.
# With `user:` in compose or `docker run --user` this is skipped and nothing needs root.
if [ "$(id -u)" = "0" ]; then
  owner="${PUID:-1000}:${PGID:-1000}"
  if [ "$(stat -c %u:%g /config)" != "$owner" ]; then
    chown -R "$owner" /config
  fi
  exec su-exec "$owner" excludarr "$@"
fi

exec excludarr "$@"
