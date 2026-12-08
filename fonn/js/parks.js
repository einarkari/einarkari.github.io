// The parks on Fannfell. Every park runs straight down the fall line (+z is downhill).
// s = metres from the top of the park, d = metres across it (+x). Heights of features are above the park's
// groomed base line, so every rail and jump follows the slope it sits on.

const kick = (s, d, L, theta, W, gap, rel = 15) => ({ type: 'kick', s, d, L, theta, W, gap, rel });
const rail = (s, d, len, h, kind = 'rail', ramp = 3) => ({ type: kind, s, d, len, h, ramp });

export const PARKS = [
  {
    id: 'plumb', name: 'Lóðlína', sub: 'Plumb Line', cx: 40, z0: 120, z1: 1060, hw: 24, lift: 46,
    level: 'Expert', color: '#ff5a36',
    blurb: 'Almost straight down from the summit shoulder. Seven big tables in a row on the steepest line on the mountain. Speed comes for free.',
    feats: [
      kick(95, 0, 11, 30, 9, 23, 13), kick(215, 0, 12, 31, 9, 23, 13), kick(340, -2, 12, 31, 9, 23, 13),
      kick(465, 2, 13, 32, 10, 28, 13), kick(600, 0, 13, 32, 10, 28, 13), kick(735, -2, 14, 33, 10, 28, 13),
      kick(845, 0, 12, 30, 10, 23, 14),
    ],
  },
  {
    id: 'bigair', name: 'Tindur', sub: 'Summit Big Air', cx: -330, z0: 360, z1: 690, hw: 30, lift: -48,
    level: 'Expert', color: '#ffb020',
    blurb: 'One kicker, one landing, all the air you can handle. A long straight run-in from the top station feeds the biggest jump on the mountain.',
    feats: [kick(125, 0, 17, 34, 11, 35, 12)],
  },
  {
    id: 'slope', name: 'Norðurljós', sub: 'Slopestyle', cx: 280, z0: 980, z1: 1760, hw: 28, lift: 50,
    level: 'Advanced', color: '#5ee0b0',
    blurb: 'The full slopestyle course: a rail section up top, three stepped-up tables through the middle and a jib line before the final jump.',
    feats: [
      rail(48, -10, 14, 0.8), rail(52, 9, 12, 0.5, 'box'), rail(105, 0, 20, 0.9),
      kick(180, 0, 9, 30, 7, 14, 15), kick(290, 0, 11, 31, 8, 22, 15), kick(405, 0, 13, 32, 9, 26, 14),
      rail(530, -9, 16, 0.8), rail(536, 9, 14, 0.5, 'box'), rail(590, 0, 12, 1.0),
      kick(645, 0, 12, 32, 9, 21, 14),
    ],
  },
  {
    id: 'pipe', name: 'Hraun', sub: 'Superpipe', cx: -480, z0: 1060, z1: 1360, hw: 26, lift: -44,
    level: 'Advanced', color: '#ff7a59',
    blurb: 'A 6.7 metre superpipe cut into the old lava ridge. Carve up the walls, boost out and spin back in.',
    pipe: { s0: 40, len: 220, F: 9, R: 6.6, H: 6.7 },
    feats: [],
  },
  {
    id: 'jib', name: 'Birki', sub: 'Jib Garden', cx: -80, z0: 1220, z1: 1570, hw: 26, lift: -48,
    level: 'Intermediate', color: '#9fd36a',
    blurb: 'Rails, boxes and small hits through the birch trees. Lap it, link it, learn every slide.',
    feats: [
      rail(35, -9, 10, 0.4, 'box'), rail(38, 8, 12, 0.6), kick(70, 0, 5, 26, 5, 7, 15),
      rail(105, -10, 14, 0.7), rail(110, 0, 10, 0.4, 'box'), rail(112, 10, 16, 0.8),
      kick(150, -6, 6, 28, 5, 9, 15), rail(165, 9, 12, 0.5, 'box'),
      rail(205, -8, 18, 0.9), rail(210, 6, 14, 0.6), kick(245, 0, 6, 28, 6, 9, 15),
      rail(280, -10, 12, 0.5, 'box'), rail(284, 0, 16, 0.8), rail(288, 10, 12, 0.5, 'box'),
    ],
  },
  {
    id: 'yard', name: 'Grunnbúðir', sub: 'Basecamp Yard', cx: -250, z0: 1640, z1: 1965, hw: 24, lift: 44,
    level: 'Beginner', color: '#6fc3ff',
    blurb: 'Right above the village. Small tables and wide boxes, the place to learn your first spins and grabs.',
    feats: [
      rail(40, -8, 8, 0.35, 'box'), kick(62, 6, 5, 26, 5, 6, 15), rail(105, -7, 10, 0.5),
      kick(122, 6, 6, 28, 5, 8, 15), rail(170, 0, 12, 0.4, 'box'), kick(205, -6, 6, 28, 6, 8, 15),
      rail(245, 7, 12, 0.6), kick(258, -7, 7, 30, 6, 14, 15),
    ],
  },
];

export const SUMMIT = { x: 0, z: 40 }; // free ride from the top of the mountain
export const VILLAGE = { x: 0, z: 2050 };
