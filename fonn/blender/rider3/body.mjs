// node t/body.mjs raw/bodyA.glb out/band.glb [hiTris] ; Meshy full body -> game rider clothes (jacket + pants skinned meshes, recolour mask)
import { NodeIO, Document } from '@gltf-transform/core'; import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions'; import fs from 'fs'; import sharp from 'sharp';
import * as THREE from 'three';
import { weld, simplify, prune, dedup, quantize, unpartition, compactPrimitive } from '@gltf-transform/functions'; import { simp } from './simp2.mjs';
const [src, dst] = process.argv.slice(2); const TR = +(process.argv[4] || 22000); const S = 1.06;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS); const doc = await io.read(src); const R = doc.getRoot();
const node = R.listNodes().find(n => n.getSkin()), skin = node.getSkin(), prim = node.getMesh().listPrimitives()[0], mat = prim.getMaterial();
const joints = skin.listJoints(), ibm = skin.getInverseBindMatrices();
const jw = joints.map(j => new THREE.Matrix4().fromArray(j.getWorldMatrix())), jm = jw.map((m, i) => { const a = []; ibm.getElement(i, a); return m.clone().multiply(new THREE.Matrix4().fromArray(a)); });
const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), U = prim.getAttribute('TEXCOORD_0'), J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0');
const nv = P.getCount(), idx = prim.getIndices() ? Array.from(prim.getIndices().getArray()) : [...Array(nv).keys()], nt = idx.length / 3;
const nm = joints.map(j => j.getName());
const OUT = ['Hips', 'Spine02', 'Spine01', 'Spine', 'neck', ...['Left', 'Right'].flatMap(s => ['Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot'].map(k => s + k))];
const map = nm.map(n => OUT.indexOf(/^(Head|head)/.test(n) ? 'neck' : n.endsWith('ToeBase') ? n.replace('ToeBase', 'Foot') : n));
const JP = {}; nm.forEach((n, i) => { JP[n] = new THREE.Vector3().setFromMatrixPosition(jw[i]).multiplyScalar(S); });
const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), wt = Array.from({ length: nv }, () => new Float32Array(OUT.length)), headW = new Float32Array(nv);
const v = new THREE.Vector3(), a = new THREE.Vector3(), e = [];
for (let i = 0; i < nv; i++) {
  P.getElement(i, e); const p0 = new THREE.Vector3(...e); N.getElement(i, e); const n0 = new THREE.Vector3(...e); const ji = J.getElement(i, []).slice(), w = W.getElement(i, []).slice();
  const p = new THREE.Vector3(), n = new THREE.Vector3(); let sw = 0;
  for (let k = 0; k < 4; k++) if (w[k] > 0) { p.addScaledVector(v.copy(p0).applyMatrix4(jm[ji[k]]), w[k]); n.addScaledVector(a.copy(n0).transformDirection(jm[ji[k]]), w[k]); sw += w[k]; wt[i][map[ji[k]]] += w[k]; if (/^[Hh]ead/.test(nm[ji[k]])) headW[i] += w[k]; }
  p.multiplyScalar(S / sw).toArray(pos, i * 3); n.normalize().toArray(nor, i * 3); for (let k = 0; k < OUT.length; k++) wt[i][k] /= sw; U.getElement(i, e); uv[i * 2] = e[0]; uv[i * 2 + 1] = e[1];
}
const img = await sharp(mat.getBaseColorTexture().getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true }); const TW = img.info.width, TH = img.info.height, px = img.data;
const samp = (x, y) => { const i = (Math.min(TH - 1, Math.max(0, y * TH | 0)) * TW + Math.min(TW - 1, Math.max(0, x * TW | 0))) * 3; return [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255]; };
const cls = ([r, g, b]) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), s = mx ? (mx - mn) / mx : 0; if (b > r * 1.35 && b > g && mx > .2) return 'blue'; if (r > g * 1.7 && r > .35 && s > .72) return 'orange'; if (mx < .3) return r > b * 1.25 ? 'hair' : 'dark'; if (s < .13) return mx > .5 ? 'light' : 'grey'; if (r > g && g >= b * .95 && s > .16) return 'skin'; return 'grey'; };
// ---- triangles to parts
const headC = JP.Head.clone().add(new THREE.Vector3(0, .13 * S, .03)); const part = new Uint8Array(nt); // 1 jacket 2 lower 0 drop
const boot = new Uint8Array(nv); const hemHint = JP.LeftUpLeg.y;
const triC = [];
for (let t = 0; t < nt; t++) {
  const [i, j, k] = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]]; const c = [0, 1, 2].map(d => (pos[i * 3 + d] + pos[j * 3 + d] + pos[k * 3 + d]) / 3);
  const cu = (uv[i * 2] + uv[j * 2] + uv[k * 2]) / 3, cv = (uv[i * 2 + 1] + uv[j * 2 + 1] + uv[k * 2 + 1]) / 3; const C = cls(samp(cu, cv)); triC[t] = C;
  const W3 = n => (wt[i][OUT.indexOf(n)] + wt[j][OUT.indexOf(n)] + wt[k][OUT.indexOf(n)]) / 3; const hw = (headW[i] + headW[j] + headW[k]) / 3, hand = W3('LeftHand') + W3('RightHand'), leg = W3('LeftUpLeg') + W3('RightUpLeg') + W3('LeftLeg') + W3('RightLeg') + W3('LeftFoot') + W3('RightFoot');
  const dh = Math.hypot(c[0] / .1, (c[1] - headC.y) / .16, (c[2] - headC.z) / .135);
  let p;
  if (hw > .2 && c[1] > JP.neck.y - .02 && (C === 'skin' || C === 'hair' || (dh < 1.02 && C !== 'light' && C !== 'orange') || dh < .8)) p = 0;
  else if (C === 'skin' && c[1] > JP.neck.y - .06) p = 0;
  else if ([['Left', 1], ['Right', -1]].some(([n, sg]) => { const A = JP[n + 'ForeArm'], H = JP[n + 'Hand'], d = [H.x - A.x, H.y - A.y, H.z - A.z], l = d[0] ** 2 + d[1] ** 2 + d[2] ** 2; return c[0] * sg > .3 && ((c[0] - A.x) * d[0] + (c[1] - A.y) * d[1] + (c[2] - A.z) * d[2]) / l > 1.0; })) p = 0;
  else if (hand > .45 && C !== 'light' && C !== 'orange') p = 0;
  else if (C === 'blue' && c[1] < hemHint + .06) p = 2; else if (c[1] < .36) p = 2; else if (leg > .6 && C !== 'light' && C !== 'orange') p = 2; else p = 1;
  part[t] = p;
}
// sleeves end in a clean ring just inside the glove's cuff
for (let i = 0; i < nv; i++) for (const [n, sg] of [['Left', 1], ['Right', -1]]) { if (pos[i * 3] * sg < .3) continue; const A = JP[n + 'ForeArm'], H = JP[n + 'Hand'], d = [H.x - A.x, H.y - A.y, H.z - A.z], l = d[0] ** 2 + d[1] ** 2 + d[2] ** 2, u = ((pos[i * 3] - A.x) * d[0] + (pos[i * 3 + 1] - A.y) * d[1] + (pos[i * 3 + 2] - A.z) * d[2]) / l; if (u > .92) for (let k = 0; k < 3; k++) pos[i * 3 + k] -= d[k] * (u - .92); }
// neighbours over welded positions, majority filter
const key = i => `${Math.round(pos[i * 3] * 2e4)},${Math.round(pos[i * 3 + 1] * 2e4)},${Math.round(pos[i * 3 + 2] * 2e4)}`; const wid = new Map(), wv = new Int32Array(nv); for (let i = 0; i < nv; i++) { const k = key(i); if (!wid.has(k)) wid.set(k, wid.size); wv[i] = wid.get(k); }
const vt = Array.from({ length: wid.size }, () => []); for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) vt[wv[idx[t * 3 + k]]].push(t);
for (let it = 0; it < 4; it++) { const o = part.slice(); for (let t = 0; t < nt; t++) { const c = [0, 0, 0]; for (let k = 0; k < 3; k++) for (const q of vt[wv[idx[t * 3 + k]]]) c[o[q]]++; const b = c.indexOf(Math.max(...c)); if (c[b] > c[o[t]] * 1.4) part[t] = b; } }
// keep only the big connected pieces of each part (drops stray flakes such as zip pulls' leftovers of the head)
{ const comp = new Int32Array(nt).fill(-1); const sizes = []; for (let t = 0; t < nt; t++) if (comp[t] < 0 && part[t]) { const st = [t]; comp[t] = sizes.length; let n = 0; while (st.length) { const q = st.pop(); n++; for (let k = 0; k < 3; k++) for (const r of vt[wv[idx[q * 3 + k]]]) if (comp[r] < 0 && part[r] === part[t]) { comp[r] = sizes.length; st.push(r); } } sizes.push([part[t], n]); } console.log('pieces', sizes.filter(s => s[1] > 30).map(s => s.join(':')).join(' ')); for (let t = 0; t < nt; t++) if (part[t] && sizes[comp[t]][1] < 60) part[t] = 0; }
// ---- boots are rigid
for (let t = 0; t < nt; t++) if (part[t] === 2) for (let k = 0; k < 3; k++) { const i = idx[t * 3 + k], y = pos[i * 3 + 1]; if (y < .17 * S && triC[t] !== 'blue' && !(triC[t] === 'dark' && y > .12)) boot[i]++; }
for (let i = 0; i < nv; i++) if (boot[i] || pos[i * 3 + 1] < .06) { const L = pos[i * 3] > 0; wt[i].fill(0); wt[i][OUT.indexOf((L ? 'Left' : 'Right') + 'Foot')] = 1; }
// nothing on the jacket or pants belongs to a hand: give it to the forearm
for (let i = 0; i < nv; i++) for (const s of ['Left', 'Right']) { const h = OUT.indexOf(s + 'Hand'); wt[i][OUT.indexOf(s + 'ForeArm')] += wt[i][h]; wt[i][h] = 0; }
// ---- mask + neutral base
const M = Buffer.alloc(TW * TH * 3), B = Buffer.from(px), pid = new Uint8Array(TW * TH), cov = new Uint8Array(TW * TH);
const toLin = c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4, toS = c => c <= .0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - .055, LUT = Float32Array.from({ length: 256 }, (_, i) => toLin(i / 255));
for (let t = 0; t < nt; t++) if (part[t]) { const q = [0, 1, 2].map(k => [uv[idx[t * 3 + k] * 2] * TW, uv[idx[t * 3 + k] * 2 + 1] * TH]); const x0 = Math.max(0, Math.floor(Math.min(...q.map(a => a[0])) - 1)), x1 = Math.min(TW - 1, Math.ceil(Math.max(...q.map(a => a[0])) + 1)), y0 = Math.max(0, Math.floor(Math.min(...q.map(a => a[1])) - 1)), y1 = Math.min(TH - 1, Math.ceil(Math.max(...q.map(a => a[1])) + 1));
  const d = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]); if (!d) continue; let bt = part[t]; if (bt === 2 && [0, 1, 2].every(k => boot[idx[t * 3 + k]])) bt = 3;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const X = x + .5 - q[0][0], Y = y + .5 - q[0][1]; const u = (X * (q[2][1] - q[0][1]) - Y * (q[2][0] - q[0][0])) / d, w = (Y * (q[1][0] - q[0][0]) - X * (q[1][1] - q[0][1])) / d; if (u > -.15 && w > -.15 && u + w < 1.15) if (u >= 0 && w >= 0 && u + w <= 1) { pid[y * TW + x] = bt; cov[y * TW + x] = 1; } else if (!pid[y * TW + x]) pid[y * TW + x] = bt; } }
