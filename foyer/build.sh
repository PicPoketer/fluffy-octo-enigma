#!/usr/bin/env bash
# Builds Foyer with the Master prompt bar for one T3 Code version, on a Mac or on Linux:
#   foyer/build.sh 0.1.18
# It gets Foyer itself from its own repository, adds master-prompt-bar.patch, and writes foyer/.work/t3-foyer.tar.gz.
set -euo pipefail

version=${1:?Say which T3 Code version, such as 0.1.18}
# The Foyer that master-prompt-bar.patch was made for. FOYER_REF=main tries the newest one.
ref=${FOYER_REF:-5b4990966f62fb26237905bf9f4841ec6b2dc7fe}
here=$(cd "$(dirname "$0")" && pwd -P)
work=${FOYER_WORK:-$here/.work}
source=$work/t3-foyer

if [ ! -d "$source/.git" ]; then
  mkdir -p "$work"
  git clone -q --filter=blob:none --no-checkout https://github.com/git-pi-e/t3-foyer "$source"
fi
git -C "$source" fetch -q origin "$ref"
git -C "$source" checkout -q --force --detach FETCH_HEAD
git -C "$source" clean -qfd
git -C "$source" apply --3way "$here/master-prompt-bar.patch"
cp "$here/install.ps1" "$source/install.ps1"

FOYER_T3_VERSION=$version FOYER_STATE=$work/state "$source/bin/build" package
mv "$work/state/t3-foyer.tar.gz" "$work/t3-foyer.tar.gz"
echo "Ready: $work/t3-foyer.tar.gz"
