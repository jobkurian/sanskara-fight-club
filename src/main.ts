import * as THREE from 'three';
import { CameraRig } from './scene/cameraRig';
import { createArena, type Arena } from './scene/arena';
import { buildCharacter, disposeRig, animateRig, preloadFaces, rigFromScene, type Rig } from './characters/characterFactory';
import { createArena as _unused } from './scene/arena';
import { CHARACTERS, getCharacter } from './game/roster';
import { Match, attackFor, createFighter, type Fighter } from './game/fight';
import { aiInput, createBrain, type AIBrain } from './game/ai';
import { buildCampaign } from './game/campaign';
import type { CharacterDef, FighterId, InputState } from './game/types';
import { Input } from './core/input';
import { LobbyClient, type LobbyMessage, type MatchSnapshot } from './core/multiplayer';
import { requireAccessToken, loadAccountProgress, saveAccountProgress, addAccountPoints, fetchLeaderboard, getLocalIdentity } from './core/auth';
import type { DevLaunchMode } from './core/admin';
import { loadSettings, saveSettings, type GameSettings } from './core/settings';
import { AudioEngine } from './audio/audio';
import { FX } from './fx/fx';
import { UI } from './ui/ui';
import { CinematicDirector } from './scene/cinematics';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import './styles.css';

void _unused;

type GameState = 'title' | 'lobby' | 'select' | 'fight' | 'result' | 'ending';

/** Fighters authored as .glb assets instead of being generated in code. */
const MODEL_FILES: Partial<Record<FighterId, string>> = {};
const modelPrototypes = new Map<FighterId, THREE.Object3D>();

