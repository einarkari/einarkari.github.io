// Chess rules and a computer opponent for the outdoor chess tables in town.
// Board: 64 squares, index = rank * 8 + file (a1 = 0, h8 = 63). Pieces are 'PNBRQK' (white) and 'pnbrqk' (black).
// Full rules: castling, en passant, promotion, check, mate, stalemate, 50-move rule, threefold repetition and
// insufficient material. The engine is an alpha-beta search with piece-square tables; its strength is set by
// depth and a little randomness so every townsperson plays a bit differently.

const N = -8, S = 8, E = 1, W = -1;
const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const KING = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export const isWhite = p => p && p === p.toUpperCase();
export const sqName = i => 'abcdefgh'[i & 7] + ((i >> 3) + 1);
export const sqFrom = s => (s.charCodeAt(0) - 97) + (s.charCodeAt(1) - 49) * 8;

export class Chess {
  constructor(fen) { this.load(fen || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'); }

  load(fen) {
    const [pos, turn, cast, ep, half, full] = fen.split(' ');
    this.b = new Array(64).fill(null);
    let r = 7, f = 0;
    for (const c of pos) {
      if (c === '/') { r--; f = 0; } else if (c >= '1' && c <= '8') f += +c; else { this.b[r * 8 + f] = c; f++; }
    }
    this.turn = turn;
    this.castle = cast === '-' ? '' : cast;
    this.ep = ep === '-' ? -1 : sqFrom(ep);
    this.half = +half || 0;
    this.full = +full || 1;
    this.hist = [];
    this.reps = new Map();
    this._rep(1);
  }

  fen() {
    let s = '';
    for (let r = 7; r >= 0; r--) {
      let e = 0;
      for (let f = 0; f < 8; f++) { const p = this.b[r * 8 + f]; if (!p) e++; else { if (e) s += e; e = 0; s += p; } }
      if (e) s += e;
      if (r) s += '/';
    }
    return `${s} ${this.turn} ${this.castle || '-'} ${this.ep < 0 ? '-' : sqName(this.ep)} ${this.half} ${this.full}`;
  }
  _key() { return this.fen().split(' ').slice(0, 4).join(' '); }
  _rep(d) { const k = this._key(); this.reps.set(k, (this.reps.get(k) || 0) + d); }

  king(white) { const k = white ? 'K' : 'k'; return this.b.indexOf(k); }

  /** is square i attacked by the side `byWhite`? */
  attacked(i, byWhite) {
    const b = this.b, f = i & 7, r = i >> 3;
    const own = p => p && isWhite(p) === byWhite;
    // pawns
    const pr = byWhite ? r - 1 : r + 1, pc = byWhite ? 'P' : 'p';
    if (pr >= 0 && pr < 8) { if (f > 0 && b[pr * 8 + f - 1] === pc) return true; if (f < 7 && b[pr * 8 + f + 1] === pc) return true; }
    for (const [df, dr] of KNIGHT) { const ff = f + df, rr = r + dr; if (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) { const p = b[rr * 8 + ff]; if (own(p) && p.toLowerCase() === 'n') return true; } }
    for (const [df, dr] of KING) { const ff = f + df, rr = r + dr; if (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) { const p = b[rr * 8 + ff]; if (own(p) && p.toLowerCase() === 'k') return true; } }
    for (const [dirs, kinds] of [[DIAG, 'bq'], [ORTH, 'rq']]) for (const [df, dr] of dirs) {
      let ff = f + df, rr = r + dr;
      while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) {
        const p = b[rr * 8 + ff];
        if (p) { if (own(p) && kinds.includes(p.toLowerCase())) return true; break; }
        ff += df; rr += dr;
      }
    }
    return false;
  }
  inCheck(white = this.turn === 'w') { return this.attacked(this.king(white), !white); }

  /** pseudo-legal moves for the side to move */
  _pseudo() {
    const b = this.b, w = this.turn === 'w', out = [];
    const add = (from, to, flags = '', promo = null) => out.push({ from, to, piece: b[from], captured: flags === 'e' ? (w ? 'p' : 'P') : b[to], flags, promo });
    for (let i = 0; i < 64; i++) {
      const p = b[i];
      if (!p || isWhite(p) !== w) continue;
      const f = i & 7, r = i >> 3, t = p.toLowerCase();
      if (t === 'p') {
        const dir = w ? 1 : -1, r1 = r + dir, last = w ? 7 : 0, start = w ? 1 : 6;
        const push = (from, to, fl) => { if ((to >> 3) === last) for (const q of 'qrbn') add(from, to, fl, w ? q.toUpperCase() : q); else add(from, to, fl); };
        if (r1 >= 0 && r1 < 8 && !b[r1 * 8 + f]) {
          push(i, r1 * 8 + f, '');
          if (r === start && !b[(r + 2 * dir) * 8 + f]) add(i, (r + 2 * dir) * 8 + f, 'd');
        }
        for (const df of [-1, 1]) {
          const ff = f + df; if (ff < 0 || ff > 7 || r1 < 0 || r1 > 7) continue;
          const to = r1 * 8 + ff, q = b[to];
          if (q && isWhite(q) !== w) push(i, to, 'c');
          else if (to === this.ep) add(i, to, 'e');
        }
      } else if (t === 'n' || t === 'k') {
        for (const [df, dr] of t === 'n' ? KNIGHT : KING) {
          const ff = f + df, rr = r + dr; if (ff < 0 || ff > 7 || rr < 0 || rr > 7) continue;
          const to = rr * 8 + ff, q = b[to];
          if (!q) add(i, to); else if (isWhite(q) !== w) add(i, to, 'c');
        }
        if (t === 'k') {
          const home = w ? 4 : 60, them = !w;
          if (i === home && !this.attacked(home, them)) {
            if (this.castle.includes(w ? 'K' : 'k') && !b[home + 1] && !b[home + 2] && b[home + 3] === (w ? 'R' : 'r') && !this.attacked(home + 1, them) && !this.attacked(home + 2, them)) add(i, home + 2, 'k');
            if (this.castle.includes(w ? 'Q' : 'q') && !b[home - 1] && !b[home - 2] && !b[home - 3] && b[home - 4] === (w ? 'R' : 'r') && !this.attacked(home - 1, them) && !this.attacked(home - 2, them)) add(i, home - 2, 'q');
          }
        }
      } else {
        const dirs = t === 'b' ? DIAG : t === 'r' ? ORTH : DIAG.concat(ORTH);
        for (const [df, dr] of dirs) {
          let ff = f + df, rr = r + dr;
          while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) {
            const to = rr * 8 + ff, q = b[to];
            if (!q) add(i, to); else { if (isWhite(q) !== w) add(i, to, 'c'); break; }
            ff += df; rr += dr;
          }
        }
      }
    }
    return out;
  }

