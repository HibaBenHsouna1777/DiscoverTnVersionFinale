# Plain Postgres 17 with the same extensions Neon offers: pgvector, PostGIS (+ pgTAP for tests).
FROM pgvector/pgvector:pg17
RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql-17-postgis-3 postgresql-17-pgtap \
 && rm -rf /var/lib/apt/lists/*
