import * as THREE from 'three';
import type { BuildingAssetId } from './AssetLoader';
import type { CollisionManager } from './CollisionManager';

export interface DoorRig {
  leftDoor: THREE.Group;
  rightDoor: THREE.Group;
  statusLightMat: THREE.MeshStandardMaterial;
  floorChevronMat: THREE.MeshBasicMaterial;
  bayRingMat: THREE.MeshBasicMaterial;
  interiorLights: THREE.PointLight[];
}

export class EnvironmentManager {
  private scene: THREE.Scene;
  private maxAnisotropy: number;
  private isSoftwareGl: boolean;
  private isMobile: boolean;
  private disposables: { dispose: () => void }[] = [];

  constructor(
    scene: THREE.Scene,
    maxAnisotropy: number,
    isSoftwareGl: boolean,
    isMobile = false,
  ) {
    this.scene = scene;
    this.maxAnisotropy = Math.max(1, maxAnisotropy);
    this.isSoftwareGl = isSoftwareGl;
    this.isMobile = isMobile;
  }

  public buildBaseWorld(collisionManager: CollisionManager): DoorRig {
    this.buildSkyAndLighting();
    this.buildGroundAndRoad(collisionManager);
    const doorRig = this.buildStarParkArrivalBay(collisionManager);
    this.buildPerimeterFoliage();
    return doorRig;
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private buildSkyAndLighting(): void {
    // Cinematic dusk/golden-hour sky dome
    const skyGeo = this.track(new THREE.SphereGeometry(220, 32, 20));
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 32;
    skyCanvas.height = 256;
    const ctx = skyCanvas.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, '#0a1628');
    grad.addColorStop(0.35, '#1b3556');
    grad.addColorStop(0.62, '#3d5a7c');
    grad.addColorStop(0.78, '#c68a5b');
    grad.addColorStop(0.92, '#7d6b6d');
    grad.addColorStop(1.0, '#161b24');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 256);

