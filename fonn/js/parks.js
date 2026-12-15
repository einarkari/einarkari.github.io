// The parks on Fannfell. Each park runs down the fall line (+z is downhill) and winds left and right
// between its features (terrain.js works out the bends; every jump and rail sits on a straight stretch).
// s = metres from the top of the park, d = metres across it (+x). Heights of features are above the park's
// groomed base line, so every rail and jump follows the slope it sits on.

const kick = (s, d, L, theta, W, gap, rel = 15) => ({ type: 'kick', s, d, L, theta, W, gap, rel });
const rail = (s, d, len, h, kind = 'rail', ramp = 3) => ({ type: kind, s, d, len, h, ramp });
// a chalet standing in the run: a snow kicker drifted up against its uphill gable throws you onto the roof, where the
// ridge slides like a rail; a snow drift below the far gable is the landing. With a gap there is open air between the
// lip and the house (come up short and you hit the wall). The house is level, so it shows more wall downhill.
// w = width across the run, len = length down it, he0 = eaves above the snow at the uphill end, rise = eaves to ridge.
const chalet = (s, d, o = {}) => ({ type: 'chalet', s, d, theta: 22, w: 8, len: 12, he0: 0.7, rise: 1.3, gap: 0, rel: 20, ...o });

export const PARKS = [
  {
    id: 'plumb', name: 'Lóðlína', sub: 'Plumb Line', cx: 40, z0: 120, z1: 1060, hw: 24, lift: 46,
    level: 'Expert', color: '#ff5a36',
    blurb: 'Almost straight down from the summit shoulder. Six huge tables in a row on the steepest line on the mountain. Speed comes for free.',
    feats: [
      kick(125, 0, 14, 32, 10, 30, 13), kick(250, 0, 15, 33, 11, 33, 13), kick(395, -2, 15, 33, 11, 34, 13),
      kick(540, 2, 16, 34, 12, 37, 13), kick(685, 0, 16, 34, 12, 37, 13), kick(815, 0, 15, 33, 11, 32, 13),
    ],
  },
  {
    id: 'bigair', name: 'Tindur', sub: 'Summit Big Air', cx: -330, z0: 360, z1: 690, hw: 30, lift: -48,
    level: 'Expert', color: '#ffb020',
    blurb: 'One kicker, one landing, all the air you can handle. A long straight run-in from the top station feeds the biggest jump on the mountain.',
    feats: [kick(150, 0, 22, 36, 14, 48, 12)],
  },
  {
    id: 'slope', name: 'Norðurljós', sub: 'Slopestyle', cx: 280, z0: 980, z1: 1760, hw: 28, lift: 50,
    level: 'Advanced', color: '#5ee0b0',
    blurb: 'The full slopestyle course: a rail section up top, three stepped-up tables through the middle and a jib line before the final jump.',
    feats: [
      rail(48, -10, 14, 0.8), rail(52, 9, 12, 0.5, 'box'), rail(105, 0, 20, 0.9),
      kick(180, 0, 12, 30, 8, 22, 15), kick(300, 0, 14, 32, 9, 30, 14), kick(430, 0, 16, 33, 10, 36, 13),
      rail(560, -9, 16, 0.8), rail(566, 9, 14, 0.5, 'box'), rail(615, 0, 12, 1.0),
      kick(665, 0, 15, 33, 10, 32, 13),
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
    id: 'jib', name: 'Birki', sub: 'Jib Garden', cx: -80, windK: 0.5, z0: 1220, z1: 1570, hw: 26, lift: -48,
    level: 'Intermediate', color: '#9fd36a',
    blurb: 'Rails, boxes and small hits through the birch trees. Lap it, link it, learn every slide.',
    feats: [
      rail(32, -9, 10, 0.4, 'box'), rail(35, 8, 12, 0.6), kick(64, 0, 6, 27, 5, 9, 15),
      rail(125, -10, 14, 0.7), rail(128, 0, 10, 0.4, 'box'), rail(130, 10, 16, 0.8),
      kick(165, -6, 7, 28, 6, 11, 15), rail(168, 9, 12, 0.5, 'box'),
      rail(228, -8, 18, 0.9), rail(232, 6, 14, 0.6), kick(262, 0, 7, 29, 6, 12, 15),
      rail(300, -10, 12, 0.5, 'box'), rail(303, 0, 14, 0.8), rail(306, 10, 12, 0.5, 'box'),
    ],
  },
  {
    id: 'yard', name: 'Grunnbúðir', sub: 'Basecamp Yard', cx: -250, windK: 0.5, z0: 1640, z1: 1965, hw: 24, lift: 44,
    level: 'Beginner', color: '#6fc3ff',
    blurb: 'Right above the village. Small tables and wide boxes, the place to learn your first spins and grabs.',
    feats: [
      rail(54, -8, 10, 0.35, 'box'), kick(62, 6, 6, 26, 5, 8, 15),
      rail(116, -7, 10, 0.5), kick(122, 6, 7, 28, 6, 10, 15),
      rail(198, 8, 12, 0.4, 'box'), kick(205, -6, 7, 28, 6, 10, 15),
      rail(250, 7, 12, 0.6), kick(255, -7, 9, 31, 7, 18, 14),
    ],
  },
  {
    id: 'town', name: 'Bærinn', sub: 'Town Park', cx: 430, windK: 0.45, z0: 1420, z1: 2030, hw: 26, lift: 46,
    level: 'Intermediate', color: '#ffd166',
    blurb: 'Down through the middle of town between the wooden chalets, to the main street. Rails, boxes and jumps all the way, and snow kickers onto four chalets: land on the roof and slide the ridge.',
    feats: [
      rail(34, -9, 12, 0.45, 'box'), rail(36, 9, 14, 0.7),
      kick(70, -7, 6, 27, 6, 9, 15), kick(72, 7, 7, 28, 6, 11, 15),
      rail(124, -10, 16, 0.8), rail(127, 0, 12, 0.5, 'box'), rail(130, 10, 14, 0.6),
      chalet(172, 0),
      rail(232, -9, 18, 0.9), rail(236, 8, 12, 0.4, 'box'),
      kick(272, -7, 7, 28, 6, 11, 15), kick(274, 7, 6, 27, 5, 9, 15),
      rail(326, -10, 14, 0.6, 'box'), rail(328, 0, 20, 1.0), rail(331, 10, 12, 0.6),
      chalet(364, 0, { gap: 4, w: 9 }),
      rail(432, -8, 14, 0.7), rail(434, 8, 16, 0.5, 'box'),
      chalet(462, -8, { w: 7, len: 10 }), chalet(466, 8, { w: 7, len: 10, rise: 1.1 }),
      rail(526, 0, 18, 0.6, 'box'),
    ],
  },
];

export const SUMMIT = { x: 0, z: 40 }; // free ride from the top of the mountain
export const VILLAGE = { x: 0, z: 2050 };
