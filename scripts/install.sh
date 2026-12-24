#!/bin/sh
# Kept for copies that were installed with it. The installer is bin/install.ts, the same for Linux, macOS and Windows.
cd "$(dirname "$0")/.." && exec npm run app:install
