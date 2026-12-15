/**
 * «Штурм» entry point (spec art_08v4uNOl, Этап-2 боты): boots the renderer,
 * the first-person rig, the touch controller with HUD buttons, the arena
 * and the rigged AI soldier bots. The side-effect shell — DOM wiring and
 * the frame loop live here, all game math stays in the pure modules.
 */

import * as THREE from 'three'
import { createRampTexture, applySkyFog } from './engine/celShading'
import { selectPerfProfile, cappedDpr } from './engine/perfProfile'
import { createSceneComposer, type SceneComposer } from './engine/postprocessing'
import { AudioManager } from './engine/audio'
import { createArena, type Arena } from './game/arena'
import {
  createSoldierBot,
  tickSoldierBot,
  damageSoldierBot,
  pickSoldierBot,
  WEAPON_DAMAGE,
  type SoldierBot,
} from './game/soldier'
import { DIFFICULTIES, DIFFICULTY_LABELS, parseDifficulty } from './game/difficulty'
import {
  createVitals,
  takeDamage,
  tickVitals,
  isRespawnReady,
  respawn,
  SPAWN_POINT,
} from './game/playerVitals'
import { createPlayerState, tickPlayer, jump, setCrouch } from './game/player'
import { updateCamera, EYE_HEIGHT } from './game/fpsCamera'
import { FpsTouchController, zoneForPointer } from './game/touchControls'
import { createWeaponState, tickWeapon, tryFire, startReload, nextWeapon, WEAPONS, WEAPON_ORDER } from './game/weapons'
import { loadAssets, SOLDIER_MODEL_FILES } from './game/assetRegistry'
import { createUi } from './game/ui'
import { FpsSaveManager, type FpsSave } from './game/save'

