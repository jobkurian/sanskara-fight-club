/**
 * Headless verification of the fighting simulation. No WebGL, no DOM.
 * Run with: npm run sim
 */
import { Match } from '../src/game/fight';
import { getCharacter } from '../src/game/roster';
import { buildCampaign, PLAYABLE } from '../src/game/campaign';
import { aiInput, createBrain } from '../src/game/ai';
import { noInput } from '../src/game/types';
import type { InputState } from '../src/game/types';

let failures = 0;
let checks = 0;

function check(name: string, cond: boolean, detail = ''): void {
  checks++;
  if (cond) {
    console.log(`  PASS  ${name}`);
  } else {
    failures++;
    console.log(`  FAIL  ${name}${detail ? ` :: ${detail}` : ''}`);
  }
}

function section(title: string): void {
  console.log(`\n${title}`);
}

function press(over: Partial<InputState>): InputState {
  return { ...noInput(), ...over };
}

function step(m: Match, a: InputState, b: InputState, frames: number): void {
  for (let i = 0; i < frames; i++) m.update(1 / 60, a, b);
}

function freshMatch(player: 'roy' | 'rajan' | 'sunitha' | 'valli' | 'swami' = 'roy', foe: 'roy' | 'rajan' | 'sunitha' | 'valli' | 'swami' = 'rajan', boss = false): Match {
  return new Match(getCharacter(player), getCharacter(foe), { round: 1, rounds: 4, boss });
}

// ---------------------------------------------------------------- normal hits
section('Normal attacks');
{
  const m = freshMatch();
  m.fighters[0].x = -0.6;
  m.fighters[1].x = 0.6;
  const hp = m.fighters[1].hp;
  step(m, press({ punch: true }), noInput(), 40);
  check('punch damages an idle opponent', m.fighters[1].hp < hp, `hp ${m.fighters[1].hp.toFixed(1)}`);
  check('punch builds kazhap', m.fighters[0].kazhap > 20, `kazhap ${m.fighters[0].kazhap.toFixed(1)}`);
}
{
  const m = freshMatch();
  m.fighters[0].x = -0.6;
  m.fighters[1].x = 0.9;
  const hp = m.fighters[1].hp;
  step(m, press({ kick: true }), noInput(), 45);
  check('kick damages from kick range', m.fighters[1].hp < hp, `hp ${m.fighters[1].hp.toFixed(1)}`);
}
{
  const m = freshMatch();
  m.fighters[0].x = -4;
  m.fighters[1].x = 4;
  const hp = m.fighters[1].hp;
  step(m, press({ punch: true }), noInput(), 40);
  check('punch whiffs at long range', Math.abs(m.fighters[1].hp - hp) < 0.001);
}

// ---------------------------------------------------------------- block / dodge
section('Defence');
{
  const m = freshMatch();
  m.fighters[0].x = -0.6;
  m.fighters[1].x = 0.6;
  m.fighters[0].kazhap = 20;
  step(m, press({ punch: true }), press({ block: true }), 40);
  const blockedLoss = 100 - m.fighters[1].hp;
  const m2 = freshMatch();
  m2.fighters[0].x = -0.6;
  m2.fighters[1].x = 0.6;
  step(m2, press({ punch: true }), noInput(), 40);
  const rawLoss = 100 - m2.fighters[1].hp;
  check('block reduces damage', blockedLoss > 0 && blockedLoss < rawLoss * 0.35, `${blockedLoss.toFixed(2)} vs ${rawLoss.toFixed(2)}`);
}
{
  const m = freshMatch();
  m.fighters[0].x = -0.6;
  m.fighters[1].x = 0.6;
  m.fighters[1].invuln = 0.4;
  m.fighters[1].state = 'dodge';
  const hp = m.fighters[1].hp;
  step(m, press({ punch: true }), press({ dodge: true }), 30);
  check('dodge i-frames avoid damage', Math.abs(m.fighters[1].hp - hp) < 0.001);
}

// ---------------------------------------------------------------- kazhap
section('Kazhap bar');
{
  const m = freshMatch();
  m.fighters[0].kazhap = 0;
  step(m, press({ super: true }), noInput(), 10);
  check('super is blocked below 50 kazhap', m.fighters[0].state !== 'super');
  const before = m.fighters[0].kazhap;
  step(m, noInput(), noInput(), 120);
  check('kazhap recharges over time', m.fighters[0].kazhap > before, `${before.toFixed(1)} -> ${m.fighters[0].kazhap.toFixed(1)}`);
}
{
  const m = freshMatch();
  m.fighters[0].kazhap = 100;
  m.fighters[0].x = -0.6;
  m.fighters[1].x = 0.4;
  let lowest = 100;
  for (let i = 0; i < 120; i++) {
    m.update(1 / 60, i === 0 ? press({ super: true }) : noInput(), noInput());
    lowest = Math.min(lowest, m.fighters[0].kazhap);
  }
  check('super consumes kazhap', lowest < 55, `lowest kazhap ${lowest.toFixed(1)}`);
}

