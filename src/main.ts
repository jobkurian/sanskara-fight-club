import * as THREE from 'three';
import { CameraRig } from './scene/cameraRig';
import { createArena, type Arena } from './scene/arena';
import { buildCharacter, disposeRig, animateRig, preloadFaces, type Rig } from './characters/characterFactory';
import { createArena as _unused } from './scene/arena';
import { CHARACTERS, getCharacter } from './game/roster';
import { Match, createFighter, type Fighter } from './game/fight';
import { aiInput, createBrain, type AIBrain } from './game/ai';
import { buildCampaign } from './game/campaign';
import type { FighterId } from './game/types';
import { Input } from './core/input';
import { requireAccessToken } from './core/auth';
import type { DevLaunchMode } from './core/admin';
import { loadSettings, saveSettings, type GameSettings } from './core/settings';
import { AudioEngine } from './audio/audio';
import { FX } from './fx/fx';
import { UI } from './ui/ui';
import { CinematicDirector } from './scene/cinematics';
import './styles.css';

void _unused;

type GameState = 'title' | 'select' | 'fight' | 'result' | 'ending';

interface MenuActor {
  rig: Rig;
  fighter: Fighter;
}

class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camRig: CameraRig;
  private readonly arena: Arena;
  private readonly fx: FX;
  private readonly audio: AudioEngine;
  private readonly ui: UI;
  private readonly cinematics: CinematicDirector;
  private readonly input = new Input();
  private readonly timer = new THREE.Timer();
  private settings: GameSettings;

  private state: GameState = 'title';
  private playerId: FighterId = 'roy';
  private campaign: FighterId[] = [];
  private roundIndex = 0;
  private carryHp = 0;

  private match: Match | null = null;
  private rigs: [Rig, Rig] | null = null;
  private brain: AIBrain = createBrain();

  private introActive = false;
  private introT = 0;
  private introLen = 2.9;
  private paused = false;

  private focusTimer = 0;
  private focusX = 0;

  private endingT = 0;
  private endingStage = 0;

  private time = 0;
  private menuActors: MenuActor[] = [];
  private settingsReturn: 'title' | 'pause' = 'title';
  private privacyActive = false;

  constructor() {
    this.settings = loadSettings();
    this.input.bindTouchControls();

    const canvas = document.getElementById('game') as HTMLCanvasElement;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;

    this.scene.background = new THREE.Color(0x151010);
    this.scene.fog = new THREE.Fog(0x2a2020, 22, 52);

    this.camRig = new CameraRig(window.innerWidth / window.innerHeight);
    this.arena = createArena(this.scene, this.renderer);
    this.audio = new AudioEngine(this.settings);
    this.fx = new FX(this.scene, document.getElementById('fx-layer') as HTMLElement, this.settings);
    this.cinematics = new CinematicDirector({
      scene: this.scene,
      camRig: this.camRig,
      arena: this.arena,
      fx: this.fx,
      audio: this.audio,
    });

    this.ui = new UI(
      {
        play: () => this.openSelect(),
        openHowto: () => {
          this.audio.sfx('ui');
          this.ui.show('howto');
        },
        openSettings: (from) => {
          this.settingsReturn = from;
          this.audio.sfx('ui');
          this.ui.show('settings');
        },
        closeSettings: () => {
          this.audio.sfx('ui');
          this.ui.show(this.settingsReturn);
        },
        backFromHowto: () => {
          this.audio.sfx('ui');
          this.ui.show('title');
        },
        backFromSelect: () => {
          this.audio.sfx('ui');
          this.toTitle();
        },
        selectCharacter: (id) => this.selectCharacter(id),
        startCampaign: () => this.startCampaign(),
        resume: () => this.resume(),
        restart: () => {
          this.carryHp = 0;
          this.paused = false;
          this.startRound();
        },
        quit: () => this.toTitle(),
        nextFight: () => {
          this.roundIndex += 1;
          this.startRound();
        },
        retryFight: () => {
          this.carryHp = 0;
          this.startRound();
        },
        playAgain: () => this.toTitle(),
        toggleMute: () => this.toggleMute(),
        changeSetting: (key, value) => this.changeSetting(key, value),
      },
      this.settings,
    );

    this.camRig.shakeScale = this.settings.shake ? 1 : 0;
    window.addEventListener('resize', () => this.onResize());
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('pointerdown', () => this.audio.unlock());

    this.setupDebug();
    this.setupScreenshotShield();
    this.toTitle();
    this.timer.connect(document);
    this.renderer.setAnimationLoop(() => this.loop());
  }

  // -------------------------------------------------------------- scenes
  private toTitle(): void {
    this.cinematics.abort();
    this.state = 'title';
    this.paused = false;
    this.ui.showHUD(false);
    this.ui.show('title');
    this.ui.hideCountdown();
    this.audio.music('menu');
    this.arena.setBossMode(false);
    this.clearRigs();
    this.match = null;
    this.fx.clear();
    this.setMenuScene([
      { id: 'roy', x: -1.5, facing: 1 },
      { id: 'swami', x: 2.0, facing: -1 },
    ]);
  }

  private openSelect(): void {
    this.state = 'select';
    this.audio.unlock();
    this.audio.sfx('ui');
    this.audio.music('menu');
    this.ui.showHUD(false);
    this.ui.show('select');
    this.ui.setSelected(this.playerId);
    this.setMenuScene([{ id: this.playerId, x: 0, facing: 1 }]);
  }

  private selectCharacter(id: FighterId): void {
    this.playerId = id;
    this.ui.setSelected(id);
    this.audio.sfx('ui');
    this.setMenuScene([{ id, x: 0, facing: 1 }]);
  }

  private startCampaign(): void {
    this.campaign = buildCampaign(this.playerId);
    this.roundIndex = 0;
    this.carryHp = 0;
    this.clearMenuScene();
    this.startRound();
  }

  private startRound(): void {
    this.cinematics.abort();
    const playerDef = getCharacter(this.playerId);
    const opponentId = this.campaign[this.roundIndex] ?? 'swami';
    const oppDef = getCharacter(opponentId);
    const boss = opponentId === 'swami';

    const match = new Match(playerDef, oppDef, { round: this.roundIndex + 1, rounds: 4, boss });
    if (this.carryHp > 0) match.fighters[0].hp = Math.min(playerDef.hp, this.carryHp);

    this.match = match;
    this.brain = createBrain();
    this.clearRigs();
    this.rigs = [buildCharacter(playerDef), buildCharacter(oppDef)];
    for (const rig of this.rigs) this.scene.add(rig.root);

    this.state = 'fight';
    this.paused = false;
    this.introActive = true;
    this.introT = 0;
    this.introLen = boss ? 4.4 : 2.9;
    this.focusTimer = 0;
    this.endingT = 0;
    this.endingStage = 0;

    this.arena.setBossMode(boss);
    this.ui.show(null);
    this.ui.hideCountdown();
    this.ui.prepareFight(match);
    this.ui.showHUD(true);
    this.audio.music(boss ? 'boss' : 'fight');
    if (boss) {
      this.audio.say('King Swami.', 0.55, 0.85);
      this.audio.sfx('impact');
    }
    this.fx.clear();
  }

  private resume(): void {
    this.paused = false;
    this.ui.show(null);
    this.audio.sfx('ui');
  }

  private toggleMute(): void {
    this.settings.muted = !this.settings.muted;
    this.ui.setMuted(this.settings.muted);
    this.audio.applySettings(this.settings);
    saveSettings(this.settings);
    this.audio.sfx('ui');
  }

  private changeSetting(key: keyof GameSettings, value: number | boolean): void {
    if (key === 'shake') {
      this.settings.shake = Boolean(value);
      this.camRig.shakeScale = this.settings.shake ? 1 : 0;
    } else if (key === 'flash') {
      this.settings.flash = Boolean(value);
    } else if (key === 'master' || key === 'music' || key === 'sfx' || key === 'voice') {
      this.settings[key] = Number(value);
    }
    saveSettings(this.settings);
    this.audio.applySettings(this.settings);
  }

  // -------------------------------------------------------------- menu models
  private setMenuScene(entries: Array<{ id: FighterId; x: number; facing: 1 | -1 }>): void {
    this.clearMenuScene();
    for (const entry of entries) {
      const def = getCharacter(entry.id);
      const rig = buildCharacter(def);
      const fighter = createFighter(def, entry.facing === 1 ? 0 : 1);
      fighter.facing = entry.facing;
      fighter.x = entry.x;
      rig.root.position.set(entry.x, 0, 0);
      this.scene.add(rig.root);
      this.menuActors.push({ rig, fighter });
    }
  }

  private clearMenuScene(): void {
    for (const actor of this.menuActors) disposeRig(actor.rig);
    this.menuActors = [];
  }

  private clearRigs(): void {
    if (this.rigs) {
      for (const rig of this.rigs) disposeRig(rig);
      this.rigs = null;
    }
  }

  // -------------------------------------------------------------- loop
  private onResize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camRig.resize(w / h);
  }

  private loop(): void {
    this.timer.update();
    const dt = Math.min(0.05, Math.max(0, this.timer.getDelta()));
    this.time += dt;
    this.arena.update(dt);
    this.fx.update(dt);

    if (this.state === 'title') {
      this.camRig.menuOrbit(this.time);
      this.animateMenu(dt);
    } else if (this.state === 'select') {
      this.camRig.selectView(this.time);
      this.animateMenu(dt);
    } else if (this.match && this.rigs) {
      this.updateFight(dt);
    }

    this.camRig.update(dt);
    if (this.privacyActive) {
      this.renderer.clear();
    } else {
      this.renderer.render(this.scene, this.camRig.camera);
    }
    this.input.endFrame();
  }

  private animateMenu(dt: number): void {
    for (const actor of this.menuActors) {
      actor.rig.root.position.x = actor.fighter.x;
      animateRig(actor.rig, actor.fighter, this.time, dt);
    }
  }

  private updateFight(dt: number): void {
    const match = this.match as Match;
    const [f0, f1] = match.fighters;

    if (this.introActive) {
      this.introT += dt;
      this.updateIntro();
      this.syncRigs(dt);
      return;
    }

    if (this.state === 'ending') {
      this.updateEnding(dt);
      this.syncRigs(dt);
      return;
    }

    if (this.paused || this.state === 'result') {
      this.syncRigs(dt);
      return;
    }

    if (this.cinematics.active && this.rigs) {
      this.cinematics.update(dt, match, this.rigs);
      this.handleEvents(match.drain());
      this.ui.updateHUD(match);
      return;
    }

    const playerInput = this.input.playerInput();
    const cpuInput = aiInput(f1, f0, dt, this.brain, Math.random, match.round);
    match.update(dt, playerInput, cpuInput);
    this.handleEvents(match.drain());
    if (this.cinematics.active && this.rigs) {
      this.ui.updateHUD(match);
      return;
    }
    this.syncRigs(dt);
    this.ui.updateHUD(match);

    if (this.focusTimer > 0) {
      this.focusTimer -= dt;
      this.camRig.focusOn(this.focusX, 1.5, 4.5, 2.3);
    } else {
      const midX = (f0.x + f1.x) / 2;
      const spread = Math.abs(f0.x - f1.x);
      const jumping = Math.max(f0.y, f1.y);
      const heavyMoment =
        (f0.state === 'attack' && f0.attack?.type === 'kick') ||
        (f1.state === 'attack' && f1.attack?.type === 'kick') ||
        f0.state === 'knockdown' ||
        f1.state === 'knockdown'
          ? 1
          : 0;
      this.camRig.fightView(midX, spread, jumping, heavyMoment);
    }
  }

  private updateIntro(): void {
    const match = this.match as Match;
    const remaining = this.introLen - this.introT;
    const boss = match.boss;

    if (boss && remaining > 2.2) {
      this.ui.countdown('KING SWAMI', 'FINAL BOSS \u00b7 NO MERCY');
      this.camRig.focusOn(match.fighters[1].x, 1.7, 3.6, 2.2);
    } else {
      if (remaining > 2.2) {
        const guide = 'A/D MOVE \u00b7 W JUMP \u00b7 S BLOCK \u00b7 J PUNCH \u00b7 K KICK \u00b7 L SUPER \u00b7 SPACE DODGE';
        this.ui.countdown(`ROUND ${match.round}`, match.round === 1 ? guide : 'KAZHAP CHARGING');
      } else if (remaining > 1.55) {
        this.ui.countdown('3', '');
      } else if (remaining > 0.95) {
        this.ui.countdown('2', '');
      } else if (remaining > 0.35) {
        this.ui.countdown('1', '');
      } else {
        this.ui.countdown('FIGHT!', '');
      }
      const midX = (match.fighters[0].x + match.fighters[1].x) / 2;
      this.camRig.fightView(midX, Math.abs(match.fighters[0].x - match.fighters[1].x), 0);
    }

    const cut = boss ? 2.2 : 1.55;
    if (remaining <= cut && remaining > cut - 0.05) this.focusTimer = 0;
    if (this.introT >= this.introLen + 0.4) {
      this.introActive = false;
      this.ui.hideCountdown();
      this.audio.sfx('bell');
      this.fx.text('FIGHT!', 'fight-text');
    }
  }

  private syncRigs(dt: number): void {
    if (!this.rigs || !this.match) return;
    const [f0, f1] = this.match.fighters;
    this.rigs[0].root.position.x = f0.x;
    this.rigs[1].root.position.x = f1.x;
    animateRig(this.rigs[0], f0, this.time, dt);
    animateRig(this.rigs[1], f1, this.time, dt);
  }

  private handleEvents(events: ReturnType<Match['drain']>): void {
    const match = this.match as Match;
    for (const ev of events) {
      switch (ev.type) {
        case 'hit': {
          const heavy = ev.heavy || ev.isSuper;
          this.audio.sfx(ev.blocked ? 'block' : heavy ? 'kick' : 'punch');
          const color = ev.blocked ? 0x9fd8ff : heavy ? 0xffcf3f : 0xfff3c0;
          this.fx.burst(ev.x, ev.y, 0.35, color, ev.blocked ? 8 : heavy ? 34 : 14, heavy ? 6.5 : 4);
          if (!ev.blocked) this.fx.cross(ev.x, ev.y, 0.2, heavy ? 0xfff1b0 : 0xffffff);
          this.fx.text(String(ev.damage), 'damage');
          this.camRig.addTrauma(ev.blocked ? 0.1 : heavy ? 0.6 : 0.28);
          if (heavy && !ev.blocked) {
            this.fx.ringBurst(ev.x, ev.y - 0.1, 0.3, 0xffcf3f, 0.9);
            this.fx.flash();
          }
          break;
        }
        case 'jump':
          this.audio.sfx('jump');
          break;
        case 'land': {
          const fighter = match.fighters[ev.by];
          this.fx.burst(fighter.x, 0.12, 0.1, 0xe8dcc2, 6, 1.6);
          break;
        }
        case 'knockdown': {
          const victim = match.fighters[ev.by === 0 ? 1 : 0];
          this.audio.sfx('impact');
          this.camRig.addTrauma(0.75);
          this.fx.burst(victim.x, 0.3, 0.2, 0xffe49c, 24, 5.5);
          this.fx.text('KNOCKDOWN!', 'damage');
          break;
        }
        case 'dodge':
          this.audio.sfx('dodge');
          break;
        case 'whiff':
          this.audio.sfx('whiff');
          break;
        case 'combo':
          this.audio.sfx('combo');
          if (ev.finisher) {
            this.fx.text('FINISHER!', 'damage');
          }
          break;
        case 'super-start': {
          if (this.rigs) {
            this.cinematics.start(ev.by, match, this.rigs);
          }
          break;
        }
        case 'super-hit': {
          if (!ev.hit) break;
          const defender = match.fighters[ev.by === 0 ? 1 : 0];
          const kind = ev.power.kind;
          this.fx.ringBurst(defender.x, 1.15, 0.35, ev.power.color, kind === 'rage' ? 2.2 : 1.5);
          this.fx.burst(defender.x, 1.2, 0.35, ev.power.color, 64, 9);
          this.fx.burst(defender.x, 1.35, 0.35, 0xffffff, 22, 6);
          this.fx.speedLines(defender.x, 1.3, 0.3, ev.power.color, 26);
          this.fx.cross(defender.x, 1.3, 0.25, 0xffffff);
          this.audio.sfx('impact');
          this.camRig.addTrauma(0.9);
          this.fx.flash();
          break;
        }
        case 'stun':
          this.fx.text('STUNNED', 'damage');
          break;
        case 'ko': {
          this.audio.sfx('ko');
          this.audio.sfx('crowd');
          this.fx.text('K.O.', 'ko-text');
          this.camRig.addTrauma(1);
          this.fx.flash();
          break;
        }
        case 'end':
          this.onMatchEnd();
          break;
      }
    }
  }

  private onMatchEnd(): void {
    const match = this.match as Match;
    const won = match.winner === 0;
    const opponentId = this.campaign[this.roundIndex] ?? 'swami';

    if (won) {
      this.audio.music('victory');
      this.audio.sfx('win');
      this.carryHp = Math.min(
        match.fighters[0].maxHp,
        Math.round(match.fighters[0].hp + match.fighters[0].maxHp * 0.65),
      );
      if (this.roundIndex >= 3) {
        this.beginEnding();
        return;
      }
      this.state = 'result';
      this.ui.showResult(true, `You knocked out ${getCharacter(opponentId).name}. Next fighter incoming.`, false);
    } else {
      this.audio.music('none');
      this.state = 'result';
      this.ui.showResult(false, `${getCharacter(opponentId).name} knocked you out. Regroup and try again.`, false);
    }
  }

  // -------------------------------------------------------------- ending
  private beginEnding(): void {
    this.cinematics.abort();
    this.state = 'ending';
    this.paused = false;
    this.endingT = 0;
    this.endingStage = 0;
    this.fx.clear();
    this.ui.showHUD(false);
    this.ui.show('ending');
    this.ui.endingLine(1);
    this.audio.music('ending');
    this.audio.say('Arey betaaa! Ni adipose ahnello!', 0.7, 0.92);
    this.audio.sfx('impact');
    this.fx.flash();
    this.camRig.addTrauma(0.8);
  }

  private updateEnding(dt: number): void {
    const match = this.match as Match;
    this.endingT += dt;

    if (this.endingStage === 0 && this.endingT > 2.9) {
      this.endingStage = 1;
      const boss = match.fighters[1];
      boss.state = 'idle';
      boss.hp = Math.max(1, boss.hp);
      boss.stun = 0;
      boss.t = 0;
      boss.x = Math.min(2.6, boss.x);
      this.ui.endingLine(2);
      this.audio.say('Njn thirich verum!', 0.5, 0.86);
      this.audio.sfx('brainwash');
      this.fx.overlay('brainwash', 1700);
      this.camRig.focusOn(boss.x, 1.8, 3.9, 2.5);
      this.camRig.addTrauma(0.5);
    }

    if (this.endingStage === 1 && this.endingT > 5.9) {
      this.endingStage = 2;
      this.ui.showEndingFinal();
      this.audio.sfx('crowd');
      this.camRig.cinematic(new THREE.Vector3(0, 3.8, 10.5), new THREE.Vector3(0, 2.6, -4));
    }
  }

  // -------------------------------------------------------------- keys
  private onKey(e: KeyboardEvent): void {
    this.audio.unlock();
    if (e.repeat) return;

    if (e.code === 'Escape') {
      if (this.ui.currentScreen === 'settings') {
        this.ui.show(this.settingsReturn);
      } else if (this.ui.currentScreen === 'howto') {
        this.ui.show('title');
      } else if (this.state === 'select') {
        this.toTitle();
      } else if (this.state === 'fight' && !this.introActive && match2Phase(this.match) !== 'over') {
        this.paused = !this.paused;
        this.ui.show(this.paused ? 'pause' : null);
        this.audio.sfx('ui');
      } else if (this.paused) {
        this.resume();
      }
      return;
    }

    if (e.code === 'Enter') {
      if (this.state === 'title') {
        this.openSelect();
      } else if (this.state === 'select') {
        this.startCampaign();
      } else if (this.paused) {
        this.resume();
      }
      return;
    }

    if (this.state === 'select') {
      const map: Record<string, FighterId> = { Digit1: 'roy', Digit2: 'rajan', Digit3: 'sunitha', Digit4: 'valli' };
      const id = map[e.code];
      if (id) this.selectCharacter(id);
    }
  }

  // -------------------------------------------------------------- debug
  private setupDebug(): void {
    const enabled = new URLSearchParams(window.location.search).has('debug');
    this.ui.showDebug(enabled);
    if (!enabled) return;
    (window as unknown as { __sfc: unknown }).__sfc = {
      renderer: this.renderer,
      scene: this.scene,
      game: this,
    };
    const panel = document.getElementById('debug') as HTMLElement;
    panel.querySelectorAll<HTMLButtonElement>('button').forEach((button) => {
      button.addEventListener('click', () => {
        const act = button.dataset.act;
        if (act === 'kazhap' && this.match) {
          this.match.fighters[0].kazhap = 100;
          this.match.fighters[1].kazhap = 100;
        } else if (act === 'ko' && this.match) {
          this.match.fighters[1].hp = 0;
        } else if (act === 'next' && this.match) {
          this.match.fighters[1].hp = 0;
        } else if (act === 'boss') {
          this.campaign = ['roy', 'rajan', 'sunitha', 'swami'].filter((id) => id !== this.playerId) as FighterId[];
          this.campaign = [...this.campaign, 'swami'];
          this.roundIndex = 3;
          this.carryHp = 0;
          this.clearMenuScene();
          this.startRound();
        } else if (act === 'ending') {
          this.debugEnding();
        }
        (button as HTMLElement).blur();
      });
    });
  }

  public launchDevMode(mode: DevLaunchMode): void {
    this.audio.unlock();
    this.cinematics.abort();
    this.paused = false;
    this.clearMenuScene();
    this.carryHp = 0;

    if (mode === 'swami') {
      this.playerId = 'swami';
      this.campaign = buildCampaign('swami');
      this.roundIndex = 0;
    } else {
      if (this.playerId === 'swami') this.playerId = 'roy';
      this.campaign = buildCampaign(this.playerId);
      this.roundIndex = this.campaign.length - 1;
    }

    this.startRound();
  }

  private debugEnding(): void {
    if (!this.match || this.state === 'title' || this.state === 'select') {
      this.playerId = this.playerId ?? 'roy';
      this.campaign = ['rajan', 'sunitha', 'valli', 'swami'];
      this.roundIndex = 3;
      this.clearMenuScene();
      this.startRound();
      this.introActive = false;
      this.introT = this.introLen + 1;
      this.ui.hideCountdown();
    }
    const match = this.match as Match;
    match.fighters[1].hp = 0;
    match.fighters[1].state = 'ko';
    match.fighters[0].state = 'victory';
    match.winner = 0;
    match.phase = 'over';
    this.beginEnding();
  }

  private setupScreenshotShield(): void {
    const shield = document.getElementById('privacyShield');
    const app = document.getElementById('app');
    if (!shield) return;
    let holdTimer: number | null = null;

    const blackOut = (ms = 0): void => {
      if (holdTimer !== null) {
        window.clearTimeout(holdTimer);
        holdTimer = null;
      }
      this.privacyActive = true;
      // Immediately clear the WebGL framebuffer & hide UI in the same synchronous turn
      this.renderer.setClearColor(0x000000, 1);
      this.renderer.clear();
      if (app) app.style.visibility = 'hidden';
      shield.style.opacity = '1';
      shield.style.visibility = 'visible';
      shield.classList.remove('hidden');

      if (ms > 0) {
        holdTimer = window.setTimeout(() => {
          holdTimer = null;
          if (document.hasFocus() && !document.hidden) {
            this.privacyActive = false;
            this.renderer.setClearColor(0x151010, 1);
            shield.classList.add('hidden');
            shield.style.opacity = '';
            shield.style.visibility = '';
            if (app) app.style.visibility = '';
          }
        }, ms);
      }
    };

    const restore = (delay = 250): void => {
      if (holdTimer !== null) return;
      window.setTimeout(() => {
        if (document.hasFocus() && !document.hidden && holdTimer === null) {
          this.privacyActive = false;
          this.renderer.setClearColor(0x151010, 1);
          shield.classList.add('hidden');
          shield.style.opacity = '';
          shield.style.visibility = '';
          if (app) app.style.visibility = '';
        }
      }, delay);
    };

    const isScreenshotTrigger = (e: KeyboardEvent): boolean => {
      // Trigger immediately on Win/Meta key or PrintScreen BEFORE OS Snipping Tool freezes the screen
      if (
        e.metaKey ||
        e.key === 'Meta' ||
        e.key === 'OS' ||
        e.code === 'MetaLeft' ||
        e.code === 'MetaRight' ||
        e.code === 'OSLeft' ||
        e.code === 'OSRight' ||
        e.code === 'PrintScreen' ||
        e.key === 'PrintScreen'
      ) {
        return true;
      }
      if (e.ctrlKey && e.shiftKey) return true;
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyP') return true;
      return false;
    };

    window.addEventListener(
      'keydown',
      (e) => {
        if (isScreenshotTrigger(e)) {
          if (e.code === 'PrintScreen' || e.key === 'PrintScreen' || (e.ctrlKey && e.code === 'KeyP')) {
            e.preventDefault();
          }
          blackOut(2200);
        }
      },
      true,
    );
    window.addEventListener(
      'keyup',
      (e) => {
        if (isScreenshotTrigger(e)) {
          blackOut(2200);
          try {
            void navigator.clipboard?.writeText('');
          } catch {
            /* clipboard write optional */
          }
        }
      },
      true,
    );

    window.addEventListener('blur', () => blackOut(0));
    window.addEventListener('focus', () => restore(280));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) blackOut(0);
      else restore(280);
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
  }
}

function match2Phase(match: Match | null): Match['phase'] | 'none' {
  return match ? match.phase : 'none';
}

const fighterNames = CHARACTERS.map((c) => c.name).join(', ');
console.log(`SANSKARA FIGHT CLUB loaded: ${fighterNames}`);

requireAccessToken().then(async (devMode) => {
  await preloadFaces();
  const game = new Game();
  window.addEventListener('sfc:dev-launch', (e) => {
    const mode = (e as CustomEvent<DevLaunchMode>).detail;
    if (mode) game.launchDevMode(mode);
  });
  if (devMode) {
    game.launchDevMode(devMode);
  }
});
