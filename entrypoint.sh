#!/bin/sh
set -e

if [ "$CRON_MODE" = "true" ]; then
  # cron jobs do not inherit the container environment; the crontab sources this file.
  export -p > /etc/excludarr/env.sh
  if [ -f /config/crontab ]; then
    cp /config/crontab /var/spool/cron/crontabs/root
  else
    cp /etc/excludarr/crontab /var/spool/cron/crontabs/root
  fi
  exec crond -f -l 8
fi

if [ "$#" -eq 0 ]; then
  # No command: serve the web interface (setup runs in the browser on first start).
  exec excludarr web --host 0.0.0.0 --port 8989
fi

exec excludarr "$@"
