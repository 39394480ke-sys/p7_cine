// "两个视角定点" (user doc, 遥控区): the object at the centre of the picture lies on the lens axis,
// so two views of the same object give two lines that cross at it. They seldom cross exactly:
// the target is the middle of their closest points, and the gap between them says how well the
// two views were aimed.

import type { Pose } from "../contracts";

export type Vec3 = [number, number, number];

export interface View {
  p: Vec3; // camera optical centre, base frame
  d: Vec3; // unit lens axis (camera +Z), base frame
}

export const MIN_SIN = 0.1; // the two axes must differ by more than about 6°
export const MAX_GAP = 0.02; // m, wider than this: one view was not aimed at the same object

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];

/** The lens axis of a camera pose: the third column of its rotation (camera +Z, forward). */
export function viewOf(pose: Pose): View {
  const { w, x, y, z } = pose.quat;
  const d: Vec3 = [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
  const n = Math.hypot(...d);
  return { p: [pose.pos[0], pose.pos[1], pose.pos[2]], d: [d[0] / n, d[1] / n, d[2] / n] };
}

export type Fix =
  | { ok: true; target: Vec3; gap: number; angle: number } // gap m, angle rad between the axes
  | { ok: false; reason: string };

export function triangulate(a: View, b: View): Fix {
  const cos = dot(a.d, b.d);
  const denom = 1 - cos * cos; // sin² of the angle between the axes
  if (denom < MIN_SIN * MIN_SIN) {
    return { ok: false, reason: "两次的角度太接近，把机械臂往旁边多挪一点再记录视角 2" };
  }
  const w0: Vec3 = add(a.p, b.p, -1);
  const d = dot(a.d, w0);
  const e = dot(b.d, w0);
  const t1 = (cos * e - d) / denom;
  const t2 = (e - cos * d) / denom;
  if (t1 <= 0 || t2 <= 0) {
    return { ok: false, reason: "算出的点不在镜头前方，两次对准的可能不是同一个物体，请重来" };
  }
  const c1 = add(a.p, a.d, t1);
  const c2 = add(b.p, b.d, t2);
  const gap = Math.hypot(c1[0] - c2[0], c1[1] - c2[1], c1[2] - c2[2]);
  const target: Vec3 = [(c1[0] + c2[0]) / 2, (c1[1] + c2[1]) / 2, (c1[2] + c2[2]) / 2];
  return { ok: true, target, gap, angle: Math.acos(Math.max(-1, Math.min(1, cos))) };
}
