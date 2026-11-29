import * as THREE from 'three/webgpu'
import { color, float, Fn, mix, sin, texture, uniform, uv, vec3, vec4 } from 'three/tsl'
import gsap from 'gsap'
import { Game } from '../Game.js'
import { Player } from '../Player.js'
import { CHECKPOINTS_CONFIG, ROAD_TRIP_STORAGE_KEY } from './checkpoints.config.js'

const BURST_PARTICLE_COUNT = 20

export class Checkpoints
{
    constructor()
    {
        this.game = Game.getInstance()

        this.items = []
        this.completedIds = new Set()
        this.activeIndex = 0
        this.triggering = false
        this.checkpointBraking = false
        this.allCompleted = false
        this.lastSaveTime = 0

        // Scratch objects for zero per-frame allocations
        this._projVec = new THREE.Vector3()
        this._tempVec = new THREE.Vector3()
        this._tempMat = new THREE.Matrix4()
        this._tempQuat = new THREE.Quaternion()
        this._tempScale = new THREE.Vector3(1, 1, 1)

        this.activePulse = uniform(0)

        this.setSounds()
        this.setSharedAssets()
        this.setBurstEffect()
        this.setDom()
        this.loadState()
        this.setItems()
        this.restorePlayerPosition()
        this.refreshStates()
        this.setMessaging()

        this.game.ticker.events.on('tick', () =>
        {
            this.update()
        }, 9)

        window.addEventListener('pagehide', () => this.saveState())
    }

    isAllowedOrigin(origin)
    {
        if(!origin)
            return false
        if(origin === window.location.origin)
            return true
        return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
    }

    getParentOrigin()
    {
        if(document.referrer)
        {
            try
            {
                const refOrigin = new URL(document.referrer).origin
                if(this.isAllowedOrigin(refOrigin))
                    return refOrigin
            }
            catch
            {
                // Fallback to same origin
            }
        }
        return window.location.origin
    }

    setSounds()
    {
        this.sounds = {}
        this.sounds.checkpoint = this.game.audio.register({
            path: 'sounds/circuit/checkpoint/Win Score 1.mp3',
            autoplay: false,
            loop: false,
            volume: 0.5,
            antiSpam: 0.2
        })
        this.sounds.finish = this.game.audio.register({
            path: 'sounds/circuit/finish/Big Win Fanfare 2.mp3',
            autoplay: false,
            loop: false,
            volume: 0.5,
            antiSpam: 0.5
        })
    }

