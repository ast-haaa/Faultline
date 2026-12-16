FROM node:22-alpine AS dashboard-build

WORKDIR /app/dashboard
COPY dashboard/package*.json ./
RUN npm ci
COPY dashboard ./
RUN npm run build


FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    FAULTLINE_DASHBOARD_DIST=/app/dashboard/dist

WORKDIR /app
COPY . /app
COPY --from=dashboard-build /app/dashboard/dist /app/dashboard/dist

RUN pip install --no-cache-dir ".[otlp,postgres]" \
    && groupadd --system --gid 10001 faultline \
    && useradd --system --uid 10001 --gid faultline --create-home --home-dir /home/faultline faultline \
    && mkdir -p /data \
    && chown -R faultline:faultline /app /data

USER faultline

EXPOSE 8787
CMD ["faultline", "dashboard", "--host", "0.0.0.0", "--port", "8787"]