async function preloadModels(): Promise<void> {
  const loader = new GLTFLoader();
  await Promise.all(
    (Object.entries(MODEL_FILES) as Array<[FighterId, string]>).map(async ([id, file]) => {
      try {
        const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}${file}`);
        modelPrototypes.set(id, gltf.scene);
      } catch (err) {
        console.warn(`[models] ${file} failed to load; ${id} falls back to the code-built model`, err);
      }
    }),
  );
}

/** Instantiates a fighter rig from its loaded .glb, falling back to the code builder. */
function createRig(def: CharacterDef): Rig {
  const proto = modelPrototypes.get(def.id);
  if (!proto) return buildCharacter(def);
  const instance = proto.clone(true);
  instance.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    // Each fighter owns its geometry & materials so hit flashes and disposal stay per-instance.
    mesh.geometry = mesh.geometry.clone();
    const material = mesh.material as THREE.Material | THREE.Material[];
    mesh.material = Array.isArray(material) ? material.map((m) => m.clone()) : material.clone();
  });
  const root = instance.getObjectByName('CharacterRoot');
  const rig = root ? rigFromScene(root, def) : null;
  if (!rig) {
    console.warn(`[models] ${def.id}.glb is missing rig nodes; using the code-built model`);
    return buildCharacter(def);
  }
  return rig;
}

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
  private endingCues = new Set<string>();
  private endingProps: THREE.Object3D[] = [];
  private endingCrown: THREE.Object3D | null = null;
  private endingCrownVel = new THREE.Vector3();
  private endingCrownSpin = new THREE.Vector3();
  /** One reusable light for the whole cutscene: adding lights per cue forces shader recompiles. */
  private endingLight: THREE.PointLight | null = null;
  private endingGlowHold = 0;
  private teaserT = 0;
  private teaserAudio = false;
  private teaserWhoosh = false;
  private teaserFinal = false;

  private time = 0;
  private koSlow = 0;
  private stepTimer: [number, number] = [0.12, 0.12];
  private menuActors: MenuActor[] = [];
  private settingsReturn: 'title' | 'pause' = 'title';

  private lobby: LobbyClient | null = null;
  private mpRole: 'host' | 'guest' | null = null;
  private mpGuestInput: InputState = {
    left: false,
    right: false,
    jump: false,
    block: false,
    punch: false,
    kick: false,
    super: false,
    dodge: false,
  };
  private mpSyncTimer = 0;
  private mpInputTimer = 0;
  private mpLastSentInput = '';
  private mpTargetSnap: MatchSnapshot | null = null;
  private mpSnapSeq = 0;
  private mpLastSeq = -1;
  private mpPrevStates: [string, string] = ['', ''];
  private mpGuestLatched = {
    jump: false,
    punch: false,
    kick: false,
    super: false,
    dodge: false,
  };
  private mpP1: FighterId = 'roy';
  private mpP2: FighterId = 'rajan';
  private mpP1Label = 'P1';
  private mpP2Label = 'P2';
  private mpGuestReady = false;
  private mpHasPeer = false;
  private privacyActive = false;

  constructor() {
    this.settings = loadSettings();
    this.input.bindTouchControls();

    const canvas = document.getElementById('game') as HTMLCanvasElement;
    const isCoarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !isCoarse,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isCoarse ? 1.45 : 1.35));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;

    this.scene.background = new THREE.Color(0x151010);
    this.scene.fog = new THREE.Fog(0x2a2020, 22, 52);

    this.camRig = new CameraRig(window.innerWidth / window.innerHeight);
    this.arena = createArena(this.scene, this.renderer, isCoarse);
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
        openPause: () => {
          if (this.state === 'fight' && !this.introActive && match2Phase(this.match) !== 'over') {
            this.togglePause();
          }
        },
        openSettings: (from) => {
          this.settingsReturn = from;
          if (from === 'pause' && this.state === 'fight' && !this.paused) this.togglePause(true);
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
          if (this.mpRole === 'host') {
            this.lobby?.send({ type: 'start', p1: this.mpP1, p2: this.mpP2 });
            this.startMultiplayerMatch(this.mpP1, this.mpP2);
          } else if (this.mpRole === 'guest') {
            this.lobby?.send({ type: 'rematch' });
            this.ui.show(null);
          } else {
            this.startRound();
          }
        },
        quit: () => this.toTitle(),
        nextFight: () => {
          this.roundIndex += 1;
          this.startRound();
        },
        retryFight: () => {
          this.carryHp = 0;
          if (this.mpRole === 'host') {
            this.lobby?.send({ type: 'start', p1: this.mpP1, p2: this.mpP2 });
            this.startMultiplayerMatch(this.mpP1, this.mpP2);
          } else if (this.mpRole === 'guest') {
            this.lobby?.send({ type: 'rematch' });
          } else {
            this.startRound();
          }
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
    const unlockAudio = () => this.audio.unlock();
    window.addEventListener('pointerdown', unlockAudio, { capture: true });
    window.addEventListener('touchstart', unlockAudio, { capture: true, passive: true });
    window.addEventListener('keydown', unlockAudio, { capture: true });
    document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
    document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });

    this.setupLobby();
    this.setupLeaderboard();
    this.setupDebug();
    this.setupFullscreen();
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
    this.mpRole = null;
    this.mpHasPeer = false;
    this.mpGuestReady = false;
    this.mpTargetSnap = null;
    this.lobby?.close();
    this.lobby = null;
    this.ui.showHUD(false);
    this.ui.show('title');
    this.ui.hideCountdown();
    this.audio.music('menu');
    this.audio.stopCrowdCheer();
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
    this.audio.stopCrowdCheer();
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
    void saveAccountProgress({
      playerId: this.playerId,
      roundIndex: this.roundIndex,
      wins: this.roundIndex,
      completed: false,
    });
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
    this.rigs = [createRig(playerDef), createRig(oppDef)];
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
    // Pre-create the cutscene light during the intro so the defeat does not recompile shaders.
    if (boss && !this.endingLight) {
      this.endingLight = new THREE.PointLight(0xffffff, 0, 9, 2);
      this.scene.add(this.endingLight);
    }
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
    if (this.mpRole !== null) {
      this.lobby?.sendReliable({ type: 'pause', paused: false });
    }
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
      const rig = createRig(def);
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
    this.clearEndingProps();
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
    this.input.captureKeys =
      this.state === 'fight' && !this.paused && !this.introActive && this.ui.currentScreen === null;
    this.timer.update();
    const rawDt = Math.min(0.05, Math.max(0, this.timer.getDelta()));
    // Brief slow-motion beat when the knockout lands.
    const dt = rawDt * (this.koSlow > 0 ? 0.45 : 1);
    if (this.koSlow > 0) this.koSlow = Math.max(0, this.koSlow - rawDt);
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
      // Pose first with the shared animator, then let the scripted cutscene override it.
      this.syncRigs(dt);
      this.updateEnding(dt);
      return;
    }

    if (this.paused || this.state === 'result') {
      this.syncRigs(dt);
      return;
    }

    if (this.cinematics.active && this.rigs) {
      this.cinematics.update(dt, match, this.rigs);
      const cinEvents = match.drain();
      if (this.mpRole === 'guest') {
        this.handleEvents(cinEvents.filter((e) => e.type === 'super-hit'));
      } else {
        this.handleEvents(cinEvents);
        if (this.mpRole === 'host') {
          if (cinEvents.length > 0) {
            this.lobby?.sendReliable({ type: 'events', events: cinEvents, f0x: f0.x, f1x: f1.x });
          }
          this.mpSyncTimer += dt;
          if (this.mpSyncTimer >= 0.05) {
            this.mpSyncTimer = 0;
            this.lobby?.send({ type: 'state', snapshot: this.buildSnapshot(match) });
          }
        }
      }
      this.ui.updateHUD(match);
      return;
    }

    if (this.mpRole === 'guest') {
      const pInput = this.input.playerInput();
      const serialized = `${pInput.left ? 1 : 0}${pInput.right ? 1 : 0}${pInput.jump ? 1 : 0}${pInput.block ? 1 : 0}${pInput.punch ? 1 : 0}${pInput.kick ? 1 : 0}${pInput.super ? 1 : 0}${pInput.dodge ? 1 : 0}`;
      this.mpInputTimer += dt;
      if (serialized !== this.mpLastSentInput || this.mpInputTimer >= 0.033) {
        this.mpInputTimer = 0;
        this.mpLastSentInput = serialized;
        this.lobby?.send({ type: 'input', input: pInput });
      }
      if (match.phase === 'fight') {
        const moveDir = (pInput.right ? 1 : 0) - (pInput.left ? 1 : 0);
        if (moveDir !== 0 && (f1.state === 'idle' || f1.state === 'walk' || f1.state === 'run')) {
          f1.x = Math.max(-4.5, Math.min(4.5, f1.x + moveDir * f1.def.speed * dt * 0.72));
        }
        f0.t += dt;
        f1.t += dt;
        f0.flash = Math.max(0, f0.flash - dt * 6);
        f1.flash = Math.max(0, f1.flash - dt * 6);
        if (this.mpTargetSnap) {
          const blend = Math.min(1, dt * 28);
          for (let i = 0; i < 2; i++) {
            const f = match.fighters[i];
            const s = this.mpTargetSnap.fighters[i];
            const predX = s.x + s.vx * Math.min(dt, 0.035);
            const predY = Math.max(0, s.y + s.vy * Math.min(dt, 0.035));
            f.x = Math.abs(predX - f.x) > 0.75 ? predX : f.x + (predX - f.x) * blend;
            f.y = Math.abs(predY - f.y) > 0.65 ? predY : f.y + (predY - f.y) * blend;
          }
        }
      }
      this.syncRigs(dt);
      this.ui.updateHUD(match);
      const midX = (f0.x + f1.x) / 2;
      const spread = Math.abs(f0.x - f1.x);
      this.camRig.fightView(midX, spread, Math.max(f0.y, f1.y), 0);
      return;
    }

    const playerInput = this.input.playerInput();
    let p2Input: InputState;
    if (this.mpRole === 'host') {
      p2Input = {
        ...this.mpGuestInput,
        jump: this.mpGuestInput.jump || this.mpGuestLatched.jump,
        punch: this.mpGuestInput.punch || this.mpGuestLatched.punch,
        kick: this.mpGuestInput.kick || this.mpGuestLatched.kick,
        super: this.mpGuestInput.super || this.mpGuestLatched.super,
        dodge: this.mpGuestInput.dodge || this.mpGuestLatched.dodge,
      };
      this.mpGuestLatched.jump = false;
      this.mpGuestLatched.punch = false;
      this.mpGuestLatched.kick = false;
      this.mpGuestLatched.super = false;
      this.mpGuestLatched.dodge = false;
    } else {
      p2Input = aiInput(f1, f0, dt, this.brain, Math.random, match.round);
    }
    match.update(dt, playerInput, p2Input);
    const drainedEvents = match.drain();
    if (this.mpRole === 'host') {
      this.mpSyncTimer += dt;
      const stateChanged =
        f0.state !== this.mpPrevStates[0] ||
        f1.state !== this.mpPrevStates[1] ||
        drainedEvents.length > 0;
      if (stateChanged || this.mpSyncTimer >= 0.033) {
        this.mpSyncTimer = 0;
        this.mpPrevStates[0] = f0.state;
        this.mpPrevStates[1] = f1.state;
        this.lobby?.send({ type: 'state', snapshot: this.buildSnapshot(match) });
      }
      if (drainedEvents.length > 0) {
        this.lobby?.sendReliable({ type: 'events', events: drainedEvents, f0x: f0.x, f1x: f1.x });
      }
    }
    this.handleEvents(drainedEvents);
    if (this.cinematics.active && this.rigs) {
      this.ui.updateHUD(match);
      return;
    }
    // Health is gone: hand over to the scripted defeat right away so he only falls once.
    if (this.roundIndex >= 3 && this.state === 'fight' && match.fighters[1].hp <= 0) {
      this.syncRigs(dt);
      this.ui.updateHUD(match);
      this.startBossEnding();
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
    this.playFootsteps(0, f0, dt);
    this.playFootsteps(1, f1, dt);
  }

  /** Canvas footsteps: cadence follows walk/run speed and pans with arena position. */
  private playFootsteps(index: 0 | 1, f: Fighter, dt: number): void {
    const moving = f.y <= 0.001 && (f.state === 'walk' || f.state === 'run') && Math.abs(f.moveVel) > 0.01;
    if (!moving) {
      this.stepTimer[index] = 0.12;
      return;
    }
    this.stepTimer[index] -= dt;
    if (this.stepTimer[index] > 0) return;
    const running = f.state === 'run';
    this.stepTimer[index] = running ? 0.235 : 0.35;
    this.audio.sfx('step', {
      pan: Math.max(-0.75, Math.min(0.75, f.x / 4)),
      level: running ? 0.85 : 0.55,
    });
    this.fx.dustPuff(f.x, 0.1, 0.15, 0xd8cdb8, running ? 5 : 3);
  }

  private handleEvents(events: ReturnType<Match['drain']>): void {
    const match = this.match as Match;
    for (const ev of events) {
      switch (ev.type) {
        case 'hit': {
          const heavy = ev.heavy || ev.isSuper;
          const attacker = match.fighters[ev.by];
          const defender = match.fighters[ev.by === 0 ? 1 : 0];
          const atkGender = attacker.def.id === 'roy' || attacker.def.id === 'swami' ? 'male' : 'female';
          const defGender = defender.def.id === 'roy' || defender.def.id === 'swami' ? 'male' : 'female';
          const pan = Math.max(-0.75, Math.min(0.75, ev.x / 4));
          this.audio.sfx(ev.blocked ? 'block' : heavy ? 'kick' : 'punch', { pan });
          this.audio.voiceGrunt(atkGender, heavy ? 'heavy' : 'attack', pan);
          if (!ev.blocked) this.audio.voiceGrunt(defGender, 'hit', pan);
          const spark = attacker.def.power.color;
          const color = ev.blocked ? 0x9fd8ff : heavy ? spark : 0xfff3c0;
          this.fx.burst(ev.x, ev.y, 0.35, color, ev.blocked ? 8 : heavy ? 34 : 14, heavy ? 6.5 : 4);
          if (!ev.blocked) this.fx.cross(ev.x, ev.y, 0.2, heavy ? spark : 0xffffff);
          if (heavy) this.arena.cheer(0.25);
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
          this.audio.sfx('land', { pan: Math.max(-0.75, Math.min(0.75, fighter.x / 4)), level: 0.8 });
          this.fx.burst(fighter.x, 0.12, 0.1, 0xe8dcc2, 6, 1.6);
          break;
        }
        case 'knockdown': {
          const victim = match.fighters[ev.by === 0 ? 1 : 0];
          const vicGender = victim.def.id === 'roy' || victim.def.id === 'swami' ? 'male' : 'female';
          this.audio.sfx('impact');
          this.audio.voiceGrunt(vicGender, 'ko', Math.max(-0.75, Math.min(0.75, victim.x / 4)));
          this.camRig.addTrauma(0.75);
          this.fx.burst(victim.x, 0.3, 0.2, 0xffe49c, 24, 5.5);
          this.fx.text('KNOCKDOWN!', 'damage');
          this.arena.cheer(0.5);
          break;
        }
        case 'dodge': {
          const dodger = match.fighters[ev.by];
          const dodGender = dodger.def.id === 'roy' || dodger.def.id === 'swami' ? 'male' : 'female';
          this.audio.sfx('dodge');
          this.audio.voiceGrunt(dodGender, 'dodge', Math.max(-0.75, Math.min(0.75, dodger.x / 4)));
          break;
        }
        case 'whiff':
          this.audio.sfx('whiff');
          break;
        case 'combo':
          this.audio.sfx('combo');
          if (ev.finisher) {
            this.fx.text('FINISHER!', 'damage');
            this.arena.cheer(0.35);
          }
          break;
        case 'super-start': {
          this.arena.cheer(-0.55);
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
          this.arena.cheer(0.9);
          break;
        }
        case 'stun':
          this.fx.text('STUNNED', 'damage');
          break;
        case 'ko': {
          this.audio.sfx('ko');
          this.audio.sfx('crowd');
          this.fx.text(match.reason === 'time' ? 'TIME!' : 'K.O.', 'ko-text');
          this.camRig.addTrauma(1);
          this.fx.flash();
          this.arena.cheer(1.4);
          this.koSlow = 0.9;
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
    if (this.mpRole !== null) {
      this.audio.music(won ? 'victory' : 'none');
      if (won) this.audio.sfx('win');
      else this.audio.sfx('lose');
      this.state = 'result';
      this.ui.showResult(won, won ? `${this.mpP1Label} vs ${this.mpP2Label}` : `${this.mpP2Label} wins the 1v1!`, false);
      const nextBtn = document.getElementById('btnResultNext');
      if (nextBtn) {
        nextBtn.textContent = 'REMATCH';
        nextBtn.onclick = () => {
          this.lobby?.send({ type: 'rematch' });
          this.startMultiplayerMatch(this.mpP1, this.mpP2);
        };
      }
      return;
    }
    const opponentId = this.campaign[this.roundIndex] ?? 'swami';

    if (won) {
      void addAccountPoints(opponentId === 'swami' ? 5 : 2);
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
      const byTime = match.reason === 'time';
      this.ui.showResult(
        true,
        byTime
          ? `Time up! You beat ${getCharacter(opponentId).name} on health. Next fighter incoming.`
          : `You knocked out ${getCharacter(opponentId).name}. Next fighter incoming.`,
        false,
      );
    } else {
      this.audio.stopCrowdCheer();
      this.audio.music('none');
      this.audio.sfx('lose');
      this.state = 'result';
      const byTime = match.reason === 'time';
      this.ui.showResult(
        false,
        byTime
          ? `Time up! ${getCharacter(opponentId).name} wins on health. Try again.`
          : `${getCharacter(opponentId).name} knocked you out. Regroup and try again.`,
        false,
      );
    }
  }

  // -------------------------------------------------------------- ending
  private clearEndingProps(): void {
    for (const obj of this.endingProps) obj.removeFromParent();
    this.endingProps = [];
    this.endingCrown = null;
    if (this.endingLight) {
      this.endingLight.removeFromParent();
      this.endingLight.dispose();
      this.endingLight = null;
    }
    this.endingGlowHold = 0;
  }

  /** Pulses the single cutscene light instead of spawning a new PointLight per beat. */
  private glow(x: number, y: number, z: number, color: number, intensity: number): void {
    if (!this.endingLight) return;
    this.endingLight.color.setHex(color);
    this.endingLight.position.set(x, y, z);
    this.endingLight.intensity = Math.max(this.endingLight.intensity, intensity);
    this.endingGlowHold = 0.5;
  }

  /** The boss dies and the scripted defeat takes over in the same frame - one fall only. */
  private startBossEnding(): void {
    const match = this.match;
    if (!match || this.state === 'ending') return;
    match.winner = 0;
    match.reason = 'ko';
    match.phase = 'over';
    void addAccountPoints(5);
    this.carryHp = Math.min(
      match.fighters[0].maxHp,
      Math.round(match.fighters[0].hp + match.fighters[0].maxHp * 0.65),
    );
    this.beginEnding();
  }

  /** Fires a one-shot cutscene cue on the first frame its beat is reached. */
  private cue(key: string, at: number, fn: () => void): void {
    if (this.endingT < at || this.endingCues.has(key)) return;
    this.endingCues.add(key);
    fn();
  }

  private beginEnding(): void {
    this.cinematics.abort();
    this.clearEndingProps();
    this.state = 'ending';
    this.paused = false;
    this.endingT = 0;
    this.endingStage = 0;
    this.endingCues.clear();
    this.teaserT = 0;
    this.teaserAudio = false;
    this.teaserWhoosh = false;
    this.teaserFinal = false;
    this.fx.clear();
    this.endingGlowHold = 0;
    if (!this.endingLight) {
      this.endingLight = new THREE.PointLight(0xffffff, 0, 9, 2);
      this.scene.add(this.endingLight);
    }
    this.endingLight.intensity = 0;
    this.ui.showHUD(false);
    this.ui.setEndingCutscene(true);
    this.ui.show('ending');
    this.ui.endingBeat(
      'FINAL ROUND \u00b7 K.O.',
      'THE KING IS DOWN',
      'No crowd. No bell. Just a crown hitting the mat.',
    );

    // The music dies with him - everything from here is scripted.
    this.audio.music('none');
    this.audio.sfx('musiccut');
    this.audio.sfx('ko', { level: 1.1 });
    this.audio.stopCrowdCheer();
    this.arena.cheer(-1.4);
    this.arena.setCinematicEnv({ darkness: 0.32, tintColor: 0x6f7fa8 });

    const match = this.match;
    if (match) {
      const winner = match.fighters[0];
      const boss = match.fighters[1];
      winner.state = 'victory';
      winner.x = -1.35;
      winner.y = 0;
      winner.facing = 1;
      winner.t = 0;
      // He does not get a graceful kneel: the KO lands and he folds on the mat.
      boss.state = 'ko';
      boss.hp = 0;
      boss.x = 1.3;
      boss.y = 0;
      boss.vx = 0;
      boss.vy = 0;
      boss.facing = -1;
      boss.stun = 0;
      boss.t = 0;

      this.fx.speedLines(boss.x, 1.25, 0.3, 0xfff6e0, 16);
      this.fx.ringBurst(boss.x, 1.2, 0.3, 0xfff3c0, 1.9);
      this.fx.floorRing(boss.x, 0.05, 0xfff3c0, 1.5, 0.9);
      this.fx.dustPuff(boss.x, 0.2, 0.25, 0xd8cdb8, 18);
      this.glow(boss.x, 1.3, 0.3, 0xfff3c0, 10);
      this.fx.flash();
      this.camRig.addTrauma(0.9);
      // Framed from inside the ropes so the ring does not block the shot.
      // Broadside on the fallen body, shot from inside the ropes.
      this.camRig.cutTo(new THREE.Vector3(2.4, 2.4, 5.6), new THREE.Vector3(1.5, 0.55, -0.3), 46);
    }
  }

  /** Knocks the royal crown off his head so it tumbles across the ring. */
  private knockCrownOff(x: number): void {
    const crown = this.rigs?.[1]?.props.crown;
    this.audio.sfx('impact', { level: 0.5, pan: 0.35 });
    this.audio.sfx('bell', { level: 0.28 });
            this.fx.burst(x + 0.12, 1.5, 0.2, 0xffcf3f, 14, 3.6);
        this.fx.shockwave(x + 0.12, 1.5, 0.2, 0xffd23f, 0.4, 0.5);
        this.fx.speedLines(x + 0.12, 1.5, 0.25, 0xfff3c0, 12);
        this.glow(x + 0.12, 1.5, 0.2, 0xffcf3f, 9);
    if (!crown) return;

    crown.updateWorldMatrix(true, false);
    const worldScale = new THREE.Vector3();
    const clone = crown.clone(true);
    crown.getWorldScale(worldScale);
    crown.visible = false;
    clone.scale.copy(worldScale);
    clone.position.set(x + 0.24, 1.5, 0.08);
    clone.rotation.set(0.2, 0.4, 0.3);
    this.scene.add(clone);
    this.endingProps.push(clone);
    this.endingCrown = clone;
    this.endingCrownVel.set(0.55, 1.5, 0.1);
    this.endingCrownSpin.set(1.5, 1.1, 2.7);
  }

  private tickFallingCrown(dt: number): void {
    const crown = this.endingCrown;
    if (!crown) return;
    if (crown.position.y > 0.14) {
      this.endingCrownVel.y -= 9.4 * dt;
      crown.position.addScaledVector(this.endingCrownVel, dt);
      crown.rotation.x += this.endingCrownSpin.x * dt;
      crown.rotation.y += this.endingCrownSpin.y * dt;
      crown.rotation.z += this.endingCrownSpin.z * dt;
      if (crown.position.y <= 0.14) {
        crown.position.y = 0.14;
        crown.rotation.set(Math.PI * 0.5, crown.rotation.y, 0.3);
        this.audio.sfx('impact', { level: 0.3, pan: 0.4 });
        this.fx.dustPuff(crown.position.x, 0.16, 0.1, 0xd8cdb8, 8);
      }
    }
  }

  /** Beaten king dragging himself up onto one knee. */
  private poseRisingBoss(rig: Rig, t: number): void {
    const rise = THREE.MathUtils.clamp((t - 3.35) / 2.2, 0, 1);
    const e = rise * rise * (3 - 2 * rise);
    const sway = Math.sin(t * 2.6) * 0.035;
    rig.body.rotation.x = THREE.MathUtils.lerp(-1.5, 0.06, e);
    rig.body.rotation.z = THREE.MathUtils.lerp(0.12, 0.03, e);
    rig.waist.rotation.y = THREE.MathUtils.lerp(0, -0.12, e);
    rig.hips.position.y = THREE.MathUtils.lerp(0.3, 0.92, e);
    rig.torso.rotation.x = THREE.MathUtils.lerp(0.12, 0.16 + sway, e);
    rig.torso.rotation.z = THREE.MathUtils.lerp(0, -0.06, e);
    rig.head.rotation.x = THREE.MathUtils.lerp(0.34, -0.06, e);
    rig.head.rotation.z = THREE.MathUtils.lerp(0.24, 0.1, e);
    rig.head.rotation.y = THREE.MathUtils.lerp(0, -0.24, e);
    rig.legL.rotation.x = THREE.MathUtils.lerp(-0.2, -0.1, e);
    rig.kneeL.rotation.x = THREE.MathUtils.lerp(0.3, 0.16, e);
    rig.legR.rotation.x = THREE.MathUtils.lerp(0.15, 0.08, e);
    rig.kneeR.rotation.x = THREE.MathUtils.lerp(0.3, 0.14, e);
    rig.footL.rotation.x = THREE.MathUtils.lerp(0, 0, e);
    rig.armL.rotation.x = THREE.MathUtils.lerp(0.55, 0.95, e);
    rig.armL.rotation.z = THREE.MathUtils.lerp(-0.85, -0.3, e);
    rig.elbowL.rotation.x = THREE.MathUtils.lerp(-0.3, -0.55, e);
    const point = THREE.MathUtils.clamp((t - 4.5) / 0.45, 0, 1);
    rig.armR.rotation.x = THREE.MathUtils.lerp(0.35, -1.35, point);
    rig.armR.rotation.z = THREE.MathUtils.lerp(0.5, 0.18, point);
    rig.elbowR.rotation.x = THREE.MathUtils.lerp(-0.4, -0.12, point);
    rig.root.position.y = 0.1;
  }

  /** The last of him: hanging head, limp arms, about to go out. */
  private poseBrokenBoss(rig: Rig, t: number): void {
    const sag = THREE.MathUtils.clamp((t - 7.2) / 1.8, 0, 1);
    rig.body.rotation.x = 0.06 + sag * 0.1;
    rig.body.rotation.z = 0.03;
    rig.waist.rotation.y = -0.12;
    rig.hips.position.y = 0.92 - sag * 0.1;
    rig.torso.rotation.x = 0.16 + sag * 0.24;
    rig.torso.rotation.z = -0.06;
    rig.head.rotation.x = -0.06 + sag * 0.42;
    rig.head.rotation.z = 0.1 + sag * 0.07;
    rig.head.rotation.y = -0.24 * (1 - sag);
    rig.legL.rotation.x = -0.16 - sag * 0.1;
    rig.kneeL.rotation.x = 0.2 + sag * 0.12;
    rig.legR.rotation.x = 0.12;
    rig.kneeR.rotation.x = 0.18;
    rig.footL.rotation.x = 0;
    rig.armR.rotation.x = -1.35 + sag * 1.75;
    rig.armR.rotation.z = 0.18 + sag * 0.55;
    rig.elbowR.rotation.x = -0.12 - sag * 0.2;
    rig.armL.rotation.x = 0.95 - sag * 0.2;
    rig.armL.rotation.z = -0.3;
    rig.elbowL.rotation.x = -0.55;
    rig.root.position.y = 0.1;
  }

  private updateEnding(dt: number): void {
    const match = this.match;
    if (!match) return;
    this.endingT += dt;
    const boss = match.fighters[1];
    const bossRig = this.rigs?.[1] ?? null;
    const bossX = boss.x;
    if (this.endingLight) {
      this.endingGlowHold = Math.max(0, this.endingGlowHold - dt);
      const target = this.endingGlowHold > 0 ? this.endingLight.intensity : 0;
      this.endingLight.intensity += (target - this.endingLight.intensity) * Math.min(1, dt * 9);
    }

    // ---- Beat 1: the fall - the KO lands, he folds, the crown leaves his head.
    if (this.endingStage === 0) {
      boss.t += dt;
      this.tickFallingCrown(dt);
      this.cue('crown', 1.4, () => this.knockCrownOff(bossX));
      this.cue('beat-fallen', 2.0, () => {
        this.ui.endingBeat(
          'SANSKARA FIGHT CLUB',
          'THE KING HAS FALLEN',
          'Twenty years undefeated. Twenty seconds is all it took.',
        );
      });
      this.cue('close', 2.4, () => {
        this.camRig.moveCinematic(new THREE.Vector3(2.9, 1.5, 1.6), new THREE.Vector3(bossX + 0.67, 0.3, -1.15), 5, 34);
        this.audio.sfx('heartbeat', { level: 0.85 });
      });
      this.cue('smoke', 2.7, () => {
        this.fx.embers(bossX, 0.6, 0.2, 0xffb347, 4);
        this.fx.dustPuff(bossX - 0.35, 0.28, 0.2, 0x4a4038, 10);
      });
      if (bossRig && boss.t > 0.6) {
        bossRig.head.rotation.z = 0.22;
        bossRig.torso.rotation.x = 0.06 + Math.sin(this.endingT * 3.1) * 0.02;
      }
      if (this.endingT > 3.1) {
        this.endingStage = 1;
        boss.state = 'idle';
        this.ui.endingBeat('KING SWAMI', '"AREY BETAAA..."', 'He is not begging. He is grading your performance.');
        this.audio.say('Arey betaaa, ni adipoli ahnello.', 0.7, 0.92);
        this.audio.sfx('heartbeat', { level: 0.5 });
      }
    }

    // ---- Beat 2: the vow - he drags himself onto one knee and promises a return.
    if (this.endingStage === 1) {
      if (bossRig) this.poseRisingBoss(bossRig, this.endingT);
      this.tickFallingCrown(dt);
      this.cue('kneel', 3.45, () => {
        this.camRig.cutTo(new THREE.Vector3(2.5, 2.35, 6.2), new THREE.Vector3(bossX, 1.05, 0), 42);
        this.fx.dustPuff(bossX - 0.2, 0.25, 0.2, 0xbfb3a0, 14);
        this.fx.ringBurst(bossX, 0.4, 0.2, 0xfff3c0, 0.9);
        this.audio.sfx('impact', { level: 0.35 });
      });
      this.cue('pointer', 4.7, () => {
        this.audio.sfx('crackle', { level: 0.55 });
        this.fx.burst(bossX + 0.42, 1.15, 0.3, 0xa06bff, 14, 2.6);
        this.fx.speedLines(bossX + 0.2, 1.2, 0.25, 0xd8c4ff, 12);
        this.glow(bossX + 0.3, 1.2, 0.3, 0xb98cff, 8);
      });
      this.cue('vow', 5.4, () => {
        this.ui.endingBeat('KING SWAMI', '"NJN THIRICH VERUM."', '"I will come back."');
        this.audio.say('Njn thirich verum!', 0.5, 0.86);
        this.camRig.cutTo(new THREE.Vector3(2.2, 2.1, 5.2), new THREE.Vector3(bossX, 1.05, 0), 38);
        this.camRig.addTrauma(0.28);
      });
      if (this.endingT > 7.2) {
        this.endingStage = 2;
        this.ui.endingBeat(
          'THE TRUTH',
          'THE KING WAS NEVER THE FINAL BOSS.',
          'He was only the gatekeeper. You just opened the gate.',
        );
        this.arena.setCinematicEnv({ darkness: 0.7, flicker: 0.5 });
        this.audio.sfx('powerdown', { level: 0.9 });
        this.audio.sfx('bossdrone', { level: 0.9 });
        this.fx.flash();
        this.camRig.moveCinematic(new THREE.Vector3(1.2, 0.9, 4.2), new THREE.Vector3(-0.1, 4.2, -0.5), 3.6, 60);
      }
    }

    // ---- Beat 3: the reveal - he turns to ash, the crown stays, SANSKARA wakes.
    if (this.endingStage === 2) {
      if (bossRig) this.poseBrokenBoss(bossRig, this.endingT);
      this.tickFallingCrown(dt);
      this.cue('sigil', 7.9, () => {
        this.fx.hypnoRings(0, 4.2, -0.5, 0xffcf3f, 3);
        this.fx.text3D('SANSKARA', '#ffd23f', '#3a0000', 0, 4.35, -0.5, 5.0, 5.2);
        this.fx.ringBurst(0, 4.2, -0.4, 0xffcf3f, 2.4);
        this.fx.dome(0, 4.0, -0.4, 0xffcf3f, 1.8, 0.9);
        this.fx.speedLines(0, 4.2, -0.4, 0xfff3c0, 18);
        this.fx.floorRing(0, 0.05, 0xffcf3f, 2.0, 1.0);
        this.fx.burst(0, 4.2, -0.4, 0xffd23f, 28, 7);
        this.audio.sfx('shockboom', { level: 0.9 });
        this.audio.sfx('bassdrop');
        this.camRig.addTrauma(0.55);
      });
      this.cue('ash', 8.9, () => {
        this.fx.burst(bossX, 1.1, 0.25, 0xffcf3f, 44, 6.5);
        this.fx.burst(bossX, 0.95, 0.25, 0x9d7bff, 26, 4.5);
        this.fx.ringBurst(bossX, 1.0, 0.25, 0xffd23f, 1.8);
        this.fx.shockwave(bossX, 0.8, 0.25, 0xffcf3f, 1.1, 0.7);
        this.fx.speedLines(bossX, 1.0, 0.25, 0xffe9b0, 16);
        this.fx.dustPuff(bossX, 0.35, 0.2, 0x3a3430, 22);
        this.audio.sfx('explosion', { level: 0.55 });
        if (bossRig) bossRig.root.visible = false;
      });
      this.cue('awake', 9.4, () => {
        this.ui.endingBeat('SANSKARA FIGHT CLUB', 'SANSKARA IS AWAKE.', 'The ring will remember what you did here.');
        this.fx.hypnoRings(0, 4.2, -0.5, 0xffcf3f, 3);
        this.fx.floorRing(0, 0.05, 0xffcf3f, 2.6, 1.3);
        this.fx.ringBurst(0, 1.2, 0.2, 0xffd23f, 2.6);
        this.fx.speedLines(0, 3.0, 0.3, 0xfff3c0, 18);
        this.fx.dome(0, 1.0, 0.2, 0xffcf3f, 2.4, 0.9);
        this.glow(0, 2.2, 0.2, 0xffcf3f, 18);
        this.arena.cheer(0.6);
        this.camRig.cutTo(new THREE.Vector3(0, 3.4, 7.4), new THREE.Vector3(0, 3.3, -1.4), 50);
        this.camRig.addTrauma(0.5);
      });
      if (this.endingT > 11.9) {
        this.endingStage = 3;
        this.fx.clear();
        this.arena.setCinematicEnv(null);
        this.audio.sfx('whoosh', { level: 1.4 });
        this.audio.sfx('impact', { level: 0.6 });
        this.fx.flash();
        this.ui.setEndingCutscene(false);
        this.ui.showEndingTeaser();
        this.teaserT = 0;
      }
    }

    // ---- Beat 4: next-season teaser.
    if (this.endingStage === 3) {
      this.teaserT += dt;

      // 1.75 s after "Whose next...?" fades in, the teaser cue hits.
      if (!this.teaserAudio && this.teaserT >= 1.75) {
        this.teaserAudio = true;
        this.audio.playStinger('next-season', 1);
        this.ui.teaserPulse();
        this.camRig.addTrauma(0.35);
      }

      // 5.41 s into the cue: whoosh, flash, and the text is punched off screen.
      if (!this.teaserWhoosh && this.teaserT >= 1.75 + 5.41) {
        this.teaserWhoosh = true;
        this.audio.sfx('whoosh', { level: 1.4 });
        this.audio.sfx('impact', { level: 0.8 });
        this.fx.flash();
        this.camRig.addTrauma(0.6);
        this.ui.hideEndingTeaser();
      }

      // Let the whoosh land, then reveal the studio card over the black.
      if (!this.teaserFinal && this.teaserT >= 1.75 + 5.41 + 0.55) {
        this.teaserFinal = true;
        this.ui.showEndingFinal();
        this.fx.flash();
        this.audio.sfx('bassdrop', { level: 0.9 });
        this.audio.sfx('kudosEcho', { level: 0.5 });
        this.camRig.addTrauma(0.4);
      }
    }
  }

  private togglePause(forcePause?: boolean): void {
    const next = forcePause !== undefined ? forcePause : !this.paused;
    this.paused = next;
    if (forcePause === undefined) {
      this.ui.show(this.paused ? 'pause' : null);
      this.audio.sfx('ui');
    }
    if (this.mpRole !== null) {
      const zero: InputState = {
        left: false, right: false, jump: false, block: false,
        punch: false, kick: false, super: false, dodge: false,
      };
      this.mpGuestInput = zero;
      this.mpLastSentInput = '';
      if (this.mpRole === 'guest') this.lobby?.send({ type: 'input', input: zero });
      this.lobby?.sendReliable({ type: 'pause', paused: this.paused });
    }
  }

  // -------------------------------------------------------------- keys
  private onKey(e: KeyboardEvent): void {
    this.audio.unlock();
    if (e.repeat) return;

    if (e.code === 'Escape') {
      if (this.ui.currentScreen === 'settings') {
        this.ui.show(this.settingsReturn);
      } else if (this.ui.currentScreen === 'howto' || this.ui.currentScreen === 'leaderboard') {
        this.ui.show('title');
      } else if (this.state === 'select') {
        this.toTitle();
      } else if (this.state === 'fight' && !this.introActive && match2Phase(this.match) !== 'over') {
        this.togglePause();
      } else if (this.paused) {
        this.resume();
      }
      return;
    }

    if (e.code === 'Enter') {
      const focused = document.activeElement as HTMLElement | null;
      if (focused && focused.tagName === 'BUTTON' && focused.offsetParent !== null) {
        return; // Let native button activation run cleanly
      }
      const screen = this.ui.currentScreen;
      if (screen === 'title') {
        this.openSelect();
      } else if (screen === 'select') {
        this.startCampaign();
      } else if (screen === 'pause' || this.paused) {
        this.resume();
      } else if (screen === 'result') {
        const nextBtn = document.getElementById('btnNext');
        const retryBtn = document.getElementById('btnRetry');
        if (nextBtn && !nextBtn.classList.contains('hidden')) nextBtn.click();
        else if (retryBtn && !retryBtn.classList.contains('hidden')) retryBtn.click();
      } else if (screen === 'ending') {
        document.getElementById('btnAgain')?.click();
      }
      return;
    }

    if (this.state === 'select' && this.ui.currentScreen === 'select') {
      const map: Record<string, FighterId> = { Digit1: 'roy', Digit2: 'rajan', Digit3: 'sunitha', Digit4: 'valli' };
      const id = map[e.code];
      if (id) this.selectCharacter(id);
    }
  }

  private setupLeaderboard(): void {
    const btnOpen = document.getElementById('btnLeaderboard');
    const btnBack = document.getElementById('btnLeaderboardBack');
    const tbody = document.getElementById('leaderboardBody');

    btnOpen?.addEventListener('click', async () => {
      this.audio.unlock();
      this.audio.sfx('ui');
      this.ui.show('leaderboard');
      if (!tbody) return;
      tbody.innerHTML = '<tr><td colspan="4">Loading...</td></tr>';
      const entries = await fetchLeaderboard();
      if (!entries.length) {
        tbody.innerHTML = '<tr><td colspan="4">No scores yet.</td></tr>';
        return;
      }
      tbody.innerHTML = '';
      entries.forEach((e, idx) => {
        const tr = document.createElement('tr');
        const tdRank = document.createElement('td');
        tdRank.textContent = String(idx + 1);
        const tdName = document.createElement('td');
        tdName.textContent = e.name;
        const tdIg = document.createElement('td');
        tdIg.textContent = e.instagram ? `@${e.instagram}` : '—';
        const tdPts = document.createElement('td');
        tdPts.textContent = String(e.points);
        tr.append(tdRank, tdName, tdIg, tdPts);
        tbody.appendChild(tr);
      });
    });

    btnBack?.addEventListener('click', () => {
      this.audio.sfx('ui');
      this.ui.show('title');
    });
  }

  private setupLobby(): void {
    const btnLobby = document.getElementById('btnLobby');
    const lobbyChoice = document.getElementById('lobbyChoice');
    const lobbyRoom = document.getElementById('lobbyRoom');
    const btnCreate = document.getElementById('btnLobbyCreate') as HTMLButtonElement | null;
    const joinForm = document.getElementById('lobbyJoinForm') as HTMLFormElement | null;
    const codeInput = document.getElementById('lobbyCodeInput') as HTMLInputElement | null;
    const lobbyError = document.getElementById('lobbyError');
    const btnBack = document.getElementById('btnLobbyBack');
    const codeDisplay = document.getElementById('lobbyCodeDisplay');
    const btnCopy = document.getElementById('btnLobbyCopy');
    const p1Status = document.getElementById('lobbyP1Status');
    const p2Status = document.getElementById('lobbyP2Status');
    const p1Fighter = document.getElementById('lobbyP1Fighter');
    const p2Fighter = document.getElementById('lobbyP2Fighter');
    const btnReady = document.getElementById('btnLobbyReady') as HTMLButtonElement | null;
    const btnStart = document.getElementById('btnLobbyStart') as HTMLButtonElement | null;
    const btnLeave = document.getElementById('btnLobbyLeave');
    const roomMsg = document.getElementById('lobbyRoomMsg');
    const fighterBtns = document.querySelectorAll<HTMLButtonElement>('[data-mp-fighter]');

    const myId = getLocalIdentity();
    const myLabel = myId.instagram ? `${myId.name} (@${myId.instagram})` : myId.name;

    const renderLobby = () => {
      if (codeDisplay) codeDisplay.textContent = this.lobby?.code || '------';
      if (p1Fighter) p1Fighter.textContent = `${getCharacter(this.mpP1).name} · ${this.mpP1Label}`;
      if (p2Fighter) p2Fighter.textContent = this.mpHasPeer || this.mpRole === 'guest' ? `${getCharacter(this.mpP2).name} · ${this.mpP2Label}` : '---';
      if (p1Status) p1Status.textContent = 'Connected';
      if (p2Status) {
        if (!this.mpHasPeer && this.mpRole === 'host') p2Status.textContent = 'Waiting for P2...';
        else p2Status.textContent = this.mpGuestReady ? 'READY' : 'Connected';
      }
      if (btnStart) {
        btnStart.classList.toggle('hidden', this.mpRole !== 'host');
        btnStart.disabled = !this.mpHasPeer;
      }
      if (btnReady) {
        btnReady.classList.toggle('hidden', this.mpRole !== 'guest');
        btnReady.textContent = this.mpGuestReady ? 'READY ✓' : 'READY';
      }
      const myPick = this.mpRole === 'host' ? this.mpP1 : this.mpP2;
      fighterBtns.forEach((b) => b.classList.toggle('selected', b.dataset.mpFighter === myPick));
    };

    const enterRoom = () => {
      lobbyChoice?.classList.add('hidden');
      lobbyRoom?.classList.remove('hidden');
      if (roomMsg) roomMsg.textContent = '';
      renderLobby();
    };

    const leaveRoom = () => {
      this.lobby?.close();
      this.lobby = null;
      this.mpRole = null;
      this.mpHasPeer = false;
      this.mpGuestReady = false;
      lobbyRoom?.classList.add('hidden');
      lobbyChoice?.classList.remove('hidden');
      if (lobbyError) lobbyError.textContent = '';
    };

    const onMsg = (msg: LobbyMessage) => {
      if (msg.type === 'joined') {
        this.mpRole = msg.role;
        this.mpHasPeer = msg.hasPeer;
        renderLobby();
      } else if (msg.type === 'peer_joined') {
        this.mpHasPeer = true;
        if (this.mpRole === 'host') {
          this.lobby?.send({ type: 'select', fighterId: this.mpP1 });
        } else {
          this.lobby?.send({ type: 'select', fighterId: this.mpP2 });
        }
        renderLobby();
      } else if (msg.type === 'peer_left') {
        this.mpHasPeer = false;
        this.mpGuestReady = false;
        if (roomMsg) roomMsg.textContent = 'Other player disconnected.';
        if (this.state === 'fight' || this.state === 'result') {
          this.paused = false;
          this.state = 'result';
          this.audio.music('none');
          this.ui.showResult(true, 'Other player disconnected.', true);
          const nextBtn = document.getElementById('btnResultNext');
          if (nextBtn) nextBtn.classList.add('hidden');
        }
        renderLobby();
      } else if (msg.type === 'pause' && this.mpRole !== null) {
        this.paused = msg.paused;
        this.ui.show(this.paused ? 'pause' : null);
        this.mpGuestInput = {
          left: false, right: false, jump: false, block: false,
          punch: false, kick: false, super: false, dodge: false,
        };
      } else if (msg.type === 'select') {
        if (this.mpRole === 'host') this.mpP2 = msg.fighterId;
        else this.mpP1 = msg.fighterId;
        renderLobby();
      } else if (msg.type === 'ready') {
        this.mpGuestReady = msg.ready;
        renderLobby();
      } else if (msg.type === 'start') {
        this.mpP1 = msg.p1;
        this.mpP2 = msg.p2;
        this.startMultiplayerMatch(msg.p1, msg.p2);
      } else if (msg.type === 'rematch' && this.mpRole === 'host') {
        this.lobby?.send({ type: 'start', p1: this.mpP1, p2: this.mpP2 });
        this.startMultiplayerMatch(this.mpP1, this.mpP2);
      } else if (msg.type === 'input' && this.mpRole === 'host') {
        this.mpGuestInput = msg.input;
        if (msg.input.jump) this.mpGuestLatched.jump = true;
        if (msg.input.punch) this.mpGuestLatched.punch = true;
        if (msg.input.kick) this.mpGuestLatched.kick = true;
        if (msg.input.super) this.mpGuestLatched.super = true;
        if (msg.input.dodge) this.mpGuestLatched.dodge = true;
      } else if (msg.type === 'state' && this.mpRole === 'guest') {
        this.applySnapshot(msg.snapshot);
      } else if (msg.type === 'events' && this.mpRole === 'guest') {
        if (this.match) {
          this.match.fighters[0].x = msg.f0x;
          this.match.fighters[1].x = msg.f1x;
          const filtered = msg.events.filter(
            (e) => e.type !== 'end' && !(this.cinematics.active && e.type === 'super-hit'),
          );
          this.handleEvents(filtered);
        }
      }
    };

    btnLobby?.addEventListener('click', () => {
      this.state = 'lobby';
      this.audio.unlock();
      this.audio.sfx('ui');
      this.ui.show('lobby');
    });

    btnBack?.addEventListener('click', () => {
      leaveRoom();
      this.toTitle();
    });

    btnLeave?.addEventListener('click', () => {
      leaveRoom();
    });

    btnCopy?.addEventListener('click', async () => {
      if (!this.lobby?.code) return;
      await navigator.clipboard.writeText(this.lobby.code).catch(() => {});
      if (btnCopy) {
        btnCopy.textContent = 'COPIED';
        setTimeout(() => {
          btnCopy.textContent = 'COPY';
        }, 1200);
      }
    });

    btnCreate?.addEventListener('click', async () => {
      if (lobbyError) lobbyError.textContent = '';
      btnCreate.disabled = true;
      try {
        this.lobby = new LobbyClient(onMsg);
        await this.lobby.createLobby();
        this.mpP1 = 'roy';
        this.mpP2 = 'rajan';
        enterRoom();
      } catch (err) {
        if (lobbyError) lobbyError.textContent = err instanceof Error ? err.message : 'Failed to create lobby.';
      } finally {
        btnCreate.disabled = false;
      }
    });

    joinForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!codeInput) return;
      if (lobbyError) lobbyError.textContent = '';
      try {
        this.lobby = new LobbyClient(onMsg);
        await this.lobby.joinLobby(codeInput.value);
        this.mpP2 = 'rajan';
        enterRoom();
      } catch (err) {
        this.lobby = null;
        if (lobbyError) lobbyError.textContent = err instanceof Error ? err.message : 'Failed to join lobby.';
      }
    });

    fighterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.mpFighter as FighterId | undefined;
        if (!id) return;
        if (this.mpRole === 'host') this.mpP1 = id;
        else this.mpP2 = id;
        this.lobby?.send({ type: 'select', fighterId: id });
        renderLobby();
      });
    });

    btnReady?.addEventListener('click', () => {
      this.mpGuestReady = !this.mpGuestReady;
      this.lobby?.send({ type: 'ready', ready: this.mpGuestReady });
      renderLobby();
    });

    btnStart?.addEventListener('click', () => {
      if (this.mpRole !== 'host' || !this.mpHasPeer) return;
      this.lobby?.send({ type: 'start', p1: this.mpP1, p2: this.mpP2, p1Label: this.mpP1Label, p2Label: this.mpP2Label });
      this.startMultiplayerMatch(this.mpP1, this.mpP2);
    });
  }

  private startMultiplayerMatch(p1: FighterId, p2: FighterId): void {
    this.audio.unlock();
    this.cinematics.abort();
    this.clearMenuScene();
    this.clearRigs();
    this.fx.clear();

    const d1 = getCharacter(p1);
    const d2 = getCharacter(p2);
    this.match = new Match(d1, d2, { round: 1, rounds: 1, boss: false });
    this.rigs = [buildCharacter(d1), buildCharacter(d2)];
    this.scene.add(this.rigs[0].root, this.rigs[1].root);
    this.state = 'fight';
    this.paused = false;
    this.introActive = false;
    this.mpSyncTimer = 0;
    this.mpInputTimer = 0;
    this.mpLastSentInput = '';
    this.mpTargetSnap = null;
    this.mpSnapSeq = 0;
    this.mpLastSeq = -1;
    this.mpPrevStates = ['', ''];
    this.arena.setBossMode(false);
    this.ui.show(null);
    this.ui.showHUD(true);
    this.ui.prepareFight(this.match, true);
    this.ui.hideCountdown();
    this.audio.music('fight');
    this.audio.startCrowdCheer();
    this.syncRigs(0);
  }

  private buildSnapshot(match: Match): MatchSnapshot {
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    const pack = (f: Match['fighters'][0]) => ({
      x: r3(f.x),
      y: r3(f.y),
      vx: r3(f.vx),
      vy: r3(f.vy),
      moveVel: r3(f.moveVel),
      facing: f.facing,
      hp: Math.round(f.hp * 10) / 10,
      maxHp: f.maxHp,
      kazhap: Math.round(f.kazhap * 10) / 10,
      state: f.state,
      t: r3(f.t),
      hitKind: f.hitKind,
      stun: r3(f.stun),
      attackType: f.attack?.type,
      flash: r3(f.flash),
      comboCount: f.comboCount,
      comboTimer: r3(f.comboTimer),
    });
    return {
      seq: ++this.mpSnapSeq,
      time: r3(match.time),
      phase: match.phase,
      winner: match.winner,
      reason: match.reason,
      hitstop: r3(match.hitstop),
      koTime: r3(match.koTime),
      fighters: [pack(match.fighters[0]), pack(match.fighters[1])],
    };
  }

  private applySnapshot(snap: MatchSnapshot): void {
    if (!this.match) return;
    if (snap.seq <= this.mpLastSeq) return;
    this.mpLastSeq = snap.seq;

    const prevPhase = this.match.phase;
    this.mpTargetSnap = snap;
    this.match.time = snap.time;
    this.match.phase = snap.phase;
    this.match.winner = snap.winner;
    this.match.reason = snap.reason;
    this.match.hitstop = snap.hitstop;
    this.match.koTime = snap.koTime;
    for (let i = 0; i < 2; i++) {
      const f = this.match.fighters[i];
      const s = snap.fighters[i];
      const prevState = f.state;
      if (!this.cinematics.active) {
        if (Math.abs(s.x - f.x) > 0.9) f.x = s.x;
        if (Math.abs(s.y - f.y) > 0.7) f.y = s.y;
      }
      f.vx = s.vx;
      f.vy = s.vy;
      f.moveVel = s.moveVel;
      f.facing = s.facing;
      f.hp = s.hp;
      f.maxHp = s.maxHp;
      f.kazhap = s.kazhap;
      f.state = s.state;
      f.hitKind = s.hitKind;
      f.stun = s.stun;
      f.attack = s.attackType ? attackFor(f, s.attackType) : null;
      if (prevState !== s.state || Math.abs(f.t - s.t) > 0.14) {
        f.t = s.t;
      }
      f.flash = s.flash;
      f.comboCount = s.comboCount;
      f.comboTimer = s.comboTimer;
    }
    if (prevPhase !== 'over' && snap.phase === 'over') {
      const guestWon = snap.winner === 1;
      this.audio.sfx('ko');
      this.audio.music(guestWon ? 'victory' : 'none');
      if (guestWon) this.audio.sfx('win');
      this.state = 'result';
      this.ui.showResult(
        guestWon,
        guestWon ? `${this.match.fighters[1].def.name} wins the 1v1!` : `${this.match.fighters[0].def.name} wins the 1v1!`,
        true,
      );
    }
  }

  // -------------------------------------------------------------- debug
  private setupDebug(): void {
    let enabled = false;
    this.ui.showDebug(false);

    const enableDebug = () => {
      if (enabled) return;
      enabled = true;
      this.ui.showDebug(true);
      (window as unknown as { __sfc: unknown }).__sfc = {
        renderer: this.renderer,
        scene: this.scene,
        game: this,
      };
    };

    if (enabled) {
      (window as unknown as { __sfc: unknown }).__sfc = {
        renderer: this.renderer,
        scene: this.scene,
        game: this,
      };
    }

    let starCount = 0;
    window.addEventListener('keydown', (e) => {
      if (e.key === '*' || e.code === 'NumpadMultiply') {
        starCount++;
        if (starCount >= 10) {
          starCount = 0;
          enableDebug();
        }
      } else if (e.key !== 'Shift') {
        starCount = 0;
      }
    });

    const settingsTitle = document.querySelector('#settings h2');
    let settingsTapCount = 0;
    settingsTitle?.addEventListener('click', () => {
      settingsTapCount++;
      if (settingsTapCount >= 10) {
        settingsTapCount = 0;
        enableDebug();
      }
    });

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
        } else if (act === 'swami') {
          this.launchDevMode('swami');
        } else if (act === 'export-map') {
          void this.exportArenaGlb();
        } else if (act === 'export-char') {
          const picker = document.getElementById('debugCharPicker');
          picker?.classList.toggle('hidden');
        } else if (act === 'ending') {
          this.debugEnding();
        }
        (button as HTMLElement).blur();
      });
    });

    const picker = document.getElementById('debugCharPicker');
    if (picker) {
      picker.innerHTML = '';
      for (const def of CHARACTERS) {
        const btn = document.createElement('button');
        btn.textContent = `${def.short} (.GLB)`;
        btn.addEventListener('click', () => {
          btn.disabled = true;
          void this.exportCharacterGlb(def.id).finally(() => {
            btn.disabled = false;
            btn.blur();
          });
        });
        picker.appendChild(btn);
      }
      const zipBtn = document.createElement('button');
      zipBtn.className = 'zip-all';
      zipBtn.textContent = 'ALL AS .ZIP';
      zipBtn.addEventListener('click', () => {
        zipBtn.disabled = true;
        zipBtn.textContent = 'ZIPPING...';
        void this.exportAllCharactersZip().finally(() => {
          zipBtn.disabled = false;
          zipBtn.textContent = 'ALL AS .ZIP';
          zipBtn.blur();
        });
      });
      picker.appendChild(zipBtn);

      const closeBtn = document.createElement('button');
      closeBtn.textContent = 'CLOSE';
      closeBtn.addEventListener('click', () => {
        picker.classList.add('hidden');
        closeBtn.blur();
      });
      picker.appendChild(closeBtn);
    }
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

  private async buildCharacterGlbBytes(id: FighterId): Promise<Uint8Array> {
    const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
    const def = getCharacter(id);
    const rig = buildCharacter(def);
    try {
      const names: Array<[THREE.Object3D, string]> = [
        [rig.root, 'CharacterRoot'],
        [rig.body, 'Body'],
        [rig.hips, 'Hips'],
        [rig.waist, 'Waist'],
        [rig.torso, 'Torso'],
        [rig.neck, 'Neck'],
        [rig.head, 'Head'],
        [rig.armL, 'Shoulder_L'],
        [rig.armR, 'Shoulder_R'],
        [rig.elbowL, 'Elbow_L'],
        [rig.elbowR, 'Elbow_R'],
        [rig.handL, 'Hand_L'],
        [rig.handR, 'Hand_R'],
        [rig.legL, 'Hip_L'],
        [rig.legR, 'Hip_R'],
        [rig.kneeL, 'Knee_L'],
        [rig.kneeR, 'Knee_R'],
        [rig.footL, 'Foot_L'],
        [rig.footR, 'Foot_R'],
      ];
      for (const [obj, name] of names) obj.name = name;
      rig.root.updateMatrixWorld(true);
      const exporter = new GLTFExporter();
      const buffer = (await exporter.parseAsync(rig.root, { binary: true, onlyVisible: true })) as ArrayBuffer;
      return new Uint8Array(buffer);
    } finally {
      disposeRig(rig);
    }
  }

  private triggerDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  private async exportCharacterGlb(id: FighterId): Promise<void> {
    try {
      const bytes = await this.buildCharacterGlbBytes(id);
      this.triggerDownload(new Blob([bytes.buffer as ArrayBuffer], { type: 'model/gltf-binary' }), `${id}.glb`);
    } catch (err) {
      console.error(`Character export failed (${id}):`, err);
    }
  }

  private async exportAllCharactersZip(): Promise<void> {
    try {
      const files: Array<{ name: string; data: Uint8Array }> = [];
      for (const def of CHARACTERS) {
        files.push({ name: `${def.id}.glb`, data: await this.buildCharacterGlbBytes(def.id) });
      }
      const zipBytes = buildZip(files);
      this.triggerDownload(new Blob([zipBytes.buffer as ArrayBuffer], { type: 'application/zip' }), 'sanskara-characters-glb.zip');
    } catch (err) {
      console.error('Character ZIP export failed:', err);
    }
  }

  private async exportArenaGlb(): Promise<void> {
    const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
    const exporter = new GLTFExporter();
    exporter.parse(
      this.arena.group,
      (result) => {
        const blob =
          result instanceof ArrayBuffer
            ? new Blob([result], { type: 'model/gltf-binary' })
            : new Blob([JSON.stringify(result)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = result instanceof ArrayBuffer ? 'sanskara-arena.glb' : 'sanskara-arena.gltf';
        a.click();
        URL.revokeObjectURL(url);
      },
      (err) => {
        console.error('Map export failed:', err);
      },
      { binary: true },
    );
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

  private setupFullscreen(): void {
    const titleBtn = document.getElementById('btnFullscreen') as HTMLButtonElement | null;
    const hudBtn = document.getElementById('btnMobileFs') as HTMLButtonElement | null;
    const docEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const supported = Boolean(docEl.requestFullscreen || docEl.webkitRequestFullscreen);
    if (!supported) {
      titleBtn?.classList.add('hidden');
      hudBtn?.classList.add('hidden');
      return;
    }

    const toggle = (): void => {
      const active = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
      if (active) {
        void (document.exitFullscreen?.() ?? doc.webkitExitFullscreen?.());
      } else {
        void (docEl.requestFullscreen?.() ?? docEl.webkitRequestFullscreen?.());
      }
    };

    const syncLabel = (): void => {
      const active = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
      if (titleBtn) titleBtn.textContent = active ? 'EXIT FULL' : 'FULLSCREEN';
      if (hudBtn) hudBtn.textContent = active ? '✕' : '⛶';
    };

    titleBtn?.addEventListener('click', () => {
      toggle();
      titleBtn.blur();
    });
    hudBtn?.addEventListener('click', () => {
      toggle();
      hudBtn.blur();
    });
    document.addEventListener('fullscreenchange', syncLabel);
    document.addEventListener('webkitfullscreenchange', syncLabel);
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

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(entries: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const crc = crc32(entry.data);
    const size = entry.data.length;

    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lfh.set(nameBytes, 30);

    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);

    localParts.push(lfh, entry.data);
    centralParts.push(cdh);
    offset += lfh.length + size;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const out = new Uint8Array(offset + centralSize + eocd.length);
  let pos = 0;
  for (const p of [...localParts, ...centralParts, eocd]) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

function match2Phase(match: Match | null): Match['phase'] | 'none' {
  return match ? match.phase : 'none';
}

const fighterNames = CHARACTERS.map((c) => c.name).join(', ');
console.log(`SANSKARA FIGHT CLUB loaded: ${fighterNames}`);

const assetsReady = Promise.all([preloadFaces(), preloadModels()]);

Promise.all([requireAccessToken(), assetsReady]).then(([devMode]) => {
  const game = new Game();
  window.addEventListener('sfc:dev-launch', (e) => {
    const mode = (e as CustomEvent<DevLaunchMode>).detail;
    if (mode) game.launchDevMode(mode);
  });
  if (devMode) {
    game.launchDevMode(devMode);
  }
});
