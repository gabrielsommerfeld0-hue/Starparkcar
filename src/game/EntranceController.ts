import * as THREE from 'three';
import type { CollisionManager } from './CollisionManager';
import type { DoorRig } from './EnvironmentManager';
import type { DoorState, GameState, ObjectiveStage } from './GameState';

const COLOR_CLOSED = new THREE.Color(0xf59e0b);
const COLOR_OPENING = new THREE.Color(0x38bdf8);
const COLOR_OPEN = new THREE.Color(0x22c55e);

export class EntranceController {
  private doorRig: DoorRig;
  private collisionManager: CollisionManager;
  private gameState: GameState;

  private openRatio = 0; // 0 = closed, 1 = fully open
  private doorState: DoorState = 'closed';
  private parkHoldTimer = 0;
  private pulseTime = 0;

  // Spatial constants matching EnvironmentManager
  private readonly doorZ = -20.0;
  private readonly bayCenterZ = -34.5;
  private readonly closedDoorOffsetX = 1.92;
  private readonly openDoorOffsetX = 5.65;

  constructor(
    doorRig: DoorRig,
    collisionManager: CollisionManager,
    gameState: GameState,
  ) {
    this.doorRig = doorRig;
    this.collisionManager = collisionManager;
    this.gameState = gameState;
  }

  public reset(): void {
    this.openRatio = 0;
    this.doorState = 'closed';
    this.parkHoldTimer = 0;
    this.collisionManager.setColliderEnabled('entrance_door', true);
    this.applyDoorVisuals(0);
  }

  public isInsideBuilding(carX: number, carZ: number): boolean {
    return Math.abs(carX) < 10.2 && carZ < -19.5 && carZ > -44.5;
  }

  public update(
    dt: number,
    carX: number,
    carZ: number,
    carSpeed: number,
  ): void {
    this.pulseTime += dt;

    // 1. Proximity trigger around entrance portal (z: -30 to -7.5, |x| < 7.5)
    const inTriggerZone =
      Math.abs(carX) < 7.5 && carZ <= -7.5 && carZ >= -31.0;

    const targetRatio = inTriggerZone ? 1 : 0;
    this.openRatio = THREE.MathUtils.damp(this.openRatio, targetRatio, 4.5, dt);

    if (targetRatio > 0.5) {
      if (this.openRatio >= 0.85) {
        this.doorState = 'open';
      } else {
        this.doorState = 'opening';
      }
    } else {
      if (this.openRatio <= 0.05) {
        this.doorState = 'closed';
      } else {
        this.doorState = 'closing';
      }
    }

    // Unlock passage collider once doors open enough for the sports car
    const passageOpen = this.openRatio > 0.72;
    this.collisionManager.setColliderEnabled('entrance_door', !passageOpen);

    this.applyDoorVisuals(dt);

    // 2. Check parking zone inside Star Park Showroom Bay (up to wheel stop)
    const inParkingBay =
      Math.abs(carX) < 2.25 && carZ <= -29.5 && carZ >= -39.8;

    const currentPhase = this.gameState.snapshot.phase;
    if (inParkingBay && Math.abs(carSpeed) < 0.75) {
      this.parkHoldTimer += dt;
      if (this.parkHoldTimer >= 0.35 && currentPhase === 'playing') {
        this.gameState.update(
          {
            phase: 'parked',
            gear: 'P',
            vehicleStatus: 'Estacionado',
            objectiveStage: 'completed',
            objectiveText: 'Estacionado com sucesso no Star Park!',
            doorState: this.doorState,
            doorOpenRatio: this.openRatio,
            distanceToBay: 0,
          },
          true,
        );
        return;
      }
    } else {
      this.parkHoldTimer = 0;
    }

    // 3. Determine objective guidance
    let objectiveStage: ObjectiveStage = 'approach';
    let objectiveText = 'Siga pela avenida até o Star Park';

    if (currentPhase === 'parked') {
      objectiveStage = 'completed';
      objectiveText = 'Estacionado com sucesso no Star Park!';
    } else if (carZ < -20.5) {
      objectiveStage = 'park';
      objectiveText = inParkingBay
        ? 'Pare o veículo na vaga indicada'
        : 'Avance e estacione na vaga azul Star Park';
    } else if (inTriggerZone) {
      if (passageOpen) {
        objectiveStage = 'enter';
        objectiveText = 'Entrada liberada — dirija para dentro do Star Park';
      } else {
        objectiveStage = 'door_opening';
        objectiveText = 'Portas automáticas abrindo...';
      }
    }

    const distToBay = Math.max(
      0,
      Math.round(Math.hypot(carX, carZ - this.bayCenterZ)),
    );

    this.gameState.update({
      doorState: this.doorState,
      doorOpenRatio: this.openRatio,
      objectiveStage,
      objectiveText,
      distanceToBay: distToBay,
    });
  }

  private applyDoorVisuals(_dt: number): void {
    const offset = THREE.MathUtils.lerp(
      this.closedDoorOffsetX,
      this.openDoorOffsetX,
      this.openRatio,
    );
    this.doorRig.leftDoor.position.x = -offset;
    this.doorRig.rightDoor.position.x = offset;

    if (this.openRatio > 0.72) {
      this.doorRig.statusLightMat.color.copy(COLOR_OPEN);
      this.doorRig.statusLightMat.emissive.copy(COLOR_OPEN);
    } else if (this.openRatio > 0.1) {
      this.doorRig.statusLightMat.color.copy(COLOR_OPENING);
      this.doorRig.statusLightMat.emissive.copy(COLOR_OPENING);
    } else {
      this.doorRig.statusLightMat.color.copy(COLOR_CLOSED);
      this.doorRig.statusLightMat.emissive.copy(COLOR_CLOSED);
    }

    const pulse = 0.65 + 0.3 * Math.sin(this.pulseTime * 3.2);
    this.doorRig.floorChevronMat.opacity = pulse;
    this.doorRig.bayRingMat.opacity = 0.7 + 0.25 * Math.sin(this.pulseTime * 2.5);
  }
}
