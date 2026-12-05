import { CHARACTERS, getCharacter } from '../game/roster';
import type { FighterId } from '../game/types';
import type { Match } from '../game/fight';
import type { GameSettings } from '../core/settings';

export type ScreenName =
  | 'title'
  | 'lobby'
  | 'leaderboard'
  | 'select'
  | 'howto'
  | 'settings'
  | 'pause'
  | 'result'
  | 'ending';

export interface UIActions {
  play(): void;
  openHowto(): void;
  openPause(): void;
  openSettings(from: 'title' | 'pause'): void;
  closeSettings(): void;
  backFromHowto(): void;
  backFromSelect(): void;
  selectCharacter(id: FighterId): void;
  startCampaign(): void;
  resume(): void;
  restart(): void;
  quit(): void;
  nextFight(): void;
  retryFight(): void;
  playAgain(): void;
  toggleMute(): void;
  changeSetting(key: keyof GameSettings, value: number | boolean): void;
}

const el = <T extends HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing UI element: ${id}`);
  return node as T;
};

const hex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;

/** Owns every DOM surface: menus, HUD, countdown and end screens. */
export class UI {
  private readonly actions: UIActions;
  private settings: GameSettings;
  private current: ScreenName | null = 'title';
  private lastTimer = -1;
  private lastReady = [false, false];
  private lastFull = [false, false];

  private readonly screens: Record<ScreenName, HTMLElement>;

  private readonly p1hp = el('p1hp');
  private readonly p1hpGhost = el('p1hpGhost');
  private readonly p2hp = el('p2hp');
  private readonly p2hpGhost = el('p2hpGhost');
  private readonly p1kz = el('p1kz');
  private readonly p2kz = el('p2kz');
  private readonly p1kzBar = el('p1kzBar');
  private readonly p2kzBar = el('p2kzBar');
  private readonly p1kzText = el('p1kzText');
  private readonly p2kzText = el('p2kzText');
  private readonly p1ready = el('p1ready');
  private readonly p2ready = el('p2ready');
  private readonly comboLeft = el('comboLeft');
  private readonly comboRight = el('comboRight');
  private lastCombo = [0, 0];
  private readonly p1name = el('p1name');
  private readonly p2name = el('p2name');
  private readonly p2tag = el('p2tag');
  private readonly p1portrait = el<HTMLImageElement>('p1portrait');
  private readonly p2portrait = el<HTMLImageElement>('p2portrait');
  private readonly timerEl = el('timer');
  private readonly roundLabel = el('roundLabel');
  private readonly pips = el('pips');
  private readonly hud = el('hud');
  private readonly countdownEl = el('countdown');
  private readonly countdownMain = el('countdownMain');
  private readonly countdownSub = el('countdownSub');
  private readonly muteBtn = el<HTMLButtonElement>('btnMute');
  private readonly resultTitle = el('resultTitle');
  private readonly resultText = el('resultText');
  private readonly btnNext = el<HTMLButtonElement>('btnNext');
  private readonly btnRetry = el<HTMLButtonElement>('btnRetry');
  private readonly endingCaption = el('endingCaption');
  private readonly endingBeatKicker = el('endingBeatKicker');
  private readonly endingBeatMain = el('endingBeatMain');
  private readonly endingBeatSub = el('endingBeatSub');
  private readonly endingTeaser = el('endingTeaser');
  private readonly endingFinal = el('endingFinal');
  private readonly studioLogo = el<HTMLImageElement>('studioLogo');
  private selected: FighterId = 'roy';

  constructor(actions: UIActions, settings: GameSettings) {
    this.actions = actions;
    this.settings = settings;

    this.screens = {
      title: el('title'),
      lobby: el('lobby'),
      leaderboard: el('leaderboard'),
      select: el('select'),
      howto: el('howto'),
      settings: el('settings'),
      pause: el('pause'),
      result: el('result'),
      ending: el('ending'),
    };

    this.buildRoster();
    this.bind();
    this.syncSettings();
    this.setMuted(settings.muted);
  }

  private click(id: string, fn: () => void): void {
    el<HTMLButtonElement>(id).addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      fn();
    });
  }

  private bind(): void {
    this.click('btnPlay', () => this.actions.play());
    this.click('btnHow', () => this.actions.openHowto());
    this.click('btnSettings', () => this.actions.openSettings('title'));
    this.click('btnHudMenu', () => this.actions.openPause());
    this.click('btnMute', () => this.actions.toggleMute());
    this.click('btnSelectBack', () => this.actions.backFromSelect());
    this.click('btnSelectGo', () => this.actions.startCampaign());
    this.click('btnHowBack', () => this.actions.backFromHowto());
    this.click('btnSettingsBack', () => this.actions.closeSettings());
    this.click('btnResume', () => this.actions.resume());
    this.click('btnPauseSettings', () => this.actions.openSettings('pause'));
    this.click('btnRestart', () => this.actions.restart());
    this.click('btnQuit', () => this.actions.quit());
    this.click('btnNext', () => this.actions.nextFight());
    this.click('btnRetry', () => this.actions.retryFight());
    this.click('btnResultQuit', () => this.actions.quit());
    this.click('btnAgain', () => this.actions.playAgain());

    const slider = (id: string, out: string, key: 'master' | 'music' | 'sfx' | 'voice'): void => {
      const input = el<HTMLInputElement>(id);
      const output = el<HTMLOutputElement>(out);
      input.addEventListener('input', () => {
        const value = Number(input.value) / 100;
        output.value = input.value;
        output.textContent = input.value;
        this.actions.changeSetting(key, value);
      });
    };
    slider('volMaster', 'outMaster', 'master');
    slider('volMusic', 'outMusic', 'music');
    slider('volSfx', 'outSfx', 'sfx');
    slider('volVoice', 'outVoice', 'voice');

    el<HTMLInputElement>('tglShake').addEventListener('change', (e) => {
      this.actions.changeSetting('shake', (e.currentTarget as HTMLInputElement).checked);
    });
    el<HTMLInputElement>('tglFlash').addEventListener('change', (e) => {
      this.actions.changeSetting('flash', (e.currentTarget as HTMLInputElement).checked);
    });
  }

  private buildRoster(): void {
    const roster = el('roster');
    for (const def of CHARACTERS) {
      const boss = def.id === 'swami';
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `card${boss ? ' boss locked' : ''}`;
      card.dataset.id = def.id;
      card.style.setProperty('--skin', hex(def.palette.skin));
      card.style.setProperty('--hair', hex(def.palette.hair));
      card.style.setProperty('--shirt', hex(def.palette.shirt));
      if (def.palette.vest) card.style.setProperty('--vest', hex(def.palette.vest));
      card.innerHTML = `
        <div class="card-num">${boss ? 'FINAL BOSS' : `0${CHARACTERS.indexOf(def) + 1}`}</div>
        <div class="avatar">
          <div class="hair"></div>
          <div class="head"></div>
          <div class="bindi"></div>
          <div class="body-shape"></div>
          ${def.palette.vest ? '<div class="vest-shape"></div>' : ''}
          <img class="avatar-img" src="${import.meta.env.BASE_URL}portraits/${def.id}-roster.webp?v=2" alt="${def.name}" loading="lazy" />
        </div>
        <div class="card-name">${def.name}</div>
        <div class="card-tag">${def.tag}</div>
        <div class="card-power">${def.power.name}</div>
      `;
      card.title = boss ? 'Final boss - not playable' : def.blurb;
      card.addEventListener('click', () => {
        if (boss) return;
        this.actions.selectCharacter(def.id);
      });
      card.addEventListener('dblclick', () => {
        if (boss) return;
        this.actions.selectCharacter(def.id);
        this.actions.startCampaign();
      });
      roster.appendChild(card);
    }
  }

  setSelected(id: FighterId): void {
    this.selected = id;
    document.querySelectorAll<HTMLElement>('.card').forEach((card) => {
      card.classList.toggle('active', card.dataset.id === id);
    });
  }

  getSelected(): FighterId {
    return this.selected;
  }

  show(name: ScreenName | null): void {
    for (const key of Object.keys(this.screens) as ScreenName[]) {
      this.screens[key].classList.toggle('hidden', key !== name);
    }
    this.current = name;
  }

  get currentScreen(): ScreenName | null {
    return this.current;
  }

  showHUD(visible: boolean): void {
    this.hud.classList.toggle('hidden', !visible);
    if (!visible) this.hideCountdown();
  }

  prepareFight(match: Match, isMultiplayer = false): void {
    const [a, b] = match.fighters;
    this.p1name.textContent = a.def.name;
    this.p2name.textContent = b.def.name;
    this.p2tag.textContent = isMultiplayer ? 'P2' : 'CPU';
    this.p1portrait.src = `${import.meta.env.BASE_URL}portraits/${a.def.id}-card.webp?v=2`;
    this.p2portrait.src = `${import.meta.env.BASE_URL}portraits/${b.def.id}-card.webp?v=2`;
    this.p1ready.textContent = `${a.def.power.name} READY \u00b7 L`;
    this.p2ready.textContent = `${b.def.power.name} READY`;
    const rightHud = document.querySelector('.fighter-hud.right');
    rightHud?.classList.toggle('boss', match.boss);
    this.roundLabel.textContent = `ROUND ${match.round} / ${match.rounds}`;
    this.pips.innerHTML = '';
    for (let i = 1; i <= match.rounds; i++) {
      const pip = document.createElement('i');
      const isBoss = i === match.rounds;
      const won = i < match.round;
      const current = i === match.round;
      if (isBoss) pip.className = 'boss';
      if (won) pip.className += ' won';
      if (current) pip.className += ' current';
      this.pips.appendChild(pip);
    }
    this.setHealth(this.p1hp, this.p1hpGhost, 1);
    this.setHealth(this.p2hp, this.p2hpGhost, 1);
    this.setKazhap(this.p1kz, 0);
    this.setKazhap(this.p2kz, 0);
    this.lastTimer = -1;
    this.lastReady = [false, false];
    this.lastFull = [false, false];
    this.lastCombo = [0, 0];
    this.comboLeft.classList.add('hidden');
    this.comboRight.classList.add('hidden');
    this.updateHUD(match);
  }

  private setHealth(fill: HTMLElement, ghost: HTMLElement, ratio: number): void {
    const w = `${Math.max(0, Math.min(1, ratio)) * 100}%`;
    if (fill.style.width !== w) {
      fill.style.width = w;
      ghost.style.width = w;
    }
  }

  private setKazhap(fill: HTMLElement, ratio: number): void {
    const w = `${Math.max(0, Math.min(1, ratio)) * 100}%`;
    if (fill.style.width !== w) fill.style.width = w;
  }

  updateHUD(match: Match): void {
    const [a, b] = match.fighters;
    this.setHealth(this.p1hp, this.p1hpGhost, a.hp / a.maxHp);
    this.setHealth(this.p2hp, this.p2hpGhost, b.hp / b.maxHp);
    this.setKazhap(this.p1kz, a.kazhap / a.maxKazhap);
    this.setKazhap(this.p2kz, b.kazhap / b.maxKazhap);
    this.p1kzText.textContent = `KAZHAP ${Math.floor(a.kazhap)}/${a.maxKazhap}`;
    this.p2kzText.textContent = `KAZHAP ${Math.floor(b.kazhap)}/${b.maxKazhap}`;

    const full0 = a.kazhap >= a.maxKazhap;
    const full1 = b.kazhap >= b.maxKazhap;
    this.p1kzBar.classList.toggle('depleted', a.kazhap < 5);
    this.p2kzBar.classList.toggle('depleted', b.kazhap < 5);
    if (full0 !== this.lastFull[0]) {
      this.p1kzBar.classList.toggle('full', full0);
      this.lastFull[0] = full0;
    }
    if (full1 !== this.lastFull[1]) {
      this.p2kzBar.classList.toggle('full', full1);
      this.lastFull[1] = full1;
    }

    this.updateComboBox(this.comboLeft, 0, a.comboCount);
    this.updateComboBox(this.comboRight, 1, b.comboCount);

    const ready0 = a.kazhap >= a.def.power.cost;
    const ready1 = b.kazhap >= b.def.power.cost;
    if (ready0 !== this.lastReady[0]) {
      this.p1ready.classList.toggle('hidden', !ready0);
      this.lastReady[0] = ready0;
    }
    if (ready1 !== this.lastReady[1]) {
      this.p2ready.classList.toggle('hidden', !ready1);
      this.lastReady[1] = ready1;
    }

    const t = Math.max(0, Math.ceil(match.time));
    if (t !== this.lastTimer) {
      this.timerEl.textContent = String(t).padStart(2, '0');
      this.timerEl.style.color = t <= 10 ? '#ff6a4d' : '';
      this.lastTimer = t;
    }
  }

  private updateComboBox(box: HTMLElement, side: 0 | 1, count: number): void {
    if (count === this.lastCombo[side]) return;
    this.lastCombo[side] = count;
    if (count < 2) {
      box.classList.add('hidden');
      return;
    }
    const countEl = box.querySelector('.combo-count');
    const hitsEl = box.querySelector('.combo-hits');
    if (countEl) countEl.textContent = `COMBO x${count}`;
    if (hitsEl) hitsEl.textContent = `${count} HITS!`;
    box.classList.remove('hidden');
    // re-trigger pop animation
    box.style.animation = 'none';
    void box.offsetWidth;
    box.style.animation = '';
  }

  countdown(main: string, sub: string): void {
    this.countdownEl.classList.remove('hidden');
    if (this.countdownMain.textContent !== main) this.countdownMain.textContent = main;
    if (this.countdownSub.textContent !== sub) this.countdownSub.textContent = sub;
    if (main === 'FIGHT!') this.countdownMain.style.color = '#ffcf3f';
  }

  hideCountdown(): void {
    this.countdownEl.classList.add('hidden');
    this.countdownMain.style.color = '';
  }

  showResult(won: boolean, text: string, isLast: boolean): void {
    this.resultTitle.textContent = won ? 'VICTORY!' : 'DEFEATED';
    this.resultTitle.style.color = won ? '#1e7a56' : '#e8352c';
    this.resultText.textContent = text;
    this.btnNext.classList.toggle('hidden', !won || isLast);
    this.btnRetry.classList.toggle('hidden', won);
    this.showHUD(false);
    this.show('result');
  }

  /** Scripted boss-defeat captions drawn over the live 3D cutscene. */
  endingBeat(kicker: string, main: string, sub: string): void {
    this.endingBeatKicker.textContent = kicker;
    this.endingBeatMain.textContent = main;
    this.endingBeatSub.textContent = sub;
    this.endingCaption.classList.remove('hidden');
    this.endingCaption.classList.remove('beat-live');
    void this.endingCaption.offsetWidth;
    this.endingCaption.classList.add('beat-live');
  }

  hideEndingBeat(): void {
    this.endingCaption.classList.add('hidden');
  }

  /** Toggles the cinematic presentation (transparent scene + letterbox bars). */
  setEndingCutscene(on: boolean): void {
    this.screens.ending.classList.toggle('cutscene', on);
    if (on) {
      this.screens.ending.classList.remove('fade-black');
      this.endingTeaser.classList.add('hidden');
      this.endingFinal.classList.add('hidden');
    } else {
      this.endingCaption.classList.add('hidden');
    }
  }

  /** Black-out + "Whose next...?" next-season teaser. */
  showEndingTeaser(): void {
    this.screens.ending.classList.add('fade-black');
    this.screens.ending.classList.remove('cutscene');
    this.endingCaption.classList.add('hidden');
    this.endingFinal.classList.add('hidden');
    this.endingTeaser.classList.remove('hidden');
    this.endingTeaser.classList.remove('teaser-live', 'teaser-hit');
    void this.endingTeaser.offsetWidth;
    this.endingTeaser.classList.add('teaser-live');
  }

  /** Triggered the instant the teaser track drops: shockwaves + a text punch. */
  teaserPulse(): void {
    this.endingTeaser.classList.remove('teaser-hit');
    void this.endingTeaser.offsetWidth;
    this.endingTeaser.classList.add('teaser-hit');
  }

  hideEndingTeaser(): void {
    this.endingTeaser.classList.add('hidden');
  }

  showEndingFinal(): void {
    this.screens.ending.classList.add('fade-black');
    this.screens.ending.classList.remove('cutscene');
    this.endingTeaser.classList.remove('teaser-hit');
    this.studioLogo.src = `${import.meta.env.BASE_URL}thengakola-logo.jpg`;
    this.endingCaption.classList.add('hidden');
    this.endingTeaser.classList.add('hidden');
    this.endingFinal.classList.remove('hidden');
  }

  syncSettings(): void {
    const s = this.settings;
    const set = (id: string, out: string, value: number): void => {
      const input = el<HTMLInputElement>(id);
      const output = el<HTMLOutputElement>(out);
      input.value = String(Math.round(value * 100));
      output.value = input.value;
      output.textContent = input.value;
    };
    set('volMaster', 'outMaster', s.master);
    set('volMusic', 'outMusic', s.music);
    set('volSfx', 'outSfx', s.sfx);
    set('volVoice', 'outVoice', s.voice);
    el<HTMLInputElement>('tglShake').checked = s.shake;
    el<HTMLInputElement>('tglFlash').checked = s.flash;
    this.setMuted(s.muted);
  }

  setMuted(muted: boolean): void {
    this.muteBtn.textContent = muted ? 'SOUND: OFF' : 'SOUND: ON';
  }

  showDebug(visible: boolean): void {
    el('debug').classList.toggle('hidden', !visible);
  }

  fighterName(id: FighterId): string {
    return getCharacter(id).name;
  }
}