    setSharedAssets()
    {
        this.geometries = {
            ring: new THREE.RingGeometry(2.55, 3.05, 48),
            arch: new THREE.TorusGeometry(2.9, 0.13, 12, 42, Math.PI),
            pillar: new THREE.CylinderGeometry(0.18, 0.24, 0.55, 12),
            beam: new THREE.CylinderGeometry(0.45, 2.25, 22, 24, 1, true),
            hand: new THREE.PlaneGeometry(1.45, 1.45),
            label: new THREE.PlaneGeometry(3.9, 0.96)
        }
        this.geometries.ring.rotateX(-Math.PI * 0.5)
        this.geometries.beam.translate(0, 11, 0)

        const makeSolidMaterial = (hex, intensity = 1, opacity = 1, transparent = false, pulse = false) =>
        {
            const mat = new THREE.MeshBasicNodeMaterial({
                transparent,
                depthWrite: !transparent,
                side: THREE.DoubleSide
            })
            const base = color(hex)
            if(pulse)
            {
                mat.outputNode = Fn(() =>
                {
                    const mult = float(intensity).add(this.activePulse.mul(1.1))
                    return vec4(base.mul(mult), float(opacity))
                })()
            }
            else
            {
                mat.outputNode = vec4(base.mul(intensity), float(opacity))
            }
            return mat
        }

        const makeBeamMaterial = (hex, intensity, baseOpacity, pulse = false) =>
        {
            const mat = new THREE.MeshBasicNodeMaterial({
                transparent: true,
                depthWrite: false,
                side: THREE.DoubleSide,
                blending: THREE.AdditiveBlending
            })
            const base = color(hex)
            mat.outputNode = Fn(() =>
            {
                const fade = uv().y.oneMinus().pow(2.1)
                const pulseMult = pulse ? float(1).add(this.activePulse.mul(0.35)) : float(1)
                const alpha = fade.mul(baseOpacity).mul(pulseMult)
                return vec4(base.mul(intensity), alpha)
            })()
            return mat
        }

        this.materials = {
            active: {
                ring: makeSolidMaterial('#22A89A', 3.4, 0.95, true, true),
                arch: makeSolidMaterial('#22A89A', 3.8, 1.0, false, true),
                beam: makeBeamMaterial('#22A89A', 2.4, 0.48, true)
            },
            completed: {
                ring: makeSolidMaterial('#E8B84B', 2.6, 0.9, true, false),
                arch: makeSolidMaterial('#E8B84B', 2.8, 1.0, false, false),
                beam: makeBeamMaterial('#E8B84B', 1.5, 0.14, false)
            },
            upcoming: {
                ring: makeSolidMaterial('#22A89A', 0.95, 0.35, true, false),
                arch: makeSolidMaterial('#1b6d65', 0.9, 0.45, true, false),
                beam: makeBeamMaterial('#22A89A', 0.8, 0.08, false)
            }
        }

        // Vaani hand mark texture (cropped from brand/vaani-logo.png inside a crisp circular badge)
        const handCanvas = document.createElement('canvas')
        handCanvas.width = 256
        handCanvas.height = 256
        const hCtx = handCanvas.getContext('2d')

        const drawHandBadge = (img = null) =>
        {
            hCtx.clearRect(0, 0, 256, 256)
            hCtx.save()
            hCtx.beginPath()
            hCtx.arc(128, 128, 114, 0, Math.PI * 2)
            hCtx.fillStyle = 'rgba(230, 242, 238, 0.95)'
            hCtx.fill()
            hCtx.lineWidth = 10
            hCtx.strokeStyle = '#22A89A'
            hCtx.stroke()
            if(img)
            {
                // Hand mark sits in x: 0..146 of 480x153 vaani-logo.png
                hCtx.drawImage(img, 0, 0, 146, 153, 52, 46, 152, 160)
            }
            hCtx.restore()
        }

        drawHandBadge(null)
        this.handTexture = new THREE.Texture(handCanvas)
        this.handTexture.colorSpace = THREE.SRGBColorSpace
        this.handTexture.minFilter = THREE.LinearFilter
        this.handTexture.magFilter = THREE.LinearFilter
        this.handTexture.generateMipmaps = false
        this.handTexture.needsUpdate = true

        const logoImg = new Image()
        logoImg.onload = () =>
        {
            drawHandBadge(logoImg)
            this.handTexture.needsUpdate = true
        }
        logoImg.src = 'brand/vaani-logo.png'

        this.handMaterial = new THREE.MeshBasicNodeMaterial({
            map: this.handTexture,
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide
        })
    }

    createLabelTexture(text, state = 'active')
    {
        const canvas = document.createElement('canvas')
        canvas.width = 512
        canvas.height = 128
        const ctx = canvas.getContext('2d')

        const draw = (badgeState) =>
        {
            ctx.clearRect(0, 0, 512, 128)
            const r = 34
            const x = 14
            const y = 18
            const w = 484
            const h = 92

            ctx.beginPath()
            ctx.moveTo(x + r, y)
            ctx.lineTo(x + w - r, y)
            ctx.quadraticCurveTo(x + w, y, x + w, y + r)
            ctx.lineTo(x + w, y + h - r)
            ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
            ctx.lineTo(x + r, y + h)
            ctx.quadraticCurveTo(x, y + h, x, y + h - r)
            ctx.lineTo(x, y + r)
            ctx.quadraticCurveTo(x, y, x + r, y)
            ctx.closePath()

            ctx.fillStyle = badgeState === 'completed'
                ? 'rgba(38, 31, 85, 0.92)'
                : badgeState === 'active'
                    ? 'rgba(38, 31, 85, 0.95)'
                    : 'rgba(38, 31, 85, 0.68)'
            ctx.fill()

            ctx.lineWidth = badgeState === 'active' ? 5 : 3
            ctx.strokeStyle = badgeState === 'completed'
                ? '#E8B84B'
                : badgeState === 'active'
                    ? '#22A89A'
                    : 'rgba(34, 168, 154, 0.45)'
            ctx.stroke()

            ctx.font = '700 32px "Nunito", sans-serif'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            ctx.fillStyle = badgeState === 'completed' ? '#FFE599' : '#FFFFFF'
            const display = badgeState === 'completed' ? `${text}  ✓` : text
            ctx.fillText(display, 256, 65, 444)
        }

        draw(state)

        const tex = new THREE.Texture(canvas)
        tex.colorSpace = THREE.SRGBColorSpace
        tex.minFilter = THREE.LinearFilter
        tex.magFilter = THREE.LinearFilter
        tex.generateMipmaps = false
        tex.needsUpdate = true

        return { tex, draw }
    }

