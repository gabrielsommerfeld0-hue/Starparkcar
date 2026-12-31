import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AssetLoader, type BuildingAssetId } from './AssetLoader';
import { CameraController } from './CameraController';
import { CollisionManager } from './CollisionManager';
import { EntranceController } from './EntranceController';
import { EnvironmentManager } from './EnvironmentManager';
import type { AssetInspectionInfo, GameState } from './GameState';
import { VehicleController } from './VehicleController';
import { VehiclePhysics } from './VehiclePhysics';

function isSoftwareRenderer(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function createSafeRenderer(antialias: boolean): THREE.WebGLRenderer {
  try {
    return new THREE.WebGLRenderer({
      antialias,
      powerPreference: 'high-performance',
    });
  } catch {
    return new THREE.WebGLRenderer({
      antialias: false,
      failIfMajorPerformanceCaveat: false,
    });
  }
}

export class SceneManager {
  private container: HTMLElement;
  private gameState: GameState;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private lastTickTime = 0;
  private isSoftwareGl: boolean;
  private isMobile: boolean;

  private assetLoader: AssetLoader;
  private collisionManager = new CollisionManager();
  private environmentManager: EnvironmentManager;
  private cameraController: CameraController;
  private vehiclePhysics: VehiclePhysics | null = null;
  private vehicleController: VehicleController | null = null;
  private entranceController: EntranceController | null = null;
  private envTexture: THREE.Texture | null = null;

  private frameId = 0;
  private disposed = false;
  private isContextLost = false;
  private resizeObserver: ResizeObserver | null = null;

  constructor(container: HTMLElement, gameState: GameState) {
    this.container = container;
    this.gameState = gameState;
    this.isMobile =
      window.matchMedia('(pointer: coarse)').matches ||
      window.innerWidth < 768;

    const initW = Math.max(
      1,
      container.clientWidth || window.innerWidth || 360,
    );
    const initH = Math.max(
      1,
      container.clientHeight || window.innerHeight || 640,
    );

    this.renderer = createSafeRenderer(!this.isMobile);
    this.isSoftwareGl = isSoftwareRenderer(this.renderer.getContext());

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl
        ? 1
        : Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.5 : 2),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(initW, initH);

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b1220);

    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environment = this.envTexture;
      pmrem.dispose();
    } catch {
      // Proceed cleanly with direct lights if PMREM fails on constrained GPUs
    }

    const aspect = initW / initH;
    this.camera = new THREE.PerspectiveCamera(54, aspect, 0.25, 320);
    this.camera.position.set(0, 3.05, 27.4);
    this.camera.lookAt(0, 1.25, 16.5);

    const maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.assetLoader = new AssetLoader(maxAnisotropy, this.isMobile);
    this.environmentManager = new EnvironmentManager(
      this.scene,
      maxAnisotropy,
      this.isSoftwareGl,
      this.isMobile,
    );
    this.cameraController = new CameraController(
      this.camera,
      this.renderer.domElement,
    );

    this.bindEvents();
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.onResize());
      this.resizeObserver.observe(this.container);
    }
    window.addEventListener('keydown', this.onGlobalKey);
    this.renderer.domElement.addEventListener(
      'webglcontextlost',
      this.onContextLost,
    );
    this.renderer.domElement.addEventListener(
      'webglcontextrestored',
      this.onContextRestored,
    );
  }

  private onResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(
      1,
      this.container.clientWidth || window.innerWidth || 360,
    );
    const h = Math.max(
      1,
      this.container.clientHeight || window.innerHeight || 640,
    );
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (!this.isContextLost) {
      this.renderer.render(this.scene, this.camera);
    }
  };

  private onGlobalKey = (e: KeyboardEvent): void => {
    const phase = this.gameState.snapshot.phase;
    if (e.code === 'KeyC' && (phase === 'playing' || phase === 'parked')) {
      this.cycleCamera();
    } else if (e.code === 'KeyR' && phase !== 'loading' && phase !== 'error') {
      this.restart();
    } else if (e.code === 'KeyP' || e.code === 'Escape') {
      if (phase === 'playing') {
        this.pause();
      } else if (phase === 'paused') {
        this.resume();
      }
    }
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    this.isContextLost = true;
  };

  private onContextRestored = (): void => {
    this.isContextLost = false;
  };

  public async initialize(): Promise<void> {
    try {
      // Stage 1 (Immediate Frame 1): Build base 3D world + playable provisional car immediately
      const doorRig = this.environmentManager.buildBaseWorld(
        this.collisionManager,
      );
      const provisionalCar = this.assetLoader.createProvisionalVehicle();

      const startX = 0;
      const startZ = 20;
      const startYaw = 0;

      this.vehiclePhysics = new VehiclePhysics({
        startX,
        startZ,
        startYaw,
        halfWidth: Math.max(0.85, provisionalCar.dimensions.x * 0.46),
        halfLength: Math.max(1.85, provisionalCar.dimensions.z * 0.47),
      });

      this.vehicleController = new VehicleController(
        provisionalCar.group,
        provisionalCar.dimensions,
        this.vehiclePhysics,
        this.isSoftwareGl,
      );
      this.scene.add(this.vehicleController.rootGroup);

      this.entranceController = new EntranceController(
        doorRig,
        this.collisionManager,
        this.gameState,
      );

      this.cameraController.skipIntro();
      this.cameraController.snapBehindVehicle(startX, startZ, startYaw);

      const inspections: AssetInspectionInfo[] = [provisionalCar.inspection];

      this.gameState.update(
        {
          phase: 'playing',
          loadProgress: 100,
          loadLabel: 'Cenário 3D pronto',
          backgroundLoadingLabel: 'Carregando carro esportivo original...',
          errorMessage: null,
          inspections,
        },
        true,
      );

      // Render Frame 1 immediately before starting async GLB downloads
      if (!this.isContextLost) {
        this.renderer.render(this.scene, this.camera);
      }

      this.lastTickTime = performance.now();
      this.scheduleNextTick();

      // Stage 2 (Non-blocking Restoration): Load original GLBs sequentially
      void this.streamOriginalAssets(inspections);
    } catch (err) {
      if (this.disposed) return;
      const msg =
        err instanceof Error
          ? err.message
          : 'Erro desconhecido ao inicializar a cena 3D.';
      this.gameState.update({ phase: 'error', errorMessage: msg }, true);
    }
  }

  private async streamOriginalAssets(
    inspections: AssetInspectionInfo[],
  ): Promise<void> {
    // 1. Restore original GLB sports car (swapping cleanly into VehicleController)
    const carAsset = await this.assetLoader.loadVehicle((_pct, label) => {
      if (!this.disposed) {
        this.gameState.update({ backgroundLoadingLabel: label });
      }
    });
    if (this.disposed) return;

    if (!carAsset.isFallback && this.vehicleController) {
      this.vehicleController.replaceCarModel(
        carAsset.group,
        carAsset.dimensions,
      );
      inspections[0] = carAsset.inspection;
      this.gameState.update({ inspections: [...inspections] }, true);
    }

    await new Promise((r) => setTimeout(r, 40));

    // 2. Restore original establishment & complementary campus wings sequentially
    const queue: { id: BuildingAssetId; label: string }[] = [
      { id: 'center', label: 'Carregando Star Park Center...' },
      { id: 'building', label: 'Carregando ala oeste...' },
      { id: 'exterior', label: 'Carregando ala leste...' },
    ];

    for (const item of queue) {
      if (this.disposed) return;
      this.gameState.update({ backgroundLoadingLabel: item.label }, true);

      const asset = await this.assetLoader.loadBuilding(item.id);
      if (this.disposed) return;

      this.environmentManager.attachCampusBuilding(
        item.id,
        asset.group,
        asset.dimensions,
        this.collisionManager,
      );
      inspections.push(asset.inspection);
      this.gameState.update({ inspections: [...inspections] }, true);

      await new Promise((r) => setTimeout(r, 40));
    }

    if (!this.disposed) {
      this.gameState.update({ backgroundLoadingLabel: null }, true);
    }
  }

  private scheduleNextTick(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const dt = Math.min((now - this.lastTickTime) / 1000, 0.1);
    this.lastTickTime = now;
    const phase = this.gameState.snapshot.phase;

    if (
      this.vehiclePhysics &&
      this.vehicleController &&
      this.entranceController
    ) {
      if (phase === 'intro') {
        const done = this.cameraController.updateIntro(
          dt,
          this.vehiclePhysics.x,
          this.vehiclePhysics.z,
          this.vehiclePhysics.yaw,
        );
        if (done) {
          this.gameState.setPhase('playing');
        }
      } else if (phase === 'playing' || phase === 'parked') {
        const allowDrive = phase === 'playing';
        this.vehicleController.update(
          dt,
          this.collisionManager,
          this.gameState,
          allowDrive,
        );
        this.entranceController.update(
          dt,
          this.vehiclePhysics.x,
          this.vehiclePhysics.z,
          this.vehiclePhysics.speed,
        );

        const inside = this.entranceController.isInsideBuilding(
          this.vehiclePhysics.x,
          this.vehiclePhysics.z,
        );
        this.cameraController.updateChase(
          dt,
          this.vehiclePhysics.x,
          this.vehiclePhysics.z,
          this.vehiclePhysics.yaw,
          this.vehiclePhysics.speed,
          this.vehiclePhysics.steerAngle,
          this.gameState.snapshot.cameraMode,
          inside,
          this.collisionManager.getCameraOccluders(),
        );
      }
    }

    if (!this.isContextLost) {
      this.renderer.render(this.scene, this.camera);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public skipIntro(): void {
    if (this.gameState.snapshot.phase !== 'intro') return;
    this.cameraController.skipIntro();
    if (this.vehiclePhysics) {
      this.cameraController.snapBehindVehicle(
        this.vehiclePhysics.x,
        this.vehiclePhysics.z,
        this.vehiclePhysics.yaw,
      );
    }
    this.gameState.setPhase('playing');
  }

  public setTouchControl(
    control: 'throttle' | 'brakeOrReverse' | 'steerLeft' | 'steerRight',
    active: boolean,
  ): void {
    this.vehicleController?.setTouchControl(control, active);
  }

  public cycleCamera(): void {
    this.gameState.cycleCameraMode();
  }

  public pause(): void {
    if (this.gameState.snapshot.phase === 'playing') {
      this.vehicleController?.resetTouchInputs();
      this.gameState.setPhase('paused');
    }
  }

  public resume(): void {
    if (this.gameState.snapshot.phase === 'paused') {
      this.lastTickTime = performance.now();
      this.gameState.setPhase('playing');
    }
  }

  public restart(): void {
    if (!this.vehicleController || !this.vehiclePhysics) return;
    this.vehicleController.reset();
    this.entranceController?.reset();
    this.gameState.resetTelemetry();
    this.cameraController.snapBehindVehicle(
      this.vehiclePhysics.x,
      this.vehiclePhysics.z,
      this.vehiclePhysics.yaw,
    );
    this.gameState.setPhase('playing');
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onResize);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    window.removeEventListener('keydown', this.onGlobalKey);
    this.renderer.domElement.removeEventListener(
      'webglcontextlost',
      this.onContextLost,
    );
    this.renderer.domElement.removeEventListener(
      'webglcontextrestored',
      this.onContextRestored,
    );

    this.cameraController.dispose();
    this.vehicleController?.dispose();
    this.environmentManager.dispose();
    this.assetLoader.dispose();
    this.envTexture?.dispose();
    this.collisionManager.clear();

    this.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material];
        mats.forEach((m) => m?.dispose());
      }
    });

    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
