/** DOM-based UI layer: menu, HUD, pause, death, orientation overlay. */

export interface UICallbacks {
  onContinue: () => void
  onNewGame: () => void
  onResume: () => void
  onToggleSound: (enabled: boolean) => void
  /** Cutscene voice-over on/off from the menu. */
  onToggleVoice: (enabled: boolean) => void
  onToMenu: () => void
  onRespawn: () => void
  onPause: () => void
  /** Advance/skip the current cutscene; absent when no cutscene UI is wired. */
  onCutsceneAdvance?: () => void
  /** Leave the credits back to the main menu. */
  onCreditsToMenu: () => void
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

const STYLE = `
.ui-overlay {
  position: fixed;
  inset: 0;
  z-index: 10;
  pointer-events: none;
  font-family: 'Segoe UI', system-ui, sans-serif;
  color: #fff;
}
.ui-overlay * { pointer-events: auto; }
.panel {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  background: rgba(10, 14, 26, 0.85);
  backdrop-filter: blur(4px);
}
.panel.hidden { display: none; }
.hud.hidden { display: none; }
.title {
  font-size: 42px;
  font-weight: 700;
  letter-spacing: 2px;
  color: #ffd77a;
  text-shadow: 0 2px 12px rgba(255, 180, 60, 0.5);
}
.subtitle { font-size: 15px; color: #b8c4dd; }
.btn {
  min-width: 220px;
  padding: 14px 32px;
  font-size: 18px;
  border: 2px solid #ffd77a;
  border-radius: 12px;
  background: rgba(30, 40, 70, 0.9);
  color: #fff;
  cursor: pointer;
  transition: background 0.15s;
}
.btn:hover:not(:disabled) { background: rgba(60, 75, 120, 0.95); }
.btn:disabled { opacity: 0.4; cursor: default; }
.btn.secondary { border-color: #8899bb; }
.hud {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.hud .topbar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
}
.hp-bar {
  width: 200px;
  height: 18px;
  border: 2px solid #fff;
  border-radius: 9px;
  overflow: hidden;
  background: rgba(0,0,0,0.4);
}
.hp-fill {
  height: 100%;
  background: linear-gradient(90deg, #e05555, #ff8866);
  transition: width 0.2s;
}
.wave-label { font-size: 15px; text-shadow: 0 1px 4px #000; }
.boss-bar {
  position: absolute;
  top: 44px;
  left: 50%;
  transform: translateX(-50%);
  width: min(480px, 60%);
  display: none;
}
.boss-bar .label { text-align: center; font-size: 14px; color: #ffb0a0; margin-bottom: 3px; }
.boss-bar .track {
  height: 12px;
  border: 2px solid #ffb0a0;
  border-radius: 6px;
  overflow: hidden;
  background: rgba(0,0,0,0.5);
}
.boss-bar .fill { height: 100%; background: #d84a4a; transition: width 0.2s; }
.pause-btn {
  margin-left: auto;
  width: 44px;
  height: 44px;
  border: 2px solid #fff;
  border-radius: 10px;
  background: rgba(0,0,0,0.35);
  color: #fff;
  font-size: 18px;
  cursor: pointer;
}
.joystick {
  position: absolute;
  bottom: 24px;
  left: 24px;
  width: 120px;
  height: 120px;
  border: 2px solid rgba(255,255,255,0.5);
  border-radius: 50%;
  background: rgba(255,255,255,0.08);
  pointer-events: auto;
}
.joystick .knob {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 52px;
  height: 52px;
  margin: -26px 0 0 -26px;
  border-radius: 50%;
  background: rgba(255, 215, 122, 0.85);
  box-shadow: 0 2px 8px rgba(0,0,0,0.4);
}
.action-buttons {
  position: absolute;
  right: 20px;
  bottom: 24px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  align-items: flex-end;
}
.action-btn {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  border: 2px solid rgba(255,255,255,0.7);
  background: rgba(30, 40, 70, 0.7);
  color: #fff;
  font-size: 14px;
  cursor: pointer;
}
.action-btn.ability { border-color: #ffd77a; }
.rotate-overlay {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: none;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 16px;
  background: #0a0e1a;
  color: #ffd77a;
  font-size: 22px;
  text-align: center;
  font-family: system-ui, sans-serif;
}
.rotate-overlay.visible { display: flex; }
.rotate-icon { font-size: 56px; animation: rotate-hint 2s ease-in-out infinite; }
@keyframes rotate-hint {
  0%, 100% { transform: rotate(0deg); }
  50% { transform: rotate(90deg); }
}
.cutscene-bar {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 28px;
  display: none;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 0 24px;
  pointer-events: auto;
}
.cutscene-bar.visible { display: flex; }
.cutscene-speaker {
  font-size: 16px;
  font-weight: 700;
  color: #ffd77a;
  text-shadow: 0 1px 4px #000;
}
.cutscene-text {
  font-size: 18px;
  color: #fff;
  text-shadow: 0 1px 6px #000;
  text-align: center;
  max-width: 720px;
}
.cutscene-hint {
  font-size: 12px;
  color: #8899bb;
  text-shadow: 0 1px 3px #000;
}
.credits-viewport {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: rgba(10, 14, 26, 0.92);
  display: flex;
  justify-content: center;
}
.credits-viewport.hidden { display: none; }
.credits-scroll {
  position: absolute;
  top: 0;
  width: min(560px, 84%);
  text-align: center;
  animation: credits-roll 26s linear forwards;
}
.credits-scroll .title { margin: 40vh 0 24px; }
.credits-line { font-size: 16px; color: #b8c4dd; margin: 8px 0; }
.credits-role { font-size: 13px; color: #8899bb; text-transform: uppercase; letter-spacing: 2px; margin-top: 22px; }
.credits-name { font-size: 17px; color: #ffd77a; margin: 4px 0; }
@keyframes credits-roll {
  from { transform: translateY(90vh); }
  to { transform: translateY(-260vh); }
}
.credits-btn {
  position: absolute;
  bottom: 28px;
  left: 50%;
  transform: translateX(-50%);
}
.damage-number {
  position: absolute;
  font-size: 20px;
  font-weight: 700;
  color: #ffd77a;
  text-shadow: 0 1px 4px #000;
  transform: translate(-50%, -50%);
  pointer-events: none;
  animation: damage-float 0.8s ease-out forwards;
}
.damage-number.crit { color: #ff8866; font-size: 26px; }
@keyframes damage-float {
  0% { opacity: 1; margin-top: 0; }
  100% { opacity: 0; margin-top: -48px; }
}
`

export class UI {
  readonly root: HTMLElement
  private readonly menuPanel: HTMLElement
  private readonly pausePanel: HTMLElement
  private readonly deathPanel: HTMLElement
  private readonly hud: HTMLElement
  private readonly hpFill: HTMLElement
  private readonly waveLabel: HTMLElement
  private readonly bossBar: HTMLElement
  private readonly bossFill: HTMLElement
  private readonly rotateOverlay: HTMLElement
  private readonly cutsceneBar: HTMLElement
  private readonly cutsceneSpeaker: HTMLElement
  private readonly cutsceneText: HTMLElement
  private readonly bossName: HTMLElement
  private readonly creditsViewport: HTMLElement
  private readonly damageLayer: HTMLElement
  private readonly continueBtn: HTMLButtonElement
  private readonly joystick: HTMLElement
  private readonly knob: HTMLElement
  private readonly soundBtn: HTMLButtonElement
  private readonly damagePool: HTMLElement[] = []
  private readonly voiceBtn: HTMLButtonElement
  private readonly attackButton: HTMLButtonElement
  private readonly dashButton: HTMLButtonElement
  private readonly abilityButton: HTMLButtonElement
  private soundOn = true
  private voiceOn = true

