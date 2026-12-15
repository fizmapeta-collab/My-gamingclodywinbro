/**
 * God-sim entry point: boots the scene, wires the touch controller, HUD,
 * menus and the save manager into one loop. Day/night runs ~2 minutes;
 * progress autosaves every 30 seconds into localStorage (godsim:save1).
 *
 * Part 3 (spec art_Bq4aCv5s §3): god powers priced in faith, world
 * events (wolves at night, storms, drought, the wanderer), era
 * transitions with population caps, villager death (starvation, wolves,
 * old age) with graves, mourning and the blessing rescue, and the intro
 * cutscene that plays on «Новый мир» only.
 */
import './styles.css'
import { AudioManager, musicForState } from './engine/audio'
import { loadAssets } from './game/assetRegistry'
import { GodScene } from './game/godScene'
import {
  BRUSH_FAITH_COST,
  createInitialState,
  tickState,
  type GameState,
} from './game/gameState'
import { GodSimSaveManager } from './game/save'
import { rotateOrbit, zoomOrbit, type OrbitState } from './game/orbitCamera'
import {
  createIntro,
  introDarkness,
  introIslandRise,
  introOrbitAngle,
  introSubtitle,
  skipIntro,
  tickIntro,
  type IntroState,
} from './game/intro'
import { dayPhase, DAY_LENGTH_SECONDS, lightingAt } from './game/sky'
import {
  GodTouchController,
  isBrushTool,
  type ToolId,
} from './game/touchControls'
import { createUi, type UiHandles } from './game/ui'
import { EventDirector, type EventOccurrence } from './sim/events'
import { canCastPower, GOD_POWERS, powerCost, type GodPowerId } from './sim/powers'
import { readyEraTransition } from './sim/era'
import { Settlement } from './sim/settlement'
import { SIM_CONFIG } from './sim/config'

const AUTOSAVE_SECONDS = 30
const START_ORBIT: OrbitState = { yaw: 0.6, pitch: 0.7, distance: 75 }
/** Rain cast lasts as long as a storm would. */
const RAIN_DURATION_SECONDS = 40
/** Радиус тапа по жителю (мировые единицы) — карточка открывается рядом. */
const VILLAGER_TAP_RADIUS = 2
/** QA capture aid (?speed=N): scales simulation time for evidence
 * screenshots in the software-rendered harness (rAF there runs ~1 fps,
 * which strangled the stage-3 night capture). Does not touch content. */
const QA_SPEED = (() => {
  const raw = Number(new URLSearchParams(window.location.search).get('speed') ?? '1')
  return Number.isFinite(raw) && raw > 0 ? Math.min(raw, 20) : 1
})()

const EVENT_TOASTS: Readonly<Record<string, string>> = {
  wolvesArrived: '🐺 Волки вышли на охоту! Жители прячутся по хижинам',
  wolvesLeft: 'Волки ушли',
  stormStarted: '⛈ Гроза! Молнии поджигают деревья',
  droughtStarted: '☀ Засуха! Фермы вянут',
  wandererArrived: '🚶 Странник присоединился к поселению',
}

/** Population/resources/faith displayed in the HUD live in the settlement. */
function syncedState(state: GameState, settlement: Settlement): GameState {
  return {
    ...state,
    faith: settlement.faith,
    population: settlement.villagers.length,
    resources: { ...settlement.resources },
  }
}