    const skyTex = this.track(new THREE.CanvasTexture(skyCanvas));
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const skyMat = this.track(
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, depthWrite: false }),
    );
    const skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(skyMesh);

    this.scene.fog = new THREE.FogExp2(0x283649, 0.0052);

    // Warm/cool 3-point outdoor lighting rig
    const hemi = new THREE.HemisphereLight(0x9ec5f0, 0x262930, 0.85);
    hemi.position.set(0, 50, 0);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffdfb8, 2.2);
    sun.position.set(38, 48, 34);
    sun.castShadow = !this.isSoftwareGl;
    const shadowRes = this.isMobile ? 1024 : 2048;
    sun.shadow.mapSize.set(shadowRes, shadowRes);
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 160;
    const d = 58;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.025;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0x70a5e8, 0.75);
    rim.position.set(-35, 22, -45);
    this.scene.add(rim);
  }

  private createAsphaltTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#242933';
    ctx.fillRect(0, 0, 512, 512);

    // Subtle aggregate grain
    for (let i = 0; i < 6500; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const v = 28 + Math.floor(Math.random() * 24);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Crisp outer edge lines
    ctx.fillStyle = 'rgba(241, 245, 249, 0.82)';
    ctx.fillRect(14, 0, 8, 512);
    ctx.fillRect(490, 0, 8, 512);

    // Center dashed lane divider
    ctx.fillStyle = 'rgba(245, 158, 11, 0.9)';
    ctx.fillRect(251, 32, 10, 190);
    ctx.fillRect(251, 288, 10, 190);

    const tex = this.track(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 7);
    tex.anisotropy = this.maxAnisotropy;
    return tex;
  }

  private createPavingTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#4c5563';
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = 'rgba(20, 25, 34, 0.45)';
    ctx.lineWidth = 2;
    for (let x = 0; x <= 256; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 256);
      ctx.stroke();
    }
    for (let y = 0; y <= 256; y += 64) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }

    const tex = this.track(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(10, 16);
    tex.anisotropy = this.maxAnisotropy;
    return tex;
  }

  private createSignTexture(
    title: string,
    subtitle: string,
    bgColor = '#0c1320',
    accent = '#f59e0b',
  ): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, 1024, 256);

    ctx.strokeStyle = accent;
    ctx.lineWidth = 6;
    ctx.strokeRect(12, 12, 1000, 232);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 96px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, 512, 108);

    ctx.fillStyle = accent;
    ctx.font = '600 32px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(subtitle, 512, 186);

    const tex = this.track(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAnisotropy;
    return tex;
  }

  private buildGroundAndRoad(collisionManager: CollisionManager): void {
    // Extended outer terrain
    const groundGeo = this.track(new THREE.PlaneGeometry(320, 320));
    const groundMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x262d36,
        roughness: 0.94,
        metalness: 0.04,
      }),
    );
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Star Park Campus Plaza Slab (offset y=0.015 to avoid z-fighting)
    const pavingTex = this.createPavingTexture();
    const plazaMat = this.track(
      new THREE.MeshStandardMaterial({
        map: pavingTex,
        roughness: 0.8,
        metalness: 0.08,
      }),
    );
    const plazaGeo = this.track(new THREE.BoxGeometry(118, 0.04, 88));
    const plaza = new THREE.Mesh(plazaGeo, plazaMat);
    plaza.position.set(0, 0.01, -48);
    plaza.receiveShadow = true;
    this.scene.add(plaza);

    // Approach Asphalt Avenue (x: -7..+7, z: -20..+48)
    const asphaltTex = this.createAsphaltTexture();
    const roadMat = this.track(
      new THREE.MeshStandardMaterial({
        map: asphaltTex,
        roughness: 0.78,
        metalness: 0.08,
      }),
    );
    const roadGeo = this.track(new THREE.PlaneGeometry(14, 68));
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0.032, 14);
    road.receiveShadow = true;
    this.scene.add(road);

    // Raised Sidewalks flanking the boulevard (z: -16..+48)
    const sidewalkMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x5c6573,
        roughness: 0.86,
        metalness: 0.05,
      }),
    );
    const curbMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x8d97a5,
        roughness: 0.75,
        metalness: 0.1,
      }),
    );

    const sideWalkGeo = this.track(new THREE.BoxGeometry(4.8, 0.16, 64));
    const curbGeo = this.track(new THREE.BoxGeometry(0.32, 0.2, 64));

    [-1, 1].forEach((side) => {
      const walk = new THREE.Mesh(sideWalkGeo, sidewalkMat);
      walk.position.set(side * 9.5, 0.08, 16);
      walk.receiveShadow = true;
      walk.castShadow = true;
      this.scene.add(walk);

      const curb = new THREE.Mesh(curbGeo, curbMat);
      curb.position.set(side * 7.15, 0.1, 16);
      curb.receiveShadow = true;
      curb.castShadow = true;
      this.scene.add(curb);
    });

    // Crosswalk stripes at z = -14
    const stripeMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.7,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    const stripeGeo = this.track(new THREE.PlaneGeometry(0.75, 2.8));
    for (let x = -5.6; x <= 5.6; x += 1.4) {
      const stripe = new THREE.Mesh(stripeGeo, stripeMat);
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(x, 0.04, -14.2);
      stripe.receiveShadow = true;
      this.scene.add(stripe);
    }

    // Street Lamps along sidewalks
    const poleMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x1e242e,
        roughness: 0.35,
        metalness: 0.8,
      }),
    );
    const lampBulbMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xfff3d6,
        emissive: 0xffd08a,
        emissiveIntensity: 2.2,
      }),
    );
    const poleGeo = this.track(new THREE.CylinderGeometry(0.08, 0.12, 5.4, 8));
    const armGeo = this.track(new THREE.BoxGeometry(1.4, 0.1, 0.12));
    const headGeo = this.track(new THREE.BoxGeometry(0.65, 0.12, 0.35));

    const lampZs = [24, 6, -11];
    lampZs.forEach((z) => {
      [-1, 1].forEach((side) => {
        const lamp = new THREE.Group();
        const pole = new THREE.Mesh(poleGeo, poleMat);
        pole.position.y = 2.7;
        pole.castShadow = true;
        lamp.add(pole);

        const arm = new THREE.Mesh(armGeo, poleMat);
        arm.position.set(-side * 0.65, 5.35, 0);
        lamp.add(arm);

        const head = new THREE.Mesh(headGeo, lampBulbMat);
        head.position.set(-side * 1.15, 5.26, 0);
        lamp.add(head);

        lamp.position.set(side * 8.1, 0.16, z);
        this.scene.add(lamp);
      });
    });

    // Approach road curb/sidewalk colliders (allow wide 14m roadway + slight curb margin)
    collisionManager.addBox({
      id: 'road_curb_left',
      minX: -12.5,
      maxX: -7.1,
      minZ: -16,
      maxZ: 48,
      minY: 0,
      maxY: 2,
      enabled: true,
      kind: 'curb',
    });
    collisionManager.addBox({
      id: 'road_curb_right',
      minX: 7.1,
      maxX: 12.5,
      minZ: -16,
      maxZ: 48,
      minY: 0,
      maxY: 2,
      enabled: true,
      kind: 'curb',
    });
    collisionManager.addBox({
      id: 'road_end_south',
      minX: -14,
      maxX: 14,
      minZ: 46,
      maxZ: 52,
      minY: 0,
      maxY: 3,
      enabled: true,
      kind: 'wall',
    });

    // Outer campus perimeter colliders (forecourt limits)
    collisionManager.addBox({
      id: 'plaza_west_limit',
      minX: -24,
      maxX: -15.5,
      minZ: -25,
      maxZ: -14,
      minY: 0,
      maxY: 4,
      enabled: true,
      kind: 'curb',
    });
    collisionManager.addBox({
      id: 'plaza_east_limit',
      minX: 15.5,
      maxX: 24,
      minZ: -25,
      maxZ: -14,
      minY: 0,
      maxY: 4,
      enabled: true,
      kind: 'curb',
    });
  }

  public attachCampusBuilding(
    id: BuildingAssetId,
    group: THREE.Group,
    dimensions: THREE.Vector3,
    collisionManager: CollisionManager,
  ): void {
    if (id === 'center') {
      // 1. Main Star Park Automotive Center (hero focal building crowning the arrival bay)
      group.scale.setScalar(1.38);
      group.position.set(0, 0.02, -62);
      this.scene.add(group);

      const cHalfX = dimensions.x * 1.38 * 0.48;
      const cHalfZ = dimensions.z * 1.38 * 0.48;
      collisionManager.addBox({
        id: 'glb_star_park_center',
        minX: -cHalfX,
        maxX: cHalfX,
        minZ: -62 - cHalfZ,
        maxZ: -62 + cHalfZ,
        minY: 0,
        maxY: dimensions.y * 1.38,
        enabled: true,
        kind: 'building',
      });
    } else if (id === 'building') {
      // 2. Complementary Star Park Building (West Wing - zero overlap)
      group.position.set(-34, 0.02, -35);
      group.rotation.y = 0.18;
      this.scene.add(group);

      const bHalfX = dimensions.x * 0.46;
      const bHalfZ = dimensions.z * 0.46;
      collisionManager.addBox({
        id: 'glb_star_park_building',
        minX: -34 - bHalfX,
        maxX: -34 + bHalfX,
        minZ: -35 - bHalfZ,
        maxZ: -35 + bHalfZ,
        minY: 0,
        maxY: dimensions.y,
        enabled: true,
        kind: 'building',
      });
    } else if (id === 'exterior') {
      // 3. Star Park Exterior Wing (East Wing - zero overlap)
      group.position.set(34, 0.02, -35);
      group.rotation.y = -0.18;
      this.scene.add(group);

      const eHalfX = dimensions.x * 0.46;
      const eHalfZ = dimensions.z * 0.46;
      collisionManager.addBox({
        id: 'glb_star_park_exterior',
        minX: 34 - eHalfX,
        maxX: 34 + eHalfX,
        minZ: -35 - eHalfZ,
        maxZ: -35 + eHalfZ,
        minY: 0,
        maxY: dimensions.y,
        enabled: true,
        kind: 'building',
      });
    }
  }

  /**
   * Builds the Star Park Drive-In Arrival Portal, Animated Automatic Sliding Doors,
   * and Hollow Interior Showroom Parking Bay at z = -20 .. -44.
   */
  private buildStarParkArrivalBay(collisionManager: CollisionManager): DoorRig {
    const bayGroup = new THREE.Group();
    bayGroup.name = 'StarParkArrivalBay';
    this.scene.add(bayGroup);

    const wallMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x1c2330,
        roughness: 0.45,
        metalness: 0.55,
      }),
    );
    const pillarMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x0f141d,
        roughness: 0.35,
        metalness: 0.78,
      }),
    );
    const roofMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x151b26,
        roughness: 0.55,
        metalness: 0.5,
      }),
    );
    const epoxyFloorMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x222936,
        roughness: 0.24,
        metalness: 0.22,
      }),
    );

    // Interior polished epoxy floor (x: -10..+10, z: -44..-20)
    const floorGeo = this.track(new THREE.BoxGeometry(20, 0.04, 24.4));
    const floor = new THREE.Mesh(floorGeo, epoxyFloorMat);
    floor.position.set(0, 0.03, -32);
    floor.receiveShadow = true;
    bayGroup.add(floor);

    // Front Facade Left & Right Walls leaving 7.6m wide entrance (x: -3.8..+3.8) at z = -20
    const frontWallGeo = this.track(new THREE.BoxGeometry(6.2, 5.4, 0.6));
    const frontLeft = new THREE.Mesh(frontWallGeo, wallMat);
    frontLeft.position.set(-6.9, 2.7, -20);
    frontLeft.castShadow = true;
    frontLeft.receiveShadow = true;
    bayGroup.add(frontLeft);
    collisionManager.addCameraOccluder(frontLeft);

    const frontRight = new THREE.Mesh(frontWallGeo, wallMat);
    frontRight.position.set(6.9, 2.7, -20);
    frontRight.castShadow = true;
    frontRight.receiveShadow = true;
    bayGroup.add(frontRight);
    collisionManager.addCameraOccluder(frontRight);

    // Portal Header & Overhead Fascia (y: 4.15..5.65)
    const headerGeo = this.track(new THREE.BoxGeometry(20.6, 1.5, 1.1));
    const header = new THREE.Mesh(headerGeo, pillarMat);
    header.position.set(0, 4.9, -20);
    header.castShadow = true;
    bayGroup.add(header);
    collisionManager.addCameraOccluder(header);

    // Illuminated STAR PARK Entrance Sign above doorway
    const signTex = this.createSignTexture(
      'STAR PARK',
      'AUTOMOTIVE CENTER · ENTRADA',
      '#0b111c',
      '#f59e0b',
    );
    const signMat = this.track(
      new THREE.MeshStandardMaterial({
        map: signTex,
        emissiveMap: signTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.72,
        roughness: 0.3,
      }),
    );
    const signMesh = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(11.6, 1.45)),
      signMat,
    );
    signMesh.position.set(0, 5.1, -19.42);
    bayGroup.add(signMesh);

    // Door Portal Status Light Strip (above doorway opening)
    const statusLightMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 2.0,
        roughness: 0.2,
      }),
    );
    const statusBar = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(7.8, 0.14, 0.25)),
      statusLightMat,
    );
    statusBar.position.set(0, 4.16, -19.55);
    bayGroup.add(statusBar);

    // Side & Back Structural Walls of Interior Bay
    const sideWallGeo = this.track(new THREE.BoxGeometry(0.6, 5.4, 24.4));
    const leftWall = new THREE.Mesh(sideWallGeo, wallMat);
    leftWall.position.set(-10, 2.7, -32);
    leftWall.castShadow = true;
    leftWall.receiveShadow = true;
    bayGroup.add(leftWall);
    collisionManager.addCameraOccluder(leftWall);

    const rightWall = new THREE.Mesh(sideWallGeo, wallMat);
    rightWall.position.set(10, 2.7, -32);
    rightWall.castShadow = true;
    rightWall.receiveShadow = true;
    bayGroup.add(rightWall);
    collisionManager.addCameraOccluder(rightWall);

    const backWallGeo = this.track(new THREE.BoxGeometry(20.6, 5.4, 0.7));
    const backWall = new THREE.Mesh(backWallGeo, wallMat);
    backWall.position.set(0, 2.7, -44);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    bayGroup.add(backWall);
    collisionManager.addCameraOccluder(backWall);

    // Interior Welcome Sign on Back Wall
    const innerSignTex = this.createSignTexture(
      'STAR PARK VIP BAY',
      'ÁREA DE RECEPÇÃO E ESTACIONAMENTO',
      '#0e1726',
      '#38bdf8',
    );
    const innerSignMat = this.track(
      new THREE.MeshStandardMaterial({
        map: innerSignTex,
        emissiveMap: innerSignTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.65,
        roughness: 0.35,
      }),
    );
    const innerSign = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(10.5, 2.3)),
      innerSignMat,
    );
    innerSign.position.set(0, 3.1, -43.62);
    bayGroup.add(innerSign);

    // Roof Slab + Skylight Ribs
    const roof = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(20.8, 0.45, 24.6)),
      roofMat,
    );
    roof.position.set(0, 5.5, -32);
    roof.castShadow = true;
    bayGroup.add(roof);
    collisionManager.addCameraOccluder(roof);

    // Ceiling LED light strips & real PointLights inside the bay
    const ledMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xe0f2fe,
        emissive: 0xbae6fd,
        emissiveIntensity: 2.0,
      }),
    );
    const ledGeo = this.track(new THREE.BoxGeometry(12, 0.08, 0.35));
    const interiorLights: THREE.PointLight[] = [];
    [-25.5, -33.5, -40.5].forEach((zPos) => {
      const strip = new THREE.Mesh(ledGeo, ledMat);
      strip.position.set(0, 5.24, zPos);
      bayGroup.add(strip);

      const ptLight = new THREE.PointLight(0xdbeafe, 24, 24, 1.7);
      ptLight.position.set(0, 4.7, zPos);
      bayGroup.add(ptLight);
      interiorLights.push(ptLight);
    });

    // Approach Chevron Arrows leading into the portal
    const chevronMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    [-16.5, -18.2, -22.5, -26.0].forEach((zPos) => {
      const arrowGroup = new THREE.Group();
      const barGeo = this.track(new THREE.PlaneGeometry(1.1, 0.22));
      const b1 = new THREE.Mesh(barGeo, chevronMat);
      b1.rotation.x = -Math.PI / 2;
      b1.rotation.z = Math.PI / 4;
      b1.position.set(-0.35, 0, 0);
      const b2 = new THREE.Mesh(barGeo, chevronMat);
      b2.rotation.x = -Math.PI / 2;
      b2.rotation.z = -Math.PI / 4;
      b2.position.set(0.35, 0, 0);
      arrowGroup.add(b1, b2);
      arrowGroup.position.set(0, 0.055, zPos);
      bayGroup.add(arrowGroup);
    });

    // Highlighted Interior VIP Parking Bay (centered at x = 0, z = -34.5)
    const bayRingMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    const lineHGeo = this.track(new THREE.PlaneGeometry(4.4, 0.16));
    const lineVGeo = this.track(new THREE.PlaneGeometry(0.16, 6.8));

    const topBayLine = new THREE.Mesh(lineHGeo, bayRingMat);
    topBayLine.rotation.x = -Math.PI / 2;
    topBayLine.position.set(0, 0.058, -37.9);
    const botBayLine = new THREE.Mesh(lineHGeo, bayRingMat);
    botBayLine.rotation.x = -Math.PI / 2;
    botBayLine.position.set(0, 0.058, -31.1);
    const leftBayLine = new THREE.Mesh(lineVGeo, bayRingMat);
    leftBayLine.rotation.x = -Math.PI / 2;
    leftBayLine.position.set(-2.12, 0.058, -34.5);
    const rightBayLine = new THREE.Mesh(lineVGeo, bayRingMat);
    rightBayLine.rotation.x = -Math.PI / 2;
    rightBayLine.position.set(2.12, 0.058, -34.5);
    bayGroup.add(topBayLine, botBayLine, leftBayLine, rightBayLine);

    // Concrete wheel stop bumper at far end of parking bay (z = -38.4)
    const stopMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        roughness: 0.6,
        metalness: 0.15,
      }),
    );
    const wheelStop = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(3.2, 0.14, 0.28)),
      stopMat,
    );
    wheelStop.position.set(0, 0.11, -38.6);
    wheelStop.castShadow = true;
    bayGroup.add(wheelStop);

    // Independent 3D Automatic Sliding Glass & Aluminum Doors
    const doorFrameMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.28,
        metalness: 0.85,
      }),
    );
    const doorGlassMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0x93c5fd,
        roughness: 0.14,
        metalness: 0.28,
        transparent: true,
        opacity: 0.42,
      }),
    );
    const doorStripeMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.6,
        roughness: 0.3,
      }),
    );

    const buildDoorLeaf = (name: string): THREE.Group => {
      const leaf = new THREE.Group();
      leaf.name = name;

      const glass = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(3.65, 3.8, 0.06)),
        doorGlassMat,
      );
      glass.position.y = 2.05;
      leaf.add(glass);

      const topRail = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(3.85, 0.18, 0.14)),
        doorFrameMat,
      );
      topRail.position.y = 4.02;
      const botRail = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(3.85, 0.22, 0.14)),
        doorFrameMat,
      );
      botRail.position.y = 0.13;
      const midStripe = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(3.65, 0.12, 0.09)),
        doorStripeMat,
      );
      midStripe.position.y = 1.5;

      const leftStile = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(0.14, 4.08, 0.14)),
        doorFrameMat,
      );
      leftStile.position.set(-1.86, 2.06, 0);
      const rightStile = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(0.14, 4.08, 0.14)),
        doorFrameMat,
      );
      rightStile.position.set(1.86, 2.06, 0);

      leaf.add(topRail, botRail, midStripe, leftStile, rightStile);
      return leaf;
    };

    const leftDoor = buildDoorLeaf('AutoDoorLeft');
    leftDoor.position.set(-1.92, 0.02, -20.0);
    const rightDoor = buildDoorLeaf('AutoDoorRight');
    rightDoor.position.set(1.92, 0.02, -20.0);
    bayGroup.add(leftDoor, rightDoor);

    // Register bay walls & automatic door colliders
    collisionManager.addBox({
      id: 'bay_front_left',
      minX: -10.5,
      maxX: -3.85,
      minZ: -20.5,
      maxZ: -19.5,
      minY: 0,
      maxY: 5.5,
      enabled: true,
      kind: 'wall',
    });
    collisionManager.addBox({
      id: 'bay_front_right',
      minX: 3.85,
      maxX: 10.5,
      minZ: -20.5,
      maxZ: -19.5,
      minY: 0,
      maxY: 5.5,
      enabled: true,
      kind: 'wall',
    });
    collisionManager.addBox({
      id: 'bay_left_wall',
      minX: -10.5,
      maxX: -9.5,
      minZ: -44.5,
      maxZ: -19.5,
      minY: 0,
      maxY: 5.5,
      enabled: true,
      kind: 'wall',
    });
    collisionManager.addBox({
      id: 'bay_right_wall',
      minX: 9.5,
      maxX: 10.5,
      minZ: -44.5,
      maxZ: -19.5,
      minY: 0,
      maxY: 5.5,
      enabled: true,
      kind: 'wall',
    });
    collisionManager.addBox({
      id: 'bay_back_wall',
      minX: -10.5,
      maxX: 10.5,
      minZ: -44.5,
      maxZ: -43.3,
      minY: 0,
      maxY: 5.5,
      enabled: true,
      kind: 'wall',
    });
    collisionManager.addBox({
      id: 'entrance_door',
      minX: -3.85,
      maxX: 3.85,
      minZ: -20.4,
      maxZ: -19.6,
      minY: 0,
      maxY: 4.2,
      enabled: true,
      kind: 'door',
    });

    return {
      leftDoor,
      rightDoor,
      statusLightMat,
      floorChevronMat: chevronMat,
      bayRingMat,
      interiorLights,
    };
  }

  private buildPerimeterFoliage(): void {
    // Procedural instanced two-tier architectural trees with stone planters
    const count = 18;
    const planterGeo = this.track(new THREE.BoxGeometry(1.7, 0.48, 1.7));
    const planterMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x3f4754, roughness: 0.78 }),
    );
    const trunkGeo = this.track(new THREE.CylinderGeometry(0.14, 0.2, 1.4, 7));
    const trunkMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x3d2f25, roughness: 0.92 }),
    );
    const lowerCrownGeo = this.track(new THREE.DodecahedronGeometry(1.25, 1));
    const upperCrownGeo = this.track(new THREE.DodecahedronGeometry(0.9, 1));
    const crownMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x2c4e38, roughness: 0.84 }),
    );

    const planters = new THREE.InstancedMesh(planterGeo, planterMat, count);
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    const lowerCrowns = new THREE.InstancedMesh(lowerCrownGeo, crownMat, count);
    const upperCrowns = new THREE.InstancedMesh(upperCrownGeo, crownMat, count);

    planters.receiveShadow = true;
    lowerCrowns.castShadow = !this.isSoftwareGl;
    upperCrowns.castShadow = !this.isSoftwareGl;
    lowerCrowns.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    let idx = 0;
    const zCoords = [38, 29, 20, 11, 2, -7, -15, -60, -72];
    for (const z of zCoords) {
      for (const side of [-1, 1]) {
        const x = z < -50 ? side * 26 : side * 14.3;
        const s = 0.88 + ((idx * 17) % 24) / 100;

        dummy.position.set(x, 0.24, z);
        dummy.scale.set(1, 1, 1);
        dummy.rotation.y = idx * 0.4;
        dummy.updateMatrix();
        planters.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(x, 0.48 + 0.7 * s, z);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        trunks.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(x, 0.48 + 2.0 * s, z);
        dummy.scale.set(s, s * 1.1, s);
        dummy.updateMatrix();
        lowerCrowns.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(x, 0.48 + 3.05 * s, z);
        dummy.scale.set(s, s * 1.15, s);
        dummy.updateMatrix();
        upperCrowns.setMatrixAt(idx, dummy.matrix);

        color.setHSL(0.38, 0.26, 0.22 + ((idx * 7) % 10) * 0.012);
        lowerCrowns.setColorAt(idx, color);
        upperCrowns.setColorAt(idx, color);
        idx++;
      }
    }

    planters.computeBoundingSphere();
    trunks.computeBoundingSphere();
    lowerCrowns.computeBoundingSphere();
    upperCrowns.computeBoundingSphere();
    this.scene.add(planters, trunks, lowerCrowns, upperCrowns);
  }

  public dispose(): void {
    for (const item of this.disposables) {
      item.dispose();
    }
    this.disposables = [];
  }
}