  constructor(private readonly cb: UICallbacks) {
    const style = document.createElement('style')
    style.textContent = STYLE
    document.head.appendChild(style)

    this.root = el('div', 'ui-overlay')

    // --- HUD ---
    this.hud = el('div', 'hud')
    const topbar = el('div', 'topbar')
    const hpBar = el('div', 'hp-bar')
    this.hpFill = el('div', 'hp-fill')
    hpBar.appendChild(this.hpFill)
    this.waveLabel = el('div', 'wave-label', '')
    const pauseBtn = el('button', 'pause-btn', 'II')
    pauseBtn.addEventListener('click', () => this.cb.onPause())
    topbar.append(hpBar, this.waveLabel, pauseBtn)

    this.bossBar = el('div', 'boss-bar')
    this.bossName = el('div', 'label', '')
    const bossTrack = el('div', 'track')
    this.bossFill = el('div', 'fill')
    bossTrack.appendChild(this.bossFill)
    this.bossBar.append(this.bossName, bossTrack)

    // Left joystick.
    this.joystick = el('div', 'joystick')
    this.knob = el('div', 'knob')
    this.joystick.appendChild(this.knob)

    // Action buttons: wired straight to the game's combat methods. They are
    // inert until Game (or a test) attaches pointerdown listeners — same
    // late-binding pattern as the joystick element.
    const actions = el('div', 'action-buttons')
    this.abilityButton = el('button', 'action-btn ability', '✦') as HTMLButtonElement
    this.dashButton = el('button', 'action-btn', '»') as HTMLButtonElement
    this.attackButton = el('button', 'action-btn', '⚔') as HTMLButtonElement
    actions.append(this.abilityButton, this.dashButton, this.attackButton)

    this.hud.append(topbar, this.bossBar, this.joystick, actions)

    // --- Menu ---
    this.menuPanel = el('div', 'panel')
    const title = el('div', 'title', 'Осколки Неба')
    const subtitle = el('div', 'subtitle', 'Небесный город Эларион ждёт возвращения своих Осколков')
    this.continueBtn = el('button', 'btn', 'Продолжить') as HTMLButtonElement
    const newGameBtn = el('button', 'btn secondary', 'Новая игра')
    this.continueBtn.addEventListener('click', () => this.cb.onContinue())
    newGameBtn.addEventListener('click', () => this.cb.onNewGame())
    this.voiceBtn = el('button', 'btn secondary', 'Озвучка: вкл') as HTMLButtonElement
    this.voiceBtn.addEventListener('click', () => {
      this.voiceOn = !this.voiceOn
      this.voiceBtn.textContent = this.voiceOn ? 'Озвучка: вкл' : 'Озвучка: выкл'
      this.cb.onToggleVoice(this.voiceOn)
    })
    this.menuPanel.append(title, subtitle, this.continueBtn, newGameBtn, this.voiceBtn)

    // --- Pause ---
    this.pausePanel = el('div', 'panel hidden')
    const pauseTitle = el('div', 'title', 'Пауза')
    const resumeBtn = el('button', 'btn', 'Продолжить игру')
    this.soundBtn = el('button', 'btn secondary', 'Звук: вкл') as HTMLButtonElement
    const menuBtn = el('button', 'btn secondary', 'В главное меню')
    resumeBtn.addEventListener('click', () => this.cb.onResume())
    this.soundBtn.addEventListener('click', () => {
      this.soundOn = !this.soundOn
      this.soundBtn.textContent = this.soundOn ? 'Звук: вкл' : 'Звук: выкл'
      this.cb.onToggleSound(this.soundOn)
    })
    menuBtn.addEventListener('click', () => this.cb.onToMenu())
    this.pausePanel.append(pauseTitle, resumeBtn, this.soundBtn, menuBtn)

    // --- Death ---
    this.deathPanel = el('div', 'panel hidden')
    const deathTitle = el('div', 'title', 'Лира пала')
    const respawnBtn = el('button', 'btn', 'К чекпоинту')
    respawnBtn.addEventListener('click', () => this.cb.onRespawn())
    this.deathPanel.append(deathTitle, respawnBtn)

    // --- Cutscene subtitles (over the live engine render) ---
    this.cutsceneBar = el('div', 'cutscene-bar')
    this.cutsceneSpeaker = el('div', 'cutscene-speaker', '')
    this.cutsceneText = el('div', 'cutscene-text', '')
    const cutHint = el('div', 'cutscene-hint', 'Коснитесь, чтобы продолжить')
    cutHint.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      this.cb.onCutsceneAdvance?.()
    })
    this.cutsceneBar.append(this.cutsceneSpeaker, this.cutsceneText, cutHint)

