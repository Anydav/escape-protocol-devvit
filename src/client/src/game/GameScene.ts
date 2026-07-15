import Phaser from 'phaser';
import { TILE, type Cell, type Grid, generateMaze, floorTiles, bfsDistances, bfsNextStep, mazeDimsForLevel } from './maze';
import { mulberry32, hashString, shuffle } from './rng';
import { getLevelConfig, type LevelConfig } from './levels';
import { toast, updateTimerHud, updateUnitsHud, updateBuffHud, setProximity, clearProximity } from '../hud';
import { audio } from '../audio';
import { gameState } from '../state';

interface Chaser {
  tile: Cell;
  sprite: Phaser.GameObjects.Triangle;
  moving: boolean;
  stunnedUntil: number;
  patrolDir: Cell | null;
  id: number;
  baseMs: number;
  _nextAt?: number;
}

interface ItemSprite {
  tile: Cell;
  sprite: Phaser.GameObjects.Text;
  type: 'emp' | 'speed' | 'key';
  active: boolean;
}

export interface GameSceneData {
  level: number;
  /** Server-provided daily seed, shared by the whole subreddit. */
  seed: string;
  onWin: () => void;
  onLose: (reason: 'lockdown' | 'caught') => void;
}

export default class GameScene extends Phaser.Scene {
  levelNum!: number;
  cfg!: LevelConfig;
  seedStr!: string;
  onWin!: () => void;
  onLose!: (reason: 'lockdown' | 'caught') => void;

  grid!: Grid;
  gridW!: number;
  gridH!: number;
  mazeGraphics!: Phaser.GameObjects.Graphics;
  startTile!: Cell;
  exitTile!: Cell;
  exitGlow!: Phaser.GameObjects.Rectangle;

  liveRng!: () => number;
  slickSet!: Set<string>;
  empSpots!: Cell[];
  speedSpots!: Cell[];
  slickSpots!: string[];
  keycardSpot!: Cell | null;
  itemSprites: Record<string, ItemSprite> = {};

  playerTile!: Cell;
  player!: Phaser.GameObjects.Arc;
  playerMoving = false;
  playerSpeedUntil = 0;
  empReady = false;

  chasers: Chaser[] = [];
  secondSpawnedAt: number | null = null;
  awakened = false;

  keys!: {
    up: Phaser.Input.Keyboard.Key;
    down: Phaser.Input.Keyboard.Key;
    left: Phaser.Input.Keyboard.Key;
    right: Phaser.Input.Keyboard.Key;
    up2: Phaser.Input.Keyboard.Key;
    down2: Phaser.Input.Keyboard.Key;
    left2: Phaser.Input.Keyboard.Key;
    right2: Phaser.Input.Keyboard.Key;
    use: Phaser.Input.Keyboard.Key;
  };
  mobileDir: 'U' | 'D' | 'L' | 'R' | null = null;

  chaserTimer?: Phaser.Time.TimerEvent;
  countdownTimer?: Phaser.Time.TimerEvent;
  awakenTimer?: Phaser.Time.TimerEvent;
  shuffleTimer?: Phaser.Time.TimerEvent;
  timeLeft = 0;
  gameOver = false;

  constructor() {
    super('GameScene');
  }

  init(data: GameSceneData): void {
    this.levelNum = data.level;
    this.cfg = getLevelConfig(this.levelNum);
    this.seedStr = `${data.seed}-L${this.levelNum}`;
    this.onWin = data.onWin;
    this.onLose = data.onLose;
  }

