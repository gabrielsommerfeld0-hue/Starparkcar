import * as THREE from 'three';
import type { CollisionManager } from './CollisionManager';
import type { VehicleGear } from './GameState';

export interface VehicleInputState {
  throttle: number; // 0..1
  brakeOrReverse: number; // 0..1
  steerLeft: number; // 0..1
  steerRight: number; // 0..1
  handbrake: boolean;
}

export interface VehiclePhysicsConfig {
  startX: number;
  startZ: number;
  startYaw: number;
  halfWidth: number;
  halfLength: number;
}

export class VehiclePhysics {
  public x: number;
  public z: number;
  public yaw: number; // 0 = facing -Z
  public speed = 0; // signed longitudinal speed (m/s), + = forward, - = reverse
  public steerAngle = 0; // normalized -1..1 (negative = left, positive = right)
  public bodyPitch = 0; // radians (nose up/down)
  public bodyRoll = 0; // radians (lateral lean)
  public gear: VehicleGear = 'N';
  public isBraking = false;
  public collidedThisFrame = false;

  private readonly startConfig: VehiclePhysicsConfig;
  private readonly maxForwardSpeed = 23.0; // ~83 km/h
  private readonly maxReverseSpeed = 8.0; // ~29 km/h
  private readonly accelRate = 13.5;
  private readonly brakeDecel = 25.0;
  private readonly reverseAccel = 8.5;
  private readonly rollingDrag = 3.1;
  private readonly aeroDrag = 0.018;
  private readonly maxSteerRate = 2.25; // rad/s peak cornering angular velocity
  private reverseHoldDelay = 0;

  constructor(config: VehiclePhysicsConfig) {
    this.startConfig = { ...config };
    this.x = config.startX;
    this.z = config.startZ;
    this.yaw = config.startYaw;
  }

  public setDimensions(halfWidth: number, halfLength: number): void {
    this.startConfig.halfWidth = halfWidth;
    this.startConfig.halfLength = halfLength;
  }

  public reset(): void {
    this.x = this.startConfig.startX;
    this.z = this.startConfig.startZ;
    this.yaw = this.startConfig.startYaw;
    this.speed = 0;
    this.steerAngle = 0;
    this.bodyPitch = 0;
    this.bodyRoll = 0;
    this.gear = 'N';
    this.isBraking = false;
    this.collidedThisFrame = false;
    this.reverseHoldDelay = 0;
  }

  public step(
    dt: number,
    input: VehicleInputState,
    collisionManager: CollisionManager,
  ): void {
    const clampedDt = Math.min(dt, 0.1);
    const subSteps = Math.max(1, Math.ceil(clampedDt / 0.02));
    const h = clampedDt / subSteps;

    this.collidedThisFrame = false;

    for (let s = 0; s < subSteps; s++) {
      this.stepSingle(h, input, collisionManager);
    }
  }

  private stepSingle(
    dt: number,
    input: VehicleInputState,
    collisionManager: CollisionManager,
  ): void {
    const throttle = THREE.MathUtils.clamp(input.throttle, 0, 1);
    const brakeRev = THREE.MathUtils.clamp(input.brakeOrReverse, 0, 1);
    const targetSteer = THREE.MathUtils.clamp(
      input.steerRight - input.steerLeft,
      -1,
      1,
    );

    // Smooth steering wheel response
    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, targetSteer, 11, dt);

    let accel = 0;
    this.isBraking = false;

    if (input.handbrake) {
      this.isBraking = true;
      if (Math.abs(this.speed) > 0.2) {
        accel = -Math.sign(this.speed) * this.brakeDecel * 1.25;
      } else {
        this.speed = 0;
      }
    } else if (throttle > 0.01 && brakeRev < 0.05) {
      this.reverseHoldDelay = 0;
      if (this.speed < -0.5) {
        // Braking out of reverse
        this.isBraking = true;
        accel = this.brakeDecel * throttle;
      } else {
        // Progressive acceleration curve (stronger launch, tapering near top speed)
        const speedRatio = Math.max(0, this.speed / this.maxForwardSpeed);
        const torqueCurve = 1.15 - 0.55 * speedRatio;
        accel = this.accelRate * throttle * torqueCurve;
      }
    } else if (brakeRev > 0.01) {
      if (this.speed > 0.45) {
        // Progressive braking while moving forward
        this.isBraking = true;
        this.reverseHoldDelay = 0;
        accel = -this.brakeDecel * brakeRev;
      } else if (this.speed > -0.1 && this.reverseHoldDelay < 0.14) {
        // Brief zero-speed hold before engaging reverse gear
        this.isBraking = true;
        this.speed = 0;
        this.reverseHoldDelay += dt;
      } else {
        // Reverse gear
        const revRatio = Math.max(0, -this.speed / this.maxReverseSpeed);
        accel = -this.reverseAccel * brakeRev * (1.0 - 0.35 * revRatio);
      }
    } else {
      this.reverseHoldDelay = 0;
    }