    // --- Credits ---
    this.creditsViewport = el('div', 'credits-viewport hidden')
    const creditsScroll = el('div', 'credits-scroll')
    creditsScroll.appendChild(el('div', 'title', 'Осколки Неба'))
    creditsScroll.appendChild(el('div', 'credits-line', 'Сердце Неба снова бьётся.'))
    const credits: readonly { role: string; name: string }[] = [
      { role: 'Сюжет и режиссура', name: 'Осколки Неба' },
      { role: 'Движок и графика', name: 'Three.js · cel-shading' },
      { role: 'Лира, смотрительница маяка', name: 'Голос — светлый шёпот маяка' },
      { role: 'Хранитель Времени', name: 'Механизмы часовой башни' },
      { role: 'Голос бездны', name: 'Эхо затопленного квартала' },
      { role: 'Пустота', name: 'Память Элариона' },
      { role: 'Модели', name: 'KayKit · Kenney · Quaternius (CC0)' },
      { role: 'Музыка и звук', name: 'Процедурный WebAudio' },
    ]
    for (const c of credits) {
      creditsScroll.appendChild(el('div', 'credits-role', c.role))
      creditsScroll.appendChild(el('div', 'credits-name', c.name))
    }
    creditsScroll.appendChild(el('div', 'credits-line', 'Спасибо, что вернули городу его память.'))
    const creditsBtn = el('button', 'btn credits-btn', 'В главное меню') as HTMLButtonElement
    creditsBtn.addEventListener('click', () => this.cb.onCreditsToMenu())
    this.creditsViewport.append(creditsScroll, creditsBtn)

