import type GameScene from './game/GameScene';

export const gameState: { activeScene: GameScene | null; phaserGame: Phaser.Game | null } = {
  activeScene: null,
  phaserGame: null,
};