  moves() {
    const w = this.turn === 'w', out = [];
    for (const m of this._pseudo()) { this._make(m); if (!this.attacked(this.king(w), !w)) out.push(m); this._unmake(); }
    return out;
  }

  _make(m) {
    const b = this.b, w = this.turn === 'w';
    this.hist.push({ m, castle: this.castle, ep: this.ep, half: this.half, full: this.full });
    b[m.to] = m.promo || m.piece; b[m.from] = null;
    if (m.flags === 'e') b[m.to + (w ? -8 : 8)] = null;
    if (m.flags === 'k') { b[m.to - 1] = b[m.to + 1]; b[m.to + 1] = null; }
    if (m.flags === 'q') { b[m.to + 1] = b[m.to - 2]; b[m.to - 2] = null; }
    // castling rights go when the king or a rook moves, or a rook is taken on its corner
    const strip = sq => { if (sq === 0) this.castle = this.castle.replace('Q', ''); if (sq === 7) this.castle = this.castle.replace('K', ''); if (sq === 56) this.castle = this.castle.replace('q', ''); if (sq === 63) this.castle = this.castle.replace('k', ''); };
    if (m.piece === 'K') this.castle = this.castle.replace(/[KQ]/g, '');
    if (m.piece === 'k') this.castle = this.castle.replace(/[kq]/g, '');
    strip(m.from); strip(m.to);
    this.ep = m.flags === 'd' ? (m.from + m.to) >> 1 : -1;
    this.half = (m.piece.toLowerCase() === 'p' || m.captured) ? 0 : this.half + 1;
    if (!w) this.full++;
    this.turn = w ? 'b' : 'w';
  }
  _unmake() {
    const h = this.hist.pop(), m = h.m, b = this.b;
    this.turn = this.turn === 'w' ? 'b' : 'w';
    const w = this.turn === 'w';
    b[m.from] = m.piece; b[m.to] = m.flags === 'e' ? null : m.captured || null;
    if (m.flags === 'e') b[m.to + (w ? -8 : 8)] = m.captured;
    if (m.flags === 'k') { b[m.to + 1] = b[m.to - 1]; b[m.to - 1] = null; }
    if (m.flags === 'q') { b[m.to - 2] = b[m.to + 1]; b[m.to + 1] = null; }
    this.castle = h.castle; this.ep = h.ep; this.half = h.half; this.full = h.full;
  }

  /** play a move (from moves()); returns it with its SAN */
  play(m) {
    m.san = this.san(m);
    this._make(m);
    this._rep(1);
    const st = this.status();
    if (st.over && st.reason === 'checkmate') m.san += '#'; else if (this.inCheck()) m.san += '+';
    return m;
  }
  undo() { this._rep(-1); this._unmake(); }