    // --- Rotate overlay ---
    this.rotateOverlay = el('div', 'rotate-overlay')
    const icon = el('div', 'rotate-icon', '⟳')
    const hint = el('div', undefined, 'Поверните телефон горизонтально')
    this.rotateOverlay.append(icon, hint)

    this.root.append(this.hud, this.menuPanel, this.pausePanel, this.deathPanel, this.cutsceneBar, this.creditsViewport, this.rotateOverlay)
    this.damageLayer = el('div', 'hud')
    this.root.appendChild(this.damageLayer)
    document.body.appendChild(this.root)
  }

  /**
   * Floating damage number at a screen position (percent). Pooled DOM nodes:
   * finished numbers are recycled instead of re-created.
   */
  spawnDamageNumber(xPercent: number, yPercent: number, text: string): void {
    const pool = this.damagePool
    let node = pool.pop()
    if (!node) {
      node = el('div', 'damage-number')
    }
    node.textContent = text
    node.style.left = `${xPercent}%`
    node.style.top = `${yPercent}%`
    this.damageLayer.appendChild(node)
    window.setTimeout(() => {
      node!.remove()
      if (pool.length < 24) pool.push(node!)
    }, 800)
  }

  setProgress(label: string, current: number, total: number): void {
    this.waveLabel.textContent = `${label} ${current}/${total}`
  }

  setBossName(name: string): void {
    this.bossName.textContent = name
  }

  showCutsceneStep(speaker: string, text: string): void {
    this.cutsceneSpeaker.textContent = speaker
    this.cutsceneText.textContent = text
    this.cutsceneBar.classList.add('visible')
    this.hud.classList.add('hidden')
  }

  hideCutsceneBar(): void {
    this.cutsceneBar.classList.remove('visible')
  }

  setHasSave(has: boolean): void {
    this.continueBtn.disabled = !has
  }

  /** Syncs the menu voice toggle with the persisted preference. */
  setVoiceEnabled(enabled: boolean): void {
    this.voiceOn = enabled
    this.voiceBtn.textContent = enabled ? 'Озвучка: вкл' : 'Озвучка: выкл'
  }

  showMenu(): void {
    this.menuPanel.classList.remove('hidden')
    this.hud.classList.add('hidden')
    this.pausePanel.classList.add('hidden')
    this.deathPanel.classList.add('hidden')
    this.creditsViewport.classList.add('hidden')
  }

  showPlaying(): void {
    this.menuPanel.classList.add('hidden')
    this.pausePanel.classList.add('hidden')
    this.deathPanel.classList.add('hidden')
    this.hud.classList.remove('hidden')
  }

  showPaused(): void {
    this.pausePanel.classList.remove('hidden')
  }

  showDead(): void {
    this.deathPanel.classList.remove('hidden')
  }

  showCredits(): void {
    this.menuPanel.classList.add('hidden')
    this.pausePanel.classList.add('hidden')
    this.deathPanel.classList.add('hidden')
    this.hud.classList.add('hidden')
    this.hideBossBar()
    this.hideCutsceneBar()
    // Restart the roll animation on every return to the credits.
    const scroll = this.creditsViewport.querySelector('.credits-scroll')
    if (scroll instanceof HTMLElement) {
      const next = scroll.cloneNode(true) as HTMLElement
      scroll.replaceWith(next)
    }
    this.creditsViewport.classList.remove('hidden')
  }

  hideCredits(): void {
    this.creditsViewport.classList.add('hidden')
  }

  setHealth(current: number, max: number): void {
    const pct = max > 0 ? (current / max) * 100 : 0
    this.hpFill.style.width = `${pct}%`
  }

  setWave(wave: number, total: number): void {
    this.setProgress('Волна', wave, total)
  }

  setBossHp(hp: number, max: number): void {
    this.bossBar.style.display = 'block'
    this.bossFill.style.width = `${max > 0 ? (hp / max) * 100 : 0}%`
  }

  hideBossBar(): void {
    this.bossBar.style.display = 'none'
  }

  setOrientation(portrait: boolean): void {
    this.rotateOverlay.classList.toggle('visible', portrait)
  }

  get joystickElement(): HTMLElement {
    return this.joystick
  }

  /** Action buttons for the game layer to wire combat input onto. */
  get attackButtonElement(): HTMLButtonElement {
    return this.attackButton
  }

  get dashButtonElement(): HTMLButtonElement {
    return this.dashButton
  }

  get abilityButtonElement(): HTMLButtonElement {
    return this.abilityButton
  }

  get knobElement(): HTMLElement {
    return this.knob
  }
}
