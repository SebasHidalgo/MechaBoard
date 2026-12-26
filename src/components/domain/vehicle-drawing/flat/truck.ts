import {
  bands,
  both,
  box,
  closed,
  mirrored,
  open,
  unfold,
  wheel,
  whole,
  type Geometry,
  two,
} from "./sketch";

function truck(): Geometry {
  const v = unfold(98, 250);
  const { k, T, F, B } = v;
  const cab = k.clip(T, mirrored("0,0,60 26,1.5,12 35,10,10 35,74,3 0,74"));
  bands(k, T, cab, 35, [
    ["windshield", 24, 2, box(-35, -22, 35, 25.5)],
    ["roof", 74, 0],
  ]);
  whole(k, T, "cargo", box(-38, 82, 38, 250, 2), [0, 166]);
  k.tint(T, "M -30 7 Q 0 1 30 7 L 31 21 Q 0 17 -31 21 Z");
  k.line(
    T,
    ...two(open("12,74 12,82")),
    box(-34, 86, 34, 246, 1),
    ...[118, 150, 182, 214].map((s) => open(`-34,${s} 34,${s}`)),
  );
  whole(
    k,
    F,
    "front",
    mirrored("0,98 38,98,2 38,33,2 35,31 35,22,5 31,16,4"),
    [0, 40],
  );
  k.tint(
    F,
    closed("-27,70,4 27,70,4 31,50,3 -31,50,3"),
    ...two(box(19, 23, 31, 30, 2)),
    ...two(box(22, 0, 34, 16, 3)),
  );
  k.line(
    F,
    open("-35,48 -30,73,6 0,76,40 30,73,6 35,48"),
    box(-15, 33, 15, 42, 2),
    open("-12,37.5 12,37.5"),
    open("-35,21 35,21"),
  );
  whole(
    k,
    B,
    "rear",
    mirrored("0,98 38,98,2 38,31,2 30,31 30,18,2 0,18"),
    [0, 64],
  );
  k.tint(B, ...two(box(22, 21, 29, 27, 1)), ...two(box(13, 0, 36, 18, 3)));
  k.line(
    B,
    box(-35, 34, 35, 95, 1),
    open("0,34 0,95"),
    ...two(open("7,34 7,95")),
    ...two(open("24.5,0 24.5,18")),
  );
  both(v, (side, S, Tm, Fm) => {
    k.zone(
      `${side}_mirror`,
      Tm,
      closed("35,4,1 46,2,2 47,9,2 35,11,1"),
      [45, 6],
      { hit: box(30, -18, 76, 28) },
    );
    const front = k.clip(
      S,
      closed(
        "5,16,3 1,22,4 0.5,42,5 4,48,4 16,73,8 45,76,30 75,74,4 77,20,2 @40,14,17,7,173",
      ),
    );
    k.zone(`${side}_front_door`, S, box(0, 16, 77, 76), [52, 49], {
      clip: front,
    });
    const load = k.clip(
      S,
      closed(
        "82,98,2 250,98,2 250,31 247,31 247,20,2 @200,14,17,20.7,159.3 77.5,20 77.5,31 82,31",
      ),
    );
    k.zone(`${side}_cargo_side`, S, box(77.5, 20, 250, 98), [165, 64], {
      clip: load,
    });
    wheel(k, S, `${side}_front_wheel`, 40, 14);
    wheel(k, S, `${side}_rear_wheel`, 200, 14);
    k.zone(
      `${side}_mirror`,
      S,
      closed("13,50,1 13,67,2 18,67,2 18,50,1"),
      [15, 58],
    );
    k.zone(`${side}_mirror`, Fm, box(36.5, 50, 41.5, 68, 1.5), [39, 59]);
    k.tint(
      S,
      closed("24,50,2 31,70,3 62,70,2 62,50,2"),
      box(1.5, 25, 7, 33, 1),
      box(104, 9, 134, 21, 4),
      box(245, 22, 249.5, 29, 1),
    );
    k.line(
      S,
      open("21,20 21,47 30,73"),
      open("67,20 67,74"),
      open("56,44 62,44"),
      open("82,35 250,35"),
      ...[110, 138, 166, 194, 222].map((s) => open(`${s},35 ${s},96`)),
    );
  });
  return k.g;
}

export default truck();