// ---------------------------------------------------------------- supers
section('Supers for every fighter');
for (const id of ['roy', 'rajan', 'sunitha', 'valli', 'swami'] as const) {
  const m = freshMatch(id, 'rajan');
  const def = getCharacter(id);
  m.fighters[0].kazhap = 100;
  m.fighters[0].x = -0.8;
  m.fighters[1].x = 0.4;
  let supers = 0;
  let hits = 0;
  for (let i = 0; i < 200; i++) {
    m.update(1 / 60, i === 0 ? press({ super: true }) : noInput(), noInput());
    for (const ev of m.drain()) {
      if (ev.type === 'super-start') supers++;
      if (ev.type === 'super-hit' && ev.hit) hits++;
    }
  }
  check(`${def.name} super activates`, supers === 1, `activations ${supers}`);
  check(`${def.name} super connects`, hits === 1, `hits ${hits}`);
  check(`${def.name} super damages`, m.fighters[1].hp < getCharacter('rajan').hp, `foe hp ${m.fighters[1].hp.toFixed(1)}`);
}

// ---------------------------------------------------------------- boss tuning
section('Boss tuning');
{
  check('boss has more health', getCharacter('swami').hp > getCharacter('roy').hp);
  check('boss takes reduced damage', getCharacter('swami').defense < 0.8);
  check('boss reacts faster', getCharacter('swami').ai.reaction < getCharacter('roy').ai.reaction);
}

// ---------------------------------------------------------------- AI match
section('AI-vs-AI matches (all fighters)');
for (const id of ['roy', 'rajan', 'sunitha', 'valli', 'swami'] as const) {
  const m = freshMatch(id, 'roy');
  const b0 = createBrain();
  const b1 = createBrain();
  let frames = 0;
  let over = false;
  let evtCount = 0;
  while (frames < 60 * 200 && !over) {
    const a = aiInput(m.fighters[0], m.fighters[1], 1 / 60, b0, Math.random);
    const b = aiInput(m.fighters[1], m.fighters[0], 1 / 60, b1, Math.random);
    m.update(1 / 60, a, b);
    evtCount += m.drain().length;
    if (m.phase === 'over') over = true;
    frames++;
  }
  const f0 = m.fighters[0];
  const f1 = m.fighters[1];
  const finite = [f0.x, f0.y, f1.x, f1.y, f0.hp, f1.hp, f0.kazhap, f1.kazhap].every(Number.isFinite);
  check(`${id} match produces no NaN`, finite);
  check(`${id} match reaches a result`, over, `phase ${m.phase} after ${(frames / 60).toFixed(1)}s`);
  check(`${id} match awards a winner`, m.winner === 0 || m.winner === 1, `winner ${String(m.winner)}`);
  check(`${id} match fires events`, evtCount > 5, `events ${evtCount}`);
  check(`${id} fighters stay inside the ring`, Math.abs(f0.x) <= 4.51 && Math.abs(f1.x) <= 4.51);
}

// ---------------------------------------------------------------- campaign
section('Campaign');
for (const id of PLAYABLE) {
  for (let n = 0; n < 25; n++) {
    const order = buildCampaign(id, Math.random);
    const okLen = order.length === 4;
    const bossLast = order[3] === 'swami';
    const noSelf = !order.slice(0, 3).includes(id);
    const unique = new Set(order).size === 4;
    if (!(okLen && bossLast && noSelf && unique)) {
      check(`campaign for ${id}`, false, JSON.stringify(order));
    }
  }
  check(`campaign for ${id}: 3 random + boss last`, true);
}

// ---------------------------------------------------------------- ko flow
section('Knock-out flow');
{
  const m = freshMatch('roy', 'rajan');
  m.fighters[1].hp = 1;
  m.fighters[0].x = -0.6;
  m.fighters[1].x = 0.6;
  let ko = 0;
  let ended = 0;
  for (let i = 0; i < 60 * 8; i++) {
    m.update(1 / 60, i < 40 ? press({ kick: true }) : noInput(), noInput());
    for (const ev of m.drain()) {
      if (ev.type === 'ko') ko++;
      if (ev.type === 'end') ended++;
    }
  }
  check('KO fires once', ko === 1, `ko ${ko}`);
  check('match ends after KO', ended === 1 && m.phase === 'over', `phase ${m.phase}`);

  const t = freshMatch('roy', 'rajan');
  t.time = 0.02;
  t.fighters[0].hp = 50;
  t.fighters[1].hp = 80;
  let endEvt: 'ko' | 'time' | null = null;
  for (let i = 0; i < 60 * 6; i++) {
    t.update(1 / 60, noInput(), noInput());
    for (const ev of t.drain()) if (ev.type === 'end') endEvt = ev.reason;
  }
  check('timer decides the round', endEvt === 'time' && t.winner === 1, `reason ${String(endEvt)} winner ${String(t.winner)}`);
}

console.log(`\n${checks - failures}/${checks} checks passed.`);
if (failures > 0) {
  throw new Error(`${failures} sim checks failed`);
}
console.log('SIM OK');
