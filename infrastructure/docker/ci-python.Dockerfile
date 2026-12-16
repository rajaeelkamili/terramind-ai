# Where Jenkins runs the Python tests: rasterio needs libexpat, which the slim image does not have.
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends libexpat1 git && rm -rf /var/lib/apt/lists/*
