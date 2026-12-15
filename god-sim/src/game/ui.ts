/**
 * DOM UI: the HUD bar (вера, ресурсы, население, эпоха, время суток), the
 * bottom tool bar, the pause menu and the start screen. Builds its own
 * elements under the #ui root — no framework, touch-first targets.
 */
import { DAY_LENGTH_SECONDS, dayPhase } from './sky'
import type { GameState } from './gameState'
import type { ToolId } from './touchControls'

export interface UiCallbacks {
  onTool(id: ToolId): void
  onSave(): void
  onNewWorld(): void
  onPause(): void
  onResume(): void
  onToggleSound(on: boolean): void
  onContinue(): void
}

export interface UiHandles {
  updateHud(state: GameState): void
  setActiveTool(id: ToolId): void
  showPause(show: boolean): void
  showStart(hasSave: boolean): void
  hideStart(): void
  toast(text: string): void
  showError(message: string): void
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

export function createUi(root: HTMLElement, callbacks: UiCallbacks): UiHandles {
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

  // Pause menu.
  const pauseOverlay = el('div', 'overlay hidden')
  const pauseBox = el('div', 'panel')
  pauseBox.append(el('h2', undefined, 'Пауза'))
  const resumeBtn = el('button', 'menu-btn', '▶ Продолжить')
  const saveBtn = el('button', 'menu-btn', '💾 Сохранить')
  const newWorldBtn = el('button', 'menu-btn', '🌍 Новый мир')
  const soundBtn = el('button', 'menu-btn', '🔊 Звук: вкл')
  let soundOn = true
  pauseBtn.addEventListener('click', () => callbacks.onResume())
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

  // Start screen.
  const startOverlay = el('div', 'overlay')
  const startBox = el('div', 'panel start')
  startBox.append(el('h1', undefined, 'Колыбель'), el('p', 'subtitle', 'Симулятор бога: создай цивилизацию с нуля'))
  const startNewBtn = el('button', 'menu-btn', '🌍 Новый мир')
  const continueBtn = el('button', 'menu-btn', '▶ Продолжить')
  startNewBtn.addEventListener('click', () => callbacks.onNewWorld())
  continueBtn.addEventListener('click', () => callbacks.onContinue())
  startBox.append(startNewBtn, continueBtn)
  startOverlay.append(startBox)

  // Toast for tap selection and "not enough faith" flashes.
  const toastEl = el('div', 'toast hidden')
  let toastTimer: number | null = null

  // Error overlay (WebGL unavailable etc.) — replace all content.
  const errorOverlay = el('div', 'overlay hidden')
  const errorBox = el('div', 'panel')
  errorBox.append(el('h2', undefined, 'Ошибка'), el('p', 'subtitle', ''))
  errorOverlay.append(errorBox)

  root.append(hud, pauseBtn, toolbar, toastEl, pauseOverlay, startOverlay, errorOverlay)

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
  }
}
