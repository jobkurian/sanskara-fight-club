import type { AttackDef, CharacterDef, InputState } from './types';
import { noInput } from './types';

export const GRAVITY = 26;
export const JUMP_SPEED = 8.2;
export const ARENA_HALF = 4.5;
export const BODY_RADIUS = 0.62;
export const KAZHAP_REGEN = 0.8;
export const MATCH_TIME = 99;
export const COMBO_WINDOW_TIME = 2.0;
export const DODGE_DURATION = 0.36;
export const DODGE_IFRAMES = 0.24;
export const DODGE_COOLDOWN = 0.65;

export type FighterState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'land'
  | 'attack'
  | 'block'
  | 'dodge'
  | 'hit'
  | 'knockdown'
  | 'getup'
  | 'stunned'
  | 'super'
  | 'ko'
  | 'victory';

export interface Fighter {
  def: CharacterDef;
  side: 0 | 1;
  x: number;
  y: number;
  vx: number;
  vy: number;
  moveVel: number;
  moveHold: number;
  facing: 1 | -1;
  hp: number;
  maxHp: number;
  kazhap: number;
  maxKazhap: number;
  state: FighterState;
  t: number;
  attack: AttackDef | null;
  hasHit: boolean;
  lungeDone: boolean;
  cooldown: number;
  stun: number;
  invuln: number;
  flash: number;
  hitKind: 'light' | 'heavy' | 'super';
  hitDir: 1 | -1;
  kdGrounded: boolean;
  kdGroundTime: number;
  landTime: number;
  superTime: number;
  superDone: boolean;
  superCooldown: number;
  dodgeCooldown: number;
  counterWindow: number;
  lastAttackType: 'punch' | 'kick' | null;
  repeatCount: number;
  repeatTimer: number;
  comboCount: number;
  comboTimer: number;
  comboHistory: ('punch' | 'kick')[];
  bufferedAttack: 'punch' | 'kick' | null;
  bufferTimer: number;
  prev: InputState;
}

export interface MatchEventHit {
  type: 'hit';
  by: 0 | 1;
  damage: number;
  x: number;
  y: number;
  heavy: boolean;
  blocked: boolean;
  isSuper: boolean;
}

export type MatchEvent =
  | MatchEventHit
  | { type: 'combo'; by: 0 | 1; count: number; finisher: boolean }
  | { type: 'super-start'; by: 0 | 1; power: CharacterDef['power'] }
  | { type: 'super-hit'; by: 0 | 1; power: CharacterDef['power']; hit: boolean }
  | { type: 'stun'; by: 0 | 1; duration: number }
  | { type: 'jump'; by: 0 | 1 }
  | { type: 'land'; by: 0 | 1 }
  | { type: 'dodge'; by: 0 | 1 }
  | { type: 'whiff'; by: 0 | 1 }
  | { type: 'knockdown'; by: 0 | 1 }
  | { type: 'ko'; winner: 0 | 1 }
  | { type: 'end'; winner: 0 | 1; reason: 'ko' | 'time' };

export interface CombatContext {
  events: MatchEvent[];
  hitstop: number;
}

export function createFighter(def: CharacterDef, side: 0 | 1): Fighter {
  return {
    def,
    side,
    x: side === 0 ? -1.5 : 1.5,
    y: 0,
    vx: 0,
    vy: 0,
    moveVel: 0,
    moveHold: 0,
    facing: side === 0 ? 1 : -1,
    hp: def.hp,
    maxHp: def.hp,
    kazhap: 0,
    maxKazhap: def.power.cost,
    state: 'idle',
    t: 0,
    attack: null,
    hasHit: false,
    lungeDone: false,
    cooldown: 0,
    stun: 0,
    invuln: 0,
    flash: 0,
    hitKind: 'light',
    hitDir: side === 0 ? 1 : -1,
    kdGrounded: false,
    kdGroundTime: 0,
    landTime: 0,
    superTime: 0,
    superDone: false,
    superCooldown: 0,
    dodgeCooldown: 0,
    counterWindow: 0,
    lastAttackType: null,
    repeatCount: 0,
    repeatTimer: 0,
    comboCount: 0,
    comboTimer: 0,
    comboHistory: [],
    bufferedAttack: null,
    bufferTimer: 0,
    prev: noInput(),
  };
}

