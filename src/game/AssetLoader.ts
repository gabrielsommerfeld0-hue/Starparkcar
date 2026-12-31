import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import type { AssetInspectionInfo } from './GameState';

export const MODEL_URLS = {
  car: 'https://raw.githubusercontent.com/gabrielsommerfeld0-hue/Sportcar/main/sports_car%20(2).glb',
  center:
    'https://raw.githubusercontent.com/gabrielsommerfeld0-hue/Sportcar/main/star_park_automotive_center%20(1).glb',
  exterior:
    'https://raw.githubusercontent.com/gabrielsommerfeld0-hue/Sportcar/main/star_park_exterior.glb',
  building:
    'https://raw.githubusercontent.com/gabrielsommerfeld0-hue/Sportcar/main/star_park_building%20(2).glb',
} as const;

export type BuildingAssetId = 'center' | 'exterior' | 'building';

export interface VehicleAssetResult {
  group: THREE.Group;
  dimensions: THREE.Vector3;
  inspection: AssetInspectionInfo;
  isFallback: boolean;
}

export interface BuildingAssetResult {
  id: BuildingAssetId;
  group: THREE.Group;
  dimensions: THREE.Vector3;
  inspection: AssetInspectionInfo;
  isFallback: boolean;
}

const DRACO_LOCAL_PATH = '/draco/';
const DRACO_CDN_PATH =
  'https://www.gstatic.com/draco/versioned/decoders/1.5.7/';

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

export class AssetLoader {
  private gltfLoader: GLTFLoader;
  private dracoLoader: DRACOLoader;
  private maxAnisotropy: number;
  private isMobile: boolean;
  private usingCdnDraco = false;

  constructor(maxAnisotropy: number, isMobile = false) {
    this.maxAnisotropy = Math.max(1, maxAnisotropy);
    this.isMobile = isMobile;
    THREE.Cache.enabled = true;

    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath(DRACO_LOCAL_PATH);
    this.dracoLoader.preload();

    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.setDRACOLoader(this.dracoLoader);
  }

  private switchToCdnDraco(useJsDecoder = false): void {
    this.dracoLoader.dispose();
    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath(DRACO_CDN_PATH);
    if (useJsDecoder) {
      this.dracoLoader.setDecoderConfig({ type: 'js' });
    }
    this.dracoLoader.preload();
    this.gltfLoader.setDRACOLoader(this.dracoLoader);
    this.usingCdnDraco = true;
  }