  san(m) {
    if (m.flags === 'k') return 'O-O';
    if (m.flags === 'q') return 'O-O-O';
    const t = m.piece.toUpperCase();
    let s = '';
    if (t !== 'P') {
      s = t;
      const others = this.moves().filter(o => o.piece === m.piece && o.to === m.to && o.from !== m.from);
      if (others.length) {
        if (!others.some(o => (o.from & 7) === (m.from & 7))) s += 'abcdefgh'[m.from & 7];
        else if (!others.some(o => (o.from >> 3) === (m.from >> 3))) s += (m.from >> 3) + 1;
        else s += sqName(m.from);
      }
    } else if (m.captured) s = 'abcdefgh'[m.from & 7];
    if (m.captured) s += 'x';
    s += sqName(m.to);
    if (m.promo) s += '=' + m.promo.toUpperCase();
    return s;
  }

  insufficient() {
    const left = this.b.filter(p => p && p.toLowerCase() !== 'k');
    if (!left.length) return true;
    if (left.length === 1 && 'nb'.includes(left[0].toLowerCase())) return true;
    return false;
  }

  /** { over, winner: 'w' | 'b' | null, reason } */
  status() {
    const legal = this.moves().length;
    if (!legal) return this.inCheck() ? { over: true, winner: this.turn === 'w' ? 'b' : 'w', reason: 'checkmate' } : { over: true, winner: null, reason: 'stalemate' };
    if (this.half >= 100) return { over: true, winner: null, reason: '50-move rule' };
    if ((this.reps.get(this._key()) || 0) >= 3) return { over: true, winner: null, reason: 'repetition' };
    if (this.insufficient()) return { over: true, winner: null, reason: 'insufficient material' };
    return { over: false };
  }
}

// ------------------------------------------------------------------ the engine
const VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
// piece-square tables from white's point of view, a8 first (rank 8 at the top as written)
const PST = {
  p: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  n: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  b: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  r: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  q: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  k: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
  ke: [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50],
};
// table index for square i (a1 = 0): white reads rank 7 - r, black mirrors
const pidx = (i, white) => white ? (7 - (i >> 3)) * 8 + (i & 7) : (i >> 3) * 8 + (i & 7);

/** static evaluation from white's point of view */
export function evaluate(c) {
  let s = 0, mat = 0;
  for (const p of c.b) if (p && p.toLowerCase() !== 'k' && p.toLowerCase() !== 'p') mat += VAL[p.toLowerCase()];
  const endgame = mat < 2600;
  for (let i = 0; i < 64; i++) {
    const p = c.b[i]; if (!p) continue;
    const w = isWhite(p), t = p.toLowerCase();
    const tab = t === 'k' && endgame ? PST.ke : PST[t];
    const v = VAL[t] + tab[pidx(i, w)];
    s += w ? v : -v;
  }
  return s;
}

const MATE = 100000;
function order(ms) {
  // captures first, most valuable victim by least valuable attacker; promotions too
  return ms.map(m => [m, (m.captured ? 10 * VAL[m.captured.toLowerCase()] - VAL[m.piece.toLowerCase()] + 1000 : 0) + (m.promo ? 800 : 0)]).sort((a, b) => b[1] - a[1]).map(x => x[0]);
}

function quiesce(c, a, b, sign, budget) {
  budget.n++;
  const stand = sign * evaluate(c);
  if (stand >= b) return stand;
  if (stand > a) a = stand;
  if (budget.n > budget.max) return a;
  for (const m of order(c.moves().filter(m => m.captured || m.promo))) {
    c._make(m);
    const v = -quiesce(c, -b, -a, -sign, budget);
    c._unmake();
    if (v >= b) return v;
    if (v > a) a = v;
  }
  return a;
}

function search(c, depth, a, b, sign, ply, budget) {
  budget.n++;
  const ms = c.moves();
  if (!ms.length) return c.inCheck() ? -MATE + ply : 0;
  if (c.half >= 100) return 0;
  if (depth <= 0) return quiesce(c, a, b, sign, budget);
  let best = -Infinity;
  for (const m of order(ms)) {
    c._make(m);
    const v = -search(c, depth - 1, -b, -a, -sign, ply + 1, budget);
    c._unmake();
    if (v > best) best = v;
    if (v > a) a = v;
    if (a >= b) break;
  }
  return best;
}

/** pick a move. level 0..3: search depth 1..3 plus quiescence, and less noise the stronger they are */
export function bestMove(c, level = 2, rand = Math.random) {
  const ms = c.moves();
  if (!ms.length) return null;
  const depth = [1, 2, 2, 3][level] || 2, noise = [120, 45, 15, 4][level] ?? 20;
  const sign = c.turn === 'w' ? 1 : -1;
  const budget = { n: 0, max: [4000, 20000, 60000, 160000][level] || 60000 };
  const scored = [];
  for (const m of order(ms)) {
    c._make(m);
    const v = -search(c, depth - 1, -Infinity, Infinity, -sign, 1, budget);
    c._unmake();
    scored.push([m, v + (rand() - 0.5) * noise]);
  }
  scored.sort((x, y) => y[1] - x[1]);
  return scored[0][0];
}
