/**
 * «Штурм» entry point (spec art_08v4uNOl, Этап-0): boots the renderer,
 * the first-person rig, the touch controller with HUD buttons, the arena
 * and the dummy bots. The side-effect shell — DOM wiring and the frame
 * loop live here, all game math stays in the pure modules.
 */

import * as THREE from 'three'
import { createRampTexture, applySkyFog } from './engine/celShading'
import { selectPerfProfile, cappedDpr } from './engine/perfProfile'
import { createSceneComposer, type SceneComposer } from './engine/postprocessing'
import { AudioManager } from './engine/audio'
import { createArena, type Arena } from './game/arena'
import { spawnBots, tickBot, type DummyBot } from './game/bots'
import { createPlayerState, tickPlayer, jump, setCrouch } from './game/player'
import { updateCamera, EYE_HEIGHT } from './game/fpsCamera'
import { FpsTouchController, zoneForPointer } from './game/touchControls'
import { createWeaponState, tickWeapon, tryFire, startReload, nextWeapon, WEAPONS, WEAPON_ORDER } from './game/weapons'
import { createUi } from './game/ui'
import { FpsSaveManager, type FpsSave } from './game/save'

const BOT_COUNT = 12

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
  const bots: DummyBot[] = spawnBots(scene, ramp, BOT_COUNT)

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
  let weapon = createWeaponState('rifle')
  const touch = new FpsTouchController({ onLook: () => {} })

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

  let last = performance.now()
  function frame(now: number): void {
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now

    const aimDelta = touch.consumeAimDelta()
    player = tickPlayer(player, { aimDelta, moveStick: touch.moveStick(), dt }, arena.colliders)
    weapon = tickWeapon(weapon, dt, now / 1000)

    for (const bot of bots) tickBot(bot, dt)

    updateCamera(camera, player.look, player.x, player.z)
    const eye = EYE_HEIGHT - (player.crouching ? 0.6 : 0) + player.y
    camera.position.y = eye

    const held = ui.buttons.fire.classList.contains('active')
    if (held) {
      const shot = tryFire(weapon, now / 1000)
      if (shot) {
        weapon = shot
        audio.play('attack')
      }
    }
    const spec = WEAPONS[weapon.id]
    const ammoLabel = ui.hud.querySelector<HTMLElement>('.ammo-label')
    if (ammoLabel) {
      ammoLabel.textContent = weapon.reloading
        ? 'Перезарядка…'
        : `${weapon.ammo} / ${spec.magazineSize}`
    }

    composer.render()
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)

  // Save on exit; load on boot (Этап-0: position + weapon counters only).
  window.addEventListener('pagehide', () => {
    save.save({
      player: { x: player.x, z: player.z, yaw: player.look.yaw, pitch: player.look.pitch },
      weapon: WEAPON_ORDER.indexOf(weapon.id),
      ammo: weapon.ammo,
    })
  })
  const saved: FpsSave | null = save.load()
  if (saved) {
    player = { ...player, x: saved.player.x, z: saved.player.z, look: { ...player.look, yaw: saved.player.yaw, pitch: saved.player.pitch } }
  }
}

boot()