export function attackFor(f: Fighter, type: 'punch' | 'kick'): AttackDef {
  const isBoss = f.def.id === 'swami';
  if (type === 'punch') {
    return {
      type,
      name: f.def.punchName,
      startup: isBoss ? 0.17 : 0.12,
      active: 0.10,
      recovery: isBoss ? 0.27 : 0.24,
      reach: 1.46,
      damage: 6,
      knockback: 1.25,
      cooldown: isBoss ? 0.08 : 0.05,
    };
  }
  return {
    type,
    name: f.def.kickName,
    startup: isBoss ? 0.26 : 0.20,
    active: 0.12,
    recovery: isBoss ? 0.38 : 0.36,
    reach: 1.85,
    damage: 10,
    knockback: 4.1,
    cooldown: isBoss ? 0.11 : 0.08,
  };
}

function startAttack(f: Fighter, type: 'punch' | 'kick'): void {
  const a = attackFor(f, type);
  if (f.lastAttackType === type && f.repeatTimer > 0) {
    f.repeatCount = Math.min(4, f.repeatCount + 1);
  } else {
    f.repeatCount = 0;
  }
  f.lastAttackType = type;
  f.repeatTimer = 1.4;

  // Apply diminishing returns / longer recovery for repeated same-type attacks
  if (f.repeatCount === 1) {
    a.recovery += 0.06;
  } else if (f.repeatCount >= 2) {
    a.recovery += 0.16;
    a.cooldown += 0.08;
  }

  f.attack = a;
  f.state = 'attack';
  f.t = 0;
  f.hasHit = false;
  f.lungeDone = false;
  f.cooldown = a.startup + a.active + a.recovery + a.cooldown;
}

function startSuper(f: Fighter, ctx: CombatContext): void {
  const p = f.def.power;
  f.kazhap = Math.max(0, f.kazhap - p.cost);
  f.state = 'super';
  f.t = 0;
  f.superTime = 0;
  f.superDone = false;
  f.superCooldown = 0.45;
  f.vx = 0;
  f.invuln = Math.max(f.invuln, p.windup * 0.9);
  ctx.events.push({ type: 'super-start', by: f.side, power: p });
}

/**
 * Applies damage. Returns true when the blow actually connected.
 * Supers bypass blocking but respect dodge invulnerability.
 */
