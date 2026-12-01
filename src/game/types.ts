export type FighterId = 'roy' | 'rajan' | 'sunitha' | 'valli' | 'swami';

export type PowerKind = 'smash' | 'shock' | 'rage' | 'phone' | 'brainwash';

export interface Palette {
  skin: number;
  shirt: number;
  pants: number;
  hair: number;
  shoe: number;
  accent: number;
  vest?: number;
  shirt2?: number;
}

export interface PowerDef {
  kind: PowerKind;
  name: string;
  text: string;
  voice: string;
  cost: number;
  color: number;
  /** Seconds from activation to the hit frame (headless sim). */
  windup: number;
  /** Seconds of recovery after the hit frame (headless sim). */
  recovery: number;
  /** Total cinematic cutscene duration in seconds (strictly < 10s). */
  cinematicDuration: number;
  /** Timestamp in seconds within the cinematic when impact/damage occurs. */
  cinematicImpactAt: number;
  range: number;
  damage: number;
  knockback: number;
  stun: number;
}

export interface Features {
  moustache?: boolean;
  beard?: boolean;
  bun?: boolean;
  ponytail?: boolean;
  longHair?: boolean;
  glasses?: boolean;
  bindi?: boolean;
  vest?: boolean;
}

export interface AIProfile {
  aggression: number;
  reaction: number;
  think: number;
  block: number;
  superAt: number;
}

export interface CharacterDef {
  id: FighterId;
  name: string;
  short: string;
  tag: string;
  blurb: string;
  palette: Palette;
  scale: number;
  hp: number;
  defense: number;
  speed: number;
  weight: number;
  damage: number;
  power: PowerDef;
  style: { bob: number; sway: number };
  ai: AIProfile;
  voice: { pitch: number; rate: number };
  features: Features;
  punchName: string;
  kickName: string;
}

export interface AttackDef {
  type: 'punch' | 'kick';
  name: string;
  startup: number;
  active: number;
  recovery: number;
  reach: number;
  damage: number;
  knockback: number;
  cooldown: number;
}

export interface InputState {
  left: boolean;
  right: boolean;
  jump: boolean;
  block: boolean;
  punch: boolean;
  kick: boolean;
  super: boolean;
  dodge: boolean;
}

export const noInput = (): InputState => ({
  left: false,
  right: false,
  jump: false,
  block: false,
  punch: false,
  kick: false,
  super: false,
  dodge: false,
});
