import type { InputState } from './types';
import { noInput } from './types';
import type { Fighter } from './fight';

export type AIIntent = 'approach' | 'retreat' | 'attack' | 'block' | 'wait' | 'super' | 'dodge';

export interface AIBrain {
  think: number;
  intent: AIIntent;
  intentTime: number;
  reaction: number;
  attack: 'punch' | 'kick';
  fired: boolean;
  guardHold: number;
  superCd: number;
  dodgeCd: number;
  comboStep: number;
  comboTarget: number;
  foeSpamScore: number;
  wasFoeAttacking: boolean;
}

export function createBrain(): AIBrain {
  return {
    think: Math.random() * 0.12,
    intent: 'approach',
    intentTime: 0,
    reaction: Math.random() * 0.08,
    attack: 'punch',
    fired: false,
    guardHold: 0,
    superCd: 0,
    dodgeCd: 0,
    comboStep: 0,
    comboTarget: 2,
    foeSpamScore: 0,
    wasFoeAttacking: false,
  };
}

interface DifficultyTuning {
  reactionScale: number;
  aggressionDelta: number;
  blockDelta: number;
  comboChance: number;
  dodgeChance: number;
}

function difficultyForRound(round: number, isBoss: boolean): DifficultyTuning {
  if (isBoss || round >= 4) {
    return { reactionScale: 0.72, aggressionDelta: 0.12, blockDelta: 0.16, comboChance: 0.9, dodgeChance: 0.32 };
  }
  if (round === 3) {
    return { reactionScale: 0.92, aggressionDelta: 0.04, blockDelta: 0.04, comboChance: 0.78, dodgeChance: 0.22 };
  }
  if (round === 2) {
    return { reactionScale: 1.12, aggressionDelta: -0.04, blockDelta: -0.06, comboChance: 0.62, dodgeChance: 0.14 };
  }
  // Round 1: Competitive with real combos
  return { reactionScale: 1.35, aggressionDelta: -0.1, blockDelta: -0.14, comboChance: 0.44, dodgeChance: 0.08 };
}

/**
 * Layered opponent brain:
 * - Tracks player spam patterns & missed attacks (whiff punish).
 * - Executes varied punch->kick combos during hit-confirm windows.
 * - Blocks, dodges, spaces appropriately, and adapts aggression by health.
 * - Scales cleanly across Campaign Rounds 1-4 while giving each fighter a distinct style.
 */