export function dealDamage(
  att: Fighter,
  def: Fighter,
  raw: number,
  knockback: number,
  ctx: CombatContext,
  heavy: boolean,
  isSuper = false,
): boolean {
  if (def.state === 'ko' || (!isSuper && (def.state === 'knockdown' || def.state === 'getup'))) return false;
  if (def.invuln > 0 && !isSuper) {
    if (def.state === 'dodge') {
      def.counterWindow = 0.65;
    }
    return false;
  }
  const blocked = !isSuper && def.state === 'block' && def.y < 0.35;
  let dmg = raw * att.def.damage * def.def.defense;
  if (blocked) {
    dmg *= heavy ? 0.3 : 0.2;
  } else if (!isSuper) {
    if (att.counterWindow > 0) {
      dmg *= 1.25;
      att.counterWindow = 0;
    }
    const repeatScale = att.repeatCount === 0 ? 1 : att.repeatCount === 1 ? 0.78 : 0.55;
    dmg *= repeatScale;
  }
  def.hp = Math.max(0, def.hp - dmg);
  const dir: 1 | -1 = def.x >= att.x ? 1 : -1;
  const weight = Math.max(0.7, def.def.weight);
  def.hitDir = dir;
  def.flash = 1;

  let isFinisher = false;
  if (!isSuper && !blocked) {
    if (att.comboTimer <= 0) {
      att.comboCount = 0;
      att.comboHistory = [];
    }
    att.comboCount += 1;
    att.comboTimer = COMBO_WINDOW_TIME;
    const moveType = att.attack?.type ?? (heavy ? 'kick' : 'punch');
    att.comboHistory.push(moveType);

    const hasMix = att.comboHistory.includes('punch') && att.comboHistory.includes('kick');
    isFinisher = att.comboCount >= 3 && hasMix && att.repeatCount < 2 && att.comboCount % 3 === 0;

    let gain = 0;
    if (isFinisher) {
      gain = 30;
    } else {
      const base = heavy ? 20 : 14;
      if (att.repeatCount === 0) gain = base;
      else if (att.repeatCount === 1) gain = Math.max(2, Math.round(base * 0.65));
      else if (att.repeatCount === 2) gain = 4;
      else gain = 0;
    }
    att.kazhap = Math.min(att.maxKazhap, att.kazhap + gain);

    if (att.comboCount >= 2) {
      ctx.events.push({ type: 'combo', by: att.side, count: att.comboCount, finisher: isFinisher });
    }
  }

  const triggerKnockdown =
    !blocked && def.hp > 0 && (isFinisher || (heavy && def.y > 0.35));

  if (blocked) {
    // Successful block awards +8 Kazhap to the defender and absorbs momentum
    def.vx += (dir * knockback * 0.35) / weight;
    def.kazhap = Math.min(def.maxKazhap, def.kazhap + 8);
  } else if (triggerKnockdown) {
    def.state = 'knockdown';
    def.t = 0;
    def.hitKind = isSuper ? 'super' : 'heavy';
    def.vx += (dir * Math.min(6.2, knockback * 1.15)) / weight;
    def.vy = Math.max(def.vy, 4.3);
    def.y = Math.max(def.y, 0.02);
    def.kdGrounded = false;
    def.kdGroundTime = 0;
    def.invuln = 0.22;
    def.attack = null;
    def.comboCount = 0;
    def.comboTimer = 0;
    def.comboHistory = [];
    ctx.events.push({ type: 'knockdown', by: att.side });
  } else {
    def.vx += (dir * knockback) / weight;
    def.state = 'hit';
    def.t = 0;
    def.hitKind = isSuper ? 'super' : heavy ? 'heavy' : 'light';
    def.stun = Math.max(def.stun, isSuper ? 0.45 : heavy ? 0.36 : 0.2);
    def.attack = null;
    def.comboCount = 0;
    def.comboTimer = 0;
    def.comboHistory = [];
  }

  ctx.hitstop = Math.max(ctx.hitstop, triggerKnockdown || isSuper ? 0.1 : heavy ? 0.08 : 0.048);

  ctx.events.push({
    type: 'hit',
    by: att.side,
    damage: Math.round(dmg),
    x: def.x,
    y: def.y + 1.15,
    heavy: heavy || triggerKnockdown,
    blocked,
    isSuper,
  });
  return true;
}

