// OSM railway=stop nodes projected onto the bundled tracks (BBBike Tokyo,
// 2026-12-05, © OpenStreetMap contributors, ODbL 1.0). All offsets are
// within 0.5 m of their track. Keys use both endpoints in half metres.
// Both tracks in each pair run opposite to their stored coordinate order
// for left-hand running. Colours and speeds are illustrative.
interface LocalRun {
  stations: number[];
  cruise: number;
  stripe: number;
  cars: number;
}

const runs = new Map<string, LocalRun>([
  // Chuo rapid · 神田 – 御茶ノ水
  ['2540,-1807,1080,-6526', { stations: [1367.2, 2568.4], cruise: 75, stripe: 0xf15a22, cars: 10 }],
  ['2149,-6159,2523,-1812', { stations: [1296.6], cruise: 75, stripe: 0xf15a22, cars: 10 }],
  // Yamanote · 五反田
  ['-4158,11729,-6438,8998', { stations: [930.4], cruise: 68, stripe: 0x86c440, cars: 11 }],
  ['-6447,9000,-4175,11740', { stations: [888.6], cruise: 68, stripe: 0x86c440, cars: 11 }],
  // Saikyo · 恵比寿 – 渋谷
  ['-6832,7320,-8936,299', { stations: [904.3, 2410.4], cruise: 78, stripe: 0x00b48d, cars: 10 }],
  ['-8944,298,-6851,7288', { stations: [1406.3, 2915.9], cruise: 78, stripe: 0x00b48d, cars: 10 }],
  // Chuo-Sobu · 千駄ケ谷 – 代々木
  [
    '-5969,-1834,-9280,-3521',
    { stations: [703.0, 1690.4], cruise: 70, stripe: 0xffd400, cars: 10 },
  ],
  [
    '-9328,-3511,-5970,-1823',
    { stations: [454.8, 1447.2], cruise: 70, stripe: 0xffd400, cars: 10 },
  ],
  // Yamanote · 新大久保 – 高田馬場
  [
    '-9389,-3956,-8244,-10872',
    { stations: [1287.5, 2590.4], cruise: 68, stripe: 0x86c440, cars: 11 },
  ],
  [
    '-8262,-10881,-9398,-3954',
    { stations: [957.8, 2261.7], cruise: 68, stripe: 0x86c440, cars: 11 },
  ],
  // Saikyo · 池袋 – 板橋
  [
    '-8172,-11032,-5743,-16536',
    { stations: [1018.7, 2855.3], cruise: 78, stripe: 0x00b48d, cars: 10 },
  ],
  [
    '-5756,-16536,-7508,-12635',
    { stations: [153.7, 1991.2], cruise: 78, stripe: 0x00b48d, cars: 10 },
  ],
]);

export function localRun(road: number[], scale: number) {
  if (scale !== 2) return;
  return runs.get(`${road[2]},${road[3]},${road.at(-2)},${road.at(-1)}`);
}
