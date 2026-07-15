import { hashString, mulberry32, shuffle } from './rng';

export const TILE = 27;
export type Cell = [number, number];
export type Grid = number[][]; // 1 = wall, 0 = floor

// Room-grid size (in "cells", not tiles) grows with level, capped so it stays playable.
export function mazeDimsForLevel(n: number): { cols: number; rows: number } {
  const stage = Math.floor((n - 1) / 5);
  const cols = Math.min(11 + stage * 2, 19);
  const rows = Math.min(8 + stage, 13);
  return { cols, rows };
}

export function generateMaze(seedStr: string, cellCols: number, cellRows: number): Grid {
  const rng = mulberry32(hashString(seedStr));
  const gridW = cellCols * 2 + 1;
  const gridH = cellRows * 2 + 1;
  const grid: Grid = Array.from({ length: gridH }, () => Array(gridW).fill(1));
  const visited = Array.from({ length: cellRows }, () => Array(cellCols).fill(false));

  const stack: Cell[] = [[0, 0]];
  visited[0][0] = true;
  grid[1][1] = 0;
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const dirs = shuffle(
      [
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ] as Cell[],
      rng
    );
    let carved = false;
    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx >= 0 && ny >= 0 && nx < cellCols && ny < cellRows && !visited[ny][nx]) {
        grid[cy * 2 + 1 + dy][cx * 2 + 1 + dx] = 0;
        grid[ny * 2 + 1][nx * 2 + 1] = 0;
        visited[ny][nx] = true;
        stack.push([nx, ny]);
        carved = true;
        break;
      }
    }
    if (!carved) stack.pop();
  }

  // Punch loops so it reads as a Pac-Man style maze, not a pure tree.
  for (let y = 0; y < cellRows; y++) {
    for (let x = 0; x < cellCols; x++) {
      if (rng() < 0.14) {
        if (x < cellCols - 1 && rng() < 0.5) grid[y * 2 + 1][x * 2 + 2] = 0;
        else if (y < cellRows - 1) grid[y * 2 + 2][x * 2 + 1] = 0;
      }
    }
  }
  return grid;
}

export function floorTiles(grid: Grid): Cell[] {
  const out: Cell[] = [];
  const H = grid.length;
  const W = grid[0].length;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (grid[y][x] === 0) out.push([x, y]);
  return out;
}

export function bfsDistances(grid: Grid, src: Cell): number[][] {
  const H = grid.length;
  const W = grid[0].length;
  const dist = Array.from({ length: H }, () => Array(W).fill(-1));
  dist[src[1]][src[0]] = 0;
  const q: Cell[] = [src];
  const dirs: Cell[] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  while (q.length) {
    const [x, y] = q.shift()!;
    for (const [dx, dy] of dirs) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < W && ny < H && grid[ny][nx] === 0 && dist[ny][nx] === -1) {
        dist[ny][nx] = dist[y][x] + 1;
        q.push([nx, ny]);
      }
    }
  }
  return dist;
}

// Next step from `from` toward `to`, using a fresh BFS from `to` each call
// (cheap at these maze sizes, keeps chaser logic dead simple).
export function bfsNextStep(grid: Grid, from: Cell, to: Cell): Cell {
  if (from[0] === to[0] && from[1] === to[1]) return from;
  const dist = bfsDistances(grid, to);
  const H = grid.length;
  const W = grid[0].length;
  const cur = from;
  if (dist[cur[1]][cur[0]] === -1) return from;
  const dirs: Cell[] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  let best: Cell = cur;
  let bestD = dist[cur[1]][cur[0]];
  for (const [dx, dy] of dirs) {
    const nx = cur[0] + dx;
    const ny = cur[1] + dy;
    if (nx >= 0 && ny >= 0 && nx < W && ny < H && grid[ny][nx] === 0) {
      const d = dist[ny][nx];
      if (d !== -1 && d < bestD) {
        bestD = d;
        best = [nx, ny];
      }
    }
  }
  return best;
}