// dilate ids into the gutters
for (let it = 0; it < 18; it++) { const o = pid.slice(); for (let y = 1; y < TH - 1; y++) for (let x = 1; x < TW - 1; x++) { const i = y * TW + x; if (!o[i]) pid[i] = o[i - 1] || o[i + 1] || o[i - TW] || o[i + TW]; } }
const ss = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const med = [[], [], []], ws = new Float32Array(TW * TH * 3), lum = new Float32Array(TW * TH);
for (let i = 0; i < TW * TH; i++) { const id = pid[i]; if (!id || id === 3) continue; const r = px[i * 3] / 255, g = px[i * 3 + 1] / 255, b = px[i * 3 + 2] / 255, mx = Math.max(r, g, b); const l = LUT[px[i * 3]] * .3 + LUT[px[i * 3 + 1]] * .6 + LUT[px[i * 3 + 2]] * .1;
  if (id === 1) { const o = ss(.3, .6, (r - b) / (mx + .001)) * ss(.34, .56, r); ws[i * 3 + 1] = o; ws[i * 3] = (1 - o) * ss(.22, .42, mx); lum[i] = o > .5 ? LUT[px[i * 3]] : l; } else { ws[i * 3 + 2] = ss(.12, .3, (b - r) / (mx + .001)) * ss(.12, .25, mx); lum[i] = LUT[px[i * 3 + 2]]; }
  if (i % 7 === 0) for (let k = 0; k < 3; k++) if (ws[i * 3 + k] > .9) med[k].push(lum[i]); }
