/**
 * DOM UI layer (spec art_08v4uNOl, Этап-3): the full menu flow — main
 * menu, map select, difficulty, shop with the skin showcase and cases,
 * settings — plus the combat HUD (ammo, health, score, round timer) and
 * the pause / match-end overlays. Inert by design: the game page wires
 * every handler (the PR #8 pattern from game one).
 */

import type { Difficulty } from './save'
import { DIFFICULTY_LABELS, DIFFICULTY_ORDER } from './save'
import type { Inventory, SkinDef } from './shop'
import { RARITY_COLORS, RARITY_LABELS, RARITY_PRICES, skinsForWeapon } from './shop'
import { WEAPON_ORDER, WEAPONS, type WeaponId } from './weapons'
import type { MapId } from './maps'
import type { MatchOutcome } from './match'

export interface HudButtons {
  readonly fire: HTMLButtonElement
  readonly aim: HTMLButtonElement
  readonly reload: HTMLButtonElement
  readonly jump: HTMLButtonElement
  readonly crouch: HTMLButtonElement
  readonly nextWeapon: HTMLButtonElement
  readonly pause: HTMLButtonElement
}

export interface UiLayer {
  root: HTMLElement
  hud: HTMLElement
  /** All menu-side panels; exactly one visible at a time via show(). */
  menu: HTMLElement
  buttons: HudButtons
  labels: {
    ammo: HTMLElement
    health: HTMLElement
    score: HTMLElement
    timer: HTMLElement
    respawn: HTMLElement
    menuCurrency: HTMLElement
    shopCurrency: HTMLElement
  }
  shop: {
    tabs: HTMLButtonElement[]
    grid: HTMLElement
    openCase: HTMLButtonElement
  }
  settings: {
    sensitivity: HTMLInputElement
    sound: HTMLInputElement
  }
  end: {
    title: HTMLElement
    stats: HTMLElement
    restart: HTMLButtonElement
    toMenu: HTMLButtonElement
  }
  /** Shows exactly one top-level screen: 'menu' | 'mapSelect' | 'difficulty' | 'shop' | 'settings' | 'battle'. */
  show(screen: ScreenName): void
  showPause(visible: boolean): void
  /** Match-end overlay; hidden by show(). */
  showEnd(outcome: MatchOutcome, currencyEarned: number, casesEarned: number, frags: number, headshots: number): void
  /** Shop showcase for one weapon; buttons fire onBuy/onEquip. */
  renderShop(
    weapon: WeaponId,
    inventory: Inventory,
    onBuy: (skinId: string) => void,
    onEquip: (skinId: string) => void,
  ): void
  /** Difficulty label of the menu button, kept current by the game page. */
  setDifficulty(difficulty: Difficulty): void
  setSoundEnabled(on: boolean): void
}

export type ScreenName = 'menu' | 'mapSelect' | 'difficulty' | 'shop' | 'settings' | 'battle'

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