    setBurstEffect()
    {
        this.burst = {
            active: false,
            progress: 0,
            origin: new THREE.Vector3(),
            velocities: []
        }

        const particleGeom = new THREE.SphereGeometry(0.16, 8, 8)
        const particleMat = new THREE.MeshBasicNodeMaterial({
            transparent: true,
            depthWrite: false
        })
        particleMat.outputNode = vec4(color('#5ff0df').mul(4.5), float(0.95))

        this.burst.mesh = new THREE.InstancedMesh(particleGeom, particleMat, BURST_PARTICLE_COUNT)
        this.burst.mesh.visible = false
        this.burst.mesh.frustumCulled = false
        this.game.scene.add(this.burst.mesh)

        for(let i = 0; i < BURST_PARTICLE_COUNT; i++)
        {
            const angle = (i / BURST_PARTICLE_COUNT) * Math.PI * 2
            const speed = 4.5 + (i % 3) * 1.8
            const up = 3.5 + (i % 4) * 1.6
            this.burst.velocities.push(new THREE.Vector3(Math.cos(angle) * speed, up, Math.sin(angle) * speed))
        }

        const shockGeom = new THREE.RingGeometry(2.4, 3.0, 48)
        shockGeom.rotateX(-Math.PI * 0.5)
        const shockMat = new THREE.MeshBasicNodeMaterial({
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide
        })
        this.burst.shockOpacity = uniform(0)
        shockMat.outputNode = vec4(color('#7ff7e8').mul(4.5), this.burst.shockOpacity)

        this.burst.shockwave = new THREE.Mesh(shockGeom, shockMat)
        this.burst.shockwave.visible = false
        this.game.scene.add(this.burst.shockwave)
    }

    triggerBurst(position)
    {
        this.burst.active = true
        this.burst.progress = 0
        this.burst.origin.copy(position)

        this.burst.mesh.visible = true
        this.burst.shockwave.visible = true
        this.burst.shockwave.position.set(position.x, position.y + 0.12, position.z)
        this.burst.shockwave.scale.setScalar(1)
        this.burst.shockOpacity.value = 1

        gsap.to(this.burst, {
            progress: 1,
            duration: 0.75,
            ease: 'power2.out',
            overwrite: true,
            onUpdate: () =>
            {
                const p = this.burst.progress
                const s = 1 - p
                this.burst.shockwave.scale.setScalar(1 + p * 2.8)
                this.burst.shockOpacity.value = (1 - p) * 0.9

                for(let i = 0; i < BURST_PARTICLE_COUNT; i++)
                {
                    const v = this.burst.velocities[i]
                    this._tempVec.set(
                        this.burst.origin.x + v.x * p,
                        this.burst.origin.y + 0.8 + v.y * p - 2.6 * p * p,
                        this.burst.origin.z + v.z * p
                    )
                    this._tempScale.setScalar(Math.max(0.01, s))
                    this._tempMat.compose(this._tempVec, this._tempQuat, this._tempScale)
                    this.burst.mesh.setMatrixAt(i, this._tempMat)
                }
                this.burst.mesh.instanceMatrix.needsUpdate = true
            },
            onComplete: () =>
            {
                this.burst.active = false
                this.burst.mesh.visible = false
                this.burst.shockwave.visible = false
            }
        })
    }

