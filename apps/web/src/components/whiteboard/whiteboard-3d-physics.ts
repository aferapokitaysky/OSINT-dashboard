export interface Node3DInput {
  id: string;
  label: string;
  kind: string;
  subtitle?: string;
  accentColor?: string;
  baseRadius?: number;
  details?: Array<[string, string]>;
  meta?: {
    status?: string;
    durationMs?: number;
    riskScore?: number;
    avatarUrl?: string | null;
    screenshotUrl?: string | null;
    rawJson?: unknown;
    lat?: number;
    lon?: number;
  };
}

export interface Edge3DInput {
  id?: string;
  source: string;
  target: string;
  label?: string;
}

export interface SimNode3D extends Node3DInput {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  pinned?: boolean;
  degree: number;
}

export interface Camera3D {
  rx: number;
  ry: number;
  dist: number;
  panX: number;
  panY: number;
}

export interface ProjectedNode3D {
  id: string;
  label: string;
  kind: string;
  subtitle?: string;
  accentColor?: string;
  sx: number;
  sy: number;
  z: number;
  scale: number;
  r: number;
  degree: number;
}

/**
 * Initializes 3D nodes in a smooth golden-angle spherical seed so initial spring animation
 * blooms organically from the center without NaN or coincident overlaps.
 */
export function initSimNodes3D(nodes: Node3DInput[], edges: Edge3DInput[]): SimNode3D[] {
  const deg = new Map<string, number>();
  for (const n of nodes) deg.set(n.id, 0);
  for (const e of edges) {
    if (deg.has(e.source)) deg.set(e.source, (deg.get(e.source) ?? 0) + 1);
    if (deg.has(e.target)) deg.set(e.target, (deg.get(e.target) ?? 0) + 1);
  }

  const count = Math.max(1, nodes.length);
  return nodes.map((n, i) => {
    const phi = Math.acos(1 - (2 * (i + 0.5)) / count);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    const radius = count <= 1 ? 0 : 75 + Math.min(140, Math.sqrt(count) * 32) + (i % 3) * 18;
    return {
      ...n,
      x: radius * Math.sin(phi) * Math.cos(theta),
      y: radius * Math.cos(phi),
      z: radius * Math.sin(phi) * Math.sin(theta),
      vx: 0,
      vy: 0,
      vz: 0,
      pinned: false,
      degree: deg.get(n.id) ?? 0,
    };
  });
}

export interface Physics3DParams {
  centerGravity: number; // 0.00 .. 1.00
  repulsion: number;     // 5.00 .. 150.00
  linkLength: number;    // 20.00 .. 200.00
}

export const DEFAULT_PHYSICS_3D: Physics3DParams = {
  centerGravity: 0.08,
  repulsion: 45,
  linkLength: 50,
};

/**
 * Advances the 3D force-directed simulation by one frame:
 * - Coulomb repulsion between all node pairs
 * - Hooke's law springs along edges
 * - Gentle 3D centering gravity
 * - Velocity damping & energy clamping for silky 60 FPS motion
 */
export function step3DPhysics(
  nodes: SimNode3D[],
  edges: Edge3DInput[],
  alpha = 1,
  params: Physics3DParams = DEFAULT_PHYSICS_3D,
): void {
  if (nodes.length === 0 || alpha <= 0.002) return;

  const byId = new Map<string, SimNode3D>();
  for (const n of nodes) byId.set(n.id, n);

  const repulsionStrength = Math.max(200, params.repulsion * 105);
  const springRest = Math.max(40, params.linkLength * 2.4);
  const springK = 0.022;
  const gravity = Math.max(0, params.centerGravity) * 0.025;
  const damping = 0.86;
  const maxSpeed = 24;

  // 1. Pairwise 3D Coulomb repulsion
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j];
      let dx = a.x - b.x;
      let dy = a.y - b.y;
      let dz = a.z - b.z;
      let distSq = dx * dx + dy * dy + dz * dz;
      if (distSq < 1) {
        dx = 0.5 + (i % 3) * 0.2;
        dy = -0.4 + (j % 3) * 0.2;
        dz = 0.3;
        distSq = dx * dx + dy * dy + dz * dz;
      }
      const dist = Math.sqrt(distSq);
      const force = (repulsionStrength / (distSq + 360)) * alpha;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      const fz = (dz / dist) * force;

      if (!a.pinned) {
        a.vx += fx;
        a.vy += fy;
        a.vz += fz;
      }
      if (!b.pinned) {
        b.vx -= fx;
        b.vy -= fy;
        b.vz -= fz;
      }
    }
  }

  // 2. Hooke's law spring attraction along edges
  for (const e of edges) {
    const a = byId.get(e.source);
    const b = byId.get(e.target);
    if (!a || !b || a === b) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const dist = Math.max(1, Math.sqrt(dx * dx + dy * dy + dz * dz));
    const stretch = dist - springRest;
    const force = stretch * springK * alpha;
    const fx = (dx / dist) * force;
    const fy = (dy / dist) * force;
    const fz = (dz / dist) * force;

    if (!a.pinned) {
      a.vx += fx;
      a.vy += fy;
      a.vz += fz;
    }
    if (!b.pinned) {
      b.vx -= fx;
      b.vy -= fy;
      b.vz -= fz;
    }
  }

  // 3. Gentle center gravity + velocity integration + damping
  for (const n of nodes) {
    if (n.pinned) {
      n.vx = 0;
      n.vy = 0;
      n.vz = 0;
      continue;
    }
    n.vx += -n.x * gravity * alpha;
    n.vy += -n.y * gravity * alpha;
    n.vz += -n.z * gravity * alpha;

    n.vx *= damping;
    n.vy *= damping;
    n.vz *= damping;

    const speed = Math.sqrt(n.vx * n.vx + n.vy * n.vy + n.vz * n.vz);
    if (speed > maxSpeed) {
      const s = maxSpeed / speed;
      n.vx *= s;
      n.vy *= s;
      n.vz *= s;
    }

    n.x += n.vx;
    n.y += n.vy;
    n.z += n.vz;
  }
}

