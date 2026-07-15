import Phaser from 'phaser';
import { $ } from './hud';
import { gameState } from './state';
import GameScene, { type GameSceneData } from './game/GameScene';
import { getLevelConfig, MAX_LEVEL } from './game/levels';
import { mazeDimsForLevel, TILE } from './game/maze';
import { fetchInit, fetchTransmissions, postProgress, postTransmission } from './api';
import { audio, updateMuteButtons } from './audio';
import type { TransmissionEntry } from '../../shared/types';

// ---------- server-backed session state ----------
let currentLevel = 1;
let escapeCount = 0;
let highestUnlocked = 1;
let dailySeed = 'local-dev-seed';
let lastLossReason: 'lockdown' | 'caught' = 'caught';
// Local echo of transmissions sent *this session*, so the death screen can
// show "YOU" lines instantly without waiting on a round trip.
const sessionTransmissions: Record<number, string[]> = {};

function escapeHtml(s: string): string {
  const d = document.createElement('div');
  d.innerText = s;
  return d.innerHTML;
}

function isTouchDevice(): boolean {
  return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
}

// ---------- screen flow ----------
const SCREENS = ['titleScreen', 'storyScreen', 'deathScreen', 'winScreen', 'endScreen', 'gameScreen'] as const;
function showOnly(id: (typeof SCREENS)[number]): void {
  SCREENS.forEach((s) => $(s).classList.toggle('hidden', s !== id));
  const touchControls = id === 'gameScreen' && isTouchDevice();
  $('dpad').classList.toggle('show', touchControls);
  $('empBtn').classList.toggle('show', touchControls);
  if (id === 'gameScreen') {
    const moveHint = document.querySelector('#controlsBar .keys');
    if (moveHint) moveHint.innerHTML = isTouchDevice() ? 'MOVE <b>D-PAD</b>' : 'MOVE <b>W</b><b>A</b><b>S</b><b>D</b>';
    const empHint = document.querySelectorAll('#controlsBar .keys')[1];
    if (empHint) empHint.innerHTML = isTouchDevice() ? 'USE EMP <b>TAP ⚡</b>' : 'USE EMP <b>SPACE</b>';
  }
}

function renderLevelSelect(): void {
  const grid = $('levelGrid');
  grid.innerHTML = '';
  for (let n = 1; n <= MAX_LEVEL; n++) {
    const b = document.createElement('button');
    b.textContent = String(n);
    b.className = 'btn ghost';
    const locked = n > highestUnlocked;
    if (locked) {
      (b as HTMLButtonElement).disabled = true;
      b.style.opacity = '0.3';
    } else {
      b.addEventListener('click', () => enterStory(n));
      if (n === highestUnlocked) b.style.borderColor = 'var(--cyan)';
    }
    grid.appendChild(b);
  }
}

function goHome(): void {
  if (gameState.phaserGame) {
    gameState.phaserGame.destroy(true);
    gameState.phaserGame = null;
  }
  gameState.activeScene = null;
  renderLevelSelect();
  showOnly('titleScreen');
}

function enterStory(levelNum: number): void {
  currentLevel = levelNum;
  const cfg = getLevelConfig(levelNum);
  $('storyTag').textContent = cfg.tag;
  $('storyTitle').textContent = cfg.title;
  $('storyBody').textContent = cfg.body;
  $('storyQuote').textContent = cfg.quote;
  $('storyBrief').textContent = cfg.brief;
  showOnly('storyScreen');
}

function enterLevel(levelNum: number): void {
  currentLevel = levelNum;
  showOnly('gameScreen');
  const cfg = getLevelConfig(levelNum);
  $('hudLevel').textContent = cfg.tag + ' — ' + cfg.title.toUpperCase();
  startPhaser(levelNum);
}