    setDom()
    {
        this.indicatorEl = this.game.domElement.querySelector('.js-checkpoint-indicator')
        this.indicatorArrowEl = this.indicatorEl?.querySelector('.js-arrow')
        this.indicatorLabelEl = this.indicatorEl?.querySelector('.js-label')
        this.indicatorDistEl = this.indicatorEl?.querySelector('.js-distance')

        this.celebrationEl = this.game.domElement.querySelector('.js-roadtrip-celebration')
        const backBtn = this.celebrationEl?.querySelector('.js-back-to-learn')
        const keepBtn = this.celebrationEl?.querySelector('.js-keep-driving')

        backBtn?.addEventListener('click', () =>
        {
            this.hideCelebration()
            if(window.parent && window.parent !== window)
                window.parent.postMessage({ type: 'vaani-drive-navigate', path: '/learn' }, this.getParentOrigin())
            else
                window.location.assign('/learn')
        })

        keepBtn?.addEventListener('click', () =>
        {
            this.hideCelebration()
        })

        const resetMenuBtn = this.game.domElement.querySelector('.js-reset-road-trip')
        resetMenuBtn?.addEventListener('click', () =>
        {
            this.resetRoadTrip()
            this.game.menu?.close()
        })
    }

    setItems()
    {
        for(const cfg of CHECKPOINTS_CONFIG)
        {
            const pos = new THREE.Vector3(cfg.position.x, cfg.position.y, cfg.position.z)

            const group = new THREE.Group()
            group.position.copy(pos)
            this.game.scene.add(group)

            const gateGroup = new THREE.Group()
            gateGroup.rotation.y = cfg.rotationY
            group.add(gateGroup)

            const ring = new THREE.Mesh(this.geometries.ring, this.materials.upcoming.ring)
            ring.position.y = 0.05
            group.add(ring)

            const arch = new THREE.Mesh(this.geometries.arch, this.materials.upcoming.arch)
            arch.position.y = 0.55
            gateGroup.add(arch)

            const pillarL = new THREE.Mesh(this.geometries.pillar, this.materials.upcoming.arch)
            pillarL.position.set(-2.9, 0.275, 0)
            gateGroup.add(pillarL)

            const pillarR = new THREE.Mesh(this.geometries.pillar, this.materials.upcoming.arch)
            pillarR.position.set(2.9, 0.275, 0)
            gateGroup.add(pillarR)

            const beam = new THREE.Mesh(this.geometries.beam, this.materials.upcoming.beam)
            beam.renderOrder = 4
            group.add(beam)

            const hand = new THREE.Mesh(this.geometries.hand, this.handMaterial)
            hand.position.y = 4.3
            hand.renderOrder = 5
            group.add(hand)

            const { tex: labelTex, draw: drawLabel } = this.createLabelTexture(cfg.label, 'upcoming')
            const labelMat = new THREE.MeshBasicNodeMaterial({
                map: labelTex,
                transparent: true,
                depthWrite: false,
                side: THREE.DoubleSide
            })
            const labelMesh = new THREE.Mesh(this.geometries.label, labelMat)
            labelMesh.position.y = 5.6
            labelMesh.renderOrder = 6
            group.add(labelMesh)

            const zone = this.game.zones.create('cylinder', pos, 3.35)

            const checkpoint = {
                ...cfg,
                position: pos,
                group,
                ring,
                arch,
                pillarL,
                pillarR,
                beam,
                hand,
                labelMesh,
                labelTex,
                drawLabel,
                labelMat,
                zone,
                state: 'upcoming',
                awaitingExit: false
            }

            zone.events.on('enter', () =>
            {
                this.onZoneEnter(checkpoint)
            })

            zone.events.on('leave', () =>
            {
                checkpoint.awaitingExit = false
            })

            this.items.push(checkpoint)
        }
    }

