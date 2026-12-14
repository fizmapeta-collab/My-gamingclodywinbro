import * as THREE from 'three'
import { attachOutline, createRampTexture, createToonMaterial } from './celShading'

/** Shared cel-shading resources for a world scene. */
export class CelShadingKit {
  readonly ramp: THREE.DataTexture

  constructor() {
    this.ramp = createRampTexture()
  }

  material(color: number, emissive = 0x000000): THREE.MeshToonMaterial {
    return createToonMaterial(this.ramp, color, emissive)
  }

  outline(mesh: THREE.Mesh, thickness?: number): THREE.Mesh {
    attachOutline(mesh, thickness)
    return mesh
  }
}

/** Third-person player avatar: a stylized lighthouse keeper with a lantern staff. */
export class Player {
  readonly root: THREE.Group
  private readonly staffTip: THREE.PointLight
  private dashCooldown = 0

  constructor(kit: CelShadingKit) {
    this.root = new THREE.Group()

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 0.7, 4, 12), kit.material(0x4a7fb5))
    body.position.y = 0.9
    kit.outline(body)

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12), kit.material(0xf0d5b8))
    head.position.y = 1.65
    kit.outline(head)

    const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.9, 10), kit.material(0x2c4a6e))
    cloak.position.y = 0.75
    kit.outline(cloak)

    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.6, 8), kit.material(0x8a6a3a))
    staff.position.set(0.45, 1.0, 0.1)
    staff.rotation.z = 0.15
    kit.outline(staff)

    const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.16), kit.material(0xffd77a, 0xffaa33))
    lantern.position.set(0.55, 1.75, 0.1)
    kit.outline(lantern)

    this.staffTip = new THREE.PointLight(0xffc46b, 2.5, 12)
    this.staffTip.position.copy(lantern.position)

    this.root.add(body, head, cloak, staff, lantern, this.staffTip)
  }

  get position(): THREE.Vector3 {
    return this.root.position
  }

  tick(dt: number): void {
    this.dashCooldown = Math.max(0, this.dashCooldown - dt)
    // Lantern sway — cheap idle life.
    this.staffTip.intensity = 2.5 + Math.sin(performance.now() * 0.004) * 0.5
  }

  canDash(): boolean {
    return this.dashCooldown <= 0
  }

  startDash(): void {
    this.dashCooldown = 1.2
  }
}

/** Base enemy: a shadow guardian that chases and melees. */
export class Enemy {
  readonly root: THREE.Group
  hp: number
  readonly maxHp: number
  private attackCooldown = 0

  constructor(kit: CelShadingKit, hp = 30, color = 0x3a2a4a) {
    this.root = new THREE.Group()
    this.hp = hp
    this.maxHp = hp

    const body = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.4, 8), kit.material(color))
    body.position.y = 0.7
    kit.outline(body)

    const eye = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xff5544 }),
    )
    eye.position.set(0, 1.1, 0.35)

    this.root.add(body, eye)
  }

  tick(dt: number, playerPos: THREE.Vector3, onHitPlayer: (dmg: number) => void): void {
    this.attackCooldown = Math.max(0, this.attackCooldown - dt)
    const toPlayer = playerPos.clone().sub(this.root.position)
    const dist = toPlayer.length()
    if (dist > 1.2 && dist < 14) {
      toPlayer.normalize()
      this.root.position.addScaledVector(toPlayer, dt * 2.2)
      this.root.lookAt(playerPos.x, this.root.position.y, playerPos.z)
    }
    if (dist <= 1.4 && this.attackCooldown === 0) {
      onHitPlayer(10)
      this.attackCooldown = 1.0
    }
  }

  takeDamage(amount: number): boolean {
    this.hp -= amount
    return this.hp <= 0
  }
}

/** The chapter 1 mini-boss: Gate Warden — bigger, tougher, slower. */
export class GateWarden extends Enemy {
  constructor(kit: CelShadingKit) {
    super(kit, 120, 0x5a3a6a)
    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.08, 8, 16), kit.material(0xc9a227, 0x6b4f00))
    crown.position.y = 1.5
    crown.rotation.x = Math.PI / 2
    this.root.add(crown)
    this.root.scale.setScalar(1.8)
  }
}

/** Chapter 2 enemy: an ivy predator rooted in place that lashes at nearby players. */
export class VinePredator extends Enemy {
  constructor(kit: CelShadingKit) {
    super(kit, 40, 0x2e6b34)
    const maw = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0x88ff66 }),
    )
    maw.position.set(0, 1.15, 0.3)
    this.root.add(maw)
  }
}

/** Chapter 2 enemy: a winged shade that hovers and dives at the player. */
export class WingedShade extends Enemy {
  constructor(kit: CelShadingKit) {
    super(kit, 25, 0x413055)
    const wings = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.5), kit.material(0x6a5590, 0x241a3a))
    wings.position.y = 1.2
    wings.material.side = THREE.DoubleSide
    this.root.add(wings)
    this.root.position.y = 2.2
  }
}

/** Chapter 3 enemy: a wind-up soldier that marches toward the player. */
export class ClockworkSoldier extends Enemy {
  constructor(kit: CelShadingKit) {
    super(kit, 45, 0x8a6a2a)
    const key = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.04, 6, 12), kit.material(0xc9a227, 0x6b4f00))
    key.position.set(0, 1.45, -0.15)
    key.rotation.x = Math.PI / 2
    this.root.add(key)
  }
}

/** The chapter 2 mini-boss: the Vine Mother — a massive blooming ivy. */
export class VineMother extends Enemy {
  constructor(kit: CelShadingKit) {
    super(kit, 140, 0x1f5426)
    const bloom = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6), kit.material(0xe070a8, 0x662244))
    bloom.position.y = 1.7
    this.root.add(bloom)
    this.root.scale.setScalar(2.2)
  }
}

/** The chapter 3 boss: the Time Keeper — a brass automaton fused with the clockwork. */
export class TimeKeeper extends Enemy {
  constructor(kit: CelShadingKit) {
    super(kit, 200, 0x6a5518)
    const dial = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.09, 8, 20), kit.material(0xc9a227, 0x6b4f00))
    dial.position.y = 1.9
    dial.rotation.x = Math.PI / 2
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.6, 0.08), kit.material(0xffe9b0, 0x806020))
    hand.position.set(0, 2.1, 0.7)
    this.root.add(dial, hand)
    this.root.scale.setScalar(2.4)
  }
}

/** Ambient floating dust particles around the islands. */
export class DustParticles {
  readonly points: THREE.Points
  private readonly mat: THREE.PointsMaterial

  constructor(count = 300, spread = 40) {
    this.mat = new THREE.PointsMaterial({ color: 0xfff2cc, size: 0.12, transparent: true, opacity: 0.7 })
    const positions = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * spread
      positions[i * 3 + 1] = Math.random() * 12
      positions[i * 3 + 2] = (Math.random() - 0.5) * spread
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    this.points = new THREE.Points(geometry, this.mat)
  }

  /** Tints the dust motes to the chapter's palette. */
  setColor(hex: number): void {
    this.mat.color.setHex(hex)
  }

  tick(dt: number): void {
    this.points.rotation.y += dt * 0.02
  }
}
