FROM node:25-alpine AS web
WORKDIR /app/ui/app
COPY ui/app/package*.json ./
RUN npm ci
COPY ui/app ./
RUN npm run build

FROM python:3.15-alpine

WORKDIR /build
COPY pyproject.toml README.md ./
COPY src ./src
COPY --from=web /app/src/excludarr/web/static ./src/excludarr/web/static
RUN pip install --no-cache-dir . && rm -rf /build

ENV EXCLUDARR_CONFIG=/config/excludarr.yml
VOLUME /config
EXPOSE 8989

# Fallback crontab location for cron mode
RUN mkdir -p /etc/excludarr
COPY .examples/crontab /etc/excludarr/crontab

WORKDIR /
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
ENTRYPOINT ["/entrypoint.sh"]
