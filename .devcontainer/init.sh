#!/usr/bin/env bash
set -euo pipefail

echo "==> Installing system packages..."
# - python3, python3-pil: scripts/*.py
# - xvfb, xauth and the GTK/NSS/ALSA/GBM libraries: run Electron and the E2E tests headless
# - rpm: the rpm target of `npm run dist:linux`
sudo apt-get update -qq
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends \
  python3 python3-pil \
  xvfb xauth libnss3 libgtk-3-0t64 libasound2t64 libgbm1 \
  rpm

echo "==> Installing npm dependencies..."
npm install

echo "==> Downloading the Electron binary..."
# Electron no longer downloads it in a postinstall script.
npx install-electron --no