  private loadSingleGltf(
    url: string,
    onFraction: (fraction: number) => void,
    timeoutMs: number,
  ): Promise<GLTF> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error(`Tempo limite excedido ao carregar ${url}`));
      }, timeoutMs);

      let lastPct = 0.04;
      this.gltfLoader.load(
        url,
        (gltf) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          onFraction(1);
          resolve(gltf);
        },
        (xhr) => {
          if (settled) return;
          if (xhr.lengthComputable && xhr.total > 0) {
            lastPct = Math.min(0.96, xhr.loaded / xhr.total);
          } else {
            lastPct = Math.min(0.88, lastPct + 0.04);
          }
          onFraction(lastPct);
        },
        (err) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(
            err instanceof Error
              ? err
              : new Error(`Falha ao carregar modelo (${String(err)})`),
          );
        },
      );
    });
  }

  private async loadWithRetry(
    url: string,
    onFraction: (fraction: number) => void,
    timeoutMs = 18000,
  ): Promise<GLTF> {
    try {
      return await this.loadSingleGltf(url, onFraction, timeoutMs);
    } catch (firstErr) {
      const msg =
        firstErr instanceof Error ? firstErr.message : String(firstErr);
      if (!this.usingCdnDraco) {
        const wasmBlocked = /wasm|worker|token|script|syntax|draco|decoder/i.test(
          msg,
        );
        this.switchToCdnDraco(wasmBlocked);
      }
      await yieldToMainThread();
      return await this.loadSingleGltf(url, onFraction, timeoutMs + 6000);
    }
  }

  public async loadVehicle(
    onProgress: (percent: number, label: string) => void,
  ): Promise<VehicleAssetResult> {
    onProgress(5, 'Conectando ao repositório 3D...');
    try {
      const gltf = await this.loadWithRetry(
        MODEL_URLS.car,
        (fraction) => {
          const pct = Math.round(8 + fraction * 78);
          onProgress(pct, 'Carregando veículo esportivo...');
        },
        18000,
      );

      onProgress(90, 'Preparando chassi e materiais do veículo...');
      await yieldToMainThread();

      const result = this.inspectAndNormalizeVehicle(gltf.scene);
      onProgress(100, 'Veículo pronto na pista');
      return { ...result, isFallback: false };
    } catch (err) {
      console.warn(
        'Aviso: mantendo veículo provisório devido a falha ao carregar GLB original:',
        err,
      );
      const fallback = this.createProvisionalVehicle();
      onProgress(100, 'Veículo provisório ativo');
      return { ...fallback, isFallback: true };
    }
  }

  public async loadBuilding(
    id: BuildingAssetId,
  ): Promise<BuildingAssetResult> {
    const config: Record<
      BuildingAssetId,
      { label: string; url: string; targetWidth: number; note: string }
    > = {
      center: {
        label: 'Star Park Automotive Center',
        url: MODEL_URLS.center,
        targetWidth: 36,
        note: 'Edifício principal Star Park; malha única integrada ao portal de entrada transponível.',
      },
      exterior: {
        label: 'Star Park Exterior',
        url: MODEL_URLS.exterior,
        targetWidth: 30,
        note: 'Complexo externo distinto; posicionado na ala leste sem sobreposição.',
      },
      building: {
        label: 'Star Park Building Wing',
        url: MODEL_URLS.building,
        targetWidth: 32,
        note: 'Edifício complementar distinto; posicionado na ala oeste sem sobreposição.',
      },
    };

    const meta = config[id];
    try {
      const gltf = await this.loadWithRetry(meta.url, () => {}, 35000);
      await yieldToMainThread();
      const result = this.inspectAndNormalizeBuilding(
        id,
        meta.label,
        meta.url,
        gltf.scene,
        meta.targetWidth,
        meta.note,
      );
      return { id, ...result, isFallback: false };
    } catch (err) {
      console.warn(
        `Aviso: usando edifício alternativo para "${id}" devido a falha ao carregar GLB:`,
        err,
      );
      const fallback = this.createFallbackBuilding(
        id,
        meta.label,
        meta.url,
        meta.targetWidth,
      );
      return { id, ...fallback, isFallback: true };
    }
  }

  private configureMaterials(
    root: THREE.Object3D,
    castShadow: boolean,
    receiveShadow: boolean,
  ): { meshCount: number; materialCount: number; triangleCount: number } {
    let meshCount = 0;
    let triangleCount = 0;
    const materials = new Set<THREE.Material>();

    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        meshCount++;
        mesh.castShadow = castShadow;
        mesh.receiveShadow = receiveShadow;

        const geom = mesh.geometry;
        if (geom) {
          if (geom.index) {
            triangleCount += geom.index.count / 3;
          } else if (geom.attributes.position) {
            triangleCount += geom.attributes.position.count / 3;
          }
        }

        const mats = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material];
        mats.forEach((mat) => {
          if (!mat) return;
          materials.add(mat);
          if (mat instanceof THREE.MeshStandardMaterial) {
            mat.envMapIntensity = 1.05;
            const aniso = this.isMobile
              ? Math.min(2, this.maxAnisotropy)
              : this.maxAnisotropy;
            if (mat.map) {
              mat.map.colorSpace = THREE.SRGBColorSpace;
              mat.map.anisotropy = aniso;
              mat.map.needsUpdate = true;
            }
            if (mat.emissiveMap) {
              mat.emissiveMap.colorSpace = THREE.SRGBColorSpace;
              mat.emissiveMap.anisotropy = aniso;
            }
            if (mat.normalMap) mat.normalMap.anisotropy = aniso;
            if (mat.roughnessMap) mat.roughnessMap.anisotropy = aniso;
            mat.needsUpdate = true;
          }
        });
      }
    });

    return {
      meshCount,
      materialCount: materials.size,
      triangleCount: Math.round(triangleCount),
    };
  }

  /**
   * Filters a merged multi-view BufferGeometry to keep only triangles inside a target 3D region
   * and compacts vertex attributes so computeBoundingBox() is exact.
   */
  private extractGeometryRegion(
    geometry: THREE.BufferGeometry,
    bounds: {
      minX: number;
      maxX: number;
      minY: number;
      maxY: number;
      minZ: number;
      maxZ: number;
    },
  ): THREE.BufferGeometry | null {
    const pos = geometry.attributes.position;
    if (!pos) return null;

    const index = geometry.index;
    const triCount = index ? index.count / 3 : pos.count / 3;

    const inBounds = (idx: number) => {
      const x = pos.getX(idx);
      const y = pos.getY(idx);
      const z = pos.getZ(idx);
      return (
        x >= bounds.minX &&
        x <= bounds.maxX &&
        y >= bounds.minY &&
        y <= bounds.maxY &&
        z >= bounds.minZ &&
        z <= bounds.maxZ
      );
    };

    const remap = new Map<number, number>();
    const keptOldVerts: number[] = [];
    const newIndices: number[] = [];

    const mapVertex = (oldIdx: number) => {
      let newIdx = remap.get(oldIdx);
      if (newIdx === undefined) {
        newIdx = keptOldVerts.length;
        remap.set(oldIdx, newIdx);
        keptOldVerts.push(oldIdx);
      }
      return newIdx;
    };

    for (let t = 0; t < triCount; t++) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      if (inBounds(i0) && inBounds(i1) && inBounds(i2)) {
        newIndices.push(mapVertex(i0), mapVertex(i1), mapVertex(i2));
      }
    }

    if (newIndices.length < 300) return null;

    const out = new THREE.BufferGeometry();
    const vertCount = keptOldVerts.length;
    for (const attrName of Object.keys(geometry.attributes)) {
      const src = geometry.attributes[attrName];
      const itemSize = src.itemSize;
      const dstArray = new Float32Array(vertCount * itemSize);
      for (let v = 0; v < vertCount; v++) {
        const oldIdx = keptOldVerts[v];
        for (let k = 0; k < itemSize; k++) {
          dstArray[v * itemSize + k] = src.array[oldIdx * itemSize + k];
        }
      }
      out.setAttribute(
        attrName,
        new THREE.BufferAttribute(dstArray, itemSize, src.normalized),
      );
    }
    out.setIndex(newIndices);
    out.computeBoundingBox();
    out.computeBoundingSphere();
    return out;
  }

  /**
   * Inspects the sports car GLB:
   * - Measures raw Box3
   * - Isolates the clean primary 3D car cluster when the GLB contains stacked multi-view sheets
   * - Aligns front of vehicle to local -Z (Three.js standard forward)
   * - Grounds bottom-center at y = 0 and scales to realistic sports car proportions
   */
  private inspectAndNormalizeVehicle(rawModel: THREE.Object3D): {
    group: THREE.Group;
    dimensions: THREE.Vector3;
    inspection: AssetInspectionInfo;
  } {
    rawModel.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(rawModel);
    const rawSize = rawBox.getSize(new THREE.Vector3());
    const rawCenter = rawBox.getCenter(new THREE.Vector3());

    // Extract the single straight-aligned red sports coupe cluster (col0 in mid band)
    let extractedCluster = false;
    rawModel.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const filtered = this.extractGeometryRegion(mesh.geometry, {
          minX: -0.116,
          maxX: -0.06,
          minY: -0.0175,
          maxY: 0.023,
          minZ: -0.065,
          maxZ: 0.01,
        });
        if (filtered) {
          mesh.geometry.dispose();
          mesh.geometry = filtered;
          extractedCluster = true;
        }
      }
    });

    const stats = this.configureMaterials(rawModel, true, true);
    rawModel.updateMatrixWorld(true);

    const clusterBox = new THREE.Box3().setFromObject(rawModel);
    const clusterCenter = clusterBox.getCenter(new THREE.Vector3());
    const clusterSize = clusterBox.getSize(new THREE.Vector3());

    // In col0, nose already faces -Z and rear taillights face +Z
    const rotY = extractedCluster ? 0 : Math.PI / 2;
    const detectedFrontAxis = extractedCluster
      ? '-Z do cluster isolado (alinhado para frente)'
      : '+X (rodado +90° para -Z)';

    const targetWidth = 2.15;
    const scale = extractedCluster
      ? targetWidth / Math.max(clusterSize.x, 0.001)
      : 4.6 / Math.max(clusterSize.x, clusterSize.z, 0.001);

    const innerPivot = new THREE.Group();
    rawModel.position.set(
      -clusterCenter.x,
      -clusterBox.min.y,
      -clusterCenter.z,
    );
    innerPivot.add(rawModel);
    innerPivot.rotation.y = rotY;
    if (extractedCluster) {
      innerPivot.scale.set(scale, scale * 0.85, scale * 1.48);
    } else {
      innerPivot.scale.setScalar(scale);
    }

    const normalizedGroup = new THREE.Group();
    normalizedGroup.name = 'SportsCarModel';
    normalizedGroup.add(innerPivot);
    normalizedGroup.updateMatrixWorld(true);

    const finalBox = new THREE.Box3().setFromObject(normalizedGroup);
    const finalSize = finalBox.getSize(new THREE.Vector3());

    if (Math.abs(finalBox.min.y) > 0.0001) {
      innerPivot.position.y -= finalBox.min.y;
    }

    const inspection: AssetInspectionInfo = {
      id: 'car',
      label: 'Veículo Esportivo (sports_car)',
      url: MODEL_URLS.car,
      rawSize: {
        x: Number(rawSize.x.toFixed(4)),
        y: Number(rawSize.y.toFixed(4)),
        z: Number(rawSize.z.toFixed(4)),
      },
      scaledSize: {
        x: Number(finalSize.x.toFixed(2)),
        y: Number(finalSize.y.toFixed(2)),
        z: Number(finalSize.z.toFixed(2)),
      },
      rawCenter: {
        x: Number(rawCenter.x.toFixed(4)),
        y: Number(rawCenter.y.toFixed(4)),
        z: Number(rawCenter.z.toFixed(4)),
      },
      ...stats,
      detectedFrontAxis,
      note: 'Malha principal do cupê esportivo isolada do sheet original, alinhada ao eixo frontal -Z e apoiada em y = 0.',
    };

    return { group: normalizedGroup, dimensions: finalSize, inspection };
  }

  private inspectAndNormalizeBuilding(
    id: BuildingAssetId,
    label: string,
    url: string,
    rawModel: THREE.Object3D,
    targetWidth: number,
    note: string,
  ): {
    group: THREE.Group;
    dimensions: THREE.Vector3;
    inspection: AssetInspectionInfo;
  } {
    const stats = this.configureMaterials(rawModel, false, true);
    rawModel.updateMatrixWorld(true);

    const rawBox = new THREE.Box3().setFromObject(rawModel);
    const rawSize = rawBox.getSize(new THREE.Vector3());
    const rawCenter = rawBox.getCenter(new THREE.Vector3());

    const horizontalMax = Math.max(rawSize.x, rawSize.z, 0.0001);
    const scale = targetWidth / horizontalMax;

    rawModel.position.set(-rawCenter.x, -rawBox.min.y, -rawCenter.z);

    const group = new THREE.Group();
    group.name = `Building_${id}`;
    const inner = new THREE.Group();
    inner.add(rawModel);
    inner.scale.setScalar(scale);
    group.add(inner);
    group.updateMatrixWorld(true);

    const finalBox = new THREE.Box3().setFromObject(group);
    const finalSize = finalBox.getSize(new THREE.Vector3());

    const inspection: AssetInspectionInfo = {
      id,
      label,
      url,
      rawSize: {
        x: Number(rawSize.x.toFixed(4)),
        y: Number(rawSize.y.toFixed(4)),
        z: Number(rawSize.z.toFixed(4)),
      },
      scaledSize: {
        x: Number(finalSize.x.toFixed(2)),
        y: Number(finalSize.y.toFixed(2)),
        z: Number(finalSize.z.toFixed(2)),
      },
      rawCenter: {
        x: Number(rawCenter.x.toFixed(4)),
        y: Number(rawCenter.y.toFixed(4)),
        z: Number(rawCenter.z.toFixed(4)),
      },
      ...stats,
      detectedFrontAxis: '+Z (fachada principal)',
      note,
    };

    return { group, dimensions: finalSize, inspection };
  }

  /**
   * Instant provisional sports coupe used on Frame 1 before the original GLB completes streaming
   * (or retained seamlessly if offline). Grounded at y = 0, front facing -Z.
   */
  public createProvisionalVehicle(): {
    group: THREE.Group;
    dimensions: THREE.Vector3;
    inspection: AssetInspectionInfo;
  } {
    const group = new THREE.Group();
    group.name = 'SportsCarFallback';

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xc81e1e,
      roughness: 0.25,
      metalness: 0.72,
    });
    const cabinMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.12,
      metalness: 0.85,
    });
    const tireMat = new THREE.MeshStandardMaterial({
      color: 0x16191f,
      roughness: 0.85,
      metalness: 0.1,
    });
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.22,
      metalness: 0.9,
    });

    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(2.05, 0.56, 4.55),
      bodyMat,
    );
    chassis.position.set(0, 0.52, 0);
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    group.add(chassis);

    const hoodSlope = new THREE.Mesh(
      new THREE.BoxGeometry(1.94, 0.24, 1.5),
      bodyMat,
    );
    hoodSlope.position.set(0, 0.74, -1.35);
    hoodSlope.rotation.x = 0.09;
    hoodSlope.castShadow = true;
    group.add(hoodSlope);

    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.66, 0.52, 2.05),
      cabinMat,
    );
    cabin.position.set(0, 1.02, 0.22);
    cabin.castShadow = true;
    group.add(cabin);

    const spoiler = new THREE.Mesh(
      new THREE.BoxGeometry(1.96, 0.08, 0.36),
      bodyMat,
    );
    spoiler.position.set(0, 1.02, 2.05);
    spoiler.castShadow = true;
    group.add(spoiler);

    const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 18);
    wheelGeo.rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.29, 12);
    rimGeo.rotateZ(Math.PI / 2);

    const wheelCoords: [number, number][] = [
      [-0.96, -1.42],
      [0.96, -1.42],
      [-0.96, 1.42],
      [0.96, 1.42],
    ];
    for (const [wx, wz] of wheelCoords) {
      const tire = new THREE.Mesh(wheelGeo, tireMat);
      tire.position.set(wx, 0.36, wz);
      tire.castShadow = true;
      const rim = new THREE.Mesh(rimGeo, rimMat);
      rim.position.set(wx, 0.36, wz);
      group.add(tire, rim);
    }

    group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(group);
    const size = box.getSize(new THREE.Vector3());

    return {
      group,
      dimensions: size,
      inspection: {
        id: 'car',
        label: 'Veículo Esportivo (Alternativo)',
        url: MODEL_URLS.car,
        rawSize: { x: 2.1, y: 1.3, z: 4.6 },
        scaledSize: {
          x: Number(size.x.toFixed(2)),
          y: Number(size.y.toFixed(2)),
          z: Number(size.z.toFixed(2)),
        },
        rawCenter: { x: 0, y: 0.65, z: 0 },
        meshCount: 12,
        materialCount: 4,
        triangleCount: 520,
        detectedFrontAxis: '-Z (alternativo)',
        note: 'Modelo alternativo ativado após falha de rede ao baixar o GLB original.',
      },
    };
  }

  /**
   * Resilience fallback architectural wing if a campus GLB fails after retry.
   */
  private createFallbackBuilding(
    id: BuildingAssetId,
    label: string,
    url: string,
    targetWidth: number,
  ): {
    group: THREE.Group;
    dimensions: THREE.Vector3;
    inspection: AssetInspectionInfo;
  } {
    const group = new THREE.Group();
    group.name = `BuildingFallback_${id}`;

    const w = targetWidth * 0.85;
    const h = id === 'center' ? 11.5 : 8.5;
    const d = targetWidth * 0.48;

    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0x2a3342,
      roughness: 0.72,
      metalness: 0.25,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0c4a6e,
      emissiveIntensity: 0.55,
      roughness: 0.2,
      metalness: 0.6,
    });

    const core = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), concreteMat);
    core.position.set(0, h / 2, 0);
    core.receiveShadow = true;
    group.add(core);

    const glassBand = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.9, h * 0.35, d + 0.2),
      glassMat,
    );
    glassBand.position.set(0, h * 0.55, 0);
    group.add(glassBand);

    group.updateMatrixWorld(true);
    const size = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());

    return {
      group,
      dimensions: size,
      inspection: {
        id,
        label: `${label} (Alternativo)`,
        url,
        rawSize: { x: w, y: h, z: d },
        scaledSize: {
          x: Number(size.x.toFixed(2)),
          y: Number(size.y.toFixed(2)),
          z: Number(size.z.toFixed(2)),
        },
        rawCenter: { x: 0, y: h / 2, z: 0 },
        meshCount: 2,
        materialCount: 2,
        triangleCount: 24,
        detectedFrontAxis: '+Z',
        note: 'Estrutura arquitetônica alternativa ativada após falha de rede ao baixar o GLB.',
      },
    };
  }

  public dispose(): void {
    this.dracoLoader.dispose();
  }
}