  create(): void {
    gameState.activeScene = this;
    const cfg = this.cfg;
    const dims = mazeDimsForLevel(this.levelNum);
    this.grid = generateMaze(this.seedStr, dims.cols, dims.rows);
    this.gridW = this.grid[0].length;
    this.gridH = this.grid.length;
    const floors = floorTiles(this.grid);

    this.startTile = [1, 1];
    this.exitTile = [this.gridW - 2, this.gridH - 2];

    this.mazeGraphics = this.add.graphics();
    this.redrawMaze();

    this.exitGlow = this.add.rectangle(
      this.exitTile[0] * TILE + TILE / 2,
      this.exitTile[1] * TILE + TILE / 2,
      TILE - 4,
      TILE - 4,
      0x3dffb0,
      0.9
    );
    this.tweens.add({ targets: this.exitGlow, alpha: 0.35, duration: 650, yoyo: true, repeat: -1 });

    const distFromStart = bfsDistances(this.grid, this.startTile);
    const farFloors = floors
      .filter(([x, y]) => distFromStart[y][x] > 6)
      .sort((a, b) => distFromStart[b[1]][b[0]] - distFromStart[a[1]][a[0]]);

    const rng = mulberry32(hashString(this.seedStr + '-items'));
    this.liveRng = mulberry32(hashString(this.seedStr + '-shuffle'));
    const key = (t: Cell) => t[0] + ',' + t[1];
    const usedTiles = new Set([key(this.startTile), key(this.exitTile)]);
    const pick = (pool: Cell[], n: number): Cell[] => {
      const chosen: Cell[] = [];
      const shuffled = shuffle(pool, rng);
      for (const t of shuffled) {
        if (chosen.length >= n) break;
        if (usedTiles.has(key(t))) continue;
        chosen.push(t);
        usedTiles.add(key(t));
      }
      return chosen;
    };

    const empCount = Math.max(2, Math.round(floors.length / 140));
    const speedCount = Math.max(2, Math.round(floors.length / 110));
    const slickCount = Math.max(3, Math.round(floors.length / 90));

    this.empSpots = pick(farFloors.slice(0, Math.floor(farFloors.length * 0.6)), empCount);
    this.speedSpots = pick(floors, speedCount);
    this.slickSpots = pick(floors, slickCount).map(key);
    this.slickSet = new Set(this.slickSpots);
    this.keycardSpot = cfg.secondOnKeycard ? pick(farFloors, 1)[0] ?? null : null;

    this.slickSpots.forEach((k) => {
      const [x, y] = k.split(',').map(Number);
      const r = this.add.rectangle(x * TILE + TILE / 2, y * TILE + TILE / 2, TILE - 6, TILE - 6, 0x2fa9ff, 0.16);
      r.setStrokeStyle(1, 0x2fa9ff, 0.4);
    });

    this.itemSprites = {};
    this.empSpots.forEach((t, i) => {
      const s = this.add.text(t[0] * TILE + TILE / 2, t[1] * TILE + TILE / 2, '⚡', { fontSize: '16px' }).setOrigin(0.5);
      this.itemSprites['emp' + i] = { tile: t, sprite: s, type: 'emp', active: true };
    });
    this.speedSpots.forEach((t, i) => {
      const s = this.add
        .text(t[0] * TILE + TILE / 2, t[1] * TILE + TILE / 2, '◆', { fontSize: '14px', color: '#ffb238' })
        .setOrigin(0.5);
      this.itemSprites['spd' + i] = { tile: t, sprite: s, type: 'speed', active: true };
    });
    if (this.keycardSpot) {
      const t = this.keycardSpot;
      const s = this.add
        .text(t[0] * TILE + TILE / 2, t[1] * TILE + TILE / 2, '▣', { fontSize: '16px', color: '#5be6ff' })
        .setOrigin(0.5);
      this.itemSprites['key'] = { tile: t, sprite: s, type: 'key', active: true };
    }

    this.playerTile = [...this.startTile];
    this.player = this.add.circle(
      this.playerTile[0] * TILE + TILE / 2,
      this.playerTile[1] * TILE + TILE / 2,
      TILE * 0.32,
      0x5be6ff
    );
    this.player.setStrokeStyle(2, 0xbdf3ff);
    this.playerMoving = false;
    this.playerSpeedUntil = 0;
    this.empReady = false;

    this.chasers = [];
    const chaserSpawnPool = farFloors.length ? farFloors : floors;
    for (let i = 0; i < cfg.chasers; i++) {
      const spot = chaserSpawnPool[Math.min(i * 3, chaserSpawnPool.length - 1)] || floors[floors.length - 1];
      this.makeChaser(spot, i * 40);
    }
    this.secondSpawnedAt = null;

    this.awakened = !!cfg.aware;
    if (!cfg.aware) {
      this.awakenTimer = this.time.delayedCall(cfg.awakenAfterMs ?? 14000, () => this.awaken());
    }

    const w = this.gridW * TILE;
    const h = this.gridH * TILE;
    this.cameras.main.setBounds(0, 0, w, h);

    this.keys = this.input.keyboard!.addKeys({
      up: 'W',
      down: 'S',
      left: 'A',
      right: 'D',
      up2: 'UP',
      down2: 'DOWN',
      left2: 'LEFT',
      right2: 'RIGHT',
      use: 'SPACE',
    }) as GameScene['keys'];
    this.mobileDir = null;

    this.chaserTimer = this.time.addEvent({ delay: 90, loop: true, callback: () => this.tickChasers() });

    this.timeLeft = cfg.timer || 0;
    if (this.timeLeft > 0) {
      this.countdownTimer = this.time.addEvent({
        delay: 1000,
        loop: true,
        callback: () => {
          this.timeLeft -= 1;
          updateTimerHud(this.timeLeft);
          if (this.timeLeft <= 0) this.loseGame('lockdown');
        },
      });
    }
    updateTimerHud(this.timeLeft, cfg.timer === 0);
    updateUnitsHud(this.chasers.length);
    updateBuffHud(0);

    if (cfg.shuffle) {
      const interval = Math.max(6000, 15000 - (this.levelNum - 5) * 180);
      this.shuffleTimer = this.time.addEvent({ delay: interval, loop: true, callback: () => this.shuffleMaze() });
    }

    this.gameOver = false;
  }