/** Rigged bots cost ~1 skinned draw call per mesh — keep the crowd modest. */
const BOT_COUNT = 6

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
  const ramp = createRampTexture()
  const arena: Arena = createArena(scene, ramp)

  // Lights: a sun with shadows and ambient fill for the toon ramp.
  const sun = new THREE.DirectionalLight(0xfff2dd, 2.2)
  sun.position.set(12, 18, 8)
  sun.castShadow = profile.ssao // ssao false ⇒ mobile: skip shadow cost too
  sun.shadow.mapSize.set(1024, 1024)
  scene.add(sun)
  scene.add(new THREE.AmbientLight(0x40485f, 1.2))

  const composer: SceneComposer = createSceneComposer(renderer, scene, camera, profile)
  const audio = new AudioManager()
  const save = new FpsSaveManager()
  const ui = createUi(document.querySelector('#app') as HTMLElement)

  let player = createPlayerState()
  let vitals = createVitals()
  let weapon = createWeaponState('rifle')
  const touch = new FpsTouchController({ onLook: () => {} })

  // Difficulty from the URL (?difficulty=veteran|hardcore) — the menu of
  // stage 3/6 will take over the selector.
  const difficulty = parseDifficulty(new URLSearchParams(window.location.search).get('difficulty'))
  ui.difficultyLabel.textContent = `Сложность: ${DIFFICULTY_LABELS[difficulty]}`
  const diffProfile = DIFFICULTIES[difficulty]

  // ── HUD wiring (PR #8 pattern: inert buttons, pointer handlers here) ──
  const press = (fn: () => void) => (e: PointerEvent) => {
    e.preventDefault()
    audio.unlock()
    fn()
  }
  ui.buttons.fire.addEventListener('pointerdown', () => {
    audio.unlock()
    ui.buttons.fire.classList.add('active')
  })
  ui.buttons.fire.addEventListener('pointerup', () => ui.buttons.fire.classList.remove('active'))
  ui.buttons.fire.addEventListener('pointerleave', () => ui.buttons.fire.classList.remove('active'))
  ui.buttons.aim.addEventListener('pointerdown', press(() => ui.buttons.aim.classList.add('active')))
  ui.buttons.aim.addEventListener('pointerup', () => ui.buttons.aim.classList.remove('active'))
  ui.buttons.reload.addEventListener('pointerdown', press(() => {
    weapon = startReload(weapon, performance.now() / 1000)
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
    audio.play('weapon-switch')
  }))

  // ── Zone pointers: left half move, right half aim ──
  canvas.addEventListener('pointerdown', (e) => {
    audio.unlock()
    touch.pointerDown(e.pointerId, e.clientX, e.clientY, zoneForPointer(window.innerWidth, e.clientX))
  })
  canvas.addEventListener('pointermove', (e) => touch.pointerMove(e.pointerId, e.clientX, e.clientY))
  const up = (e: PointerEvent): void => touch.pointerUp(e.pointerId)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)

  ui.menu.querySelector('button')?.addEventListener('click', () => {
    audio.unlock()
    audio.play('ui')
    ui.showBattle()
  })

  const resize = (): void => {
    const w = window.innerWidth
    const h = window.innerHeight
    renderer.setSize(w, h)
    composer.setSize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  window.addEventListener('resize', resize)
  resize()

  const subtitle = ui.menu.querySelector('.fs-subtitle')
  const flashDamage = (): void => {
    ui.damageFlash.classList.add('show')
    window.setTimeout(() => ui.damageFlash.classList.remove('show'), 120)
  }

  // ── Assets first: the game would rather not boot than boot half-dressed ──
  if (subtitle) subtitle.textContent = 'Загрузка бойцов…'
  loadAssets((done, total) => {
    if (subtitle) subtitle.textContent = `Загрузка бойцов… ${done}/${total}`
  })
    .then((bundle) => {
      const templates = SOLDIER_MODEL_FILES.map((key) => bundle.models.get(key)).filter(
        (m): m is NonNullable<typeof m> => m !== undefined,
      )
      // Donor clips: the anim-library GLB contributes every clip by name.
      const donorClips = [...bundle.clips.values()]
      const bots: SoldierBot[] = []
      for (let i = 0; i < BOT_COUNT; i += 1) {
        const template = templates[i % Math.max(1, templates.length)]
        if (!template) throw new Error('Модели бойцов не загрузились')
        const angle = (i / BOT_COUNT) * Math.PI * 2
        const bot = createSoldierBot(
          template,
          donorClips,
          ramp,
          i,
          { x: Math.cos(angle) * 9, z: Math.sin(angle) * 9 },
          diffProfile,
        )
        scene.add(bot.root)
        bots.push(bot)
      }

      if (subtitle) subtitle.textContent = `Сложность: ${DIFFICULTY_LABELS[difficulty]}`
      const playBtn = ui.menu.querySelector('button')
      if (playBtn) (playBtn as HTMLButtonElement).disabled = false

      const shootRay = new THREE.Vector3()

      function frame(now: number): void {
        const dt = Math.min(0.1, (now - last) / 1000)
        last = now

        const aimDelta = touch.consumeAimDelta()
        player = tickPlayer(player, { aimDelta, moveStick: touch.moveStick(), dt }, arena.colliders)
        weapon = tickWeapon(weapon, dt, now / 1000)
        vitals = tickVitals(vitals, dt)

        // Respawn: full HP back at the spawn point, view reset forward.
        if (isRespawnReady(vitals)) {
          vitals = respawn(vitals)
          player = {
            ...player,
            x: SPAWN_POINT.x,
            z: SPAWN_POINT.z,
            y: 0,
            vy: 0,
            look: { ...player.look, yaw: Math.PI, pitch: 0 },
          }
          ui.deathPanel.classList.add('hidden')
        }

        // Bots: FSM tick; a fired shot either hits the player (damage +
        // flash) or whiffs — both play the shot sound.
        for (const bot of bots) {
          const { shot } = tickSoldierBot(bot, {
            playerPos: { x: player.x, z: player.z },
            playerAlive: vitals.alive,
            dt,
            difficulty: diffProfile,
            rand: Math.random,
            colliders: arena.colliders,
          })
          if (shot) {
            audio.play('attack')
            if (shot.hit) {
              vitals = takeDamage(vitals, shot.damage)
              if (!vitals.alive) ui.deathPanel.classList.remove('hidden')
              else flashDamage()
            }
          }
        }

        updateCamera(camera, player.look, player.x, player.z)
        const eye = EYE_HEIGHT - (player.crouching ? 0.6 : 0) + player.y
        camera.position.y = vitals.alive ? eye : eye * 0.3
        ui.deathPanel.querySelector<HTMLElement>('.death-subtitle')?.replaceChildren()
        if (!vitals.alive) {
          const countdown = ui.deathPanel.querySelector<HTMLElement>('.death-subtitle')
          if (countdown) countdown.textContent = `Респавн через ${Math.ceil(vitals.respawnLeft)}…`
        }

        const held = ui.buttons.fire.classList.contains('active') && vitals.alive
        if (held) {
          const shot = tryFire(weapon, now / 1000)
          if (shot) {
            weapon = shot
            audio.play('attack')
            // Hitscan: center-screen ray vs bot chest spheres.
            camera.getWorldDirection(shootRay)
            const target = pickSoldierBot(
              bots,
              { x: camera.position.x, y: camera.position.y, z: camera.position.z },
              { x: shootRay.x, y: shootRay.y, z: shootRay.z },
              60,
            )
            if (target && damageSoldierBot(target, WEAPON_DAMAGE[weapon.id])) {
              audio.play('hit') // falls back to a procedural blip if unlisted
            }
          }
        }
        const spec = WEAPONS[weapon.id]
        const ammoLabel = ui.hud.querySelector<HTMLElement>('.ammo-label')
        if (ammoLabel) {
          ammoLabel.textContent = weapon.reloading
            ? 'Перезарядка…'
            : `${weapon.ammo} / ${spec.magazineSize}`
        }
        const healthLabel = ui.hud.querySelector<HTMLElement>('.health-label')
        if (healthLabel) healthLabel.textContent = `${vitals.hp} HP`

        composer.render()
        requestAnimationFrame(frame)
      }
      let last = performance.now()
      requestAnimationFrame(frame)

      // Save on exit; load on boot (bots and difficulty are session state).
      window.addEventListener('pagehide', () => {
        save.save({
          player: { x: player.x, z: player.z, yaw: player.look.yaw, pitch: player.look.pitch },
          weapon: WEAPON_ORDER.indexOf(weapon.id),
          ammo: weapon.ammo,
        })
      })
      const saved: FpsSave | null = save.load()
      if (saved) {
        player = {
          ...player,
          x: saved.player.x,
          z: saved.player.z,
          look: { ...player.look, yaw: saved.player.yaw, pitch: saved.player.pitch },
        }
      }
    })
    .catch((err: unknown) => {
      if (subtitle) subtitle.textContent = 'Не удалось загрузить модели — обновите страницу'
      throw err
    })
}

boot()
