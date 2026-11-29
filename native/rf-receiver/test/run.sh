#!/usr/bin/env bash
# Load test of the receive path (RF219::dataRecvEvent + the message queue) on Linux:
# two receivers, each fed press packets in random 1-64 byte chunks by a "USB" thread
# while another thread drains messages, with and without garbage between packets.
# Every press must arrive, in order, under AddressSanitizer, UBSan and ThreadSanitizer.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
v="$here/../vendor"
out="$(mktemp -d)"
src=("$here/stress.cpp" "$v"/rf21x/*.cpp "$v"/gsp/*.cpp "$v"/tthread/*.cpp)
gcc -c "$here/hidstub.c" -o "$out/hidstub.o"
build() { g++ -std=c++17 -w -U__linux__ -I"$v/rf21x" -I"$v/gsp" -I"$v/tthread" "$@" "${src[@]}" "$out/hidstub.o" -lpthread; }
build -O2 -o "$out/stress"
build -O1 -g -fsanitize=address,undefined -fno-sanitize-recover=all -o "$out/stress-asan"
build -O1 -g -fsanitize=thread -o "$out/stress-tsan"
check() { "$@" | tee /dev/stderr | awk '/^rx/{ split($2,s,"="); split($3,g,"="); split($4,b,"="); split($5,o,"=");
  if (s[2]!=g[2] || b[2]!=0 || o[2]!=0) bad=1 } END { exit bad }'; }
check "$out/stress" 300000
check "$out/stress" 300000 junk
check "$out/stress-asan" 100000 junk
check "$out/stress-tsan" 50000 junk
echo "OK"