    // Apply rolling friction + aerodynamic drag
    if (Math.abs(this.speed) > 0.01) {
      const dragForce =
        this.rollingDrag * Math.sign(this.speed) +
        this.aeroDrag * this.speed * Math.abs(this.speed);
      accel -= dragForce;
    }

    const prevSpeed = this.speed;
    this.speed += accel * dt;

    // Snap tiny crawl speeds to zero when coasting
    if (
      throttle < 0.01 &&
      brakeRev < 0.01 &&
      Math.sign(prevSpeed) !== Math.sign(this.speed)
    ) {
      this.speed = 0;
    }
    if (throttle < 0.01 && brakeRev < 0.01 && Math.abs(this.speed) < 0.08) {
      this.speed = 0;
    }

    this.speed = THREE.MathUtils.clamp(
      this.speed,
      -this.maxReverseSpeed,
      this.maxForwardSpeed,
    );

    // Speed-proportional steering: agile at low parking speeds, stable at higher speeds
    const absSpeed = Math.abs(this.speed);
    if (absSpeed > 0.12 && Math.abs(this.steerAngle) > 0.005) {
      const lowSpeedBoost = THREE.MathUtils.smoothstep(absSpeed, 0.12, 5.0);
      const highSpeedDamping = THREE.MathUtils.lerp(
        1.0,
        0.58,
        THREE.MathUtils.clamp(absSpeed / this.maxForwardSpeed, 0, 1),
      );
      const directionSign = this.speed >= 0 ? 1 : -1;
      // Left steer (steerAngle < 0) increases yaw (+CCW around Y)
      const yawDelta =
        -this.steerAngle *
        this.maxSteerRate *
        lowSpeedBoost *
        highSpeedDamping *
        directionSign *
        dt;
      this.yaw += yawDelta;
    }

    // Integrate planar movement along forward vector (-sin(yaw), -cos(yaw))
    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);

    const nextX = this.x + fwdX * this.speed * dt;
    const nextZ = this.z + fwdZ * this.speed * dt;

    const resolution = collisionManager.resolveVehicleCollision(
      nextX,
      nextZ,
      this.yaw,
      this.startConfig.halfWidth,
      this.startConfig.halfLength,
    );

    this.x = resolution.x;
    this.z = resolution.z;

    if (resolution.collided) {
      this.collidedThisFrame = true;
      // Project velocity vector onto wall tangent so vehicle slides smoothly along walls
      const vx = fwdX * this.speed;
      const vz = fwdZ * this.speed;
      const vn = vx * resolution.normalX + vz * resolution.normalZ;
      if (vn < 0) {
        // Remove inward velocity component and apply slight wall scrub
        const tx = vx - vn * resolution.normalX;
        const tz = vz - vn * resolution.normalZ;
        const projectedSpeed = tx * fwdX + tz * fwdZ;
        this.speed = projectedSpeed * 0.85;
      }
    }

    // Determine gear
    if (this.speed > 0.25) {
      this.gear = 'D';
    } else if (this.speed < -0.25) {
      this.gear = 'R';
    } else if (brakeRev > 0.05 && this.reverseHoldDelay >= 0.14) {
      this.gear = 'R';
    } else {
      this.gear = 'N';
    }

    // Visual body suspension pitch & roll
    const targetPitch =
      this.isBraking && absSpeed > 0.5
        ? -0.028 // nose dives forward
        : throttle > 0.1 && this.speed >= 0
          ? 0.022 * throttle // nose lifts subtly
          : 0;
    const lateralFactor =
      THREE.MathUtils.clamp(absSpeed / 12, 0, 1) *
      this.steerAngle *
      (this.speed >= 0 ? 1 : -1);
    const targetRoll = lateralFactor * 0.038;

    this.bodyPitch = THREE.MathUtils.damp(this.bodyPitch, targetPitch, 9, dt);
    this.bodyRoll = THREE.MathUtils.damp(this.bodyRoll, targetRoll, 9, dt);
  }

  public getSpeedKmh(): number {
    return Math.round(Math.abs(this.speed) * 3.6);
  }
}
