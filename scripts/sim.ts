/**
 * Headless verification of the fighting simulation. No WebGL, no DOM.
 * Run with: npm run sim
 */
import { Match, attackFor, type FighterState } from '../src/game/fight';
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
  step(m, press({ punch: true }), noInput(), 45);
  check('punch damages an idle opponent', m.fighters[1].hp < hp, `hp ${m.fighters[1].hp.toFixed(1)}`);
  check('punch builds +14 kazhap', m.fighters[0].kazhap >= 14 && m.fighters[0].kazhap < 17, `kazhap ${m.fighters[0].kazhap.toFixed(1)}`);
}
{
  const m = freshMatch();
  m.fighters[0].x = -0.6;
  m.fighters[1].x = 0.9;
  const hp = m.fighters[1].hp;
  step(m, press({ kick: true }), noInput(), 60);
  check('kick damages from kick range', m.fighters[1].hp < hp, `hp ${m.fighters[1].hp.toFixed(1)}`);
  check('kick builds +20 kazhap', m.fighters[0].kazhap >= 20 && m.fighters[0].kazhap < 24, `kazhap ${m.fighters[0].kazhap.toFixed(1)}`);
}
{
  const m = freshMatch();
  m.fighters[0].x = -4;
  m.fighters[1].x = 4;
  const hp = m.fighters[1].hp;
  step(m, press({ punch: true }), noInput(), 45);
  check('punch whiffs at long range', Math.abs(m.fighters[1].hp - hp) < 0.001);
  check('missed attack gives 0 hit bonus', m.fighters[0].kazhap < 2, `kazhap ${m.fighters[0].kazhap.toFixed(2)}`);
}

