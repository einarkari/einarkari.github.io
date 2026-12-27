// attribute-aware simplification: keeps UV layout and normals, optional lock per vertex
import { MeshoptSimplifier as S } from 'meshoptimizer'; await S.ready;
export function simp({ pos, nor, uv, idx, lock }, target, err = .01) { const n = pos.length / 3, A = new Float32Array(n * 5); for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) A[i * 5 + k] = nor[i * 3 + k]; A[i * 5 + 3] = uv[i * 2]; A[i * 5 + 4] = uv[i * 2 + 1]; }
  const [out, e] = S.simplifyWithAttributes(new Uint32Array(idx), pos, 3, A, 5, [.4, .4, .4, 3, 3], lock || null, Math.max(3, Math.floor(target) * 3), err, []); return { idx: Array.from(out), e }; }
