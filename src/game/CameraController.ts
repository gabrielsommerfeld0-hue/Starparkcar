import * as THREE from 'three';
import type { CameraMode } from './GameState';

const _targetLook = new THREE.Vector3();
const _desiredPos = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();
const _introStartPos = new THREE.Vector3(-12, 10.5, -14);
const _introEndPos = new THREE.Vector3();
const _introStartLook = new THREE.Vector3(0, 3.2, -30);
const _introEndLook = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

export class CameraController {
  private camera: THREE.PerspectiveCamera;
  private domElement: HTMLElement;
  private raycaster = new THREE.Raycaster();

  private currentPos = new THREE.Vector3(0, 4, 48);
  private currentLook = new THREE.Vector3(0, 1.2, 30);

  // Touch / mouse orbit offset around vehicle
  private userYawOffset = 0;
  private userPitchOffset = 0;
  private isDragging = false;
  private activePointerId: number | null = null;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private idleSinceDrag = 0;

  // Cinematic intro state
  private introElapsed = 0;
  private readonly introDuration = 3.4;
  private introDone = false;

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.domElement = domElement;
    this.bindPointerLook();
  }

  private bindPointerLook(): void {
    const onDown = (e: PointerEvent) => {
      if (e.target !== this.domElement) return;
      if (this.activePointerId !== null) return;
      this.activePointerId = e.pointerId;
      this.isDragging = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    };

    const onMove = (e: PointerEvent) => {
      if (!this.isDragging || e.pointerId !== this.activePointerId) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;

      this.userYawOffset = THREE.MathUtils.clamp(
        this.userYawOffset - dx * 0.0055,
        -1.05,
        1.05,
      );
      this.userPitchOffset = THREE.MathUtils.clamp(
        this.userPitchOffset + dy * 0.0035,
        -0.18,
        0.38,
      );
      this.idleSinceDrag = 0;
    };

    const onUp = (e: PointerEvent) => {
      if (e.pointerId === this.activePointerId) {
        this.isDragging = false;
        this.activePointerId = null;
      }
    };

    this.domElement.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);

    this.cleanupEvents = () => {
      this.domElement.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }

  private cleanupEvents: () => void = () => {};

  public startIntro(carX: number, carZ: number): void {
    this.introElapsed = 0;
    this.introDone = false;
    this.userYawOffset = 0;
    this.userPitchOffset = 0;
    this.currentPos.set(-14, 11.5, -10);
    this.currentLook.set(carX, 1.5, carZ - 8);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  public skipIntro(): void {
    this.introDone = true;
  }

  public snapBehindVehicle(x: number, z: number, yaw: number): void {
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    this.currentPos.set(x - fwdX * 7.4, 3.05, z - fwdZ * 7.4);
    this.currentLook.set(x + fwdX * 3.5, 1.25, z + fwdZ * 3.5);
    this.userYawOffset = 0;
    this.userPitchOffset = 0;
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  public updateIntro(
    dt: number,
    carX: number,
    carZ: number,
    carYaw: number,
  ): boolean {
    if (this.introDone) return true;

    this.introElapsed += dt;
    const t = THREE.MathUtils.clamp(this.introElapsed / this.introDuration, 0, 1);
    const ease = 1 - Math.pow(1 - t, 3);

    const fwdX = -Math.sin(carYaw);
    const fwdZ = -Math.cos(carYaw);

    // Sweep from elevated architectural Star Park reveal down behind the car
    _introEndPos.set(carX - fwdX * 7.4, 3.05, carZ - fwdZ * 7.4);

    const arcOffset = Math.sin(t * Math.PI) * 7.5;
    this.currentPos.lerpVectors(_introStartPos, _introEndPos, ease);
    this.currentPos.x += arcOffset * 0.45;

    _introEndLook.set(carX + fwdX * 4, 1.25, carZ + fwdZ * 4);
    this.currentLook.lerpVectors(_introStartLook, _introEndLook, ease);

    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);

    if (t >= 1) {
      this.introDone = true;
    }
    return this.introDone;
  }

  public updateChase(
    dt: number,
    carX: number,
    carZ: number,
    carYaw: number,
    speed: number,
    steerNormalized: number,
    mode: CameraMode,
    isInsideBuilding: boolean,
    occluders: THREE.Object3D[],
  ): void {
    if (!this.isDragging) {
      this.idleSinceDrag += dt;
      if (this.idleSinceDrag > 1.2 && Math.abs(speed) > 1.2) {
        this.userYawOffset = THREE.MathUtils.damp(this.userYawOffset, 0, 2.8, dt);
        this.userPitchOffset = THREE.MathUtils.damp(
          this.userPitchOffset,
          0,
          2.8,
          dt,
        );
      }
    }

    const absSpeed = Math.abs(speed);
    const speedFactor = THREE.MathUtils.clamp(absSpeed / 22, 0, 1);

    // Base distance & height by mode and indoor context
    let baseDist = 7.4;
    let baseHeight = 2.95;
    let lookAhead = 4.2;
    let targetFov = 54 + speedFactor * 8.5;

    if (mode === 'low') {
      baseDist = 5.9;
      baseHeight = 1.95;
      lookAhead = 5.5;
      targetFov = 58 + speedFactor * 9.0;
    } else if (mode === 'hood') {
      baseDist = -0.35;
      baseHeight = 1.48;
      lookAhead = 14.0;
      targetFov = 62 + speedFactor * 6.0;
    }

    if (isInsideBuilding && mode !== 'hood') {
      // Slightly closer & lower indoors so ceiling & walls frame cleanly
      baseDist = Math.min(baseDist, 5.7);
      baseHeight = Math.min(baseHeight, 2.35);
    }

    // Pull distance slightly in turns and at speed
    const dist =
      mode === 'hood'
        ? baseDist
        : baseDist + speedFactor * 0.9 + Math.abs(steerNormalized) * 0.45;

    const totalYaw = carYaw + (mode === 'hood' ? 0 : this.userYawOffset);
    _fwd.set(-Math.sin(totalYaw), 0, -Math.cos(totalYaw));
    _right.crossVectors(_fwd, _up).normalize();

    const lookOffsetSide = mode === 'hood' ? 0 : steerNormalized * 0.85;
    _targetLook.set(
      carX + -Math.sin(carYaw) * lookAhead + _right.x * lookOffsetSide,
      mode === 'hood' ? 1.38 : 1.3,
      carZ + -Math.cos(carYaw) * lookAhead + _right.z * lookOffsetSide,
    );

    if (mode === 'hood') {
      _desiredPos.set(
        carX + -Math.sin(carYaw) * 0.35,
        baseHeight,
        carZ + -Math.cos(carYaw) * 0.35,
      );
    } else {
      const pitchHeight = Math.sin(this.userPitchOffset) * 3.5;
      _desiredPos.set(
        carX - _fwd.x * dist,
        Math.max(1.15, baseHeight + pitchHeight),
        carZ - _fwd.z * dist,
      );

      // Wall & roof occlusion avoidance via Raycaster from car center toward desired camera
      if (occluders.length > 0) {
        _rayOrigin.set(carX, 1.25, carZ);
        _rayDir.subVectors(_desiredPos, _rayOrigin);
        const fullDist = _rayDir.length();
        if (fullDist > 0.2) {
          _rayDir.divideScalar(fullDist);
          this.raycaster.set(_rayOrigin, _rayDir);
          this.raycaster.far = fullDist;
          const hits = this.raycaster.intersectObjects(occluders, false);
          if (hits.length > 0 && hits[0].distance < fullDist) {
            const safeDist = Math.max(2.6, hits[0].distance - 0.55);
            _desiredPos.copy(_rayOrigin).addScaledVector(_rayDir, safeDist);
            _desiredPos.y = Math.max(1.2, _desiredPos.y);
          }
        }
      }
    }

    const posLambda = mode === 'hood' ? 28 : 8.5;
    const lookLambda = mode === 'hood' ? 28 : 11.5;

    this.currentPos.x = THREE.MathUtils.damp(
      this.currentPos.x,
      _desiredPos.x,
      posLambda,
      dt,
    );
    this.currentPos.y = THREE.MathUtils.damp(
      this.currentPos.y,
      _desiredPos.y,
      posLambda,
      dt,
    );
    this.currentPos.z = THREE.MathUtils.damp(
      this.currentPos.z,
      _desiredPos.z,
      posLambda,
      dt,
    );

    this.currentLook.x = THREE.MathUtils.damp(
      this.currentLook.x,
      _targetLook.x,
      lookLambda,
      dt,
    );
    this.currentLook.y = THREE.MathUtils.damp(
      this.currentLook.y,
      _targetLook.y,
      lookLambda,
      dt,
    );
    this.currentLook.z = THREE.MathUtils.damp(
      this.currentLook.z,
      _targetLook.z,
      lookLambda,
      dt,
    );

    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);

    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6, dt);
      this.camera.updateProjectionMatrix();
    }
  }

  public dispose(): void {
    this.cleanupEvents();
  }
}