  redrawMaze(): void {
    const g = this.mazeGraphics;
    g.clear();
    for (let y = 0; y < this.gridH; y++) {
      for (let x = 0; x < this.gridW; x++) {
        const px = x * TILE;
        const py = y * TILE;
        if (this.grid[y][x] === 1) {
          g.fillStyle(0x132530, 1);
          g.fillRect(px, py, TILE, TILE);
          g.lineStyle(1, 0x1f3d47, 0.6);
          g.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
        } else {
          g.fillStyle(0x0e1a20, 1);
          g.fillRect(px, py, TILE, TILE);
        }
      }
    }
  }

  // Toggles a handful of interior wall/floor tiles, but only keeps a change if
  // the player can still reach the exit afterward — disorienting, never unfair.
  shuffleMaze(): void {
    if (this.gameOver) return;
    const changes = Math.min(8, 3 + Math.floor(this.levelNum / 10));
    const key = (t: Cell) => t[0] + ',' + t[1];
    const forbidden = new Set([key(this.startTile), key(this.exitTile), key(this.playerTile)]);
    this.chasers.forEach((c) => forbidden.add(key(c.tile)));
    Object.values(this.itemSprites).forEach((it) => {
      if (it.active) forbidden.add(key(it.tile));
    });

    const candidates: Cell[] = [];
    for (let y = 2; y < this.gridH - 2; y++) {
      for (let x = 2; x < this.gridW - 2; x++) {
        const k = x + ',' + y;
        if (forbidden.has(k)) continue;
        candidates.push([x, y]);
      }
    }
    const pool = shuffle(candidates, this.liveRng);
    let applied = 0;
    for (const [x, y] of pool) {
      if (applied >= changes) break;
      const before = this.grid[y][x];
      this.grid[y][x] = before === 0 ? 1 : 0;
      const dist = bfsDistances(this.grid, this.playerTile);
      const stillReachable = dist[this.exitTile[1]][this.exitTile[0]] !== -1;
      if (!stillReachable) {
        this.grid[y][x] = before;
        continue;
      }
      applied++;
    }
    if (applied > 0) {
      this.redrawMaze();
      this.cameras.main.flash(200, 91, 230, 255, false);
      toast('ARIA is reconfiguring the corridors...');
    }
  }