export function updateFighter(
  f: Fighter,
  foe: Fighter,
  input: InputState,
  dt: number,
  ctx: CombatContext,
): void {
  f.t += dt;
  f.cooldown = Math.max(0, f.cooldown - dt);
  f.invuln = Math.max(0, f.invuln - dt);
  f.flash = Math.max(0, f.flash - dt * 4);
  f.superCooldown = Math.max(0, f.superCooldown - dt);
  f.dodgeCooldown = Math.max(0, f.dodgeCooldown - dt);
  f.counterWindow = Math.max(0, f.counterWindow - dt);
  f.repeatTimer = Math.max(0, f.repeatTimer - dt);
  if (f.repeatTimer <= 0) f.repeatCount = 0;
  if (f.comboTimer > 0) {
    f.comboTimer = Math.max(0, f.comboTimer - dt);
    if (f.comboTimer <= 0) {
      f.comboCount = 0;
      f.comboHistory = [];
    }
  }
  f.superTime = f.state === 'super' ? f.superTime + dt : f.superTime;
  if (KAZHAP_REGEN > 0 && f.state !== 'ko' && f.state !== 'victory') {
    f.kazhap = Math.min(f.maxKazhap, f.kazhap + KAZHAP_REGEN * dt);
  }
  if (f.state !== 'ko') f.facing = foe.x >= f.x ? 1 : -1;

  const pressed = {
    jump: input.jump && !f.prev.jump,
    punch: input.punch && !f.prev.punch,
    kick: input.kick && !f.prev.kick,
    sup: input.super && !f.prev.super,
    dodge: input.dodge && !f.prev.dodge,
  };
  f.prev = { ...input };

  if (f.bufferTimer > 0) {
    f.bufferTimer = Math.max(0, f.bufferTimer - dt);
    if (f.bufferTimer <= 0) f.bufferedAttack = null;
  }
  if (f.state === 'attack') {
    if (pressed.punch) {
      f.bufferedAttack = 'punch';
      f.bufferTimer = 0.34;
    } else if (pressed.kick) {
      f.bufferedAttack = 'kick';
      f.bufferTimer = 0.34;
    }
  }

  const grounded = f.y <= 0.001;
  const actionable =
    f.state === 'idle' ||
    f.state === 'walk' ||
    f.state === 'run' ||
    f.state === 'jump' ||
    f.state === 'block';

  if (f.state === 'hit') {
    f.moveVel *= Math.exp(-16 * dt);
    f.moveHold = 0;
    f.stun = Math.max(0, f.stun - dt);
    if (f.stun <= 0) {
      f.state = grounded ? 'idle' : 'jump';
      f.t = 0;
    }
  } else if (f.state === 'knockdown') {
    f.moveVel = 0;
    f.moveHold = 0;
    if (grounded && f.vy <= 0) {
      if (!f.kdGrounded) {
        f.kdGrounded = true;
        f.kdGroundTime = 0;
      }
      f.kdGroundTime += dt;
      if (f.kdGroundTime >= 0.48) {
        f.state = 'getup';
        f.t = 0;
        f.invuln = Math.max(f.invuln, 0.45);
      }
    }
  } else if (f.state === 'getup') {
    f.moveVel = 0;
    if (f.t >= 0.42) {
      f.state = 'idle';
      f.t = 0;
    }
  } else if (f.state === 'land') {
    f.moveVel *= Math.exp(-18 * dt);
    f.landTime = Math.max(0, f.landTime - dt);
    if (input.block) {
      f.state = 'block';
      f.t = 0;
    } else if (f.landTime <= 0.04 && pressed.punch && f.cooldown <= 0) {
      startAttack(f, 'punch');
    } else if (f.landTime <= 0.04 && pressed.kick && f.cooldown <= 0) {
      startAttack(f, 'kick');
    } else if (f.landTime <= 0) {
      f.state = 'idle';
      f.t = 0;
    }
  } else if (f.state === 'stunned') {
    f.moveVel *= Math.exp(-14 * dt);
    f.stun = Math.max(0, f.stun - dt);
    if (f.stun <= 0) {
      f.state = 'idle';
      f.t = 0;
    }
  } else if (f.state === 'dodge') {
    f.moveVel *= Math.exp(-10 * dt);
    if (f.t >= DODGE_DURATION) {
      f.state = 'idle';
      f.t = 0;
    }
  } else if (f.state === 'attack' && f.attack) {
    const a = f.attack;
    f.moveVel *= Math.exp(-18 * dt);
    // Controlled forward step & weight transfer on strike
    if (!f.lungeDone && f.t >= a.startup * 0.65) {
      f.lungeDone = true;
      if (grounded) {
        f.vx += f.facing * (a.type === 'kick' ? 1.45 : 0.85);
      }
    }
    // Body-part matched hitbox check during active frames
    if (!f.hasHit && f.t >= a.startup && f.t <= a.startup + a.active) {
      const toFoe = foe.x - f.x;
      const inFront = toFoe * f.facing >= -0.25;
      const effReach = a.reach * f.def.scale + BODY_RADIUS * 0.25 * foe.def.scale;
      const attMinY = f.y + (a.type === 'kick' ? 0.32 : 0.82);
      const attMaxY = f.y + (a.type === 'kick' ? 1.65 : 1.78) * f.def.scale;
      const foeMinY = foe.y;
      const foeMaxY = foe.y + (foe.state === 'dodge' ? 1.2 : 1.85) * foe.def.scale;
      const yOverlap = attMinY <= foeMaxY && attMaxY >= foeMinY;
      if (inFront && Math.abs(toFoe) <= effReach && yOverlap) {
        if (dealDamage(f, foe, a.damage, a.knockback, ctx, a.type === 'kick')) f.hasHit = true;
      }
    }
    // Combo chain window: after landing a hit, allow buffered or fresh inputs to chain easily
    const inChainWindow = f.hasHit && f.t >= a.startup + a.active * 0.6 && f.t < a.startup + a.active + a.recovery;
    if (inChainWindow && f.comboCount < 6) {
      const wantPunch = pressed.punch || f.bufferedAttack === 'punch';
      const wantKick = pressed.kick || f.bufferedAttack === 'kick';
      const canPunch = wantPunch && !(f.lastAttackType === 'punch' && f.repeatCount >= 1);
      const canKick = wantKick && !(f.lastAttackType === 'kick' && f.repeatCount >= 1);
      if (canPunch) {
        f.bufferedAttack = null;
        f.bufferTimer = 0;
        startAttack(f, 'punch');
      } else if (canKick) {
        f.bufferedAttack = null;
        f.bufferTimer = 0;
        startAttack(f, 'kick');
      }
    }
    if (f.state === 'attack' && f.attack && f.t >= a.startup + a.active + a.recovery) {
      if (!f.hasHit) {
        // Missed attack: full recovery completed + brief whiff vulnerability
        f.cooldown = Math.max(f.cooldown, 0.14);
        ctx.events.push({ type: 'whiff', by: f.side });
      }
      f.state = grounded ? 'idle' : 'jump';
      f.attack = null;
      f.t = 0;
    }
  } else if (f.state === 'super') {
    f.moveVel = 0;
    const p = f.def.power;
    if (!f.superDone && f.superTime >= p.windup) {
      f.superDone = true;
      const inRange = Math.abs(foe.x - f.x) <= p.range && Math.abs(foe.y - f.y) < 2.2;
      if (inRange) {
        dealDamage(f, foe, p.damage, p.knockback, ctx, true, true);
        if (p.stun > 0 && foe.state !== 'ko') {
          foe.state = 'stunned';
          foe.stun = p.stun;
          foe.t = 0;
          ctx.events.push({ type: 'stun', by: f.side, duration: p.stun });
        }
      }
      ctx.events.push({ type: 'super-hit', by: f.side, power: p, hit: inRange });
    }
    if (f.superTime >= p.windup + p.recovery) {
      f.state = grounded ? 'idle' : 'jump';
      f.t = 0;
    }
  } else if (f.state === 'ko' || f.state === 'victory') {
    f.moveVel = 0;
    // frozen in place; physics below still settles the body
  } else if (actionable) {
    if (input.block && grounded) {
      f.moveVel *= Math.exp(-22 * dt);
      f.moveHold = 0;
      if (f.state !== 'block') f.t = 0;
      f.state = 'block';
    } else {
      if (f.state === 'block') {
        f.state = 'idle';
        f.t = 0;
      }
      const mx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      const movingForward = mx !== 0 && mx === f.facing;
      if (movingForward && grounded) {
        f.moveHold += dt;
      } else {
        f.moveHold = 0;
      }
      const isRunning = movingForward && grounded && f.moveHold > 0.28;
      const moveMult = grounded ? (isRunning ? 1.28 : movingForward ? 1.0 : 0.84) : 0.82;
      const targetVel = mx * f.def.speed * moveMult;
      const accel = mx !== 0 ? (grounded ? 24 : 12) : grounded ? 28 : 4;
      const k = 1 - Math.exp(-accel * dt);
      f.moveVel += (targetVel - f.moveVel) * k;
      if (Math.abs(f.moveVel) < 0.04 && mx === 0) f.moveVel = 0;

      if (grounded) {
        if (Math.abs(f.moveVel) > 0.25 || mx !== 0) {
          f.state = isRunning ? 'run' : 'walk';
        } else if (f.state !== 'jump') {
          f.state = 'idle';
        }
      }

      if (pressed.jump && grounded) {
        f.vy = JUMP_SPEED;
        f.y = 0.002;
        f.state = 'jump';
        f.t = 0;
        f.moveHold = 0;
        ctx.events.push({ type: 'jump', by: f.side });
      }
      if (pressed.sup && grounded && f.kazhap >= f.def.power.cost && f.superCooldown <= 0) {
        startSuper(f, ctx);
      } else if (pressed.punch && f.cooldown <= 0) {
        startAttack(f, 'punch');
      } else if (pressed.kick && f.cooldown <= 0) {
        startAttack(f, 'kick');
      } else if (pressed.dodge && grounded && f.dodgeCooldown <= 0) {
        f.state = 'dodge';
        f.t = 0;
        f.invuln = Math.max(f.invuln, DODGE_IFRAMES);
        f.dodgeCooldown = DODGE_COOLDOWN;
        f.vx += -f.facing * 2.1;
        ctx.events.push({ type: 'dodge', by: f.side });
      }
    }
  }

  // physics & momentum
  if (f.y > 0 || f.vy !== 0) {
    f.vy -= GRAVITY * dt;
    f.y += f.vy * dt;
    if (f.y <= 0) {
      f.y = 0;
      if (f.state === 'knockdown' && !f.kdGrounded && f.vy < -2.5) {
        // Small realistic bounce upon hitting the mat
        f.vy = 1.6;
        f.kdGrounded = true;
        f.kdGroundTime = 0;
      } else {
        f.vy = 0;
        if (f.state === 'jump') {
          f.state = 'land';
          f.landTime = 0.11;
          f.t = 0;
          ctx.events.push({ type: 'land', by: f.side });
        }
      }
    }
  }
  f.x += (f.moveVel + f.vx) * dt;
  const friction = f.y > 0.02 ? 2.4 : 8.5;
  f.vx *= Math.exp(-friction * dt);
  if (Math.abs(f.vx) < 0.04) f.vx = 0;
  if (f.x < -ARENA_HALF) {
    f.x = -ARENA_HALF;
    f.vx = 0;
    f.moveVel = 0;
  } else if (f.x > ARENA_HALF) {
    f.x = ARENA_HALF;
    f.vx = 0;
    f.moveVel = 0;
  }
}

