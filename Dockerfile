FROM node:22-alpine AS dashboard-build

WORKDIR /app/dashboard
COPY dashboard/package*.json ./
RUN npm ci
COPY dashboard ./
RUN npm run build


FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    FAULTLINE_MODE=cloud \
    FAULTLINE_HOST=0.0.0.0 \
    FAULTLINE_DASHBOARD_DIR=/app/dashboard/dist

WORKDIR /app
COPY . /app
COPY --from=dashboard-build /app/dashboard/dist /app/dashboard/dist

RUN sed -i 's/\r$//' /app/scripts/start_cloud.sh \
    && chmod +x /app/scripts/start_cloud.sh \
    && pip install --no-cache-dir ".[otlp,postgres]" \
    && groupadd --system --gid 10001 faultline \
    && useradd --system --uid 10001 --gid faultline --create-home --home-dir /home/faultline faultline \
    && mkdir -p /data \
    && chown -R faultline:faultline /app /data

USER faultline

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import os, urllib.request; port = os.environ.get('PORT') or os.environ.get('FAULTLINE_PORT') or '8787'; urllib.request.urlopen(f'http://127.0.0.1:{port}/healthz', timeout=4).read()"

CMD ["/app/scripts/start_cloud.sh"]