/**
 * Projects a 3D world point through the orbit camera into 2D screen coordinates.
 */
export function projectPoint3D(
  p: { x: number; y: number; z: number },
  cam: Camera3D,
  width: number,
  height: number,
  focal = 540,
): { sx: number; sy: number; z: number; scale: number } {
  const cosX = Math.cos(cam.rx);
  const sinX = Math.sin(cam.rx);
  const cosY = Math.cos(cam.ry);
  const sinY = Math.sin(cam.ry);

  const x1 = p.x * cosY - p.z * sinY;
  const z1 = p.x * sinY + p.z * cosY;
  const y2 = p.y * cosX - z1 * sinX;
  const z2 = p.y * sinX + z1 * cosX;

  const denom = Math.max(90, cam.dist + z2);
  const scale = focal / denom;
  return {
    sx: width / 2 + cam.panX + x1 * scale,
    sy: height / 2 + cam.panY + y2 * scale,
    z: z2,
    scale,
  };
}

/**
 * Converts a 2D screen-space drag delta (dx, dy) into a 3D world-space delta lying on the
 * camera's view plane at the dragged node's depth so spheres track the cursor 1:1.
 */
export function screenDeltaToWorld3D(
  dx: number,
  dy: number,
  nodeScale: number,
  cam: Camera3D,
): { dx: number; dy: number; dz: number } {
  const invScale = 1 / Math.max(0.2, nodeScale);
  const vx = dx * invScale;
  const vy = dy * invScale;

  const cosX = Math.cos(cam.rx);
  const sinX = Math.sin(cam.rx);
  const cosY = Math.cos(cam.ry);
  const sinY = Math.sin(cam.ry);

  // Inverse of Ry * Rx rotation applied to (vx, vy, 0)
  // First inverse Rx: y1 = vy * cosX, z1 = -vy * sinX
  const y1 = vy * cosX;
  const z1 = -vy * sinX;
  // Then inverse Ry: wx = vx * cosY + z1 * sinY, wz = -vx * sinY + z1 * cosY
  const wx = vx * cosY + z1 * sinY;
  const wy = y1;
  const wz = -vx * sinY + z1 * cosY;

  return { dx: wx, dy: wy, dz: wz };
}

/**
 * Finds the connected cluster of node IDs starting from `startId` (used for Ctrl+Drag cluster move).
 */
export function getConnectedClusterIds(startId: string, edges: Edge3DInput[]): string[] {
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    if (!adj.has(e.source)) adj.set(e.source, []);
    if (!adj.has(e.target)) adj.set(e.target, []);
    adj.get(e.source)!.push(e.target);
    adj.get(e.target)!.push(e.source);
  }
  const visited = new Set<string>([startId]);
  const queue: string[] = [startId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const next of adj.get(cur) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return Array.from(visited);
}

/**
 * Computes an ideal camera distance so the entire 3D constellation fits cleanly inside the viewport.
 */
export function computeFitCameraDistance(nodes: SimNode3D[], width: number, height: number): number {
  if (nodes.length === 0) return 560;
  let maxRadius = 80;
  for (const n of nodes) {
    const r = Math.hypot(n.x, n.y, n.z);
    if (r > maxRadius) maxRadius = r;
  }
  const minDim = Math.max(320, Math.min(width, height));
  return Math.max(320, Math.min(1300, Math.round((maxRadius * 2.55 * 540) / minDim + 120)));
}
