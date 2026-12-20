#!/usr/bin/env python3
"""Stage BASE's version of FILE with only some of the working-tree hunks applied.

Usage: stage_hunks.py BASE FILE i,j,k   (indices of the hunks in `git diff -U0 BASE -- FILE`, from 0)
       stage_hunks.py BASE FILE list    (shows the hunks and their indices)

The indices always refer to the diff against BASE, so a later commit must list the hunks of the
earlier commits too (cumulative). Hunks are applied by BASE line coordinates, so it's exact.
"""
import re
import subprocess
import sys

base, path, sel = sys.argv[1], sys.argv[2], sys.argv[3]
diff = subprocess.run(['git', 'diff', '-U0', base, '--', path], capture_output=True, text=True, check=True).stdout
hunks = []  # [old start, old count, added lines, header]
for line in diff.splitlines(keepends=True):
    m = re.match(r'@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@', line)
    if m:
        hunks.append([int(m.group(1)), int(m.group(2)) if m.group(2) is not None else 1, [], line.strip()])
    elif hunks and line.startswith('+') and not line.startswith('+++'):
        hunks[-1][2].append(line[1:])

if sel == 'list':
    for i, (_, _, added, header) in enumerate(hunks):
        print(i, header[:100])
        for a in added[:3]:
            print('    +', a.rstrip()[:100])
    sys.exit()

old = subprocess.run(['git', 'show', f'{base}:{path}'], capture_output=True, text=True, check=True).stdout.splitlines(keepends=True)
chosen = {int(x) for x in sel.split(',')}
out, pos = [], 0
for i, (start, count, added, _) in enumerate(hunks):
    if i not in chosen:
        continue
    at = start if count == 0 else start - 1  # count 0 = insertion after line `start`
    out += old[pos:at] + added
    pos = at + count
out += old[pos:]

blob = subprocess.run(['git', 'hash-object', '-w', '--stdin'], input=''.join(out).encode(), capture_output=True, check=True).stdout.decode().strip()
mode = subprocess.run(['git', 'ls-files', '-s', '--', path], capture_output=True, text=True).stdout.split()
subprocess.run(['git', 'update-index', '--cacheinfo', f'{mode[0] if mode else "100644"},{blob},{path}'], check=True)
print(f'staged {path} with hunks {sorted(chosen)}')
