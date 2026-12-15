/**
 * Weapon state machine (spec art_08v4uNOl, Этап-0): magazine/counters only
 * — no models or ballistics yet. Pure logic, headlessly testable.
 */

export type WeaponId = 'rifle' | 'pistol' | 'sniper' | 'knife'

export interface WeaponSpec {
  id: WeaponId
  label: string
  magazineSize: number
  /** Seconds between shots while auto-firing. */
  fireInterval: number
}

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  rifle: { id: 'rifle', label: 'Автомат', magazineSize: 30, fireInterval: 0.11 },
  pistol: { id: 'pistol', label: 'Пистолет', magazineSize: 12, fireInterval: 0.25 },
  sniper: { id: 'sniper', label: 'Винтовка', magazineSize: 5, fireInterval: 1.2 },
  knife: { id: 'knife', label: 'Нож', magazineSize: 0, fireInterval: 0.5 },
}

export const WEAPON_ORDER: readonly WeaponId[] = ['rifle', 'pistol', 'sniper', 'knife']

export interface WeaponState {
  id: WeaponId
  /** Rounds left in the magazine; knife has none (0, never fires dry). */
  ammo: number
  /** Seconds until the weapon can fire again. */
  cooldown: number
  reloading: boolean
  reloadEndsAt: number
}

const RELOAD_SECONDS = 1.8

export function createWeaponState(id: WeaponId = 'rifle'): WeaponState {
  const spec = WEAPONS[id]
  return { id, ammo: spec.magazineSize, cooldown: 0, reloading: false, reloadEndsAt: 0 }
}

/** Advances cooldowns; finishes a reload whose window has elapsed. Pure. */
export function tickWeapon(state: WeaponState, dt: number, now: number): WeaponState {
  const cooldown = Math.max(0, state.cooldown - dt)
  if (state.reloading && now >= state.reloadEndsAt) {
    const spec = WEAPONS[state.id]
    return { ...state, ammo: spec.magazineSize, cooldown, reloading: false, reloadEndsAt: 0 }
  }
  return { ...state, cooldown }
}

/** Attempts one shot; null when dry, reloading or on cooldown. Pure. */
export function tryFire(state: WeaponState, _now: number): WeaponState | null {
  if (state.reloading || state.cooldown > 0) return null
  const spec = WEAPONS[state.id]
  if (spec.magazineSize === 0 || state.ammo <= 0) return null
  return {
    ...state,
    ammo: state.ammo - 1,
    cooldown: spec.fireInterval,
  }
}

/**
 * Attempts one attack: firearms route into tryFire (spends ammo), the
 * knife swings on cooldown without ever being dry. Pure.
 */
export function tryAttack(state: WeaponState, now: number): WeaponState | null {
  const spec = WEAPONS[state.id]
  if (spec.magazineSize === 0) {
    if (state.reloading || state.cooldown > 0) return null
    return { ...state, cooldown: spec.fireInterval }
  }
  return tryFire(state, now)
}

/** Starts a reload; no-op for the knife or a full magazine. Pure. */
export function startReload(state: WeaponState, now: number): WeaponState {
  const spec = WEAPONS[state.id]
  if (spec.magazineSize === 0 || state.reloading || state.ammo === spec.magazineSize) return state
  return { ...state, reloading: true, reloadEndsAt: now + RELOAD_SECONDS }
}

/** Cycles to the next weapon in order. Pure. */
export function nextWeapon(state: WeaponState, _now: number): WeaponState {
  const index = WEAPON_ORDER.indexOf(state.id)
  const nextId = WEAPON_ORDER[(index + 1) % WEAPON_ORDER.length] as WeaponId
  return createWeaponState(nextId)
}
