import type { AttackDef, CharacterDef, InputState } from './types';
import { noInput } from './types';

export const GRAVITY = 26;
export const JUMP_SPEED = 8.2;
export const ARENA_HALF = 4.5;
export const BODY_RADIUS = 0.62;
export const KAZHAP_REGEN = 6;
export const MATCH_TIME = 99;

export type FighterState =
  | 'idle'
  | 'walk'
  | 'jump'
  | 'attack'
  | 'block'
  | 'dodge'
  | 'hit'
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
  facing: 1 | -1;
  hp: number;
  maxHp: number;
  kazhap: number;
  state: FighterState;
  t: number;
  attack: AttackDef | null;
  hasHit: boolean;
  cooldown: number;
  stun: number;
  invuln: number;
  flash: number;
  superTime: number;
  superDone: boolean;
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
  | { type: 'super-start'; by: 0 | 1; power: CharacterDef['power'] }
  | { type: 'super-hit'; by: 0 | 1; power: CharacterDef['power']; hit: boolean }
  | { type: 'stun'; by: 0 | 1; duration: number }
  | { type: 'jump'; by: 0 | 1 }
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
    facing: side === 0 ? 1 : -1,
    hp: def.hp,
    maxHp: def.hp,
    kazhap: 20,
    state: 'idle',
    t: 0,
    attack: null,
    hasHit: false,
    cooldown: 0,
    stun: 0,
    invuln: 0,
    flash: 0,
    superTime: 0,
    superDone: false,
    prev: noInput(),
  };
}

export function attackFor(f: Fighter, type: 'punch' | 'kick'): AttackDef {
  if (type === 'punch') {
    return {
      type,
      name: f.def.punchName,
      startup: 0.09,
      active: 0.08,
      recovery: 0.14,
      reach: 1.38,
      damage: 6,
      knockback: 2.4,
      cooldown: 0.26,
    };
  }
  return {
    type,
    name: f.def.kickName,
    startup: 0.17,
    active: 0.11,
    recovery: 0.28,
    reach: 1.78,
    damage: 10,
    knockback: 4.4,
    cooldown: 0.48,
  };
}

function startAttack(f: Fighter, type: 'punch' | 'kick'): void {
  const a = attackFor(f, type);
  f.attack = a;
  f.state = 'attack';
  f.t = 0;
  f.hasHit = false;
  f.cooldown = a.startup + a.active + a.recovery + a.cooldown;
}

function startSuper(f: Fighter, ctx: CombatContext): void {
  const p = f.def.power;
  f.kazhap = Math.max(0, f.kazhap - p.cost);
  f.state = 'super';
  f.t = 0;
  f.superTime = 0;
  f.superDone = false;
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
  if (def.state === 'ko' || def.invuln > 0) return false;
  const blocked = !isSuper && def.state === 'block' && def.y < 0.35;
  let dmg = raw * att.def.damage * def.def.defense;
  if (blocked) dmg *= 0.2;
  def.hp = Math.max(0, def.hp - dmg);
  const dir: 1 | -1 = def.x >= att.x ? 1 : -1;
  const weight = Math.max(0.7, def.def.weight);
  def.vx += (dir * knockback * (blocked ? 0.35 : 1)) / weight;
  def.flash = 1;
  if (!blocked) {
    def.state = 'hit';
    def.t = 0;
    def.stun = Math.max(def.stun, heavy ? 0.34 : 0.18);
    def.attack = null;
  }
  ctx.hitstop = Math.max(ctx.hitstop, heavy ? 0.085 : 0.055);
  att.kazhap = Math.min(100, att.kazhap + (blocked ? 2 : 4));
  ctx.events.push({
    type: 'hit',
    by: att.side,
    damage: Math.round(dmg),
    x: def.x,
    y: def.y + 1.15,
    heavy,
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
  f.superTime = f.state === 'super' ? f.superTime + dt : f.superTime;
  if (f.state !== 'ko' && f.state !== 'victory') {
    f.kazhap = Math.min(100, f.kazhap + KAZHAP_REGEN * dt);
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

  const grounded = f.y <= 0.001;
  const actionable =
    f.state === 'idle' || f.state === 'walk' || f.state === 'jump' || f.state === 'block';

  if (f.state === 'hit') {
    f.stun = Math.max(0, f.stun - dt);
    if (f.stun <= 0) {
      f.state = grounded ? 'idle' : 'jump';
      f.t = 0;
    }
  } else if (f.state === 'stunned') {
    f.stun = Math.max(0, f.stun - dt);
    if (f.stun <= 0) {
      f.state = 'idle';
      f.t = 0;
    }
  } else if (f.state === 'dodge') {
    if (f.t > 0.34) {
      f.state = 'idle';
      f.t = 0;
    }
  } else if (f.state === 'attack' && f.attack) {
    const a = f.attack;
    if (!f.hasHit && f.t >= a.startup && f.t <= a.startup + a.active) {
      const dx = Math.abs(foe.x - f.x);
      if (dx <= a.reach && Math.abs(foe.y - f.y) < 1.25) {
        if (dealDamage(f, foe, a.damage, a.knockback, ctx, a.type === 'kick')) f.hasHit = true;
      }
    }
    if (f.t >= a.startup + a.active + a.recovery) {
      f.state = grounded ? 'idle' : 'jump';
      f.attack = null;
      f.t = 0;
    }
  } else if (f.state === 'super') {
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
    // frozen in place; physics below still settles the body
  } else if (actionable) {
    if (input.block && grounded) {
      if (f.state !== 'block') f.t = 0;
      f.state = 'block';
    } else {
      if (f.state === 'block') {
        f.state = 'idle';
        f.t = 0;
      }
      const mx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
      if (mx !== 0) {
        const speed = f.def.speed * (grounded ? 1 : 0.82);
        f.x += mx * speed * dt;
        f.state = grounded ? 'walk' : 'jump';
      } else if (grounded && f.state !== 'jump') {
        f.state = 'idle';
      }
      if (pressed.jump && grounded) {
        f.vy = JUMP_SPEED;
        f.y = 0.002;
        f.state = 'jump';
        f.t = 0;
        ctx.events.push({ type: 'jump', by: f.side });
      }
      if (pressed.punch && f.cooldown <= 0) startAttack(f, 'punch');
      else if (pressed.kick && f.cooldown <= 0) startAttack(f, 'kick');
      else if (pressed.sup && f.kazhap >= f.def.power.cost) startSuper(f, ctx);
      else if (pressed.dodge && grounded) {
        f.state = 'dodge';
        f.t = 0;
        f.invuln = Math.max(f.invuln, 0.32);
      }
    }
  }

  // physics
  if (f.y > 0 || f.vy !== 0) {
    f.vy -= GRAVITY * dt;
    f.y += f.vy * dt;
    if (f.y <= 0) {
      f.y = 0;
      f.vy = 0;
      if (f.state === 'jump') {
        f.state = 'idle';
        f.t = 0;
      }
    }
  }
  f.x += f.vx * dt;
  f.vx *= Math.exp(-6 * dt);
  if (f.x < -ARENA_HALF) {
    f.x = -ARENA_HALF;
    f.vx = 0;
  } else if (f.x > ARENA_HALF) {
    f.x = ARENA_HALF;
    f.vx = 0;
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
    if (Math.abs(dx) < BODY_RADIUS) {
      const dir = dx >= 0 ? 1 : -1;
      const push = (BODY_RADIUS - Math.abs(dx)) / 2;
      f0.x -= dir * push;
      f1.x += dir * push;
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
}
