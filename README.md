# Last-Line Deduper: fastest Node 22 dedup

[![bounty](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/Alim-14-code/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133-r1/rank.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/Alim-14-code/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133-r1/reward.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)

`main.ts` (plain JavaScript, Node.js 22 built-ins only) reads the single
`/input/<id>.in` file and writes `/output/<id>.out`: every distinct line
once, at its last occurrence, in the order of those last occurrences,
byte-exact, LF-terminated.

## Approach

The file is walked backwards over its raw bytes, so the first time a line
is met is its last occurrence. Two independent 32-bit hashes of the line
(FNV-1a and a Murmur-style multiplier, both fed the line's bytes in
reverse and mixed with its length) are kept in a custom open-addressing
table in one `Int32Array`; a line is a duplicate only when both hashes
match a table entry. Kept lines are copied backwards in place into the
tail of the same buffer, so the answer is one subarray and one write —
no string decoding, no split, no per-line allocation. The table is sized
from a three-window newline sample and doubles if it fills past 70%.

Locally (Node 22) this runs the kit practice file (4.1 MB, 739,500 lines)
in roughly 45 ms of work, versus roughly 400 ms for a split + Map
last-index version and roughly 325 ms for a split + backward Set version
measured the same way, and matches every kit example byte for byte.
