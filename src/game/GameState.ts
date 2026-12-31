export type GamePhase =
  | 'loading'
  | 'error'
  | 'intro'
  | 'playing'
  | 'paused'
  | 'parked';

export type DoorState = 'closed' | 'opening' | 'open' | 'closing';

export type CameraMode = 'chase' | 'low' | 'hood';

export type VehicleGear = 'P' | 'N' | 'D' | 'R';

export type ObjectiveStage =
  | 'approach'
  | 'door_opening'
  | 'enter'
  | 'park'
  | 'completed';

export interface AssetInspectionInfo {
  id: 'car' | 'center' | 'exterior' | 'building';
  label: string;
  url: string;
  rawSize: { x: number; y: number; z: number };
  scaledSize: { x: number; y: number; z: number };
  rawCenter: { x: number; y: number; z: number };
  meshCount: number;
  materialCount: number;
  triangleCount: number;
  detectedFrontAxis: string;
  note: string;
}

export interface GameSnapshot {
  phase: GamePhase;
  loadProgress: number;
  loadLabel: string;
  backgroundLoadingLabel: string | null;
  errorMessage: string | null;
  speedKmh: number;
  steerNormalized: number; // -1 (left) to +1 (right)
  gear: VehicleGear;
  vehicleStatus: string;
  doorState: DoorState;
  doorOpenRatio: number; // 0..1
  objectiveStage: ObjectiveStage;
  objectiveText: string;
  cameraMode: CameraMode;
  distanceToBay: number;
  inspections: AssetInspectionInfo[];
}

type Listener = (snapshot: GameSnapshot) => void;

export class GameState {
  private state: GameSnapshot = {
    phase: 'playing',
    loadProgress: 100,
    loadLabel: 'Cenário 3D pronto',
    backgroundLoadingLabel: 'Carregando modelo 3D original do veículo...',
    errorMessage: null,
    speedKmh: 0,
    steerNormalized: 0,
    gear: 'N',
    vehicleStatus: 'Pronto',
    doorState: 'closed',
    doorOpenRatio: 0,
    objectiveStage: 'approach',
    objectiveText: 'Siga pela avenida até o Star Park',
    cameraMode: 'chase',
    distanceToBay: 55,
    inspections: [],
  };

  private listeners = new Set<Listener>();
  private lastEmitTime = 0;

  public get snapshot(): GameSnapshot {
    return this.state;
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public update(partial: Partial<GameSnapshot>, immediate = false): void {
    let changed = false;
    for (const key of Object.keys(partial) as (keyof GameSnapshot)[]) {
      if (this.state[key] !== partial[key]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;

    this.state = { ...this.state, ...partial };
    const now = performance.now();
    if (immediate || now - this.lastEmitTime >= 40) {
      this.lastEmitTime = now;
      this.emit();
    }
  }

  public flush(): void {
    this.lastEmitTime = performance.now();
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  public setPhase(phase: GamePhase): void {
    this.update({ phase }, true);
  }

  public cycleCameraMode(): CameraMode {
    const order: CameraMode[] = ['chase', 'low', 'hood'];
    const idx = order.indexOf(this.state.cameraMode);
    const next = order[(idx + 1) % order.length];
    this.update({ cameraMode: next }, true);
    return next;
  }

  public resetTelemetry(): void {
    this.update(
      {
        speedKmh: 0,
        steerNormalized: 0,
        gear: 'N',
        vehicleStatus: 'Pronto',
        doorState: 'closed',
        doorOpenRatio: 0,
        objectiveStage: 'approach',
        objectiveText: 'Siga pela avenida até o Star Park',
        distanceToBay: 55,
      },
      true,
    );
  }
}