export interface MatchOptions {
  round: number;
  rounds: number;
  boss: boolean;
}

export class Match implements CombatContext {
  fighters: [Fighter, Fighter];
  events: MatchEvent[] = [];
  phase: 'fight' | 'ko' | 'over' = 'fight';
  time = MATCH_TIME;
  hitstop = 0;
  winner: 0 | 1 | null = null;
  reason: 'ko' | 'time' = 'ko';
  round: number;
  rounds: number;
  boss: boolean;
  koTime = 0;

  constructor(a: CharacterDef, b: CharacterDef, opts: MatchOptions) {
    this.fighters = [createFighter(a, 0), createFighter(b, 1)];
    this.round = opts.round;
    this.rounds = opts.rounds;
    this.boss = opts.boss;
  }

  update(dt: number, ia: InputState, ib: InputState): void {
    if (this.phase === 'over') return;
    if (this.hitstop > 0) {
      this.hitstop = Math.max(0, this.hitstop - dt);
      return;
    }
    const [f0, f1] = this.fighters;

    if (this.phase === 'ko') {
      this.koTime += dt;
      updateFighter(f0, f1, noInput(), dt, this);
      updateFighter(f1, f0, noInput(), dt, this);
      if (this.koTime >= 2.2) {
        this.phase = 'over';
        this.events.push({ type: 'end', winner: this.winner ?? 0, reason: this.reason });
      }
      return;
    }

    this.time = Math.max(0, this.time - dt);
    updateFighter(f0, f1, ia, dt, this);
    updateFighter(f1, f0, ib, dt, this);

    const dx = f1.x - f0.x;
    const minSep = BODY_RADIUS * (f0.def.scale + f1.def.scale) * 0.5;
    if (Math.abs(dx) < minSep && Math.abs(f0.y - f1.y) < 1.1) {
      const dir = dx >= 0 ? 1 : -1;
      const push = (minSep - Math.abs(dx)) / 2;
      f0.x -= dir * push;
      f1.x += dir * push;
      f0.x = Math.max(-ARENA_HALF, Math.min(ARENA_HALF, f0.x));
      f1.x = Math.max(-ARENA_HALF, Math.min(ARENA_HALF, f1.x));
      const rem = minSep - Math.abs(f1.x - f0.x);
      if (rem > 0.001) {
        if (Math.abs(f0.x) >= ARENA_HALF - 0.001) f1.x = Math.max(-ARENA_HALF, Math.min(ARENA_HALF, f0.x + dir * minSep));
        else if (Math.abs(f1.x) >= ARENA_HALF - 0.001) f0.x = Math.max(-ARENA_HALF, Math.min(ARENA_HALF, f1.x - dir * minSep));
      }
    }

    if (f0.hp <= 0 || f1.hp <= 0) {
      this.finish('ko');
      return;
    }
    if (this.time <= 0) {
      this.finish('time');
    }
  }