const md = med.map(m => m.sort((x, y) => x - y)[m.length >> 1] || 1); console.log('medians', md.map(x => x.toFixed(3)), med.map(m => m.length));
for (let i = 0; i < TW * TH; i++) { const w = ws[i * 3] + ws[i * 3 + 1] + ws[i * 3 + 2]; if (pid[i] === 1 && w < 1) { const g0 = Math.min(px[i * 3], px[i * 3 + 1], px[i * 3 + 2]); for (let k = 0; k < 3; k++) B[i * 3 + k] = px[i * 3 + k] = Math.round(px[i * 3 + k] * .1 + g0 * .9); } if (w <= 0) continue; const m = ws[i * 3 + 1] > .5 ? md[1] : ws[i * 3 + 2] > 0 ? md[2] : md[0]; const sh = Math.min(1.7, lum[i] / m) * .5; const g = Math.round(255 * toS(Math.min(1, sh))); for (let k = 0; k < 3; k++) { M[i * 3 + k] = Math.round(255 * ws[i * 3 + k]); B[i * 3 + k] = Math.round(px[i * 3 + k] * (1 - w) + g * w); } }
// gutters: carry the finished colour and mask outward from the islands, so lighter meshes and small mips never sample a stray seam
{ let edge = []; for (let i = 0; i < TW * TH; i++) if (cov[i]) edge.push(i); for (let it = 0; it < 28; it++) { const nx = []; for (const i of edge) { const x = i % TW, y = i / TW | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= TW || Y >= TH) continue; const j = Y * TW + X; if (cov[j]) continue; cov[j] = 1; for (let k = 0; k < 3; k++) { B[j * 3 + k] = B[i * 3 + k]; M[j * 3 + k] = M[i * 3 + k]; } nx.push(j); } } edge = nx; } }
// ---- pants run up under the jacket so any jacket covers them: a waistband lofted from the hem line
const extra = { p: [], n: [], uv: [], w: [], i: [] };
{ let best = null, bq = 1e9; for (let y = 24; y < TH - 24; y += 11) for (let x = 24; x < TW - 24; x += 11) { let q = 0; for (let dy = -16; dy <= 16 && q < bq; dy += 4) for (let dx = -16; dx <= 16; dx += 4) { const i = (y + dy) * TW + x + dx; q += pid[i] === 2 && ws[i * 3 + 2] > .98 ? Math.abs(lum[i] / md[2] - 1) : 5; } if (q < bq) { bq = q; best = [(x + .5) / TW, (y + .5) / TH]; } } console.log('waist texel', bq.toFixed(2));
  const used = new Set(); for (let t = 0; t < nt; t++) if (part[t] === 2) for (let k = 0; k < 3; k++) used.add(idx[t * 3 + k]); const top = Math.max(...[...used].map(i => pos[i * 3 + 1])); let ys = [...used].map(i => pos[i * 3 + 1]).sort((a, b) => b - a); const y0 = ys[Math.floor(ys.length * .004)] - .035; const nA = 40, rad = new Float32Array(nA); const cz = JP.Hips.z;
  for (const i of used) { const y = pos[i * 3 + 1]; if (Math.abs(y - y0) > .025) continue; const x = pos[i * 3], z = pos[i * 3 + 2] - cz; const k = Math.floor(((Math.atan2(x, z) / (2 * Math.PI)) + 1) * nA) % nA; rad[k] = Math.max(rad[k], Math.hypot(x, z)); }
  for (let k = 0; k < nA; k++) if (!rad[k]) { let a = 1; while (!rad[(k + a) % nA]) a++; let b = 1; while (!rad[(k - b + nA) % nA]) b++; rad[k] = (rad[(k + a) % nA] + rad[(k - b + nA) % nA]) / 2; }
  for (let it = 0; it < 2; it++) { const o = rad.slice(); for (let k = 0; k < nA; k++) rad[k] = (o[k] * 2 + o[(k + 1) % nA] + o[(k + nA - 1) % nA]) / 4; }
  const rows = [[-.03, -.03], [.02, -.036], [.07, -.045], [.12, -.055]];
  // the top edge of the pants themselves turns inward, clear of any jacket's hem
  for (const i of used) { const y = pos[i * 3 + 1], x = pos[i * 3], z = pos[i * 3 + 2] - cz, r = Math.hypot(x, z), d = .034 * ss(y0 - .1, y0 + .005, y); if (r > .08) { pos[i * 3] = x * (1 - d / r); pos[i * 3 + 2] = cz + z * (1 - d / r); } } for (const [dy, dr] of rows) for (let k = 0; k <= nA; k++) { const an = ((k % nA) + .5) / nA * 2 * Math.PI, r = rad[k % nA] + dr; extra.p.push(Math.sin(an) * r, y0 + dy, cz + Math.cos(an) * r); extra.n.push(Math.sin(an), .1, Math.cos(an)); extra.uv.push(...best); const w = new Float32Array(OUT.length); const th = ss(1, 0, dy / .12) * .5, l = ss(-.06, .06, Math.sin(an) * r); w[0] = 1 - th; w[OUT.indexOf('LeftUpLeg')] = th * l; w[OUT.indexOf('RightUpLeg')] = th * (1 - l); extra.w.push(w); }
  for (let r = 0; r < rows.length - 1; r++) for (let k = 0; k < nA; k++) { const q = r * (nA + 1) + k; extra.i.push(q, q + 1, q + nA + 1, q + 1, q + nA + 2, q + nA + 1); } console.log('waist y', y0.toFixed(3), 'top', top.toFixed(3)); }