function boot(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#scene')
  const uiRoot = document.querySelector<HTMLElement>('#ui')
  if (!canvas || !uiRoot) throw new Error('Не найден #scene или #ui')

  const scene = new GodScene(canvas)
  const saveManager = new GodSimSaveManager()
  const audio = new AudioManager()
  const events = new EventDirector(SIM_CONFIG)
  let state: GameState = createInitialState()
  let orbit: OrbitState = { ...START_ORBIT }
  let tool: ToolId = 'camera'
  let paused = true
  let elapsed = 0
  /** Villagers tap-placed with the camera tool before births take over. */
  let firstPlaced = 0
  /** Intro plays on «Новый мир» only; «Продолжить» never sees it. */
  let intro: IntroState | null = null
  /** The Great Temple finale shows once; afterwards it is free play. */
  let finaleShown = false
  /** Sound triggers diff against the previous frame's sim state. */
  let lastGraveCount = 0
  let lastBuildingCount = 0
  let lastTempleBuilt = false

  const ui = createUi(uiRoot, {
    onTool(id): void {
      tool = id
      ui.setActiveTool(id)
      canvas.style.cursor = isBrushTool(id) ? 'crosshair' : 'grab'
    },
    onSave(): void {
      const ok = saveManager.save(scene.terrain, scene.exportObjects(), syncedState(state, scene.settlement))
      ui.toast(ok ? 'Мир сохранён' : 'Не удалось сохранить')
      ui.showPause(false)
      paused = false
    },
    onNewWorld(): void {
      scene.resetWorld()
      state = createInitialState()
      // The god pool starts with the initial faith; the settlement owns it.
      scene.settlement.faith = state.faith
      scene.settlement.epoch = 1
      ui.setEra(1)
      intro = createIntro()
      finaleShown = false
      ui.showPause(false)
      ui.hideStart()
      paused = false
    },
    onPause(): void {
      ui.showPause(true)
      paused = true
    },
    onResume(): void {
      ui.showPause(false)
      paused = false
    },
    onToggleSound(on): void {
      audio.setEnabled(on)
    },
    onContinue(): void {
      const saved = saveManager.load()
      if (saved) {
        scene.loadWorld(saved.terrain, saved.objects)
        state = saved.state
        scene.settlement.faith = state.faith
        scene.settlement.epoch = state.epoch
        ui.setEra(state.epoch)
      }
      // «Продолжить» не повторяет интро.
      intro = null
      ui.setIntroDarkness(0)
      ui.setIntroSubtitle(null)
      ui.hideStart()
      paused = false
    },
    onPower(id): void {
      // Досмотренное/пропущенное интро (done) не мешает — блокирует только активная катсцена.
      if (intro && !intro.done) return
      const settlement = scene.settlement
      const cast = canCastPower(settlement.faith, id, SIM_CONFIG)
      if (!cast.ok) {
        ui.toast(`Мало веры: сила «${powerLabel(id)}» стоит ${powerCost(id, SIM_CONFIG)}`)
        return
      }
      // Targeted powers arm the tool and apply at the tap point;
      // global ones cast right from the button.
      if (id === 'lightning' || id === 'blessing') {
        tool = id
        ui.setActiveTool(id)
        ui.toast(id === 'lightning' ? 'Выберите точку удара молнии' : 'Выберите, кого благословить')
        return
      }
      if (!applyPower(id, null)) return
      settlement.spendFaith(powerCost(id, SIM_CONFIG))
    },
    onPlaceBuilding(kind): void {
      tool = kind === 'farm' ? 'place-farm' : kind === 'workshop' ? 'place-workshop' : 'place-temple'
      ui.setActiveTool(tool)
      ui.toast(kind === 'temple' ? 'Выберите место для Великого храма' : 'Выберите место для постройки')
    },
  }, SIM_CONFIG)

  // Part 4: asset registry load → scene systems, rigged villagers, audio.
  void loadAssets()
    .then((bundle) => {
      scene.attachAssets(bundle)
      scene.villagerRenderer.attach(bundle)
      audio.setBuffers(bundle.audio)
    })
    .catch((err: unknown) => {
      console.error(err)
      ui.showError('Ассеты не загрузились — обновите страницу. ' + String((err as Error)?.message ?? err))
    })

  function powerLabel(id: GodPowerId): string {
    return GOD_POWERS.find((p) => p.id === id)?.label ?? id
  }

  /** Applies a god power at an optional tap point; false = nothing to affect. */
  function applyPower(id: GodPowerId, point: { x: number; z: number } | null): boolean {
    const settlement = scene.settlement
    switch (id) {
      case 'inspire': {
        if (settlement.villagers.length === 0) {
          ui.toast('Некому вдохновлять — жителей ещё нет')
          return false
        }
        settlement.inspire()
        audio.playEvent('faith-boost')
        ui.toast('✨ Вдохновение: настроение жителей выросло')
        return true
      }
      case 'rain': {
        for (const o of events.summonRain(RAIN_DURATION_SECONDS)) handleOccurrence(o)
        ui.toast('🌧 Дождь: фермы ускоряются, огни гаснут')
        return true
      }
      case 'sun': {
        for (const o of events.summonSun()) handleOccurrence(o)
        ui.toast('☀ Солнце: небо чисто')
        return true
      }
      case 'lightning': {
        if (!point) return false
        scene.strikeBolt(point.x, point.z)
        scene.emitSparks(point.x, point.z)
        audio.playEvent('lightning')
        const trees = scene.exportObjects().filter((o) => o.type === 'tree')
        for (const o of events.lightningStrike(point.x, point.z, trees)) handleOccurrence(o)
        return true
      }
      case 'blessing': {
        if (!point) return false
        scene.emitBlessing(point.x, point.z)
        audio.playEvent('blessing')
        const result = settlement.blessAt(point.x, point.z)
        if (result.saved && result.villager) {
          ui.toast(`🙏 Благословение спасло ${result.villager.name}!`)
          return true
        }
        if (result.villager) {
          ui.toast(`🙏 ${result.villager.name} почувствовал поддержку`)
          return true
        }
        ui.toast('Рядом никого — благословение не применилось')
        return false
      }
    }
  }

  /** Event occurrences → settlement effects, scene fx and toasts. */
  function handleOccurrence(o: EventOccurrence): void {
    const toast = EVENT_TOASTS[o.kind]
    if (toast) ui.toast(toast)
    if (o.kind === 'wolvesArrived') audio.playEvent('wolves-arrived')
    if (o.kind === 'wolfKill') {
      audio.playEvent('wolf-kill')
      if (o.villagerId !== undefined) {
        scene.settlement.killByWolf(o.villagerId)
        if (o.x !== undefined && o.z !== undefined) scene.spawnSpirit(o.x, o.z)
      }
    }
    if (o.kind === 'wandererArrived') {
      const angle = Math.random() * Math.PI * 2
      scene.settlement.spawnVillager(Math.cos(angle) * 20, Math.sin(angle) * 20)
    }
    if (o.kind === 'treeIgnited' && o.x !== undefined && o.z !== undefined) {
      ui.toast('🔥 Дерево загорелось')
      scene.emitTreeFire(o.x, o.z)
    }
  }

  const controller = new GodTouchController({
    onRotate(dx, dy): void {
      orbit = rotateOrbit(orbit, dx, dy)
      scene.applyOrbit(orbit)
    },
    onZoom(factor): void {
      orbit = zoomOrbit(orbit, factor)
      scene.applyOrbit(orbit)
    },
    onTap(x, y): void {
      // Any tap skips the intro.
      if (intro && !intro.done) {
        intro = skipIntro(intro)
        ui.setIntroDarkness(introDarkness(intro))
        ui.setIntroSubtitle(introSubtitle(intro))
        scene.setIslandRise(introIslandRise(intro))
        return
      }
      // Camera tool with no village yet: the first two taps place people.
      if (firstPlaced < 2) {
        const added = scene.placeFirstVillagers(x, y)
        if (added > 0) {
          firstPlaced += added
          ui.toast(firstPlaced < 2 ? 'Житель создан. Поставьте ещё одного.' : 'Двое первых людей живут. Дальше — сами.')
        }
        return
      }
      // Targeted powers and building blueprints apply at the tap point.
      const point = scene.terrainPointAt(x, y)
      if (point && (tool === 'lightning' || tool === 'blessing')) {
        const cost = powerCost(tool, SIM_CONFIG)
        const cast = canCastPower(scene.settlement.faith, tool, SIM_CONFIG)
        if (!cast.ok) {
          ui.toast(`Мало веры: нужно ${cost}`)
          return
        }
        if (applyPower(tool, point)) scene.settlement.spendFaith(cost)
        return
      }
      if (point && (tool === 'place-farm' || tool === 'place-workshop' || tool === 'place-temple')) {
        const kind: 'farm' | 'workshop' | 'temple' =
          tool === 'place-farm' ? 'farm' : tool === 'place-workshop' ? 'workshop' : 'temple'
        const site = scene.settlement.placeSite(kind, point.x, point.z)
        ui.toast(site ? 'Стройка начата — жители принесут материалы' : 'Не хватает ресурсов для постройки')
        tool = 'camera'
        ui.setActiveTool(tool)
        return
      }
      // Тап по жителю (инструмент «камера») — карточка: имя, возраст,
      // роль, уровень, настроение; мастер — золотая рамка.
      if (tool === 'camera' && point) {
        const card = scene.settlement.cardAt(point.x, point.z, VILLAGER_TAP_RADIUS)
        ui.showVillagerCard(card)
        if (card) return
      } else {
        ui.showVillagerCard(null)
      }
      const picked = scene.selectAt(x, y)
      if (picked !== null) ui.toast(`Выбрано: ${picked}`)
    },
    onPaint(x, y): void {
      if (scene.settlement.faith < BRUSH_FAITH_COST) {
        ui.toast('Мало веры для лепки')
        return
      }
      const result = scene.paint(tool, x, y)
      if (result.changedHeights > 0 || result.added > 0 || result.pruned > 0) {
        scene.settlement.spendFaith(BRUSH_FAITH_COST)
      }
    },
  })

  canvas.addEventListener('pointerdown', (e) => {
    audio.unlock()
    // Capture may fail for an already-inactive pointer (e.g. synthetic QA
    // events) — tracking below must still run.
    try {
      canvas.setPointerCapture(e.pointerId)
    } catch {
      // Ignore: pointer capture is an optimization, not a requirement.
    }
    controller.pointerDown(e.pointerId, e.clientX, e.clientY, tool)
  })
  canvas.addEventListener('pointermove', (e) => controller.pointerMove(e.pointerId, e.clientX, e.clientY, tool))
  canvas.addEventListener('pointerup', (e) => controller.pointerUp(e.pointerId, tool))
  canvas.addEventListener('pointercancel', (e) => controller.pointerUp(e.pointerId, tool))
  canvas.addEventListener('contextmenu', (e) => e.preventDefault())

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' && e.key !== 'p') return
    paused = !paused
    ui.showPause(paused)
  })
  window.addEventListener('resize', () => scene.resize(window.innerWidth, window.innerHeight))

  scene.resize(window.innerWidth, window.innerHeight)
  scene.applyOrbit(orbit)
  ui.setActiveTool(tool)
  ui.setEra(state.epoch)
  ui.updateHud(state)

  // Start screen: offer continue only with a valid save.
  ui.showStart(saveManager.hasSave())

  // QA handle (?debug): inspect live scene/state from the console/tests.
  if (window.location.search.includes('debug')) {
    ;(window as unknown as Record<string, unknown>)['__god'] = {
      scene,
      state: (): GameState => state,
      orbit: (): OrbitState => orbit,
      events,
      intro: (): IntroState | null => intro,
    }
  }

  /** Era transitions and the Great Temple finale, checked once per frame. */
  function checkEraAndFinale(): void {
    const s = scene.settlement
    const progress = {
      epoch: s.epoch,
      huts: s.huts.length,
      food: s.resources.food,
      faith: s.faith,
      farms: s.farms.length,
      workshops: s.workshops,
      hasIdol: s.huts.length > 0,
      templeBuilt: s.templeBuilt,
    }
    const next = readyEraTransition(progress, SIM_CONFIG)
    if (next !== null) {
      s.epoch = next
      state.epoch = next
      audio.playEvent('era-up')
      ui.setEra(next)
      ui.toast(next === 2 ? '📖 Новая эпоха: Община! Кап населения 20' : '📖 Новая эпоха: Цивилизация! Кап населения 50')
      return
    }
    if (s.templeBuilt && !finaleShown) {
      finaleShown = true
      ui.showFinale()
    }
  }

  let last = performance.now()
  function frame(now: number): void {
    const dt = Math.min(0.1, (now - last) / 1000) * QA_SPEED
    last = now

    // Intro staging: darkness veil, island rise, flyby, the voice line.
    if (intro) {
      if (!intro.done && !paused) intro = tickIntro(intro, dt)
      ui.setIntroDarkness(introDarkness(intro))
      ui.setIntroSubtitle(introSubtitle(intro))
      scene.setIslandRise(introIslandRise(intro))
      if (intro.phase === 'orbit' || intro.phase === 'voice') {
        const angle = introOrbitAngle(intro)
        scene.applyOrbit({ ...START_ORBIT, yaw: START_ORBIT.yaw + angle, distance: intro.phase === 'voice' ? 55 : 75 })
      }
    }

    const simulating = !paused && (!intro || intro.done)
    if (simulating) {
      state = tickState(state, dt)
      // Event world: night wolves, storms, drought, the wanderer.
      const phase = dayPhase(state.timeOfDay, DAY_LENGTH_SECONDS)
      const isNight = lightingAt(phase).elevation < 0
      const s = scene.settlement
      events.setTreePool(scene.exportObjects().filter((o) => o.type === 'tree'))
      const occurrences = events.tick(dt, {
        isNight,
        villagers: s.villagers.map((v) => ({ id: v.id, x: v.x, z: v.z })),
        shelters: s.huts,
        trees: scene.exportObjects().filter((o) => o.type === 'tree'),
        averageMood: s.villagers.reduce((sum, v) => sum + v.mood, 0) / Math.max(1, s.villagers.length),
      })
      for (const o of occurrences) handleOccurrence(o)

      s.tick(dt, { wolvesActive: events.wolvesActive, farmYieldMultiplier: events.farmYieldMultiplier })
      checkEraAndFinale()

      // Event sounds: deaths and completed builds, diffed per frame.
      if (s.graves.length > lastGraveCount) {
        lastGraveCount = s.graves.length
        audio.playEvent('villager-died')
      }
      const buildingCount = s.huts.length + s.farms.length + s.workshops
      if (buildingCount > lastBuildingCount || (s.templeBuilt && !lastTempleBuilt)) {
        lastBuildingCount = buildingCount
        lastTempleBuilt = s.templeBuilt
        audio.playEvent('building-complete')
      }

      // Music + ambience follow the world state (part 4 §4).
      const nightNow = isNight
      audio.setNight(nightNow)
      audio.setMusic(musicForState(nightNow, false, s.templeBuilt))

      scene.setWeather(events.weather)
      scene.syncWorldFx(s.graves, events.wolves, events.fires, s)
      scene.updateVillagers(dt)

      elapsed += dt
      if (elapsed >= AUTOSAVE_SECONDS) {
        elapsed = 0
        saveManager.save(scene.terrain, scene.exportObjects(), syncedState(state, s))
      }
    }

    scene.update(paused ? 0 : dt, state.timeOfDay)
    scene.render()
    ui.updateHud(syncedState(state, scene.settlement))
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

// WebGL failure is a visible error state, not a blank page.
try {
  boot()
} catch (err) {
  const message = err instanceof Error ? err.message : String(err)
  const fallback = document.querySelector<HTMLElement>('#ui')
  if (fallback) {
    fallback.innerHTML = ''
    const ui: UiHandles = createUi(fallback, {
      onTool: (): void => undefined,
      onSave: (): void => undefined,
      onNewWorld: (): void => window.location.reload(),
      onPause: (): void => undefined,
      onResume: (): void => undefined,
      onToggleSound: (): void => undefined,
      onContinue: (): void => window.location.reload(),
      onPower: (): void => undefined,
      onPlaceBuilding: (): void => undefined,
    })
    ui.showError(`Не удалось запустить WebGL: ${message}. Обновите страницу или откройте в другом браузере.`)
  } else {
    console.error(message)
  }
}
