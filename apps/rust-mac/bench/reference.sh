#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build
swiftc -module-name QiluReference -swift-version 5 -O -parse-as-library \
  TurnMixer.swift bench/AppKit.swift bench/Reference.swift -o build/AppKit
