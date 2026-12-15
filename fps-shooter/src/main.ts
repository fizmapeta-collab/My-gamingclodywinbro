/**
 * «Штурм» entry point (spec art_08v4uNOl, Этап-3): boots the renderer and
 * wires the full game flow — menu (map select, difficulty, shop,
 * settings), the match loop with team scores and respawns, the hit-scan
 * glue against the rigged soldier bots (Этап-2), the skin viewmodels and
 * persistence. The side-effect shell — DOM wiring and the frame loop —
 * lives here; all game math stays in the pure modules.
 */

import * as THREE from 'three'
import { createRampTexture, applySkyFog } from './engine/celShading'
import { selectPerfProfile, cappedDpr } from './engine/perfProfile'
import { createSceneComposer, type SceneComposer } from './engine/postprocessing'
import { AudioManager } from './engine/audio'
import { buildMap, bravoSpawns, MAPS, MAP_ORDER, type BuiltMap, type MapId } from './game/maps'
import { createDummyBot, tickBot, type DummyBot } from './game/bots'
import {
  createSoldierBot,
  tickSoldierBot,
  damageSoldierBot,
  pickSoldierBot,
  WEAPON_DAMAGE,
  type SoldierBot,
} from './game/soldier'
import { DIFFICULTIES } from './game/difficulty'
import { createVitals, takeDamage, respawn, PLAYER_MAX_HP } from './game/playerVitals'
import { createPlayerState, tickPlayer, jump, setCrouch } from './game/player'
import { updateCamera, EYE_HEIGHT } from './game/fpsCamera'
import { FpsTouchController, zoneForPointer } from './game/touchControls'
import {
  createWeaponState,
  tickWeapon,
  tryFire,
  startReload,
  nextWeapon,
  WEAPONS,
  WEAPON_ORDER,
  type WeaponId,
} from './game/weapons'
import {
  createMatch,
  registerKill,
  registerBotDeath,
  registerPlayerDeath,
  tickMatch,
  formatTime,
  type MatchState,
} from './game/match'
import {
  buySkin,
  equipSkin,
  equippedSkinFor,
  openCase,
  skinById,
} from './game/shop'
import { buildViewmodel, type ViewmodelParts } from './game/viewmodel'
import { loadAssets, SOLDIER_MODEL_FILES } from './game/assetRegistry'
import { createUi } from './game/ui'
import { FpsSaveManager, createProfile, type ProfileSave } from './game/save'

const ENEMY_COUNT = 4
const TEAMMATE_COUNT = 4
const MAX_SHOT_DISTANCE = 120
/** Head sphere for headshot detection — above the chest hit sphere. */
const HEAD_HIT_HEIGHT = 1.62
const HEAD_HIT_RADIUS = 0.32

/** Rigged enemy: a stage-2 soldier plus its match-respawn bookkeeping. */
interface EnemyBot extends SoldierBot {
  index: number
}