const STYLE = `
.fs-overlay { position: fixed; inset: 0; z-index: 10; pointer-events: none; font-family: 'Segoe UI', system-ui, sans-serif; color: #fff; }
.fs-overlay * { pointer-events: auto; }
.fs-panel { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; background: rgba(10, 14, 26, 0.88); }
.fs-panel.hidden, .fs-hud.hidden, .fs-pause.hidden, .fs-end.hidden, .fs-overlay .hidden { display: none; }
.fs-title { font-size: 42px; font-weight: 700; letter-spacing: 2px; color: #ffd77a; }
.fs-subtitle { font-size: 15px; color: #b8c4dd; }
.fs-currency { font-size: 18px; color: #ffd77a; }
.fs-btn { padding: 12px 40px; font-size: 20px; background: rgba(60, 75, 120, 0.9); border: 1px solid #8899bb; border-radius: 8px; color: #fff; cursor: pointer; min-width: 220px; }
.fs-btn.small { min-width: 0; padding: 8px 18px; font-size: 16px; }
.fs-btn.active { background: rgba(255, 215, 122, 0.85); color: #1a2030; }
.fs-row { display: flex; gap: 10px; align-items: center; }
.fs-back { position: absolute; top: 16px; left: 16px; }
.fs-shop-grid { display: grid; grid-template-columns: repeat(4, 150px); gap: 12px; }
.skin-card { border: 2px solid #555f77; border-radius: 10px; padding: 10px; display: flex; flex-direction: column; gap: 6px; align-items: center; background: rgba(20, 26, 40, 0.9); }
.skin-swatch { width: 110px; height: 34px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.35); }
.skin-name { font-size: 14px; font-weight: 600; }
.skin-rarity { font-size: 12px; }
.fs-hud { position: absolute; inset: 0; }
.action-btn { position: absolute; width: 64px; height: 64px; border-radius: 50%; background: rgba(60, 75, 120, 0.75); border: 2px solid #8899bb; color: #fff; font-size: 15px; touch-action: none; user-select: none; }
.action-btn.active { background: rgba(255, 215, 122, 0.75); }
#btn-fire { right: 24px; bottom: 96px; }
#btn-aim { right: 104px; bottom: 24px; }
#btn-reload { right: 24px; bottom: 180px; }
#btn-jump { right: 104px; bottom: 184px; }
#btn-crouch { right: 184px; bottom: 24px; }
#btn-next-weapon { right: 190px; bottom: 120px; }
#btn-pause { right: 24px; top: 24px; width: 48px; height: 48px; }
.ammo-label { position: absolute; left: 24px; bottom: 24px; font-size: 22px; color: #ffd77a; }
.health-label { position: absolute; left: 24px; bottom: 56px; font-size: 16px; color: #9fe89f; }
.score-label { position: absolute; left: 50%; top: 16px; transform: translateX(-50%); font-size: 26px; font-weight: 700; color: #fff; text-shadow: 0 0 6px rgba(0,0,0,0.8); }
.timer-label { position: absolute; left: 50%; top: 48px; transform: translateX(-50%); font-size: 18px; color: #ffd77a; }
.respawn-label { position: absolute; left: 50%; top: 38%; transform: translateX(-50%); font-size: 26px; color: #ff9a6a; }
.fs-pause { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; background: rgba(10, 14, 26, 0.75); }
.fs-end { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; background: rgba(10, 14, 26, 0.9); }
.fs-end-title { font-size: 36px; font-weight: 700; }
.fs-end-stats { font-size: 17px; color: #b8c4dd; text-align: center; line-height: 1.6; }
input[type="range"] { width: 240px; }
`

