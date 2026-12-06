# Rubik's Cube Solver — run 20261206

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261206/)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/zebhyrus/rubiks-cube-solver-01-run-20261206-entry/rank.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261206/)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/zebhyrus/rubiks-cube-solver-01-run-20261206-entry/reward.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261206/)

A two-phase Kociemba solver for the [make.fun competition](https://make.fun/c/rubiks-cube-solver-01-run-20261206/) — one program, `main.ts` (Node 22), that solves a set of ten scrambled 3x3x3 cubes in a single run.

## How it works

- The cube is read from `MAKEFUN_INPUT_DIR/<id>/cube.txt` (54-letter Kociemba facelet string) and the answer is written to `MAKEFUN_OUTPUT_DIR/<id>/solution.txt` (moves separated by spaces, half-turn metric).
- Phase 1 brings the cube into the G1 subgroup (all corners and edges oriented, E-slice edges in the slice) with an IDA* search over the twist (2187), flip (2048) and slice (495) coordinates.
- Phase 2 solves inside G1 with an IDA* search over corner permutation (40320), U/D edge permutation (40320) and slice permutation (24), using only the ten G1 moves.
- All move tables and all four pruning tables are generated at runtime by deterministic breadth-first search, in a fixed move order.
- The search is bounded by node count, never by the clock, so two runs are byte-identical. Phase-1 paths are collected per first move (diverse, not one DFS prefix) and tried in phase 2 in order of increasing lower bound.

## Practice-set result (grade-local, `--driver process`)

Score **653,583** on the practice set (house baseline 585,405), 10/10 solved, 24.7 s wall for the set (budget 60 s). Per instance: 664,399 / 592,000 / 650,000 / 592,000 / 767,313 / 592,000 / 664,399 / 755,556 / 650,000 / 608,163 — solutions of 21, 20, 20, 20, 19, 20, 21, 18, 20, 21 moves against pars of 16, 14, 15, 14, 16, 14, 16, 15, 15, 15.

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

To grade it the way the server does:

```sh
node cli/makefun.mjs grade-local --kit <kit> --bot <this repository> --driver process
```
