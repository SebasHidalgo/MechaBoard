import {
  bands,
  both,
  box,
  closed,
  cuts,
  mirrored,
  open,
  unfold,
  wheel,
  whole,
  type Geometry,
  two,
} from "./sketch";

function bus(): Geometry {
  const v = unfold(98, 330);
  const { k, T, F, B } = v;
  const top = k.clip(
    T,
    mirrored("0,0,80 30,1.5,14 39,10,8 39,322,6 33,330,5 0,330"),
  );
  bands(k, T, top, 39, [
    ["windshield", 22, 3, box(-39, -22, 39, 25)],
    ["roof", 308, -3],
    ["rear_glass", 330, 0, box(-39, 305, 39, 352)],
  ]);
  k.tint(
    T,
    "M -35 9 Q 0 1 35 9 L 35 19 Q 0 12 -35 19 Z",
    "M -34 314 Q 0 317 34 314 L 34 324 Q 0 328 -34 324 Z",
  );
  k.line(
    T,
    box(-10, 84, 10, 106, 2),
    box(-10, 226, 10, 248, 2),
    box(-20, 138, 20, 192, 5),
    open("-13,150 13,150"),
    open("-13,180 13,180"),
    ...two(open("34,28 34,302")),
  );
  const outline = mirrored("0,98,80 33,96,8 38,82,5 39,22,5 35,12,4");
  whole(k, F, "front", outline, [0, 34]);
  k.tint(
    F,
    closed("-33,91,6 33,91,6 35,46,4 -35,46,4"),
    ...two(box(22, 22, 35, 29, 2)),
    ...two(box(24, 0, 37, 13, 3)),
  );
  k.line(
    F,
    open("0,46 0,91"),
    box(-20, 82, 20, 89, 1),
    box(-10, 26, 10, 33, 2),
    open("-38,20 38,20"),
    ...two(open("4,47 20,58")),
  );
  whole(k, B, "rear", outline, [0, 42]);
  k.tint(
    B,
    closed("-30,91,5 30,91,5 31,68,3 -31,68,3"),
    ...two(box(31, 36, 37, 58, 2)),
    ...two(box(17, 0, 38, 13, 3)),
  );
  k.line(
    B,
    box(-27, 24, 27, 58, 2),
    ...[32, 38, 44].map((h) => open(`-20,${h} 20,${h}`)),
    open("-38,20 38,20"),
  );
  both(v, (side, S, Tm, Fm) => {
    k.zone(
      `${side}_mirror`,
      Tm,
      closed("37,3,1 46,-3,2 50,2,2 40,9,1"),
      [45, 2],
      { hit: box(31, -22, 79, 24) },
    );
    const clip = k.clip(
      S,
      closed(
        "5,13,3 1,19,4 0.5,42,6 5,92,10 60,98,80 322,97,8 329.5,88,6 330,20,4 325,13,3 @262,15.5,18.5,-7.8,187.8 @58,15.5,18.5,-7.8,187.8",
      ),
    );
    cuts(k, S, clip, side, [
      ["front_side", "0,13 110,13 110,98 0,98", [96, 43]],
      ["middle_side", "110,13 220,13 220,98 110,98", [165, 43]],
      ["rear_side", "220,13 330,13 330,98 220,98", [304, 43]],
    ]);
    wheel(k, S, `${side}_front_wheel`, 58, 15.5);
    wheel(k, S, `${side}_rear_wheel`, 262, 15.5);
    k.zone(
      `${side}_mirror`,
      Fm,
      closed("40,66,1 40,84,2 46,84,2 46,66,1"),
      [43, 75],
    );
    k.tint(
      S,
      ...[0, 1, 2, 3, 4, 5, 6].map((i) =>
        box(46 + 39 * i, 54, 82 + 39 * i, 87, 2),
      ),
      box(1.5, 24, 6, 32, 1),
      box(325, 30, 329.5, 44, 1),
    );
    k.line(
      S,
      open("6,50 326,50"),
      box(84, 17, 238, 40, 1),
      ...[122.5, 161, 199.5].map((s) => open(`${s},17 ${s},40`)),
      ...[24, 30, 36].map((h) => open(`294,${h} 322,${h}`)),
    );
    if (side === "left") {
      k.tint(S, closed("9,54,2 12,86,3 40,87,2 40,54,2"));
      return;
    }
    k.tint(
      S,
      closed("8,54,2 11,86,3 17,86,1 17,54,1"),
      box(22, 42, 30, 85, 1),
      box(32, 42, 40, 85, 1),
    );
    k.line(S, box(20, 15, 42, 88, 1), open("31,15 31,88"));
  });
  return k.g;
}

export default bus();
