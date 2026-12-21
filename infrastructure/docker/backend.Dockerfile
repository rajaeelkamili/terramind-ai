# TerraMind AI backend / worker image. Build context: repository root.
FROM python:3.12-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 \
    PYTHONPATH=/app:/app/backend \
    TM_DATA_DIR=/srv/terramind/data TM_ARTIFACTS_DIR=/srv/terramind/artifacts
# "upgrade" installs the Debian security fixes published since the base image was built.
RUN apt-get update && apt-get upgrade -y && apt-get install -y --no-install-recommends curl libexpat1 && rm -rf /var/lib/apt/lists/* \
 && useradd --create-home --uid 10001 terramind
WORKDIR /app
COPY backend/requirements.txt backend/requirements-ml.txt backend/
# rasterio / shapely / pyproj wheels bundle GDAL, GEOS and PROJ — no system GDAL needed.
# The libraries' own test suites are never run in the image: removing them in the same layer saves space.
RUN pip install -r backend/requirements.txt \
 && find /usr/local/lib/python3.12/site-packages -mindepth 2 -type d -name tests -prune -exec rm -rf {} +
ARG WITH_TORCH=false
RUN if [ "$WITH_TORCH" = "true" ]; then pip install -r backend/requirements-ml.txt --index-url https://download.pytorch.org/whl/cpu; fi
COPY data_engineering data_engineering
COPY ai_engine ai_engine
COPY backend/app backend/app
COPY database database
COPY scripts scripts
RUN mkdir -p /srv/terramind/data /srv/terramind/artifacts && chown -R terramind /srv/terramind
USER terramind
EXPOSE 8000
HEALTHCHECK --interval=20s --timeout=5s --start-period=40s --retries=5 CMD curl -fsS http://localhost:8000/api/v1/health || exit 1
# Apply migrations, then serve. The worker service overrides this command.
CMD ["sh", "-c", "alembic -c database/alembic.ini upgrade head && uvicorn app.main:create_app --factory --host 0.0.0.0 --port 8000 --proxy-headers --app-dir backend"]
