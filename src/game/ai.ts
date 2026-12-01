import type { InputState } from './types';
import { noInput } from './types';
import type { Fighter } from './fight';

export type AIIntent = 'approach' | 'retreat' | 'attack' | 'block' | 'wait' | 'super';

export interface AIBrain {
  think: number;
  intent: AIIntent;
  intentTime: number;
  reaction: number;
  attack: 'punch' | 'kick';
  fired: boolean;
  guardHold: number;
  superCd: number;
  combo: number;
}

export function createBrain(): AIBrain {
  return {
    think: 0,
    intent: 'approach',
    intentTime: 0,
    reaction: 0,
    attack: 'punch',
    fired: false,
    guardHold: 0,
    superCd: 0,
    combo: 0,
  };
}

/**
 * Layered opponent brain: perception is a cheap read of distance/state, the
 * plan refreshes at 7-11 Hz, reflexes (guard, whiff punish, anti-air) fire on
 * their own shorter timers, and every action waits out a reaction delay so the
 * CPU never looks like it is reading inputs.
 *
 * It spends Kazhap only on supers that should connect, blocks incoming strings,
 * punishes recovery, kicks jump-ins and pushes for corner pressure.
 */
export function aiInput(
  self: Fighter,
  foe: Fighter,
  dt: number,
  brain: AIBrain,
  rand: () => number,
): InputState {
  const input = noInput();
  const cfg = self.def.ai;
  const dist = Math.abs(foe.x - self.x);
  const dir = foe.x >= self.x ? 1 : -1;

  if (self.state === 'ko' || self.state === 'victory' || self.state === 'hit' || self.state === 'stunned') {
    return input;
  }

  brain.think -= dt;
  brain.intentTime -= dt;
  brain.reaction -= dt;
  brain.guardHold = Math.max(0, brain.guardHold - dt);
  brain.superCd = Math.max(0, brain.superCd - dt);

  const power = self.def.power;
  const superReady = self.kazhap >= power.cost && brain.superCd <= 0;
  const foeSwinging = foe.state === 'attack' && foe.t < 0.22;
  const foeRecovering =
    foe.state === 'hit' ||
    foe.state === 'stunned' ||
    (foe.state === 'attack' && foe.t > 0.2) ||
    (foe.state === 'super' && foe.superTime > power.windup);
  const foeAir = foe.y > 0.45;
  const foeSuper = foe.state === 'super' && dist < foe.def.power.range + 0.5;
  const foeDodging = foe.state === 'dodge' || foe.invuln > 0.08;
  const cornered = Math.abs(self.x) > 3.5;

  // Reflexes: dodge a super, guard a string, back off from a whiffed swing.
  if (brain.reaction <= 0 && self.state !== 'super' && self.state !== 'dodge') {
    if (foeSuper && rand() < 0.55 + cfg.block * 0.35 && self.y < 0.05) {
      input.dodge = true;
      brain.reaction = 0.12;
      brain.think = 0.14;
      brain.intent = 'retreat';
      brain.intentTime = 0.28;
      return input;
    }
    if (foeSwinging && dist < 2.35 && rand() < cfg.block * 0.85 && brain.guardHold <= 0) {
      brain.intent = 'block';
      brain.intentTime = 0.22 + rand() * 0.2;
      brain.guardHold = 0.3;
      brain.reaction = 0.06;
      input.block = true;
      return input;
    }
  }

  // Planning pass.
  if (brain.think <= 0) {
    brain.think = Math.max(0.07, cfg.think * (0.7 + rand() * 0.55));
    brain.reaction = Math.max(brain.reaction, cfg.reaction * (0.7 + rand() * 0.6));

    if (superReady) {
      const reach = power.range * 0.94;
      const linedUp = dist <= reach && foe.y < 1.05 && !foeDodging && foe.state !== 'ko';
      const pointBlank = dist <= reach * 0.62;
      if (linedUp && (foeRecovering || pointBlank || rand() < cfg.superAt)) {
        brain.intent = 'super';
        brain.fired = false;
        brain.intentTime = 0.6;
        brain.reaction = 0.05 + rand() * 0.09;
      } else if (dist > reach) {
        brain.intent = 'approach';
        brain.intentTime = 0.5;
      }
    } else if (dist < 1.9 && (foeRecovering || foe.state === 'stunned')) {
      brain.intent = 'attack';
      brain.attack = dist > 1.5 ? 'kick' : 'punch';
      brain.fired = false;
      brain.reaction = 0.04 + rand() * cfg.reaction * 0.5;
    } else if (foeAir && dist < 2.0) {
      brain.intent = 'attack';
      brain.attack = 'kick';
      brain.fired = false;
      brain.reaction = 0.04 + rand() * 0.09;
    } else if (dist > 1.75) {
      brain.intent = rand() < cfg.aggression + 0.22 ? 'approach' : 'wait';
      brain.intentTime = 0.45;
    } else if (rand() < cfg.aggression) {
      brain.intent = 'attack';
      brain.attack = rand() < 0.6 ? 'punch' : 'kick';
      brain.fired = false;
      brain.reaction = cfg.reaction * (0.6 + rand() * 0.7);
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

  // Close-range pressure: convert any opening the plan did not already take.
  if (brain.intent !== 'super' && brain.intent !== 'attack' && brain.reaction <= 0) {
    if (dist < 1.9 && foeRecovering && rand() < 0.85) {
      brain.intent = 'attack';
      brain.attack = dist > 1.45 ? 'kick' : 'punch';
      brain.fired = false;
      brain.reaction = 0.03;
    } else if (foeAir && dist < 1.95) {
      brain.intent = 'attack';
      brain.attack = 'kick';
      brain.fired = false;
      brain.reaction = 0.03;
    }
  }

  switch (brain.intent) {
    case 'approach':
      if (dist > 1.0) {
        if (dir > 0) input.right = true;
        else input.left = true;
      } else {
        brain.intent = 'wait';
        brain.intentTime = 0.12;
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
        brain.combo = 0;
        brain.intent = 'approach';
        brain.intentTime = 0.3;
      } else if (dist > power.range * 0.9) {
        if (dir > 0) input.right = true;
        else input.left = true;
      }
      break;
    case 'attack': {
      const reach = brain.attack === 'kick' ? 1.82 : 1.46;
      if (brain.reaction <= 0) {
        if (dist <= reach && foe.invuln <= 0.05) {
          input[brain.attack] = true;
          brain.combo = brain.combo === 1 ? 0 : 1;
          brain.intent = 'wait';
          brain.intentTime = 0.16;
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
      // Step in while the reaction timer runs, so the CPU closes gaps.
      if (dist > 1.55 && brain.intentTime <= 0) {
        if (dir > 0) input.right = true;
        else input.left = true;
      }
      break;
    }
  }

  if (brain.intentTime <= -0.6) brain.intent = 'approach';
  return input;
}