async function onGameWin(): Promise<void> {
  escapeCount += 1;
  highestUnlocked = Math.max(highestUnlocked, Math.min(currentLevel + 1, MAX_LEVEL));
  try {
    const res = await postProgress({ level: currentLevel, result: 'win' });
    highestUnlocked = res.highestUnlocked;
    escapeCount = res.escapeCount;
  } catch (e) {
    console.error('Failed to sync win progress', e);
  }
  renderLevelSelect();
  showWin();
}

async function onGameLose(reason: 'lockdown' | 'caught'): Promise<void> {
  lastLossReason = reason;
  try {
    await postProgress({ level: currentLevel, result: 'death' });
  } catch (e) {
    console.error('Failed to sync death progress', e);
  }
  await showDeath();
}

function showWin(): void {
  $('winTitle').textContent =
    currentLevel < MAX_LEVEL ? 'You reached the stairwell down.' : 'You reached the final mapped door.';
  $('winBody').textContent =
    currentLevel < MAX_LEVEL
      ? "The corridor behind you goes dark. Whatever ARIA rewrote here, it's still rewriting the next floor down."
      : 'The blast door hisses open. Cold night air. Sirens in the distance — but the building keeps going.';
  $('winStats').textContent = 'Sublevels cleared this run: ' + currentLevel + ' / ' + MAX_LEVEL;
  $('btnNextLevel').textContent =
    currentLevel < MAX_LEVEL ? 'Continue to ' + getLevelConfig(currentLevel + 1).title : "See what's next";
  showOnly('winScreen');
}

async function showDeath(): Promise<void> {
  $('deathBody').textContent =
    lastLossReason === 'lockdown'
      ? 'The lockdown sealed before you reached the door.'
      : "ARIA's chassis closes the distance. The corridor goes dark.";

  const log = $('transmissionLog');
  log.innerHTML = '<div class="transmission-item" style="opacity:.6;">Loading archive…</div>';
  showOnly('deathScreen');

  let archived: string[] = [];
  let community: TransmissionEntry[] = [];
  try {
    const res = await fetchTransmissions(currentLevel);
    archived = res.archived;
    community = res.community;
  } catch (e) {
    console.error('Failed to load transmissions', e);
  }

  log.innerHTML = '';
  archived.forEach((t) => {
    const d = document.createElement('div');
    d.className = 'transmission-item';
    d.innerHTML = '<b>ARCHIVED</b>' + escapeHtml(t);
    log.appendChild(d);
  });
  community.forEach((t) => {
    const d = document.createElement('div');
    d.className = 'transmission-item';
    d.innerHTML = '<b>' + escapeHtml(t.user.toUpperCase()) + '</b>' + escapeHtml(t.text);
    log.appendChild(d);
  });
  (sessionTransmissions[currentLevel] || []).forEach((t) => {
    const d = document.createElement('div');
    d.className = 'transmission-item you';
    d.innerHTML = '<b>YOU</b>' + escapeHtml(t);
    log.appendChild(d);
  });
}

function showEnding(): void {
  $('endStats').textContent = String(escapeCount);
  showOnly('endScreen');
}

// ---------- Phaser bootstrap ----------
function startPhaser(levelNum: number): void {
  if (gameState.phaserGame) {
    gameState.phaserGame.destroy(true);
    gameState.phaserGame = null;
  }
  const dims = mazeDimsForLevel(levelNum);
  const gw = dims.cols * 2 + 1;
  const gh = dims.rows * 2 + 1;
  const sceneData: GameSceneData = {
    level: levelNum,
    seed: dailySeed,
    onWin: () => void onGameWin(),
    onLose: (reason) => void onGameLose(reason),
  };
  const config: Phaser.Types.Core.GameConfig = {
    type: Phaser.AUTO,
    parent: 'gameCanvasWrap',
    backgroundColor: '#0a141a',
    width: gw * TILE,
    height: gh * TILE,
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: gw * TILE,
      height: gh * TILE,
    },
    scene: [],
  };
  const game = new Phaser.Game(config);
  gameState.phaserGame = game;
  game.events.once(Phaser.Core.Events.READY, () => {
    game.scene.add('GameScene', GameScene, false);
    game.scene.start('GameScene', sceneData);
  });
}
window.addEventListener('resize', () => gameState.phaserGame?.scale.refresh());