    loadState()
    {
        this.savedCar = null
        try
        {
            const raw = localStorage.getItem(ROAD_TRIP_STORAGE_KEY)
            if(!raw)
                return
            const data = JSON.parse(raw)
            if(Array.isArray(data.completedIds))
            {
                for(const id of data.completedIds)
                {
                    if(CHECKPOINTS_CONFIG.some(c => c.id === id))
                        this.completedIds.add(id)
                }
            }
            if(
                data.carPosition &&
                Number.isFinite(data.carPosition.x) &&
                Number.isFinite(data.carPosition.y) &&
                Number.isFinite(data.carPosition.z) &&
                Math.abs(data.carPosition.x) < 92 &&
                Math.abs(data.carPosition.z) < 92 &&
                data.carPosition.y > -2 &&
                data.carPosition.y < 30
            )
            {
                this.savedCar = {
                    position: new THREE.Vector3(data.carPosition.x, data.carPosition.y + 0.25, data.carPosition.z),
                    rotation: Number.isFinite(data.carRotation) ? data.carRotation : 0
                }
            }
        }
        catch
        {
            // Ignore malformed storage
        }
    }

    saveState()
    {
        try
        {
            const pos = this.game.physicalVehicle?.position || this.game.player?.position
            const payload = {
                completedIds: [ ...this.completedIds ],
                carPosition: pos ? { x: +pos.x.toFixed(2), y: +pos.y.toFixed(2), z: +pos.z.toFixed(2) } : null,
                carRotation: Number.isFinite(this.game.physicalVehicle?.yRotation) ? +this.game.physicalVehicle.yRotation.toFixed(3) : 0
            }
            localStorage.setItem(ROAD_TRIP_STORAGE_KEY, JSON.stringify(payload))
        }
        catch
        {
            // Storage disabled
        }
    }

    restorePlayerPosition()
    {
        if(!this.savedCar)
            return

        this.game.physicalVehicle.moveTo(this.savedCar.position, this.savedCar.rotation)
        this.game.player.position.copy(this.savedCar.position)
        this.game.player.position2.set(this.savedCar.position.x, this.savedCar.position.z)
        this.game.view.focusPoint.trackedPosition.copy(this.savedCar.position)
        this.game.view.focusPoint.position.copy(this.savedCar.position)
        this.game.view.focusPoint.smoothedPosition.copy(this.savedCar.position)
        this.game.reveal?.recenter(this.savedCar.position)
        this.game.world?.intro?.recenter(this.savedCar.position)
    }

    refreshStates()
    {
        let nextActive = -1
        for(let i = 0; i < this.items.length; i++)
        {
            const item = this.items[i]
            if(this.completedIds.has(item.id))
            {
                this.applyCheckpointVisualState(item, 'completed')
            }
            else if(nextActive === -1)
            {
                nextActive = i
                this.applyCheckpointVisualState(item, 'active')
            }
            else
            {
                this.applyCheckpointVisualState(item, 'upcoming')
            }
        }

        this.allCompleted = nextActive === -1
        this.activeIndex = this.allCompleted ? this.items.length - 1 : nextActive

        // If player spawns inside the active checkpoint, require exiting first before triggering
        const active = this.getActiveCheckpoint()
        if(active && active.zone.isIn)
            active.awaitingExit = true
    }

    applyCheckpointVisualState(item, state)
    {
        if(item.state === state)
            return
        item.state = state
        const matSet = this.materials[state]
        item.ring.material = matSet.ring
        item.arch.material = matSet.arch
        item.pillarL.material = matSet.arch
        item.pillarR.material = matSet.arch
        item.beam.material = matSet.beam
        item.beam.visible = state !== 'upcoming'
        item.drawLabel(state)
        item.labelTex.needsUpdate = true
    }

    getActiveCheckpoint()
    {
        if(this.allCompleted)
            return null
        return this.items[this.activeIndex] || null
    }

