FROM node:24-alpine AS web
WORKDIR /app/ui/app
COPY ui/app/package*.json ./
RUN npm ci
COPY ui/app ./
RUN npm run build

# Build the wheel in its own stage: the build backend is hash-checked too and stays out of the image.
# Keep both Python stages on a version the CI test matrix covers.
FROM python:3.14-alpine AS wheel
WORKDIR /build
COPY build-requirements.lock ./
RUN pip install --no-cache-dir --require-hashes -r build-requirements.lock
COPY pyproject.toml README.md ./
COPY src ./src
COPY --from=web /app/src/excludarr/web/static ./src/excludarr/web/static
RUN pip wheel --no-cache-dir --no-build-isolation --no-deps --wheel-dir /dist .

FROM python:3.14-alpine

WORKDIR /build
# Exact, hash-checked dependency versions: the image is reproducible and Renovate bumps the locks.
COPY requirements.lock ./
RUN pip install --no-cache-dir --require-hashes -r requirements.lock
COPY --from=wheel /dist /dist
# hadolint ignore=DL3018
RUN pip install --no-cache-dir --no-deps /dist/*.whl && pip check && rm -rf /build /dist \
    && apk add --no-cache su-exec \
    && adduser -D -H -u 1000 excludarr

ENV EXCLUDARR_CONFIG=/config/excludarr.yml
VOLUME /config
EXPOSE 8484
# Every server mode (web, daemon, serve) listens on 8484; cron mode has no listener.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["sh", "-c", \
  "[ \"$CRON_MODE\" = true ] || python -c \"import socket; socket.create_connection(('127.0.0.1', 8484), 3)\""]

# Fallback crontab location for cron mode
RUN mkdir -p /etc/excludarr
COPY .examples/crontab /etc/excludarr/crontab

WORKDIR /
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
ENTRYPOINT ["/entrypoint.sh"]
