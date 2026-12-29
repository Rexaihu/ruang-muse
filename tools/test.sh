#!/usr/bin/env bash
# Offline fixtures only. Device instrumentation is a separate test.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build
classes=$(mktemp -d build/tests.XXXXXX)
trap 'rm -rf "$classes"' EXIT
src=app/src/main/java/id/ruangmuse/hub
for script in app/src/main/assets/*.js app/src/main/assets/assets/*.js tests/*.cjs; do
    node --check "$script"
done
java -m jdk.compiler/com.sun.tools.javac.Main -encoding UTF-8 -source 17 -target 17 -d "$classes" \
    "$src"/{BackupJson,BackupCrypto,BackupPolicy,BackupExportStaging,VersionCompare,DownloadPolicy,NavigationPolicy,MonitorViewport}.java \
    tests/{Feature13JavaTest,MonitorViewportTest,NavigationPolicyTest}.java
for test in Feature13JavaTest MonitorViewportTest NavigationPolicyTest; do
    java -cp "$classes" "id.ruangmuse.hub.$test"
done
for test in tests/*.cjs; do
    echo "$test"
    node "$test"
done