    onZoneEnter(checkpoint)
    {
        const active = this.getActiveCheckpoint()
        if(!active || checkpoint.id !== active.id)
            return
        if(this.triggering || this.game.paused || checkpoint.awaitingExit)
            return
        if(this.game.reveal && this.game.reveal.step < 2)
            return

        this.triggering = true
        this.checkpointBraking = true
        this.game.player.state = Player.STATE_LOCKED
        this.game.player.accelerating = 0
        this.game.player.boosting = 0
        this.game.player.braking = 1

        this.triggerBurst(checkpoint.position)
        this.sounds.checkpoint.play()
        this.game.title?.flash('Checkpoint reached!')

        const html = /* html */`
            <div class="top">
                <div class="title">Checkpoint reached</div>
                <div class="badge">${checkpoint.number} / ${this.items.length}</div>
            </div>
            <div class="bottom">
                <div class="description">${checkpoint.label}</div>
            </div>
        `
        this.game.notifications?.show(html, 'checkpoint', 3.2, null, `cp-${checkpoint.id}`)
        this.saveState()

        window.setTimeout(() =>
        {
            this.checkpointBraking = false
            const payload = { type: 'vaani-drive-checkpoint', levelId: checkpoint.id }

            if(window.parent && window.parent !== window)
            {
                window.parent.postMessage(payload, this.getParentOrigin())
            }
            else
            {
                console.log('[Vaani Drive standalone]', payload)
                // Allow standalone play-through when opened directly at /drive/
                this.triggering = false
                this.game.player.state = Player.STATE_DEFAULT
                this.onLevelDone(checkpoint.id, true)
            }
        }, 650)
    }

    onLevelDone(levelId, passed)
    {
        this.triggering = false
        this.checkpointBraking = false

        const target = this.items.find(item => item.id === levelId)
        if(!target)
            return

        if(passed)
        {
            this.completedIds.add(levelId)
            this.refreshStates()
            this.saveState()

            const justCompletedAll = this.allCompleted && this.completedIds.size === this.items.length
            if(justCompletedAll)
            {
                this.showCelebration()
            }
            else
            {
                const next = this.getActiveCheckpoint()
                if(next)
                {
                    const html = /* html */`
                        <div class="top">
                            <div class="title">Next stop unlocked</div>
                            <div class="badge">${next.number} / ${this.items.length}</div>
                        </div>
                        <div class="bottom">
                            <div class="description">Follow the beacon to ${next.label}</div>
                        </div>
                    `
                    this.game.notifications?.show(html, 'checkpoint', 4, null, `next-${next.id}`)
                }
            }
        }
        else
        {
            if(target.zone.isIn)
                target.awaitingExit = true

            const html = /* html */`
                <div class="top">
                    <div class="title">Lesson paused</div>
                    <div class="badge">${target.number} / ${this.items.length}</div>
                </div>
                <div class="bottom">
                    <div class="description">Drive through ${target.label} again when ready</div>
                </div>
            `
            this.game.notifications?.show(html, 'checkpoint', 3.5, null, `retry-${target.id}`)
        }
    }

    showCelebration()
    {
        this.sounds.finish.play()
        const carPos = this.game.player.position
        if(this.game.world.confetti)
        {
            this.game.world.confetti.pop(carPos)
            gsap.delayedCall(0.35, () => this.game.world.confetti.pop(carPos))
            gsap.delayedCall(0.7, () => this.game.world.confetti.pop(carPos))
        }
        this.celebrationEl?.classList.add('is-visible')
    }

    hideCelebration()
    {
        this.celebrationEl?.classList.remove('is-visible')
    }

    resetRoadTrip()
    {
        this.completedIds.clear()
        this.triggering = false
        this.checkpointBraking = false
        this.hideCelebration()
        try
        {
            localStorage.removeItem(ROAD_TRIP_STORAGE_KEY)
        }
        catch
        {
            // Ignore
        }

        for(const item of this.items)
            item.awaitingExit = false

        this.refreshStates()
        this.game.player.respawn('landing', () =>
        {
            this.saveState()
        })
    }

    setMessaging()
    {
        window.addEventListener('message', (event) =>
        {
            if(!this.isAllowedOrigin(event.origin))
                return

            const data = event.data
            if(!data || typeof data !== 'object')
                return

            if(data.type === 'vaani-drive-pause')
            {
                this.game.pauseForOverlay()
            }
            else if(data.type === 'vaani-level-done')
            {
                this.game.resumeFromOverlay()
                this.onLevelDone(data.levelId, Boolean(data.passed))
            }
            else if(data.type === 'vaani-drive-reset')
            {
                this.resetRoadTrip()
            }
        })
    }

