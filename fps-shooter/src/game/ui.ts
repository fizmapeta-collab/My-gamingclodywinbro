/**
 * DOM UI layer (spec art_08v4uNOl, Этап-0): a menu stub with a «В бой»
 * button, and the combat HUD — inert action buttons the game layer wires
 * pointer handlers onto (the PR #8 pattern from game one).
 */

export interface HudButtons {
  readonly fire: HTMLButtonElement
  readonly aim: HTMLButtonElement
  readonly reload: HTMLButtonElement
  readonly jump: HTMLButtonElement
  readonly crouch: HTMLButtonElement
  readonly nextWeapon: HTMLButtonElement
}

export interface UiLayer {
  root: HTMLElement
  hud: HTMLElement
  menu: HTMLElement
  buttons: HudButtons
  /** Current HP readout, top left under the ammo counter. */
  readonly healthLabel: HTMLElement
  /** Active difficulty readout, top right. */
  readonly difficultyLabel: HTMLElement
  /** Fullscreen red overlay; toggling .show flashes incoming damage. */
  readonly damageFlash: HTMLElement
  /** Death overlay with the respawn countdown. */
  readonly deathPanel: HTMLElement
  /** Shows the HUD, hides the menu. */
  showBattle(): void
  /** Shows the menu, hides the HUD. */
  showMenu(): void
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

const STYLE = `
.fs-overlay { position: fixed; inset: 0; z-index: 10; pointer-events: none; font-family: 'Segoe UI', system-ui, sans-serif; color: #fff; }
.fs-overlay * { pointer-events: auto; }
.fs-panel { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; background: rgba(10, 14, 26, 0.85); }
.fs-panel.hidden, .fs-hud.hidden { display: none; }
.fs-title { font-size: 42px; font-weight: 700; letter-spacing: 2px; color: #ffd77a; }
.fs-subtitle { font-size: 15px; color: #b8c4dd; }
.fs-btn { padding: 12px 40px; font-size: 20px; background: rgba(60, 75, 120, 0.9); border: 1px solid #8899bb; border-radius: 8px; color: #fff; cursor: pointer; }
.fs-hud { position: absolute; inset: 0; }
.action-btn { position: absolute; width: 64px; height: 64px; border-radius: 50%; background: rgba(60, 75, 120, 0.75); border: 2px solid #8899bb; color: #fff; font-size: 15px; touch-action: none; user-select: none; }
.action-btn.active { background: rgba(255, 215, 122, 0.75); }
#btn-fire { right: 24px; bottom: 96px; }
#btn-aim { right: 104px; bottom: 24px; }
#btn-reload { right: 24px; bottom: 180px; }
#btn-jump { right: 104px; bottom: 184px; }
#btn-crouch { right: 184px; bottom: 24px; }
#btn-next-weapon { right: 190px; bottom: 120px; }
.ammo-label { position: absolute; left: 24px; top: 24px; font-size: 20px; color: #ffd77a; }
.health-label { position: absolute; left: 24px; top: 56px; font-size: 18px; color: #9fe08a; }
.difficulty-label { position: absolute; right: 24px; top: 24px; font-size: 16px; color: #b8c4dd; }
.damage-flash { position: absolute; inset: 0; background: rgba(190, 30, 30, 0.35); opacity: 0; transition: opacity 0.35s ease-out; }
.damage-flash.show { opacity: 1; transition: opacity 0.05s ease-in; }
.death-panel { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; background: rgba(60, 8, 8, 0.55); }
.death-panel.hidden { display: none; }
.death-title { font-size: 34px; font-weight: 700; color: #ff9a8a; letter-spacing: 2px; }
.death-subtitle { font-size: 18px; color: #f0d5d0; }
`

export function createUi(parent: HTMLElement): UiLayer {
  const style = el('style')
  style.textContent = STYLE
  parent.appendChild(style)

  const root = el('div', 'fs-overlay')
  parent.appendChild(root)

  const menu = el('div', 'fs-panel')
  const title = el('div', 'fs-title', 'ШТУРМ')
  const subtitle = el('div', 'fs-subtitle', 'Этап 0 — тестовая арена')
  const playBtn = el('button', 'fs-btn', 'В бой')
  menu.append(title, subtitle, playBtn)
  root.appendChild(menu)

  const hud = el('div', 'fs-hud hidden')
  const ammo = el('div', 'ammo-label', '30 / 30')
  ammo.id = 'ammo-label'
  hud.appendChild(ammo)
  const health = el('div', 'health-label', '100 HP')
  health.id = 'health-label'
  hud.appendChild(health)
  const difficulty = el('div', 'difficulty-label', '')
  difficulty.id = 'difficulty-label'
  hud.appendChild(difficulty)
  const damageFlash = el('div', 'damage-flash')
  hud.appendChild(damageFlash)
  const deathPanel = el('div', 'death-panel hidden')
  deathPanel.appendChild(el('div', 'death-title', 'ВЫ ПОГИБЛИ'))
  deathPanel.appendChild(el('div', 'death-subtitle', ''))
  hud.appendChild(deathPanel)
  const buttons: Record<string, HTMLButtonElement> = {}
  const labels: Record<string, string> = {
    fire: 'Огонь',
    aim: 'Прицел',
    reload: 'Перез.',
    jump: 'Прыжок',
    crouch: 'Присед',
    'next-weapon': 'Оружие',
  }
  for (const [id, label] of Object.entries(labels)) {
    const btn = el('button', 'action-btn', label) as HTMLButtonElement
    btn.id = `btn-${id}`
    hud.appendChild(btn)
    buttons[id] = btn
  }
  root.appendChild(hud)

  return {
    root,
    hud,
    menu,
    buttons: {
      fire: buttons['fire'] as HTMLButtonElement,
      aim: buttons['aim'] as HTMLButtonElement,
      reload: buttons['reload'] as HTMLButtonElement,
      jump: buttons['jump'] as HTMLButtonElement,
      crouch: buttons['crouch'] as HTMLButtonElement,
      nextWeapon: buttons['next-weapon'] as HTMLButtonElement,
    },
    healthLabel: health,
    difficultyLabel: difficulty,
    damageFlash,
    deathPanel,
    showBattle(): void {
      menu.classList.add('hidden')
      hud.classList.remove('hidden')
      deathPanel.classList.add('hidden')
    },
    showMenu(): void {
      hud.classList.add('hidden')
      menu.classList.remove('hidden')
      deathPanel.classList.add('hidden')
    },
  }
}