// ---- write
const D = new Document(); const buf = D.createBuffer(); D.createExtension(EXTTextureWebP).setRequired(true);
const tex = async (name, data, raw, size, q) => D.createTexture(name).setMimeType('image/webp').setImage(new Uint8Array(await sharp(data, raw ? { raw: { width: TW, height: TH, channels: 3 } } : undefined).resize(size, size).webp({ quality: q, smartSubsample: true }).toBuffer()));
const nImg = mat.getNormalTexture().getImage(), mr = mat.getMetallicRoughnessTexture();
const T = { b: await tex('base', B, true, TR < 15000 ? 1024 : 2048, 82), n: await tex('normal', nImg, false, TR < 15000 ? 512 : 1024, 88), m: await tex('mask', M, true, TR < 15000 ? 512 : 1024, 90) }; if (mr) T.r = await tex('mr', mr.getImage(), false, 512, 80);
const mm = D.createMaterial('cloth').setBaseColorTexture(T.b).setNormalTexture(T.n).setEmissiveTexture(T.m).setEmissiveFactor([0, 0, 0]).setMetallicFactor(0).setRoughnessFactor(1); if (T.r) mm.setMetallicRoughnessTexture(T.r);
const root = D.createNode('rider'), sk = D.createSkin('skin'), inv = [];
const bones = OUT.map(n => { const p = JP[n]; const b = D.createNode(n).setTranslation(p.toArray()); root.addChild(b); sk.addJoint(b); inv.push(...new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z).elements); return b; });
sk.setInverseBindMatrices(D.createAccessor().setType('MAT4').setArray(new Float32Array(inv)).setBuffer(buf));
for (const [name, id] of [['jacket', 1], ['pants', 2]]) { const re = new Map(), op = [], on = [], ou = [], oj = [], ow = [], oi = []; const push = (p, n, u, w) => { const o = [...w].map((x, k) => [x, k]).sort((a, b) => b[0] - a[0]).slice(0, 4); const s = o.reduce((a, b) => a + b[0], 0); op.push(...p); on.push(...n); ou.push(...u); oj.push(...o.map(q => q[0] > 0 ? q[1] : 0)); ow.push(...o.map(q => q[0] / s)); };
  for (let t = 0; t < nt; t++) if (part[t] === id) for (let k = 0; k < 3; k++) { const i = idx[t * 3 + k]; if (!re.has(i)) { re.set(i, re.size); push(pos.subarray(i * 3, i * 3 + 3), nor.subarray(i * 3, i * 3 + 3), uv.subarray(i * 2, i * 2 + 2), wt[i]); } oi.push(re.get(i)); }
  if (id === 2) { const o = re.size; for (let q = 0; q < extra.w.length; q++) push(extra.p.slice(q * 3, q * 3 + 3), extra.n.slice(q * 3, q * 3 + 3), extra.uv.slice(q * 2, q * 2 + 2), extra.w[q]); oi.push(...extra.i.map(x => x + o)); }
  { const r = simp({ pos: new Float32Array(op), nor: new Float32Array(on), uv: new Float32Array(ou), idx: oi }, TR / 2, TR < 15000 ? .03 : .02); console.log(name, 'err', r.e.toFixed(4)); oi.length = 0; for (const x of r.idx) oi.push(x); }
  const ac = (t, a) => D.createAccessor().setType(t).setArray(a).setBuffer(buf); const pr = D.createPrimitive().setMaterial(mm).setIndices(ac('SCALAR', new Uint32Array(oi))).setAttribute('POSITION', ac('VEC3', new Float32Array(op))).setAttribute('NORMAL', ac('VEC3', new Float32Array(on))).setAttribute('TEXCOORD_0', ac('VEC2', new Float32Array(ou))).setAttribute('JOINTS_0', ac('VEC4', new Uint8Array(oj))).setAttribute('WEIGHTS_0', ac('VEC4', new Float32Array(ow)));
  root.addChild(D.createNode(name).setMesh(D.createMesh(name).addPrimitive(pr)).setSkin(sk)); console.log(name, oi.length / 3); }
D.createScene().addChild(root); root.setExtras({ joints: Object.fromEntries(Object.entries(JP).map(([k, p]) => [k, p.toArray().map(x => +x.toFixed(4))])) });
for (const m of D.getRoot().listMeshes()) compactPrimitive(m.listPrimitives()[0]);
const tot = [...D.getRoot().listMeshes()].reduce((s, m) => s + m.listPrimitives()[0].getIndices().getCount() / 3, 0);
await D.transform(prune({ keepExtras: true }), unpartition(), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12, quantizeWeight: 8 }));
for (const m of D.getRoot().listMeshes()) console.log(m.getName(), m.listPrimitives()[0].getIndices().getCount() / 3);
await io.write(dst, D); console.log(dst, fs.statSync(dst).size);
await sharp(M, { raw: { width: TW, height: TH, channels: 3 } }).resize(700).jpeg().toFile('img/mask.jpg');
