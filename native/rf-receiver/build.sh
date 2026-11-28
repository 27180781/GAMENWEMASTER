#!/usr/bin/env bash
# Builds rf-receiver.exe (Windows x64, no DLLs to ship) from the vendor SDK
# sources in vendor/ with mingw-w64, and copies it to electron/receiver/.
#   apt-get install g++-mingw-w64-x86-64
set -euo pipefail
cd "$(dirname "$0")"
OUT=${OUT:-../../electron/receiver/rf-receiver.exe}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
CC=x86_64-w64-mingw32-gcc
CXX=x86_64-w64-mingw32-g++
INC="-Ivendor/gsp -Ivendor/gsp/hidapi -Ivendor/tthread -Ivendor/rf21x -Ivendor/rf21x-c"
$CC -O2 -w -c vendor/gsp/hidapi/windows/hid.c -Ivendor/gsp/hidapi -o "$TMP/hid.o"
$CXX -O2 -w -std=gnu++17 $INC \
  rf-receiver.cpp \
  vendor/rf21x-c/rf21x-api.cpp \
  vendor/rf21x/rf21x.cpp vendor/rf21x/rf21x-base.cpp vendor/rf21x/rf219.cpp vendor/rf21x/rf218.cpp \
  vendor/rf21x/rf217.cpp vendor/rf21x/rf215.cpp vendor/rf21x/rf228.cpp \
  vendor/gsp/gsp.cpp vendor/gsp/abstract-gsp.cpp vendor/gsp/gsp-hid.cpp \
  vendor/tthread/tinythread.cpp "$TMP/hid.o" \
  -static -s -lsetupapi -o "$OUT"
echo "built $OUT ($(stat -c %s "$OUT") bytes)"