  makeChaser(tile: Cell, baseMsOffset?: number): Chaser {
    const c = this.add.triangle(0, 0, 0, -13, 11, 10, -11, 10, 0xff4d5e, 1);
    c.setPosition(tile[0] * TILE + TILE / 2, tile[1] * TILE + TILE / 2);
    c.setStrokeStyle(2, 0xffb3ba);
    this.tweens.add({ targets: c, scale: { from: 1, to: 1.16 }, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    const chaser: Chaser = {
      tile: [...tile] as Cell,
      sprite: c,
      moving: false,
      stunnedUntil: 0,
      patrolDir: null,
      id: this.chasers.length,
      baseMs: this.cfg.moveMs + (baseMsOffset || 0),
    };
    this.chasers.push(chaser);
    return chaser;
  }

  spawnSecondChaser(): void {
    if (this.secondSpawnedAt !== null) return;
    this.secondSpawnedAt = this.time.now;
    const farthest: Cell = [this.gridW - 3, 2];
    const tile: Cell = this.grid[farthest[1]][farthest[0]] === 0 ? farthest : this.startTile;
    this.makeChaser(tile);
    this.awaken();
    updateUnitsHud(this.chasers.length);
  }

  awaken(): void {
    if (this.gameOver || this.awakened) return;
    this.awakened = true;
    this.cameras.main.flash(450, 255, 77, 94, false);
    toast('ARIA: "I know exactly where you are now."');
    this.chasers.forEach((c) => {
      c.baseMs = Math.max(220, Math.round(c.baseMs * 0.85));
    });
  }

  updateProximity(): void {
    if (this.gameOver) return;
    let minD = Infinity;
    for (const c of this.chasers) {
      const d = Math.abs(c.tile[0] - this.playerTile[0]) + Math.abs(c.tile[1] - this.playerTile[1]);
      if (d < minD) minD = d;
    }
    const near = minD <= 3;
    setProximity(near, near ? 'ARIA IS CLOSE' : this.awakened && !this.cfg.aware ? 'ARIA IS FULLY AWARE' : '');

    let tension = Math.max(0, 1 - minD / 10);
    if (this.awakened) tension = Math.max(tension, 0.3);
    if (this.timeLeft > 0 && this.timeLeft <= 15) tension = Math.max(tension, 0.85);
    audio.setTension(tension);
  }

  tryMove(dx: number, dy: number): void {
    if (this.gameOver || this.playerMoving) return;
    const nx = this.playerTile[0] + dx;
    const ny = this.playerTile[1] + dy;
    if (nx < 0 || ny < 0 || nx >= this.gridW || ny >= this.gridH || this.grid[ny][nx] === 1) return;
    this.playerMoving = true;
    const speedBoost = this.time.now < this.playerSpeedUntil;
    const dur = speedBoost ? 95 : 150;
    this.tweens.add({
      targets: this.player,
      x: nx * TILE + TILE / 2,
      y: ny * TILE + TILE / 2,
      duration: dur,
      onComplete: () => {
        this.playerTile = [nx, ny];
        this.playerMoving = false;
        this.checkTileEvents();
      },
    });
  }

  checkTileEvents(): void {
    if (this.gameOver) return;
    const [px, py] = this.playerTile;
    if (px === this.exitTile[0] && py === this.exitTile[1]) {
      this.winGame();
      return;
    }
    for (const id in this.itemSprites) {
      const item = this.itemSprites[id];
      if (!item.active) continue;
      if (item.tile[0] === px && item.tile[1] === py) {
        item.sprite.destroy();
        item.active = false;
        if (item.type === 'emp') {
          this.empReady = true;
          toast('EMP charged — press SPACE near ARIA');
        }
        if (item.type === 'speed') {
          this.playerSpeedUntil = this.time.now + 4500;
          updateBuffHud(4500, () => this.time.now < this.playerSpeedUntil);
          toast('Adrenaline: speed boost active');
        }
        if (item.type === 'key') {
          toast('ARIA: "A second unit is online."');
          this.spawnSecondChaser();
        }
      }
    }
    this.checkCatch();
  }

  tickChasers(): void {
    if (this.gameOver) return;
    const now = this.time.now;
    const cfg = this.cfg;
    for (const c of this.chasers) {
      if (c.moving) continue;
      if (now < c.stunnedUntil) continue;
      c._nextAt = c._nextAt || 0;
      if (now < c._nextAt) continue;

      const dist = bfsDistances(this.grid, this.playerTile);
      const dToPlayer = dist[c.tile[1]][c.tile[0]];
      const shouldChase = cfg.aware || this.awakened || (dToPlayer !== -1 && dToPlayer <= cfg.detectRadius);

      let next: Cell;
      if (shouldChase) {
        next = bfsNextStep(this.grid, c.tile, this.playerTile);
      } else {
        next = this.patrolStep(c);
      }
      const slick = this.slickSet.has(c.tile[0] + ',' + c.tile[1]);
      let ms = c.baseMs * (shouldChase ? 1 : 1.5);
      if (slick) ms *= 1.8;

      if (next[0] !== c.tile[0] || next[1] !== c.tile[1]) {
        c.moving = true;
        this.tweens.add({
          targets: c.sprite,
          x: next[0] * TILE + TILE / 2,
          y: next[1] * TILE + TILE / 2,
          duration: Math.min(ms, 520),
          onComplete: () => {
            c.tile = next;
            c.moving = false;
            c._nextAt = this.time.now + Math.max(ms - Math.min(ms, 520), 0);
            this.checkCatch();
          },
        });
      } else {
        c._nextAt = this.time.now + ms;
      }
    }
    this.updateProximity();
  }

  patrolStep(c: Chaser): Cell {
    const dirs: Cell[] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    const options = dirs
      .map(([dx, dy]) => [c.tile[0] + dx, c.tile[1] + dy] as Cell)
      .filter(([x, y]) => x >= 0 && y >= 0 && x < this.gridW && y < this.gridH && this.grid[y][x] === 0);
    if (!options.length) return c.tile;
    if (c.patrolDir) {
      const cont: Cell = [c.tile[0] + c.patrolDir[0], c.tile[1] + c.patrolDir[1]];
      if (options.some((o) => o[0] === cont[0] && o[1] === cont[1]) && Math.random() < 0.7) return cont;
    }
    const choice = options[Math.floor(Math.random() * options.length)];
    c.patrolDir = [choice[0] - c.tile[0], choice[1] - c.tile[1]];
    return choice;
  }

  checkCatch(): void {
    if (this.gameOver) return;
    for (const c of this.chasers) {
      if (c.tile[0] === this.playerTile[0] && c.tile[1] === this.playerTile[1]) {
        this.loseGame('caught');
        return;
      }
    }
  }

  useEmp(): void {
    if (!this.empReady || this.gameOver) return;
    this.empReady = false;
    const now = this.time.now;
    let hit = false;
    for (const c of this.chasers) {
      const dx = Math.abs(c.tile[0] - this.playerTile[0]);
      const dy = Math.abs(c.tile[1] - this.playerTile[1]);
      if (dx + dy <= 6) {
        c.stunnedUntil = now + 3000;
        c.sprite.setFillStyle(0x2fa9ff);
        hit = true;
        this.time.delayedCall(3000, () => c.sprite.setFillStyle(0xff4d5e));
      }
    }
    toast(hit ? 'EMP discharged — units stunned' : 'EMP discharged — no units in range');
  }

  private stopTimers(): void {
    this.chaserTimer?.remove();
    this.countdownTimer?.remove();
    this.awakenTimer?.remove();
    this.shuffleTimer?.remove();
    clearProximity();
    audio.setTension(0);
  }

  winGame(): void {
    this.gameOver = true;
    this.stopTimers();
    this.time.delayedCall(150, () => this.onWin());
  }

  loseGame(reason: 'lockdown' | 'caught'): void {
    this.gameOver = true;
    this.stopTimers();
    this.time.delayedCall(150, () => this.onLose(reason));
  }

  update(): void {
    if (this.gameOver) return;
    const k = this.keys;
    let dx = 0;
    let dy = 0;
    if (k.left.isDown || k.left2.isDown || this.mobileDir === 'L') dx = -1;
    else if (k.right.isDown || k.right2.isDown || this.mobileDir === 'R') dx = 1;
    else if (k.up.isDown || k.up2.isDown || this.mobileDir === 'U') dy = -1;
    else if (k.down.isDown || k.down2.isDown || this.mobileDir === 'D') dy = 1;
    if (dx || dy) this.tryMove(dx, dy);
    if (Phaser.Input.Keyboard.JustDown(k.use)) this.useEmp();
  }
}