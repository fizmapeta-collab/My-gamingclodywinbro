/**
 * DOM UI: the HUD bar (вера, ресурсы, население, эпоха, время суток), the
 * bottom tool bar, the pause menu and the start screen. Builds its own
 * elements under the #ui root — no framework, touch-first targets.
 */
import { DAY_LENGTH_SECONDS, dayPhase } from './sky'
import type { GameState } from './gameState'
import type { ToolId } from './touchControls'
import { GOD_POWERS, type GodPowerId } from '../sim/powers'
import { BRANCH_LABELS, LEVEL_LABELS, type VillagerCardData } from '../sim/skills'
import type { SimConfig } from '../sim/config'
import startIconUrl from '../assets/generated/game-icon.png?url'

export type PlacementKind = 'farm' | 'workshop' | 'temple'

export interface UiCallbacks {
  onTool(id: ToolId): void
  onSave(): void
  onNewWorld(): void
  onPause(): void
  onResume(): void
  onToggleSound(on: boolean): void
  onContinue(): void
  onPower(id: GodPowerId): void
  onPlaceBuilding(kind: PlacementKind): void
}

export interface UiHandles {
  updateHud(state: GameState): void
  setActiveTool(id: ToolId): void
  showPause(show: boolean): void
  showStart(hasSave: boolean): void
  hideStart(): void
  toast(text: string): void
  showError(message: string): void
  /** Enables era-gated building buttons; farm needs era 2, workshop and
   * the Great Temple era 3. */
  setEra(epoch: number): void
  /** Финальная сцена Великого храма (once, then free play). */
  showFinale(): void
  /** Карточка жителя по тапу; null закрывает карточку. */
  showVillagerCard(data: VillagerCardData | null): void
  /** «Голос с неба» — the intro voice line subtitle. */
  setIntroSubtitle(text: string | null): void
  /** Intro darkness veil, 0..1 (1 = screen fully dark). */
  setIntroDarkness(alpha: number): void
}

const TOOL_LABELS: ReadonlyArray<{ id: ToolId; label: string }> = [
  { id: 'camera', label: '🎥 Камера' },
  { id: 'raise', label: '⛰ Поднять' },
  { id: 'lower', label: '🕳 Опустить' },
  { id: 'water', label: '💧 Вода' },
  { id: 'forest', label: '🌳 Лес' },
  { id: 'stones', label: '🪨 Камни' },
]

const EPOCH_NAMES: ReadonlyArray<string> = ['—', 'Племя', 'Община', 'Цивилизация']

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}

/** Day phase → wall clock (phase 0 = 6:00 dawn). */
export function formatTimeOfDay(timeOfDay: number): string {
  const hours = (6 + dayPhase(timeOfDay, DAY_LENGTH_SECONDS) * 24) % 24
  return `${String(Math.floor(hours)).padStart(2, '0')}:${String(Math.floor((hours % 1) * 60)).padStart(2, '0')}`
}