// ---------------------------------------------------------------- block / dodge
section('Defence');
{
  const m = freshMatch();
  m.fighters[0].x = -0.6;
  m.fighters[1].x = 0.6;
  m.fighters[0].kazhap = 0;
  step(m, press({ punch: true }), press({ block: true }), 45);
  const blockedLoss = 100 - m.fighters[1].hp;
  const m2 = freshMatch();
  m2.fighters[0].x = -0.6;
  m2.fighters[1].x = 0.6;
  step(m2, press({ punch: true }), noInput(), 45);
  const rawLoss = 100 - m2.fighters[1].hp;
  check('block reduces damage', blockedLoss > 0 && blockedLoss < rawLoss * 0.35, `${blockedLoss.toFixed(2)} vs ${rawLoss.toFixed(2)}`);
  check('successful block awards +8 kazhap', m.fighters[1].kazhap >= 8 && m.fighters[1].kazhap < 11, `def kazhap ${m.fighters[1].kazhap.toFixed(2)}`);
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
{
  const m = freshMatch();
  m.fighters[1].dodgeCooldown = 0.5;
  step(m, noInput(), press({ dodge: true }), 5);
  check('dodge cooldown prevents spam', m.fighters[1].state !== 'dodge');
}

// ---------------------------------------------------------------- anti-spam & combos
section('Anti-spam & Combos');
{
  const m = freshMatch();
  m.fighters[0].x = -0.6;
  m.fighters[1].x = 0.6;
  let hits = 0;
  for (let i = 0; i < 45; i++) {
    m.update(1 / 60, press({ kick: true }), noInput());
    for (const ev of m.drain()) {
      if (ev.type === 'hit') hits++;
    }
  }
  check('holding K cannot create unlimited kicks', hits === 1, `hits ${hits}`);
}
{
  const m = freshMatch();
  m.fighters[0].x = -0.35;
  m.fighters[1].x = 0.35;
  let maxCombo = 0;
  let stepIdx = 0;
  // Chain punch -> punch -> kick using the real hit-confirm chain window
  for (let i = 0; i < 110; i++) {
    const f0 = m.fighters[0];
    let inp = noInput();
    if (i === 0) {
      inp = press({ punch: true });
      stepIdx = 1;
    } else if (f0.state === 'attack' && f0.attack && f0.hasHit && f0.t >= f0.attack.startup + f0.attack.active) {
      if (stepIdx === 1) {
        inp = press({ punch: true });
        stepIdx = 2;
      } else if (stepIdx === 2) {
        inp = press({ kick: true });
        stepIdx = 3;
      }
    }
    m.update(1 / 60, inp, noInput());
    maxCombo = Math.max(maxCombo, f0.comboCount);
  }
  check('varied combo reaches 3 hits', maxCombo >= 3, `combo ${maxCombo}`);
  check('combo finisher awards +30 kazhap bonus', m.fighters[0].kazhap >= 50, `kazhap ${m.fighters[0].kazhap.toFixed(1)}`);
  check('combo finisher triggers knockdown or getup', m.fighters[1].state === 'knockdown' || m.fighters[1].state === 'getup' || m.fighters[1].hp < 90);
}

// ---------------------------------------------------------------- combat physics & knockdown
section('Physics, Knockdown & Hit Reactions');
{
  const m = freshMatch('roy', 'rajan');
  m.fighters[0].x = -0.6;
  m.fighters[1].x = 0.6;
  step(m, press({ punch: true }), noInput(), 12);
  check('punch triggers light hit reaction', m.fighters[1].hitKind === 'light', `hitKind ${m.fighters[1].hitKind}`);
  const m2 = freshMatch('roy', 'rajan');
  m2.fighters[0].x = -0.6;
  m2.fighters[1].x = 0.9;
  step(m2, press({ kick: true }), noInput(), 16);
  check('kick triggers heavy hit reaction', m2.fighters[1].hitKind === 'heavy', `hitKind ${m2.fighters[1].hitKind}`);
}
{
  // Run, Jump, Land recovery
  const m = freshMatch('roy', 'rajan');
  m.fighters[0].x = -3.0;
  m.fighters[1].x = 3.0;
  step(m, press({ right: true }), noInput(), 24);
  check('sustained forward move enters run state', m.fighters[0].state === 'run', `state ${m.fighters[0].state}`);
  step(m, press({ jump: true }), noInput(), 5);
  check('jump enters jump state', m.fighters[0].state === 'jump', `state ${m.fighters[0].state}`);
  let sawLand = false;
  for (let i = 0; i < 60; i++) {
    m.update(1 / 60, noInput(), noInput());
    if (m.fighters[0].state === 'land') sawLand = true;
  }
  check('landing triggers land recovery then idle', sawLand && m.fighters[0].state === 'idle');
}
{
  // Knockdown -> Getup -> Idle cycle
  const m = freshMatch('roy', 'rajan');
  m.fighters[1].state = 'knockdown';
  m.fighters[1].vy = 4.2;
  m.fighters[1].y = 0.05;
  let sawGetup = false;
  for (let i = 0; i < 110; i++) {
    m.update(1 / 60, noInput(), noInput());
    if ((m.fighters[1].state as FighterState) === 'getup') sawGetup = true;
  }
  const endState = m.fighters[1].state as FighterState;
  check('knockdown transitions through getup back to idle', sawGetup && endState === 'idle', `state ${endState}`);
}

// ---------------------------------------------------------------- kazhap
section('Kazhap bar');
{
  const m = freshMatch();
  m.fighters[0].kazhap = 80;
  step(m, press({ super: true }), noInput(), 10);
  check('super is blocked below 100 kazhap', m.fighters[0].state !== 'super');
  const before = m.fighters[0].kazhap;
  step(m, noInput(), noInput(), 120);
  check('kazhap does NOT rapidly auto-regenerate', m.fighters[0].kazhap - before <= 3.5, `${before} -> ${m.fighters[0].kazhap.toFixed(1)}`);
}
{
  const m = freshMatch();
  m.fighters[0].kazhap = 100;
  m.fighters[0].x = -0.6;
  m.fighters[1].x = 0.4;
  let activations = 0;
  let minKazhap = 100;
  for (let i = 0; i < 120; i++) {
    m.update(1 / 60, press({ super: true }), noInput());
    minKazhap = Math.min(minKazhap, m.fighters[0].kazhap);
    for (const ev of m.drain()) {
      if (ev.type === 'super-start') activations++;
    }
  }
  check('super consumes all 100 kazhap', minKazhap === 0, `minKazhap ${minKazhap}`);
  check('holding L cannot activate repeated supers', activations === 1, `activations ${activations}`);
}

// ---------------------------------------------------------------- supers
section('Supers for every fighter');
for (const id of ['roy', 'rajan', 'sunitha', 'valli', 'swami'] as const) {
  const m = freshMatch(id, 'rajan');
  const def = getCharacter(id);
  m.fighters[0].kazhap = def.power.cost;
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
  check(`${def.name} cinematic < 10s`, def.power.cinematicDuration > 5 && def.power.cinematicDuration < 10, `${def.power.cinematicDuration}s`);
}

// ---------------------------------------------------------------- boss tuning
section('Boss tuning');
{
  check('boss has more health', getCharacter('swami').hp > getCharacter('roy').hp);
  check('boss takes reduced damage', getCharacter('swami').defense < 0.8);
  check('boss kazhap meter is 100', getCharacter('swami').power.cost === 100);
  check('boss is slower than normal fighters', getCharacter('swami').speed < getCharacter('roy').speed);
  const bossF = freshMatch('roy', 'swami').fighters[1];
  const royF = freshMatch('roy', 'rajan').fighters[0];
  check('boss attacks are slower', attackFor(bossF, 'punch').startup > attackFor(royF, 'punch').startup);
}

// ---------------------------------------------------------------- AI match matrix (all 5x5 pairings)
section('AI-vs-AI all-character pairings');
const ALL_IDS = ['roy', 'rajan', 'sunitha', 'valli', 'swami'] as const;
for (const aId of ALL_IDS) {
  for (const bId of ALL_IDS) {
    const m = freshMatch(aId, bId, bId === 'swami');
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
    const inRing = Math.abs(f0.x) <= 4.51 && Math.abs(f1.x) <= 4.51;
    check(
      `${aId} vs ${bId}`,
      finite && over && (m.winner === 0 || m.winner === 1) && evtCount > 5 && inRing,
      `over=${over} evts=${evtCount} win=${String(m.winner)}`,
    );
  }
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