    updateIndicator(active)
    {
        if(!this.indicatorEl)
            return

        if(!active || this.allCompleted || this.game.paused || (this.game.reveal && this.game.reveal.step < 2))
        {
            this.indicatorEl.classList.remove('is-visible')
            return
        }

        const camera = this.game.view?.camera
        if(!camera)
            return

        const dist = Math.round(Math.hypot(
            active.position.x - this.game.player.position.x,
            active.position.z - this.game.player.position.z
        ))

        this._projVec.set(active.position.x, active.position.y + 3.2, active.position.z)
        this._projVec.project(camera)

        // Flip coordinates if target is behind the camera
        if(this._projVec.z > 1)
        {
            this._projVec.x = -this._projVec.x
            this._projVec.y = -this._projVec.y
        }

        const w = this.game.viewport.width || window.innerWidth
        const h = this.game.viewport.height || window.innerHeight
        const marginX = 128
        const marginY = 58

        let sx = (this._projVec.x * 0.5 + 0.5) * w
        let sy = (-this._projVec.y * 0.5 + 0.5) * h

        const isOnScreen = this._projVec.z <= 1 && sx > marginX && sx < w - marginX && sy > marginY && sy < h - marginY

        if(isOnScreen && dist < 24)
        {
            this.indicatorEl.classList.remove('is-visible')
            return
        }

        const cx = w * 0.5
        const cy = h * 0.5
        const dx = sx - cx
        const dy = sy - cy
        const angle = Math.atan2(dy, dx)

        if(!isOnScreen)
        {
            const maxX = cx - marginX
            const maxY = cy - marginY
            const scaleX = dx !== 0 ? maxX / Math.abs(dx) : Infinity
            const scaleY = dy !== 0 ? maxY / Math.abs(dy) : Infinity
            const scale = Math.min(scaleX, scaleY, 1)
            sx = cx + dx * scale
            sy = cy + dy * scale
        }
        else
        {
            // Keep marker neatly anchored at top edge when ahead in the distance
            sy = marginY + 12
        }

        this.indicatorEl.classList.add('is-visible')
        this.indicatorEl.style.left = `${sx.toFixed(1)}px`
        this.indicatorEl.style.top = `${sy.toFixed(1)}px`
        if(this.indicatorArrowEl)
            this.indicatorArrowEl.style.transform = `rotate(${angle.toFixed(3)}rad)`
        if(this.indicatorLabelEl)
            this.indicatorLabelEl.textContent = active.label
        if(this.indicatorDistEl)
            this.indicatorDistEl.textContent = `${dist}m`
    }

    update()
    {
        const elapsed = this.game.ticker.elapsed

        // Smooth single-uniform pulse for the active checkpoint
        this.activePulse.value = Math.sin(elapsed * 3.0) * 0.5 + 0.5

        // Gentle brake damping while stopping at a checkpoint
        if(this.checkpointBraking && this.game.physicalVehicle?.chassis?.physical?.body)
        {
            const body = this.game.physicalVehicle.chassis.physical.body
            const vel = body.linvel()
            body.setLinvel({ x: vel.x * 0.84, y: vel.y, z: vel.z * 0.84 })
            const ang = body.angvel()
            body.setAngvel({ x: ang.x * 0.8, y: ang.y * 0.8, z: ang.z * 0.8 })
        }

        // Bob Vaani hand mark and billboard labels using camera quaternion (zero allocations)
        const camQuat = this.game.view?.camera?.quaternion
        for(let i = 0; i < this.items.length; i++)
        {
            const item = this.items[i]
            const bob = Math.sin(elapsed * 2.2 + i * 1.1) * 0.16
            item.hand.position.y = 4.25 + bob
            item.labelMesh.position.y = 5.55 + bob * 0.6
            if(camQuat)
            {
                item.hand.quaternion.copy(camQuat)
                item.labelMesh.quaternion.copy(camQuat)
            }
        }

        this.updateIndicator(this.getActiveCheckpoint())

        // Periodic save of car position
        if(!this.game.paused && elapsed - this.lastSaveTime > 1.5 && (!this.game.reveal || this.game.reveal.step >= 2))
        {
            this.lastSaveTime = elapsed
            this.saveState()
        }
    }
}