// ---------- mobile dpad / EMP wiring ----------
function bindHold(el: HTMLElement, dir: 'U' | 'D' | 'L' | 'R'): void {
  const start = (e: Event) => {
    e.preventDefault();
    if (gameState.activeScene) gameState.activeScene.mobileDir = dir;
  };
  const end = () => {
    if (gameState.activeScene && gameState.activeScene.mobileDir === dir) gameState.activeScene.mobileDir = null;
  };
  el.addEventListener('touchstart', start, { passive: false });
  el.addEventListener('touchend', end);
  el.addEventListener('mousedown', start);
  el.addEventListener('mouseup', end);
  el.addEventListener('mouseleave', end);
}

function wireStaticUi(): void {
  $('btnHow').addEventListener('click', () => {
    const box = $('howBox');
    box.style.display = box.style.display === 'none' ? 'flex' : 'none';
  });
  $('btnLevels').addEventListener('click', () => {
    const p = $('levelSelectPanel');
    p.style.display = p.style.display === 'none' ? 'block' : 'none';
  });
  $('btnStart').addEventListener('click', () => enterStory(1));
  $('btnEnterLevel').addEventListener('click', () => enterLevel(currentLevel));
  $('btnStoryHome').addEventListener('click', goHome);
  $('btnWinHome').addEventListener('click', goHome);
  $('btnHome').addEventListener('click', goHome);
  $('btnSkipTransmission').addEventListener('click', () => enterLevel(currentLevel));
  $('btnSendTransmission').addEventListener('click', () => {
    const input = $('transmissionInput') as HTMLTextAreaElement;
    const val = input.value.trim();
    if (val) {
      sessionTransmissions[currentLevel] = sessionTransmissions[currentLevel] || [];
      sessionTransmissions[currentLevel].push(val);
      postTransmission({ level: currentLevel, text: val }).catch((e) => console.error('Failed to send transmission', e));
    }
    input.value = '';
    enterLevel(currentLevel);
  });
  $('btnNextLevel').addEventListener('click', () => {
    if (currentLevel >= MAX_LEVEL) {
      showEnding();
      return;
    }
    currentLevel += 1;
    enterStory(currentLevel);
  });
  $('btnPlayAgain').addEventListener('click', () => {
    currentLevel = 1;
    enterStory(1);
  });

  // background soundtrack — starts on first interaction (browser autoplay
  // policy), persists across every screen/level since it lives outside
  // Phaser's lifecycle entirely
  document.addEventListener('pointerdown', () => audio.ensureStarted(), { once: true });
  document.addEventListener('keydown', () => audio.ensureStarted(), { once: true });
  document.querySelectorAll('.mute-btn').forEach((b) => {
    b.addEventListener('click', () => updateMuteButtons(audio.toggle()));
  });

  bindHold($('dU') as HTMLElement, 'U');
  bindHold($('dD') as HTMLElement, 'D');
  bindHold($('dL') as HTMLElement, 'L');
  bindHold($('dR') as HTMLElement, 'R');

  const empTap = (e: Event) => {
    e.preventDefault();
    gameState.activeScene?.useEmp();
  };
  $('empBtn').addEventListener('touchstart', empTap, { passive: false });
  $('empBtn').addEventListener('click', () => gameState.activeScene?.useEmp());
}

// ---------- boot ----------
async function boot(): Promise<void> {
  wireStaticUi();
  try {
    const init = await fetchInit();
    dailySeed = init.seed;
    highestUnlocked = init.highestUnlocked;
    escapeCount = init.escapeCount;
    $('todaySeedLabel').textContent = init.seed;
  } catch (e) {
    console.error('Failed to load /api/init — falling back to a local-only seed. Progress will not persist.', e);
    $('todaySeedLabel').textContent = dailySeed + ' (offline)';
  }
  renderLevelSelect();
  showOnly('titleScreen');
}

void boot();