function boot(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#scene')
  if (!canvas) throw new Error('Не найден #scene')

  const profile = selectPerfProfile(
    window.matchMedia('(pointer: coarse)').matches,
    navigator.maxTouchPoints,
    navigator.userAgent,
  )
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = profile.softShadows ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap
  renderer.setPixelRatio(cappedDpr(window.devicePixelRatio, profile.dprCap))
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.outputColorSpace = THREE.SRGBColorSpace

  const scene = new THREE.Scene()
  applySkyFog(scene)
  const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 200)
  scene.add(camera)

  const ramp = createRampTexture()
  const audio = new AudioManager()
  const save = new FpsSaveManager()
  const ui = createUi(document.querySelector('#app') as HTMLElement)

  // ── Persistent profile: load or start fresh ──
  let inv: ProfileSave
  const saved = save.load()
  if (saved) inv = saved.profile
  else inv = createProfile()
  audio.setEnabled(inv.sound)
  ui.setDifficulty(inv.difficulty)
  ui.settings.sensitivity.value = String(inv.sensitivity)
  ui.setSoundEnabled(inv.sound)

  // Difficulty name ('rookie') predates the AI stage's 'novice' — same tier.
  const diffProfile = DIFFICULTIES[inv.difficulty === 'rookie' ? 'novice' : inv.difficulty]

  // ── Battle state (rebuilt per match) ──
  let map: BuiltMap | null = null
  let player = createPlayerState()
  let vitals = createVitals()
  let weapon = createWeaponState('rifle')
  let match: MatchState = createMatch(ENEMY_COUNT)
  let enemies: EnemyBot[] = []
  let teammates: DummyBot[] = []
  let viewmodel: ViewmodelParts | null = null
  let paused = false
  let inBattle = false
  const raycaster = new THREE.Raycaster()
  let stepDistance = 0
  let templates: Awaited<ReturnType<typeof loadAssets>>['models'] extends Map<string, infer V> ? V[] : never[] = []
  let donorClips: THREE.AnimationClip[] = []

  function disposeBattle(): void {
    if (map) {
      scene.remove(map.group)
      map = null
    }
    for (const bot of [...enemies.map((e) => e.root), ...teammates.map((t) => t.root)]) scene.remove(bot)
    enemies = []
    teammates = []
  }

  function reviveBot(bot: EnemyBot): void {
    // Respawn: back to full health at the bot's own spawn marker.
    bot.dead = false
    bot.hp = bot.maxHp
    const home = bravoSpawns(MAPS[lastMapId])[bot.index % bravoSpawns(MAPS[lastMapId]).length] as [number, number]
    bot.pos = { x: home[0], z: home[1] }
    bot.machine.play('idle')
  }

  function startMatch(mapId: MapId): void {
    disposeBattle()
    lastMapId = mapId
    const def = MAPS[mapId]
    map = buildMap(scene, ramp, def)

    // Enemy team on the mirrored spawns: rigged stage-2 soldiers.
    const bravo = bravoSpawns(def)
    enemies = bravo.slice(0, ENEMY_COUNT).map(([x, z], index) => {
      const template = templates[index % Math.max(1, templates.length)]
      if (!template) throw new Error('Модели бойцов не загрузились')
      const bot = createSoldierBot(template, donorClips, ramp, index, { x, z }, diffProfile)
      scene.add(bot.root)
      return { ...bot, index }
    })
    // Teammates hold the player's side (visual stand-ins until allied AI).
    const alpha = def.alphaSpawns
    teammates = alpha.slice(1, 1 + TEAMMATE_COUNT).map(([x, z], i) => {
      const bot = createDummyBot(ramp, x, z, 100 + i)
      scene.add(bot.root)
      return bot
    })

    const [px, pz] = alpha[0] as [number, number]
    player = { ...createPlayerState(px, pz), look: { ...player.look } }
    vitals = createVitals()
    match = createMatch(ENEMY_COUNT)
    weapon = createWeaponState(weapon.id)
    equipViewmodel()
    paused = false
    ended = false
    inBattle = true
    audio.stopMusic()
    ui.show('battle')
  }

  function equipViewmodel(): void {
    if (viewmodel) camera.remove(viewmodel.group)
    const skin = equippedSkinFor(inv, weapon.id)
    viewmodel = buildViewmodel(weapon.id, skin)
    viewmodel.group.position.set(0.28, -0.3, -0.55)
    camera.add(viewmodel.group)
  }

  function persist(): void {
    save.save({
      player: { x: player.x, z: player.z, yaw: player.look.yaw, pitch: player.look.pitch },
      weapon: WEAPON_ORDER.indexOf(weapon.id),
      ammo: weapon.ammo,
      profile: inv,
    })
  }

  // ── Menu wiring ──
  const root = ui.root
  const unlock = (): void => {
    audio.unlock()
    audio.setEnabled(inv.sound)
    if (!inBattle) audio.startMusic()
  }
  root.addEventListener('pointerdown', unlock, { once: false })

  ui.menu.querySelector<HTMLButtonElement>('#btn-play')?.addEventListener('click', () => {
    audio.play('ui')
    ui.show('mapSelect')
  })
  ui.menu.querySelector<HTMLButtonElement>('#btn-difficulty')?.addEventListener('click', () => {
    audio.play('ui')
    ui.show('difficulty')
  })
  ui.menu.querySelector<HTMLButtonElement>('#btn-shop')?.addEventListener('click', () => {
    audio.play('ui')
    renderShop(currentShopWeapon)
    ui.show('shop')
  })
  ui.menu.querySelector<HTMLButtonElement>('#btn-settings')?.addEventListener('click', () => {
    audio.play('ui')
    ui.show('settings')
  })

  const mapPanel = root.querySelector<HTMLElement>('[data-screen="mapSelect"]') as HTMLElement
  for (const btn of mapPanel.querySelectorAll<HTMLButtonElement>('button[data-map]')) {
    btn.addEventListener('click', () => {
      audio.play('ui')
      startMatch(btn.dataset.map as MapId)
    })
  }
  const difficultyPanel = root.querySelector<HTMLElement>('[data-screen="difficulty"]') as HTMLElement
  for (const btn of difficultyPanel.querySelectorAll<HTMLButtonElement>('button[data-difficulty]')) {
    btn.addEventListener('click', () => {
      inv.difficulty = btn.dataset.difficulty as ProfileSave['difficulty']
      ui.setDifficulty(inv.difficulty)
      audio.play('ui')
      persist()
      ui.show('menu')
    })
  }
  for (const btn of root.querySelectorAll<HTMLButtonElement>('button[data-back]')) {
    btn.addEventListener('click', () => {
      audio.play('ui')
      ui.show('menu')
    })
  }

  // ── Settings wiring ──
  ui.settings.sensitivity.addEventListener('input', () => {
    inv.sensitivity = Number(ui.settings.sensitivity.value)
    persist()
  })
  ui.settings.sound.addEventListener('change', () => {
    inv.sound = ui.settings.sound.checked
    audio.setEnabled(inv.sound)
    persist()
  })

  // ── Shop wiring ──
  let currentShopWeapon: WeaponId = 'rifle'
  function renderShop(weaponId: WeaponId): void {
    currentShopWeapon = weaponId
    ui.renderShop(
      weaponId,
      inv,
      (skinId) => {
        const result = buySkin(inv, skinId)
        if (result.error) {
          audio.play('hurt')
          return
        }
        inv = { ...inv, ...result.inventory }
        audio.play('purchase')
        persist()
        refreshShopAndMenu()
      },
      (skinId) => {
        const next = equipSkin(inv, skinId)
        if (!next) return
        inv = { ...inv, ...next }
        audio.play('weapon-switch')
        const skin = skinById(skinId)
        if (inBattle && skin && skin.weapon === weapon.id) equipViewmodel()
        persist()
        refreshShopAndMenu()
      },
    )
    ui.labels.menuCurrency.textContent = `Валюта: ${inv.currency}`
  }
  function refreshShopAndMenu(): void {
    ui.labels.menuCurrency.textContent = `Валюта: ${inv.currency}`
    if (inShopOpen()) renderShop(currentShopWeapon)
  }
  function inShopOpen(): boolean {
    const panel = root.querySelector<HTMLElement>('[data-screen="shop"]')
    return panel !== null && !panel.classList.contains('hidden')
  }
  for (const tab of ui.shop.tabs) {
    tab.addEventListener('click', () => {
      audio.play('ui')
      renderShop(tab.dataset.weapon as WeaponId)
    })
  }
  ui.shop.openCase.addEventListener('click', () => {
    if (inv.cases <= 0) return
    const result = openCase(inv, Math.random)
    inv = { ...inv, ...result.inventory }
    audio.play('case-open')
    persist()
    renderShop(currentShopWeapon)
  })

  // ── Pause / end wiring ──
  ui.buttons.pause.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    if (!inBattle) return
    paused = true
    ui.showPause(true)
  })
  root.querySelector<HTMLButtonElement>('#btn-resume')?.addEventListener('click', () => {
    paused = false
    ui.showPause(false)
    audio.play('ui')
  })
  root.querySelector<HTMLButtonElement>('#btn-quit')?.addEventListener('click', () => {
    paused = false
    inBattle = false
    ui.showPause(false)
    audio.play('ui')
    audio.startMusic()
    ui.show('menu')
  })
  ui.end.restart.addEventListener('click', () => {
    audio.play('ui')
    startMatch(lastMapId)
  })
  ui.end.toMenu.addEventListener('click', () => {
    audio.play('ui')
    inBattle = false
    audio.startMusic()
    ui.show('menu')
  })
  let lastMapId: MapId = MAP_ORDER[0] as MapId

  // ── HUD buttons (PR #8 pattern: pointer handlers here) ──
  const press = (fn: () => void) => (e: PointerEvent) => {
    e.preventDefault()
    fn()
  }
  ui.buttons.fire.addEventListener('pointerdown', () => ui.buttons.fire.classList.add('active'))
  ui.buttons.fire.addEventListener('pointerup', () => ui.buttons.fire.classList.remove('active'))
  ui.buttons.fire.addEventListener('pointerleave', () => ui.buttons.fire.classList.remove('active'))
  ui.buttons.aim.addEventListener('pointerdown', press(() => ui.buttons.aim.classList.add('active')))
  ui.buttons.aim.addEventListener('pointerup', () => ui.buttons.aim.classList.remove('active'))
  ui.buttons.reload.addEventListener('pointerdown', press(() => {
    weapon = startReload(weapon, performance.now() / 1000)
    audio.play('reload')
  }))
  ui.buttons.jump.addEventListener('pointerdown', press(() => {
    player = jump(player)
  }))
  ui.buttons.crouch.addEventListener('pointerdown', press(() => {
    player = setCrouch(player, true)
    ui.buttons.crouch.classList.add('active')
  }))
  ui.buttons.crouch.addEventListener('pointerup', () => {
    player = setCrouch(player, false)
    ui.buttons.crouch.classList.remove('active')
  })
  ui.buttons.nextWeapon.addEventListener('pointerdown', press(() => {
    weapon = nextWeapon(weapon, performance.now() / 1000)
    equipViewmodel()
    audio.play('weapon-switch')
  }))

  // ── Zone pointers: left half move, right half aim ──
  const touch = new FpsTouchController({ onLook: () => {} })
  canvas.addEventListener('pointerdown', (e) => {
    audio.unlock()
    if (!inBattle) return
    touch.pointerDown(e.pointerId, e.clientX, e.clientY, zoneForPointer(window.innerWidth, e.clientX))
  })
  canvas.addEventListener('pointermove', (e) => touch.pointerMove(e.pointerId, e.clientX, e.clientY))
  const up = (e: PointerEvent): void => touch.pointerUp(e.pointerId)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)

  const resize = (): void => {
    const w = window.innerWidth
    const h = window.innerHeight
    renderer.setSize(w, h)
    composer.setSize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  window.addEventListener('resize', resize)

  // ── Lights + post-processing: needed by the very first resize() and frame ──
  const composer: SceneComposer = createSceneComposer(renderer, scene, camera, profile)
  const sun = new THREE.DirectionalLight(0xfff2dd, 2.2)
  sun.position.set(12, 18, 8)
  sun.castShadow = profile.ssao
  sun.shadow.mapSize.set(1024, 1024)
  scene.add(sun)
  scene.add(new THREE.AmbientLight(0x40485f, 1.2))

  // ── Provisional hit-scan: center-screen ray vs soldier hit spheres ──
  function fireShot(): void {
    const shot = tryFire(weapon, performance.now() / 1000)
    if (!shot) return
    weapon = shot
    audio.play('attack')
    if (!map) return
    camera.getWorldDirection(raycaster.ray.direction)
    raycaster.ray.origin.set(camera.position.x, camera.position.y, camera.position.z)
    const origin = { x: camera.position.x, y: camera.position.y, z: camera.position.z }
    const dir = { x: raycaster.ray.direction.x, y: raycaster.ray.direction.y, z: raycaster.ray.direction.z }
    const picked = pickSoldierBot(enemies, origin, dir, MAX_SHOT_DISTANCE)
    // Recover the enriched bot (with its match index) by identity.
    const target = picked ? enemies.find((b) => b.id === picked.id) : undefined
    if (!target) return
    // Headshot: closest approach of the ray to the bot's head sphere.
    const hx = target.pos.x - origin.x
    const hy = HEAD_HIT_HEIGHT - origin.y
    const hz = target.pos.z - origin.z
    const t = hx * dir.x + hy * dir.y + hz * dir.z
    const dx = hx - t * dir.x
    const dy = hy - t * dir.y
    const dz = hz - t * dir.z
    const headshot = t >= 0 && dx * dx + dy * dy + dz * dz <= HEAD_HIT_RADIUS * HEAD_HIT_RADIUS
    if (damageSoldierBot(target, WEAPON_DAMAGE[weapon.id])) {
      match = registerKill(match, 'alpha', headshot, true)
      match = registerBotDeath(match, target.index)
      audio.play(headshot ? 'headshot' : 'hit')
    }
  }

  // ── Frame loop ──
  let ended = false
  let last = performance.now()
  function frame(now: number): void {
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now

    if (inBattle && !paused && !ended) {
      const sens = inv.sensitivity
      const aimDelta = touch.consumeAimDelta()
      player = tickPlayer(
        player,
        { aimDelta: { x: aimDelta.x * sens, y: aimDelta.y * sens }, moveStick: touch.moveStick(), dt },
        map ? map.colliders : [],
        map ? map.def.size : 40,
      )
      weapon = tickWeapon(weapon, dt, now / 1000)

      // Match timers; bot respawn expiry revives the fallen soldier.
      const respawnBefore = [...match.botRespawnIn]
      const playerRespawnBefore = match.playerRespawnIn
      match = tickMatch(match, dt)
      match.botRespawnIn.forEach((left, i) => {
        if (left === null && respawnBefore[i] !== null) {
          const bot = enemies[i]
          if (bot) {
            reviveBot(bot)
            audio.play('respawn')
          }
        }
      })

      // Player respawn: the match timer drives it; restore vitals too.
      if (playerRespawnBefore !== null && match.playerRespawnIn === null) {
        vitals = respawn(vitals)
        const alpha = MAPS[lastMapId].alphaSpawns
        const [px, pz] = alpha[0] as [number, number]
        player = { ...player, x: px, z: pz, y: 0, vy: 0, look: { ...player.look, pitch: 0 } }
      }

      // Enemies: stage-2 FSM — patrol, spot, chase, fire at the player.
      const playerAlive = match.playerRespawnIn === null
      for (const bot of enemies) {
        const { shot } = tickSoldierBot(bot, {
          playerPos: { x: player.x, z: player.z },
          playerAlive,
          dt,
          difficulty: diffProfile,
          rand: Math.random,
          colliders: map ? map.colliders : [],
        })
        if (shot) {
          audio.play('attack')
          if (shot.hit && playerAlive) {
            vitals = takeDamage(vitals, shot.damage)
            if (!vitals.alive) match = registerPlayerDeath(match)
          }
        }
      }
      // Teammates: visual stand-ins until allied AI lands.
      for (const mate of teammates) tickBot(mate, dt)

      const held = ui.buttons.fire.classList.contains('active') && playerAlive
      if (held) fireShot()

      // Footsteps while grounded and moving.
      const stick = touch.moveStick()
      const moving = Math.abs(stick.x) + Math.abs(stick.y) > 0.2
      if (moving && player.y <= 0.01) {
        stepDistance += 6 * dt
        if (stepDistance > 2.2) {
          stepDistance = 0
          audio.play('footstep')
        }
      }

      // HUD.
      const spec = WEAPONS[weapon.id]
      ui.labels.ammo.textContent = weapon.reloading
        ? 'Перезарядка…'
        : `${weapon.ammo} / ${spec.magazineSize}`
      ui.labels.health.textContent = `${vitals.alive ? vitals.hp : 0} / ${PLAYER_MAX_HP}`
      ui.labels.score.textContent = `${match.scoreAlpha} : ${match.scoreBravo}`
      ui.labels.timer.textContent = formatTime(match.timeLeft)
      if (match.playerRespawnIn !== null) {
        ui.labels.respawn.classList.remove('hidden')
        ui.labels.respawn.textContent = `Возрождение через ${Math.ceil(match.playerRespawnIn)} с`
      } else {
        ui.labels.respawn.classList.add('hidden')
      }

      if (match.over && !ended) {
        ended = true
        inv = { ...inv, currency: inv.currency + match.currencyEarned, cases: inv.cases + match.casesEarned }
        persist()
        audio.play(match.over === 'win' ? 'victory' : 'defeat')
        ui.showEnd(match.over, match.currencyEarned, match.casesEarned, match.frags, match.headshots)
      }
    }

    updateCamera(camera, player.look, player.x, player.z)
    const eye = EYE_HEIGHT - (player.crouching ? 0.6 : 0) + player.y
    camera.position.y = match.playerRespawnIn !== null ? eye * 0.3 : eye
    if (viewmodel) {
      viewmodel.group.visible = !ended && match.playerRespawnIn === null
      viewmodel.group.rotation.x = Math.sin(now / 700) * 0.01
    }

    composer.render()
    requestAnimationFrame(frame)
  }

  // ── Assets first: the game would rather not boot than boot half-dressed ──
  const playBtn = ui.menu.querySelector<HTMLButtonElement>('#btn-play')
  if (playBtn) playBtn.disabled = true
  loadAssets((done, total) => {
    ui.labels.menuCurrency.textContent = `Загрузка бойцов… ${done}/${total}`
  })
    .then((bundle) => {
      templates = SOLDIER_MODEL_FILES.map((key) => bundle.models.get(key)).filter(
        (m): m is NonNullable<typeof m> => m !== undefined,
      )
      donorClips = [...bundle.clips.values()]
      if (!templates.length) throw new Error('Модели бойцов не загрузились')
      ui.labels.menuCurrency.textContent = `Валюта: ${inv.currency}`
      if (playBtn) playBtn.disabled = false

      resize()
      requestAnimationFrame(frame)

      // Persist on exit (the reload-survival contract).
      window.addEventListener('pagehide', persist)
      if (saved?.player) {
        player = { ...player, x: saved.player.x, z: saved.player.z, look: { ...player.look, yaw: saved.player.yaw, pitch: saved.player.pitch } }
        const savedWeapon = WEAPON_ORDER[saved.weapon]
        if (savedWeapon) weapon = { ...createWeaponState(savedWeapon), ammo: saved.ammo }
      }

      // QA hook: deterministic captures (?map=town&x=&z=&y=&yaw=).
      const params = new URLSearchParams(window.location.search)
      const qmap = params.get('map')
      if (qmap && qmap in MAPS) {
        const qx = Number(params.get('x'))
        const qz = Number(params.get('z'))
        const qy = Number(params.get('y'))
        const qyaw = Number(params.get('yaw'))
        startMatch(qmap as MapId)
        if (Number.isFinite(qx) && Number.isFinite(qz)) player = { ...player, x: qx, z: qz }
        if (Number.isFinite(qy) && qy > 0) player = { ...player, y: qy }
        if (Number.isFinite(qyaw)) player = { ...player, look: { ...player.look, yaw: qyaw } }
      }
    })
    .catch((error: unknown) => {
      // A boot failure must be visible — a dead page with a live menu is
      // the worst failure mode.
      console.error('Загрузка «Штурм» не удалась:', error)
      throw error
    })
  // Persist on exit (the reload-survival contract).
  window.addEventListener('pagehide', persist)
  if (saved?.player) {
    player = { ...player, x: saved.player.x, z: saved.player.z, look: { ...player.look, yaw: saved.player.yaw, pitch: saved.player.pitch } }
    const savedWeapon = WEAPON_ORDER[saved.weapon]
    if (savedWeapon) weapon = { ...createWeaponState(savedWeapon), ammo: saved.ammo }
  }

  // QA hook: ?map=town&x=..&z=..&y=..&yaw=.. boots straight into a match
  // at a fixed pose — deterministic map screenshots from any vantage point.
  const qa = new URLSearchParams(window.location.search)
  const qaMap = qa.get('map')
  if (qaMap && qaMap in MAPS) {
    startMatch(qaMap as MapId)
    const qx = Number(qa.get('x'))
    const qz = Number(qa.get('z'))
    const qy = Number(qa.get('y'))
    const qyaw = Number(qa.get('yaw'))
    if (Number.isFinite(qx) && Number.isFinite(qz)) player = { ...player, x: qx, z: qz }
    if (Number.isFinite(qy) && qy > 0) player = { ...player, y: qy }
    if (Number.isFinite(qyaw)) player = { ...player, look: { ...player.look, yaw: qyaw } }
  }
}

try {
  boot()
} catch (error) {
  // A boot failure must be visible — a dead page with a live menu is the worst failure mode.
  console.error('Загрузка «Штурм» не удалась:', error)
  throw error
}
