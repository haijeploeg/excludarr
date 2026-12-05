FROM node:24-alpine AS web
WORKDIR /app/ui/app
COPY ui/app/package*.json ./
RUN npm ci
COPY ui/app ./
RUN npm run build

FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY pyproject.toml README.md ./
COPY src ./src
COPY --from=web /app/src/excludarr/web/static ./src/excludarr/web/static
RUN pip install --no-cache-dir .
COPY dev ./dev
ENTRYPOINT ["python", "-m", "dev.stack"]