export function createUi(parent: HTMLElement): UiLayer {
  const style = el('style')
  style.textContent = STYLE
  parent.appendChild(style)

  const root = el('div', 'fs-overlay')
  parent.appendChild(root)

  const screens = new Map<ScreenName, HTMLElement>()
  const makeScreen = (name: ScreenName): HTMLElement => {
    const panel = el('div', 'fs-panel')
    panel.dataset.screen = name
    screens.set(name, panel)
    root.appendChild(panel)
    return panel
  }

  // ── Main menu ──
  const menu = makeScreen('menu')
  menu.append(
    el('div', 'fs-title', 'ШТУРМ'),
    el('div', 'fs-subtitle', 'Оригинальный мобильный тамбшутер'),
  )
  const menuCurrency = el('div', 'fs-currency', 'Валюта: 0')
  menu.appendChild(menuCurrency)
  const playBtn = el('button', 'fs-btn', 'Играть') as HTMLButtonElement
  playBtn.id = 'btn-play'
  const difficultyBtn = el('button', 'fs-btn', 'Сложность: Новичок') as HTMLButtonElement
  difficultyBtn.id = 'btn-difficulty'
  const shopBtn = el('button', 'fs-btn', 'Магазин') as HTMLButtonElement
  shopBtn.id = 'btn-shop'
  const settingsBtn = el('button', 'fs-btn', 'Настройки') as HTMLButtonElement
  settingsBtn.id = 'btn-settings'
  menu.append(playBtn, difficultyBtn, shopBtn, settingsBtn)

  // ── Map select ──
  const mapSelect = makeScreen('mapSelect')
  mapSelect.appendChild(el('div', 'fs-title', 'Выбор карты'))
  for (const id of ['town', 'warehouses', 'courtyard'] as const) {
    const btn = el('button', 'fs-btn') as HTMLButtonElement
    btn.textContent = MAP_LABELS[id]
    btn.dataset.map = id
    mapSelect.appendChild(btn)
  }
  mapSelect.appendChild(backButton('menu'))

  // ── Difficulty ──
  const difficulty = makeScreen('difficulty')
  difficulty.appendChild(el('div', 'fs-title', 'Сложность'))
  for (const level of DIFFICULTY_ORDER) {
    const btn = el('button', 'fs-btn') as HTMLButtonElement
    btn.textContent = DIFFICULTY_LABELS[level]
    btn.dataset.difficulty = level
    difficulty.appendChild(btn)
  }
  difficulty.appendChild(backButton('menu'))

  // ── Shop ──
  const shop = makeScreen('shop')
  const shopCurrency = el('div', 'fs-currency', 'Валюта: 0')
  shopCurrency.id = 'shop-currency'
  const tabs: HTMLButtonElement[] = []
  const tabBar = el('div', 'fs-row')
  for (const weapon of WEAPON_ORDER) {
    const tab = el('button', 'fs-btn small') as HTMLButtonElement
    tab.textContent = WEAPONS[weapon].label
    tab.dataset.weapon = weapon
    tabs.push(tab)
    tabBar.appendChild(tab)
  }
  const grid = el('div', 'fs-shop-grid')
  grid.id = 'shop-grid'
  const openCase = el('button', 'fs-btn', 'Открыть кейс (0)') as HTMLButtonElement
  openCase.id = 'btn-open-case'
  shop.append(shopCurrency, tabBar, grid, openCase)
  shop.appendChild(backButton('menu'))

  // ── Settings ──
  const settings = makeScreen('settings')
  settings.appendChild(el('div', 'fs-title', 'Настройки'))
  const sensLabel = el('div', 'fs-subtitle', 'Чувствительность стика обзора')
  const sens = el('input') as HTMLInputElement
  sens.type = 'range'
  sens.min = '0.4'
  sens.max = '2.5'
  sens.step = '0.05'
  sens.id = 'sensitivity-range'
  const soundRow = el('div', 'fs-row')
  const soundLabel = el('span', 'fs-subtitle', 'Звук')
  const sound = el('input') as HTMLInputElement
  sound.type = 'checkbox'
  sound.id = 'sound-toggle'
  soundRow.append(soundLabel, sound)
  settings.append(sensLabel, sens, soundRow)
  settings.appendChild(backButton('menu'))

  // ── HUD ──
  const hud = el('div', 'fs-hud hidden')
  const ammo = el('div', 'ammo-label', '30 / 30')
  ammo.id = 'ammo-label'
  const health = el('div', 'health-label', 'Здоровье: 100')
  health.id = 'health-label'
  const score = el('div', 'score-label', '0 : 0')
  score.id = 'score-label'
  const timer = el('div', 'timer-label', '5:00')
  timer.id = 'timer-label'
  const respawn = el('div', 'respawn-label hidden', 'Возрождение через 3 с') as HTMLElement
  respawn.id = 'respawn-label'
  hud.append(ammo, health, score, timer, respawn)
  const buttons: Record<string, HTMLButtonElement> = {}
  const labels: Record<string, string> = {
    fire: 'Огонь',
    aim: 'Прицел',
    reload: 'Перез.',
    jump: 'Прыжок',
    crouch: 'Присед',
    'next-weapon': 'Оружие',
    pause: 'II',
  }
  for (const [id, label] of Object.entries(labels)) {
    const btn = el('button', 'action-btn', label) as HTMLButtonElement
    btn.id = `btn-${id}`
    hud.appendChild(btn)
    buttons[id] = btn
  }
  root.appendChild(hud)

  // ── Pause overlay (over the HUD) ──
  const pause = el('div', 'fs-pause hidden')
  pause.id = 'pause-panel'
  pause.appendChild(el('div', 'fs-title', 'Пауза'))
  const resumeBtn = el('button', 'fs-btn', 'Продолжить') as HTMLButtonElement
  resumeBtn.id = 'btn-resume'
  const quitBtn = el('button', 'fs-btn', 'Выйти в меню') as HTMLButtonElement
  quitBtn.id = 'btn-quit'
  pause.append(resumeBtn, quitBtn)
  root.appendChild(pause)

  // ── Match end ──
  const end = el('div', 'fs-end hidden')
  end.id = 'end-panel'
  const endTitle = el('div', 'fs-end-title', 'Победа')
  endTitle.id = 'end-title'
  const endStats = el('div', 'fs-end-stats')
  endStats.id = 'end-stats'
  const restartBtn = el('button', 'fs-btn', 'Заново') as HTMLButtonElement
  restartBtn.id = 'btn-restart'
  const endMenuBtn = el('button', 'fs-btn', 'В меню') as HTMLButtonElement
  endMenuBtn.id = 'btn-end-menu'
  end.append(endTitle, endStats, restartBtn, endMenuBtn)
  root.appendChild(end)

  const show = (screen: ScreenName): void => {
    for (const [name, panel] of screens) panel.classList.toggle('hidden', name !== screen)
    hud.classList.toggle('hidden', screen !== 'battle')
    pause.classList.add('hidden')
    end.classList.add('hidden')
  }
  show('menu')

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
      pause: buttons['pause'] as HTMLButtonElement,
    },
    labels: {
      ammo,
      health,
      score,
      timer,
      respawn,
      menuCurrency,
      shopCurrency,
    },
    shop: { tabs, grid, openCase },
    settings: { sensitivity: sens, sound },
    end: { title: endTitle, stats: endStats, restart: restartBtn, toMenu: endMenuBtn },
    show,
    showPause(visible: boolean): void {
      pause.classList.toggle('hidden', !visible)
    },
    showEnd(outcome: MatchOutcome, currencyEarned: number, casesEarned: number, frags: number, headshots: number): void {
      end.classList.remove('hidden')
      pause.classList.add('hidden')
      endTitle.textContent = OUTCOME_LABELS[outcome]
      endTitle.style.color = outcome === 'win' ? '#9fe89f' : outcome === 'lose' ? '#ff9a6a' : '#ffd77a'
      endStats.textContent =
        `Фрагов: ${frags} (из них в голову: ${headshots})\n` +
        `Валюта: +${currencyEarned}\n` +
        `Кейсы: +${casesEarned}`
    },
    renderShop(weapon, inventory, onBuy, onEquip): void {
      for (const tab of tabs) tab.classList.toggle('active', tab.dataset.weapon === weapon)
      shopCurrency.textContent = `Валюта: ${inventory.currency}`
      openCase.textContent = `Открыть кейс (${inventory.cases})`
      openCase.disabled = inventory.cases <= 0
      grid.replaceChildren()
      for (const skin of skinsForWeapon(weapon)) {
        const owned = inventory.owned.includes(skin.id)
        const equipped = inventory.equipped[weapon] === skin.id
        const card = el('div', 'skin-card')
        card.dataset.skin = skin.id
        const swatch = el('div', 'skin-swatch')
        swatch.style.background = `linear-gradient(135deg, #${skin.body.toString(16).padStart(6, '0')}, #${skin.accent.toString(16).padStart(6, '0')})`
        const rarity = el('div', 'skin-rarity', RARITY_LABELS[skin.rarity])
        rarity.style.color = rarityHex(skin)
        const name = el('div', 'skin-name', skin.label)
        card.append(swatch, name, rarity)
        if (equipped) {
          card.appendChild(el('div', 'fs-subtitle', 'Экипирован'))
        } else if (owned) {
          const btn = el('button', 'fs-btn small', 'Экипировать') as HTMLButtonElement
          btn.addEventListener('click', () => onEquip(skin.id))
          card.appendChild(btn)
        } else {
          const btn = el('button', 'fs-btn small', `Купить — ${RARITY_PRICES[skin.rarity]}`) as HTMLButtonElement
          btn.disabled = inventory.currency < RARITY_PRICES[skin.rarity]
          btn.addEventListener('click', () => onBuy(skin.id))
          card.appendChild(btn)
        }
        grid.appendChild(card)
      }
    },
    setDifficulty(diff: Difficulty): void {
      difficultyBtn.textContent = `Сложность: ${DIFFICULTY_LABELS[diff]}`
    },
    setSoundEnabled(on: boolean): void {
      sound.checked = on
    },
  }
}

const MAP_LABELS: Record<MapId, string> = {
  town: 'Пустынный городок',
  warehouses: 'Склады',
  courtyard: 'Двор',
}

const OUTCOME_LABELS: Record<MatchOutcome, string> = {
  win: 'Победа',
  lose: 'Поражение',
  draw: 'Ничья',
}

function backButton(target: ScreenName): HTMLButtonElement {
  const btn = el('button', 'fs-btn small fs-back', 'Назад') as HTMLButtonElement
  btn.dataset.back = target
  return btn
}

function rarityHex(skin: SkinDef): string {
  const c = RARITY_COLORS[skin.rarity]
  return `#${c.toString(16).padStart(6, '0')}`
}
