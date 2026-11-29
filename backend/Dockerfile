FROM python:3.15-slim@sha256:65a65fc7b30b06cb6df4930fd4650697cb23f4c2698ab81fc87e4b031bc36928 AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

# Debian security fixes published after the base image was built (the frontend
# image does the same with `apk upgrade`). Without this the image scan in
# images.yml blocks the tag on any fixable HIGH/CRITICAL OS package.
# OS_PATCH_DATE (passed daily by images.yml) busts the build cache so this layer is never stale
ARG OS_PATCH_DATE=unset
RUN apt-get update \
    && apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/*


FROM base AS builder

WORKDIR /app

COPY requirements.txt .
RUN pip wheel --no-cache-dir --wheel-dir /wheels -r requirements.txt


FROM base AS dev

WORKDIR /app

COPY requirements.txt requirements-dev.txt ./
RUN pip install --no-cache-dir -r requirements-dev.txt

CMD ["uvicorn", "src.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload", "--no-access-log", "--ws", "none"]


FROM base AS runtime

COPY --from=builder /wheels /wheels
COPY requirements.txt .

# Install pinned deps from the prebuilt wheels only (no network, no source builds),
# then strip pip's own build tooling: wheel/setuptools (and the jaraco.* packages
# setuptools vendors under _vendor/) carry fixable CVEs and are never needed at
# runtime since every dependency is already an installed wheel. pip itself goes
# last, for the same reason: the pip shipped with Python 3.15 vendors msgpack,
# urllib3 and setuptools builds with fixable HIGH findings, and nothing installs
# packages in a running container.
RUN pip install --no-cache-dir --no-index --find-links=/wheels -r requirements.txt \
    && (pip uninstall -y wheel setuptools || true) \
    && SITE="$(python -c 'import sysconfig; print(sysconfig.get_path("purelib"))')" \
    && test -d "$SITE" \
    && rm -rf /wheels requirements.txt \
        "$SITE"/setuptools* \
        "$SITE"/wheel* \
        "$SITE"/pkg_resources* \
        "$SITE"/_distutils_hack* \
        "$SITE"/jaraco* \
        "$SITE"/distutils-precedence.pth \
        "$SITE"/pip "$SITE"/pip-*.dist-info \
        /usr/local/bin/pip /usr/local/bin/pip3 /usr/local/bin/pip3.*
RUN useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin app

WORKDIR /app

COPY --chown=app:app src/ ./src/
# Writable by the app user, for an optional SOCIAL_FEED_SNAPSHOT_PATH=/app/data/posts-snapshot.json
# (off by default; a prod-only named volume mounted here would keep it across recreates).
RUN mkdir -p /app/data && chown app:app /app/data

USER app

EXPOSE 8000

ARG GIT_SHA=unknown
ARG GIT_REF=unknown
ENV REVISION=$GIT_SHA \
    BUILD_REF=$GIT_REF

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request,sys; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2)" || exit 1

# The app logs its own access line (JSON, no client IP); uvicorn's would add the IP. There are
# no WebSocket routes, and uvicorn's WebSocket handler logs the client address and query string.
CMD ["uvicorn", "src.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log", "--ws", "none"]
