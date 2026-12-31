import * as THREE from 'three';
import type { CollisionManager } from './CollisionManager';
import type { GameState } from './GameState';
import type { VehicleInputState, VehiclePhysics } from './VehiclePhysics';

export class VehicleController {
  public readonly rootGroup = new THREE.Group();
  private readonly suspensionGroup = new THREE.Group();
  private readonly brakeGlowMat: THREE.MeshBasicMaterial;
  private readonly brakeGlowLeft: THREE.Mesh;
  private readonly brakeGlowRight: THREE.Mesh;
  private readonly headlightLeft: THREE.SpotLight;
  private readonly headlightRight: THREE.SpotLight;
  private readonly contactShadow: THREE.Mesh;

  private currentCarModel: THREE.Group;
  private physics: VehiclePhysics;
  private keys = new Set<string>();
  private touchInput: VehicleInputState = {
    throttle: 0,
    brakeOrReverse: 0,
    steerLeft: 0,
    steerRight: 0,
    handbrake: false,
  };

  private onFirstInputCallback?: () => void;

  constructor(
    carModel: THREE.Group,
    carSize: THREE.Vector3,
    physics: VehiclePhysics,
    isSoftwareGl: boolean,
  ) {
    this.physics = physics;
    this.currentCarModel = carModel;
    this.rootGroup.name = 'VehicleRoot';

    // Suspension sub-group handles subtle pitch & roll without rotating nonexistent wheels
    this.suspensionGroup.add(carModel);
    this.rootGroup.add(this.suspensionGroup);

    // Ground contact shadow beneath the car
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 128;
    shadowCanvas.height = 128;
    const ctx = shadowCanvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 14, 64, 64, 62);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.34)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);

    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    });
    this.contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(carSize.x * 1.28, carSize.z * 1.18),
      shadowMat,
    );
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.y = 0.045;
    this.rootGroup.add(this.contactShadow);

    // Auxiliary taillight brake glow indicators aligned to rear lamp cluster
    this.brakeGlowMat = new THREE.MeshBasicMaterial({
      color: 0xff2b2b,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    const tailGeo = new THREE.CircleGeometry(0.11, 16);
    const rearZ = carSize.z * 0.495;
    const halfW = carSize.x * 0.31;
    const tailY = carSize.y * 0.56;

    this.brakeGlowLeft = new THREE.Mesh(tailGeo, this.brakeGlowMat);
    this.brakeGlowLeft.position.set(-halfW, tailY, rearZ);
    this.brakeGlowRight = new THREE.Mesh(tailGeo, this.brakeGlowMat);
    this.brakeGlowRight.position.set(halfW, tailY, rearZ);
    this.suspensionGroup.add(this.brakeGlowLeft, this.brakeGlowRight);

    // Subtle forward headlights illuminating the interior bay & asphalt
    const makeHeadlight = (offsetX: number) => {
      const spot = new THREE.SpotLight(
        0xf8fafc,
        isSoftwareGl ? 6 : 12,
        24,
        Math.PI / 6,
        0.55,
        1.6,
      );
      spot.position.set(offsetX, carSize.y * 0.42, -carSize.z * 0.46);
      spot.target.position.set(offsetX * 0.8, 0.1, -12);
      spot.castShadow = false;
      this.suspensionGroup.add(spot);
      this.suspensionGroup.add(spot.target);
      return spot;
    };

    this.headlightLeft = makeHeadlight(-halfW);
    this.headlightRight = makeHeadlight(halfW);

    this.bindKeyboard();
    this.syncTransform();
  }

  public replaceCarModel(
    newCarModel: THREE.Group,
    newCarSize: THREE.Vector3,
  ): void {
    const oldModel = this.currentCarModel;
    if (oldModel && oldModel !== newCarModel) {
      this.suspensionGroup.remove(oldModel);
      oldModel.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry?.dispose();
          const mats = Array.isArray(mesh.material)
            ? mesh.material
            : [mesh.material];
          mats.forEach((m) => m?.dispose());
        }
      });
    }

    this.currentCarModel = newCarModel;
    this.suspensionGroup.add(newCarModel);

    const rearZ = newCarSize.z * 0.495;
    const halfW = newCarSize.x * 0.31;
    const tailY = newCarSize.y * 0.56;
    this.brakeGlowLeft.position.set(-halfW, tailY, rearZ);
    this.brakeGlowRight.position.set(halfW, tailY, rearZ);

    this.headlightLeft.position.set(-halfW, newCarSize.y * 0.42, -newCarSize.z * 0.46);
    this.headlightRight.position.set(halfW, newCarSize.y * 0.42, -newCarSize.z * 0.46);

    this.contactShadow.geometry.dispose();
    this.contactShadow.geometry = new THREE.PlaneGeometry(
      newCarSize.x * 1.28,
      newCarSize.z * 1.18,
    );

    this.physics.setDimensions(
      Math.max(0.85, newCarSize.x * 0.46),
      Math.max(1.85, newCarSize.z * 0.47),
    );
  }

  public setOnFirstInput(cb: () => void): void {
    this.onFirstInputCallback = cb;
  }

  private bindKeyboard(): void {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        [
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight',
          'Space',
          'KeyW',
          'KeyA',
          'KeyS',
          'KeyD',
        ].includes(e.code)
      ) {
        this.keys.add(e.code);
        this.onFirstInputCallback?.();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    };
    const onBlur = () => {
      this.keys.clear();
      this.resetTouchInputs();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    this.cleanupKeyboard = () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }

  private cleanupKeyboard: () => void = () => {};

  public setTouchControl(
    control: 'throttle' | 'brakeOrReverse' | 'steerLeft' | 'steerRight',
    active: boolean,
  ): void {
    this.touchInput[control] = active ? 1 : 0;
    if (active) {
      this.onFirstInputCallback?.();
    }
  }

  public resetTouchInputs(): void {
    this.touchInput.throttle = 0;
    this.touchInput.brakeOrReverse = 0;
    this.touchInput.steerLeft = 0;
    this.touchInput.steerRight = 0;
    this.touchInput.handbrake = false;
  }

  public getCombinedInput(): VehicleInputState {
    const kbThrottle =
      this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    const kbBrake =
      this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
    const kbLeft =
      this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0;
    const kbRight =
      this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0;
    const kbHandbrake = this.keys.has('Space');

    return {
      throttle: Math.max(kbThrottle, this.touchInput.throttle),
      brakeOrReverse: Math.max(kbBrake, this.touchInput.brakeOrReverse),
      steerLeft: Math.max(kbLeft, this.touchInput.steerLeft),
      steerRight: Math.max(kbRight, this.touchInput.steerRight),
      handbrake: kbHandbrake || this.touchInput.handbrake,
    };
  }

  public update(
    dt: number,
    collisionManager: CollisionManager,
    gameState: GameState,
    allowDrive: boolean,
  ): void {
    const input = allowDrive
      ? this.getCombinedInput()
      : {
          throttle: 0,
          brakeOrReverse: 0,
          steerLeft: 0,
          steerRight: 0,
          handbrake: true,
        };

    this.physics.step(dt, input, collisionManager);
    this.syncTransform();

    // Update taillight brake intensity
    this.brakeGlowMat.opacity = this.physics.isBraking ? 0.78 : 0.0;

    if (gameState.snapshot.phase === 'playing') {
      const kmh = this.physics.getSpeedKmh();
      let vehicleStatus = 'Pronto';
      if (this.physics.isBraking && kmh > 1) {
        vehicleStatus = 'Freando';
      } else if (this.physics.gear === 'R' && kmh > 0) {
        vehicleStatus = 'Marcha à Ré';
      } else if (input.throttle > 0.1 && kmh > 1) {
        vehicleStatus = 'Acelerando';
      } else if (kmh > 1) {
        vehicleStatus = 'Em Movimento';
      }

      gameState.update({
        speedKmh: kmh,
        steerNormalized: this.physics.steerAngle,
        gear: this.physics.gear,
        vehicleStatus,
      });
    }
  }

  public syncTransform(): void {
    this.rootGroup.position.set(this.physics.x, 0.032, this.physics.z);
    this.rootGroup.rotation.y = this.physics.yaw;
    this.suspensionGroup.rotation.x = this.physics.bodyPitch;
    this.suspensionGroup.rotation.z = this.physics.bodyRoll;
  }

  public reset(): void {
    this.physics.reset();
    this.resetTouchInputs();
    this.keys.clear();
    this.syncTransform();
  }

  public dispose(): void {
    this.cleanupKeyboard();
    this.brakeGlowMat.dispose();
    this.brakeGlowLeft.geometry.dispose();
    (this.contactShadow.material as THREE.Material).dispose();
    this.contactShadow.geometry.dispose();
    this.headlightLeft.dispose();
    this.headlightRight.dispose();
  }
}
