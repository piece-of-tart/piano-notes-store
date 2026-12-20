#!/usr/bin/env bash
# Scan the exact developer worktree (including new files) without unrelated
# local archives, tool caches or the contents of symlink targets.
set -euo pipefail
cd "$(dirname "$0")/../.."
umask 077
snapshot=$(mktemp -d)
trap 'rm -rf -- "$snapshot"' EXIT
python3 - "$snapshot" <<'PY'
import os
from pathlib import Path
import shutil
import subprocess
import sys
files = subprocess.check_output(['git', 'ls-files', '-co', '--exclude-standard', '-z'])
for entry in files.split(b'\0'):
    source = Path(os.fsdecode(entry))
    if source.is_symlink() or not source.is_file():
        continue
    dest = Path(sys.argv[1]) / source
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, dest)
PY
gitleaks dir --verbose --redact --no-banner "$snapshot"