  private finish(reason: 'ko' | 'time'): void {
    const [f0, f1] = this.fighters;
    let w: 0 | 1;
    if (reason === 'ko') {
      if (f0.hp <= 0 && f1.hp <= 0) w = f0.hp >= f1.hp ? 0 : 1;
      else w = f0.hp <= 0 ? 1 : 0;
    } else {
      w = f0.hp === f1.hp ? 0 : f0.hp > f1.hp ? 0 : 1;
    }
    this.winner = w;
    this.reason = reason;
    this.phase = 'ko';
    this.koTime = 0;
    this.hitstop = 0;
    const win = this.fighters[w];
    const lose = this.fighters[w === 0 ? 1 : 0];
    lose.state = 'ko';
    lose.t = 0;
    lose.attack = null;
    lose.stun = 0;
    lose.vx = lose.x >= win.x ? 2.5 : -2.5;
    win.state = 'victory';
    win.t = 0;
    win.attack = null;
    this.events.push({ type: 'ko', winner: w });
  }

  drain(): MatchEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  /**
   * Called by the cinematic director at the exact impact timestamp of an ultimate.
   * Ensures damage, stun, and knockback are applied once during the frozen cutscene.
   */
  resolveSuperHit(by: 0 | 1): boolean {
    const att = this.fighters[by];
    const def = this.fighters[by === 0 ? 1 : 0];
    const p = att.def.power;
    if (att.superDone) return false;
    att.superDone = true;
    // During cinematic ultimates, the attacker closes in or strikes across the arena
    const inRange = Math.abs(def.x - att.x) <= Math.max(p.range + 2.5, 6.5);
    if (inRange) {
      if (def.state === 'knockdown' || def.state === 'getup') {
        def.state = 'hit';
      }
      def.invuln = 0;
      dealDamage(att, def, p.damage, p.knockback, this, true, true);
      if (p.stun > 0 && def.state !== 'ko') {
        def.state = 'stunned';
        def.stun = p.stun;
        def.t = 0;
        this.events.push({ type: 'stun', by: att.side, duration: p.stun });
      }
    }
    this.events.push({ type: 'super-hit', by: att.side, power: p, hit: inRange });
    return inRange;
  }

  /**
   * Called by the cinematic director when the cutscene ends.
   * Restores attacker/defender to valid combat states and checks for KO.
   */
  finishSuper(by: 0 | 1): void {
    const att = this.fighters[by];
    const def = this.fighters[by === 0 ? 1 : 0];
    if (att.state === 'super') {
      att.state = att.y <= 0.001 ? 'idle' : 'jump';
      att.t = 0;
      att.cooldown = 0.25;
      att.superCooldown = 0.45;
      att.invuln = 0;
    }
    // Keep defender within arena bounds after cinematic knockback
    def.x = Math.max(-ARENA_HALF, Math.min(ARENA_HALF, def.x));
    att.x = Math.max(-ARENA_HALF, Math.min(ARENA_HALF, att.x));
    if (this.phase === 'fight' && (att.hp <= 0 || def.hp <= 0)) {
      this.finish('ko');
    }
  }
}
