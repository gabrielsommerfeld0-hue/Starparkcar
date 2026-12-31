import * as THREE from 'three';

export type ColliderKind = 'wall' | 'door' | 'building' | 'curb';

export interface ColliderBox {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
  enabled: boolean;
  kind: ColliderKind;
}

export interface CollisionResolution {
  x: number;
  z: number;
  collided: boolean;
  normalX: number;
  normalZ: number;
  hitKind: ColliderKind | null;
}

export class CollisionManager {
  private colliders: Map<string, ColliderBox> = new Map();
  private cameraOccluders: THREE.Object3D[] = [];

  public clear(): void {
    this.colliders.clear();
    this.cameraOccluders = [];
  }

  public addBox(box: ColliderBox): void {
    this.colliders.set(box.id, box);
  }

  public setColliderEnabled(id: string, enabled: boolean): void {
    const col = this.colliders.get(id);
    if (col) {
      col.enabled = enabled;
    }
  }

  public addCameraOccluder(obj: THREE.Object3D): void {
    this.cameraOccluders.push(obj);
  }

  public getCameraOccluders(): THREE.Object3D[] {
    return this.cameraOccluders;
  }

  /**
   * Resolves oriented vehicle footprint against enabled AABB colliders using
   * multi-circle OBB approximation so the car slides along walls smoothly without clipping.
   */
  public resolveVehicleCollision(
    x: number,
    z: number,
    yaw: number,
    halfWidth: number,
    halfLength: number,
  ): CollisionResolution {
    let resolvedX = x;
    let resolvedZ = z;
    let collided = false;
    let outNormalX = 0;
    let outNormalZ = 0;
    let hitKind: ColliderKind | null = null;

    // Represent car footprint as 3 overlapping circles along its longitudinal axis (-Z forward)
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    // Local forward is (-sinY, -cosY)
    const fwdX = -sinY;
    const fwdZ = -cosY;
    const circleRadius = halfWidth * 0.96;
    const longitudinalOffset = Math.max(0.2, halfLength - circleRadius);
    const offsets = [-longitudinalOffset, 0, longitudinalOffset];

    for (let iter = 0; iter < 2; iter++) {
      for (const col of this.colliders.values()) {
        if (!col.enabled) continue;

        for (const off of offsets) {
          const cx = resolvedX + fwdX * off;
          const cz = resolvedZ + fwdZ * off;

          // Closest point on AABB to circle center
          const closestX = Math.max(col.minX, Math.min(cx, col.maxX));
          const closestZ = Math.max(col.minZ, Math.min(cz, col.maxZ));

          const dx = cx - closestX;
          const dz = cz - closestZ;
          const distSq = dx * dx + dz * dz;

          if (distSq < circleRadius * circleRadius) {
            collided = true;
            hitKind = col.kind;

            let nx = 0;
            let nz = 0;
            let pen = 0;

            if (distSq > 1e-8) {
              const dist = Math.sqrt(distSq);
              nx = dx / dist;
              nz = dz / dist;
              pen = circleRadius - dist;
            } else {
              // Circle center is inside AABB: push out along nearest face
              const toLeft = cx - col.minX;
              const toRight = col.maxX - cx;
              const toBack = cz - col.minZ;
              const toFront = col.maxZ - cz;
              const minPen = Math.min(toLeft, toRight, toBack, toFront);
              if (minPen === toLeft) {
                nx = -1;
                pen = toLeft + circleRadius;
              } else if (minPen === toRight) {
                nx = 1;
                pen = toRight + circleRadius;
              } else if (minPen === toBack) {
                nz = -1;
                pen = toBack + circleRadius;
              } else {
                nz = 1;
                pen = toFront + circleRadius;
              }
            }

            resolvedX += nx * pen;
            resolvedZ += nz * pen;
            outNormalX += nx;
            outNormalZ += nz;
          }
        }
      }
    }

    const nLen = Math.hypot(outNormalX, outNormalZ);
    if (nLen > 1e-5) {
      outNormalX /= nLen;
      outNormalZ /= nLen;
    }

    return {
      x: resolvedX,
      z: resolvedZ,
      collided,
      normalX: outNormalX,
      normalZ: outNormalZ,
      hitKind,
    };
  }
}