export function createUi(root: HTMLElement, callbacks: UiCallbacks, config?: SimConfig): UiHandles {
  // HUD top bar.
  const hud = el('div', 'hud')
  const faith = el('span', 'hud-item', '✨ 0')
  const wood = el('span', 'hud-item', '🪵 0')
  const stone = el('span', 'hud-item', '🪨 0')
  const food = el('span', 'hud-item', '🍎 0')
  const population = el('span', 'hud-item', '👥 0')
  const epoch = el('span', 'hud-item', '📖 —')
  const clock = el('span', 'hud-item', '🕘 00:00')
  hud.append(faith, wood, stone, food, population, epoch, clock)

  const pauseBtn = el('button', 'hud-pause', '⏸')
  pauseBtn.type = 'button'
  pauseBtn.setAttribute('aria-label', 'Пауза')

  // Bottom tool bar.
  const toolbar = el('div', 'toolbar')
  const toolButtons = new Map<ToolId, HTMLButtonElement>()
  for (const { id, label } of TOOL_LABELS) {
    const btn = el('button', 'tool-btn', label)
    btn.type = 'button'
    btn.addEventListener('click', () => callbacks.onTool(id))
    toolButtons.set(id, btn)
    toolbar.append(btn)
  }

  // God powers row: costs ride in the title, the button casts directly.
  // Icons come from the generated icon set (power-icon-1..5.png).
  const powersBar = el('div', 'toolbar powers')
  for (const power of GOD_POWERS) {
    const cost = config ? power.cost(config) : 0
    const btn = el('button', `tool-btn power-btn power-${power.id}`, power.label)
    btn.type = 'button'
    btn.title = `Вера: ${cost}`
    btn.addEventListener('click', () => callbacks.onPower(power.id))
    toolButtons.set(power.id, btn)
    powersBar.append(btn)
  }

  // Building blueprints: era-gated, placed at the tap point.
  const buildBar = el('div', 'toolbar build')
  const farmBtn = el('button', 'tool-btn place-btn', '🌾 Ферма')
  const workshopBtn = el('button', 'tool-btn place-btn', '🔨 Мастерская')
  const templeBtn = el('button', 'tool-btn place-btn', '🏛 Великий храм')
  for (const [btn, kind] of [
    [farmBtn, 'farm'],
    [workshopBtn, 'workshop'],
    [templeBtn, 'temple'],
  ] as const) {
    btn.type = 'button'
    btn.disabled = true
    btn.addEventListener('click', () => callbacks.onPlaceBuilding(kind))
    buildBar.append(btn)
  }

  // Pause menu.
  const pauseOverlay = el('div', 'overlay hidden')
  const pauseBox = el('div', 'panel')
  pauseBox.append(el('h2', undefined, 'Пауза'))
  const resumeBtn = el('button', 'menu-btn', '▶ Продолжить')
  const saveBtn = el('button', 'menu-btn', '💾 Сохранить')
  const newWorldBtn = el('button', 'menu-btn', '🌍 Новый мир')
  const soundBtn = el('button', 'menu-btn', '🔊 Звук: вкл')
  let soundOn = true
  pauseBtn.addEventListener('click', () => callbacks.onPause())
  resumeBtn.addEventListener('click', () => callbacks.onResume())
  saveBtn.addEventListener('click', () => callbacks.onSave())
  newWorldBtn.addEventListener('click', () => callbacks.onNewWorld())
  soundBtn.addEventListener('click', () => {
    soundOn = !soundOn
    soundBtn.textContent = soundOn ? '🔊 Звук: вкл' : '🔇 Звук: выкл'
    callbacks.onToggleSound(soundOn)
  })
  pauseBox.append(resumeBtn, saveBtn, newWorldBtn, soundBtn)
  pauseOverlay.append(pauseBox)

  // Start screen: the game icon crowns the «божественная книга» title.
  const startOverlay = el('div', 'overlay')
  const startBox = el('div', 'panel start')
  const startIcon = document.createElement('img')
  startIcon.className = 'start-icon'
  startIcon.src = startIconUrl
  startIcon.alt = 'Колыбель'
  startBox.append(startIcon, el('h1', undefined, 'Колыбель'), el('p', 'subtitle', 'Симулятор бога: создай цивилизацию с нуля'))
  const startNewBtn = el('button', 'menu-btn', '🌍 Новый мир')
  const continueBtn = el('button', 'menu-btn', '▶ Продолжить')
  startNewBtn.addEventListener('click', () => callbacks.onNewWorld())
  continueBtn.addEventListener('click', () => callbacks.onContinue())
  startBox.append(startNewBtn, continueBtn)
  startOverlay.append(startBox)

  // Toast for tap selection and "not enough faith" flashes.
  const toastEl = el('div', 'toast hidden')
  let toastTimer: number | null = null

  // Карточка жителя: имя, возраст, роль, уровень, настроение; мастер
  // поселения — золотая рамка (правка владельца 15.12).
  const cardEl = el('div', 'villager-card hidden')
  const cardClose = el('button', 'villager-card__close', '×')
  cardClose.type = 'button'
  cardClose.setAttribute('aria-label', 'Закрыть карточку')
  cardClose.addEventListener('click', () => cardEl.classList.add('hidden'))
  const cardName = el('div', 'villager-card__name')
  const cardBody = el('div', 'villager-card__rows')
  cardEl.append(cardClose, cardName, cardBody)

  // Error overlay (WebGL unavailable etc.) — replace all content.
  const errorOverlay = el('div', 'overlay hidden')
  const errorBox = el('div', 'panel')
  errorBox.append(el('h2', undefined, 'Ошибка'), el('p', 'subtitle', ''))
  errorOverlay.append(errorBox)

  // Finale overlay: Великий храм достроен — story ends, free play begins.
  const finaleOverlay = el('div', 'overlay hidden')
  const finaleBox = el('div', 'panel')
  finaleBox.append(
    el('h2', undefined, 'Великий храм воздвигнут'),
    el('p', 'subtitle', 'Твоя цивилизация состоялась. Дальше — свободная игра.'),
  )
  const finaleBtn = el('button', 'menu-btn', 'Продолжить игру')
  finaleBtn.addEventListener('click', () => finaleOverlay.classList.add('hidden'))
  finaleBox.append(finaleBtn)
  finaleOverlay.append(finaleBox)

  // Intro subtitle: the voice from the sky, over a darkness veil.
  const introSubtitle = el('div', 'intro-subtitle hidden')
  const introDarkness = el('div', 'intro-darkness hidden')

  // Vignette overlay: part of the color grading (§4а).
  const vignette = el('div', undefined)
  vignette.id = 'vignette'

  root.append(introDarkness, vignette, hud, pauseBtn, toolbar, powersBar, buildBar, introSubtitle, toastEl, cardEl, pauseOverlay, startOverlay, finaleOverlay, errorOverlay)

  return {
    updateHud(state: GameState): void {
      faith.textContent = `✨ ${Math.floor(state.faith)}`
      wood.textContent = `🪵 ${Math.floor(state.resources.wood)}`
      stone.textContent = `🪨 ${Math.floor(state.resources.stone)}`
      food.textContent = `🍎 ${Math.floor(state.resources.food)}`
      population.textContent = `👥 ${state.population}`
      epoch.textContent = `📖 ${EPOCH_NAMES[state.epoch] ?? '—'}`
      clock.textContent = `🕘 ${formatTimeOfDay(state.timeOfDay)}`
    },
    setActiveTool(id: ToolId): void {
      for (const [tool, btn] of toolButtons) {
        btn.classList.toggle('active', tool === id)
      }
    },
    showPause(show: boolean): void {
      pauseOverlay.classList.toggle('hidden', !show)
    },
    showStart(hasSave: boolean): void {
      continueBtn.disabled = !hasSave
      startOverlay.classList.remove('hidden')
    },
    hideStart(): void {
      startOverlay.classList.add('hidden')
    },
    toast(text: string): void {
      toastEl.textContent = text
      toastEl.classList.remove('hidden')
      if (toastTimer !== null) clearTimeout(toastTimer)
      toastTimer = window.setTimeout(() => toastEl.classList.add('hidden'), 1800)
    },
    showError(message: string): void {
      const p = errorBox.querySelector('p')
      if (p) p.textContent = message
      errorOverlay.classList.remove('hidden')
    },
    setEra(epoch: number): void {
      farmBtn.disabled = epoch < 2
      workshopBtn.disabled = epoch < 3
      templeBtn.disabled = epoch < 3
    },
    showFinale(): void {
      finaleOverlay.classList.remove('hidden')
    },
    showVillagerCard(data: VillagerCardData | null): void {
      if (!data) {
        cardEl.classList.add('hidden')
        return
      }
      cardName.textContent = data.name
      const stageLabel = data.stage === 'child' ? 'ребёнок' : data.stage === 'elder' ? 'старик' : 'взрослый'
      const rows = [
        `Возраст: ${data.ageDays} дн. (${stageLabel})`,
        `Роль: ${BRANCH_LABELS[data.branch]}`,
        `Уровень: ${LEVEL_LABELS[data.level]}`,
        `Настроение: ${data.mood}`,
      ]
      cardBody.replaceChildren(...rows.map((text) => el('div', 'villager-card__row', text)))
      // Мастер поселения — золотая рамка карточки.
      cardEl.classList.toggle('villager-card--master', data.isVillageMaster)
      cardEl.classList.remove('hidden')
    },
    setIntroSubtitle(text: string | null): void {
      introSubtitle.textContent = text ?? ''
      introSubtitle.classList.toggle('hidden', text === null)
    },
    setIntroDarkness(alpha: number): void {
      introDarkness.style.opacity = String(Math.max(0, Math.min(1, alpha)))
      introDarkness.classList.toggle('hidden', alpha <= 0)
    },
  }
}