export function aiInput(
  self: Fighter,
  foe: Fighter,
  dt: number,
  brain: AIBrain,
  rand: () => number,
  round = 2,
): InputState {
  const input = noInput();
  const cfg = self.def.ai;
  const isBoss = self.def.id === 'swami';
  const diff = difficultyForRound(round, isBoss);
  const dist = Math.abs(foe.x - self.x);
  const dir = foe.x >= self.x ? 1 : -1;

  if (self.state === 'ko' || self.state === 'victory' || self.state === 'hit' || self.state === 'stunned') {
    brain.comboStep = 0;
    return input;
  }

  brain.think -= dt;
  brain.intentTime -= dt;
  brain.reaction -= dt;
  brain.guardHold = Math.max(0, brain.guardHold - dt);
  brain.superCd = Math.max(0, brain.superCd - dt);
  brain.dodgeCd = Math.max(0, brain.dodgeCd - dt);
  brain.foeSpamScore = Math.max(0, brain.foeSpamScore - dt * 0.45);

  const foeAttackingNow = foe.state === 'attack';
  if (foeAttackingNow && !brain.wasFoeAttacking) {
    brain.foeSpamScore = Math.min(3, brain.foeSpamScore + (foe.repeatCount > 0 ? 1.1 : 0.45));
  }
  brain.wasFoeAttacking = foeAttackingNow;

  // Health-based adaptation & character personality modifiers
  const hpRatio = self.hp / Math.max(1, self.maxHp);
  const lowHp = hpRatio < 0.38;
  const tactical = self.def.id === 'rajan' || self.def.id === 'valli';
  const aggression = Math.max(
    0.25,
    Math.min(0.96, cfg.aggression + diff.aggressionDelta + (lowHp && !tactical ? 0.14 : 0)),
  );
  const blockRate = Math.max(
    0.2,
    Math.min(0.92, cfg.block + diff.blockDelta + (lowHp && tactical ? 0.14 : 0) + brain.foeSpamScore * 0.08),
  );
  const dodgeRate = Math.max(
    0.05,
    Math.min(0.65, diff.dodgeChance + (self.def.id === 'valli' ? 0.14 : isBoss ? 0.08 : 0)),
  );

  // Active combo chaining when our attack just landed (efficient 2-3 hit varied strings)
  if (self.state === 'attack' && self.attack && self.hasHit && self.comboCount < brain.comboTarget) {
    const a = self.attack;
    const readyToChain = self.t >= a.startup + a.active * 0.65;
    if (readyToChain && rand() < diff.comboChance) {
      // Varied combo: punch -> punch -> kick or punch -> kick -> punch
      let nextMove: 'punch' | 'kick' = a.type === 'punch' && (self.comboCount >= 2 || rand() < 0.6) ? 'kick' : 'punch';
      if (self.lastAttackType === nextMove && self.repeatCount >= 1) {
        nextMove = nextMove === 'punch' ? 'kick' : 'punch';
      }
      if (!self.prev[nextMove]) {
        input[nextMove] = true;
        brain.comboStep += 1;
        return input;
      }
    }
  }

  const power = self.def.power;
  const superReady = self.kazhap >= power.cost && brain.superCd <= 0 && self.superCooldown <= 0;
  const foeSwinging = foe.state === 'attack' && foe.t < (foe.attack?.startup ?? 0.18) + 0.06;
  const foeWhiffed =
    foe.state === 'attack' &&
    !foe.hasHit &&
    foe.attack !== null &&
    foe.t > foe.attack.startup + foe.attack.active;
  const foeRecovering =
    foe.state === 'hit' ||
    foe.state === 'stunned' ||
    foeWhiffed ||
    (foe.state === 'dodge' && foe.invuln <= 0.02);
  const foeAir = foe.y > 0.45;
  const foeSuper = foe.state === 'super' && dist < foe.def.power.range + 0.5;
  const foeDodging = foe.invuln > 0.04 || foe.state === 'knockdown' || foe.state === 'getup';
  const cornered = Math.abs(self.x) > 3.5;

  // Reflexes: dodge supers/spam, guard incoming strings, punish whiffs.
  if (brain.reaction <= 0 && self.state !== 'super' && self.state !== 'dodge') {
    if (foeSuper && rand() < 0.5 + blockRate * 0.35 && self.y < 0.05 && brain.dodgeCd <= 0) {
      input.dodge = true;
      brain.dodgeCd = 0.85;
      brain.reaction = 0.14 * diff.reactionScale;
      brain.think = 0.14;
      brain.intent = 'retreat';
      brain.intentTime = 0.25;
      return input;
    }
    if (foeSwinging && dist < 2.25 && brain.guardHold <= 0) {
      if (self.y < 0.05 && brain.dodgeCd <= 0 && (brain.foeSpamScore > 1.4 || rand() < dodgeRate * 0.45)) {
        input.dodge = true;
        brain.dodgeCd = 0.9;
        brain.reaction = 0.1 * diff.reactionScale;
        brain.intent = 'attack';
        brain.attack = 'kick';
        brain.intentTime = 0.25;
        return input;
      }
      if (rand() < blockRate * 0.88) {
        brain.intent = 'block';
        brain.intentTime = 0.22 + rand() * 0.18;
        brain.guardHold = 0.28;
        brain.reaction = 0.07 * diff.reactionScale;
        input.block = true;
        return input;
      }
    }
  }

  // Planning pass (don't overwrite an active attack/super commitment before it fires).
  if (brain.think <= 0 && brain.intent !== 'attack' && brain.intent !== 'super') {
    brain.think = Math.max(0.07, cfg.think * diff.reactionScale * (0.75 + rand() * 0.5));
    brain.reaction = Math.max(brain.reaction, cfg.reaction * diff.reactionScale * (0.7 + rand() * 0.55));
    brain.comboTarget = rand() < diff.comboChance ? (isBoss ? 4 : 3) : 2;

    if (superReady) {
      const reach = power.range * 0.94;
      const linedUp = dist <= reach && foe.y < 1.05 && !foeDodging && foe.state !== 'ko';
      const pointBlank = dist <= reach * 0.65;
      if (linedUp && (foeRecovering || pointBlank || rand() < cfg.superAt)) {
        brain.intent = 'super';
        brain.fired = false;
        brain.intentTime = 0.55;
        brain.reaction = (0.05 + rand() * 0.09) * diff.reactionScale;
      } else if (dist > reach) {
        brain.intent = 'approach';
        brain.intentTime = 0.45;
      }
    } else if (dist < 1.95 && foeRecovering) {
      brain.intent = 'attack';
      brain.attack = dist > 1.45 ? 'kick' : 'punch';
      brain.fired = false;
      brain.reaction = (0.04 + rand() * cfg.reaction * 0.45) * diff.reactionScale;
    } else if (foeAir && dist < 2.0) {
      brain.intent = 'attack';
      brain.attack = 'kick';
      brain.fired = false;
      brain.reaction = 0.05 * diff.reactionScale;
    } else if (dist > (tactical ? 2.1 : 1.75)) {
      brain.intent = rand() < aggression + 0.18 ? 'approach' : 'wait';
      brain.intentTime = 0.4;
    } else if (dist < 1.05 && tactical && rand() < 0.32) {
      // Tactical spacing: step back slightly to bait a whiff
      brain.intent = 'retreat';
      brain.intentTime = 0.22;
    } else if (rand() < aggression) {
      brain.intent = 'attack';
      brain.attack = rand() < 0.65 ? 'punch' : 'kick';
      brain.fired = false;
      brain.reaction = cfg.reaction * diff.reactionScale * (0.6 + rand() * 0.6);
    } else if (cornered) {
      brain.intent = 'approach';
      brain.intentTime = 0.3;
    } else if (rand() < 0.45) {
      brain.intent = 'retreat';
      brain.intentTime = 0.2 + rand() * 0.18;
    } else {
      brain.intent = 'block';
      brain.intentTime = 0.24;
    }
  }

  // Close-range whiff / counter punish
  if (brain.intent !== 'super' && brain.intent !== 'attack' && brain.reaction <= 0) {
    if (dist < 1.9 && foeRecovering && rand() < 0.8) {
      brain.intent = 'attack';
      brain.attack = dist > 1.42 ? 'kick' : 'punch';
      brain.fired = false;
      brain.reaction = 0.04 * diff.reactionScale;
    } else if (foeAir && dist < 1.95) {
      brain.intent = 'attack';
      brain.attack = 'kick';
      brain.fired = false;
      brain.reaction = 0.04 * diff.reactionScale;
    }
  }

  switch (brain.intent) {
    case 'approach':
      if (dist > 1.05) {
        if (dir > 0) input.right = true;
        else input.left = true;
      } else {
        brain.intent = 'wait';
        brain.intentTime = 0.1;
      }
      break;
    case 'retreat':
      if (dir > 0) input.left = true;
      else input.right = true;
      if (brain.intentTime <= 0) brain.intent = 'approach';
      break;
    case 'block':
      input.block = true;
      if (brain.intentTime <= 0) brain.intent = dist > 1.4 ? 'approach' : 'wait';
      break;
    case 'super':
      if (
        !brain.fired &&
        brain.reaction <= 0 &&
        self.kazhap >= power.cost &&
        dist <= power.range &&
        !foeDodging
      ) {
        input.super = true;
        brain.fired = true;
        brain.superCd = 1.4;
        brain.comboStep = 0;
        brain.intent = 'approach';
        brain.intentTime = 0.3;
      } else if (dist > power.range * 0.9) {
        if (dir > 0) input.right = true;
        else input.left = true;
      }
      break;
    case 'attack': {
      const reach = brain.attack === 'kick' ? 1.82 : 1.42;
      if (brain.reaction <= 0) {
        if (dist <= reach && foe.invuln <= 0.05 && foe.state !== 'knockdown' && foe.state !== 'getup') {
          if (self.cooldown <= 0) {
            input[brain.attack] = true;
            brain.comboStep = 1;
            brain.intent = 'wait';
            brain.intentTime = 0.14;
          }
        } else if (dist > reach) {
          if (dir > 0) input.right = true;
          else input.left = true;
        } else {
          brain.intent = 'wait';
          brain.intentTime = 0.1;
        }
      }
      break;
    }
    case 'wait': {
      if (dist > 1.35 && brain.intentTime <= 0) {
        if (dir > 0) input.right = true;
        else input.left = true;
      }
      if (brain.intentTime <= -0.15) {
        brain.intent = dist > 1.4 ? 'approach' : 'attack';
        brain.attack = rand() < 0.6 ? 'punch' : 'kick';
      }
      break;
    }
  }

  if (brain.intentTime <= -0.6) brain.intent = 'approach';
  return input;
}
