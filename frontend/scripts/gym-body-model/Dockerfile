# A scratch image with Blender as a Python module, only for build_model.py. It is amd64 because the `bpy` wheels
# are (on an Apple Silicon Mac it runs under emulation: about two and a half minutes for the whole model).
FROM --platform=linux/amd64 python:3.11-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends libx11-6 libxi6 libxxf86vm1 libxfixes3 libxrender1 libgl1 libsm6 libxkbcommon0 libegl1 libgomp1 \
    && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir bpy==5.0.1 numpy
