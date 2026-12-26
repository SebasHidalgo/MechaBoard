import {
  around,
  bands,
  both,
  box,
  closed,
  cuts,
  mirrored,
  open,
  ring,
  unfold,
  wheel,
  whole,
  type Geometry,
  two,
} from "./sketch";

function tractor(): Geometry {
  const v = unfold(96, 252);
  const { k, T, F, B } = v;
  const top = k.clip(
    T,
    mirrored("0,0,80 35,1,5 38,7,4 38,64,10 33,74,5 37,84,4 37,174,4 0,176"),
  );
  bands(k, T, top, 38, [
    ["hood", 82, 2],
    ["windshield", 104, 2, box(-37, 64, 37, 110)],
    ["roof", 176, 0],
  ]);
  k.zone("chassis", T, box(-13, 176, 13, 252, 2), [0, 192], {
    hit: box(-23, 177, 23, 252),
  });
  k.tint(T, "M -33 87 Q 0 83 33 87 L 33 101 Q 0 98 -33 101 Z");
  k.line(
    T,
    ...two(open("21,9 25,80")),
    open("-21,9 21,9"),
    ...two(open("27,24 36,28,6 36,62,6 28,66")),
    open("-36,128 36,128"),
    ring(0, 216, 12),
    ...two(open("3,217 3,228")),
    open("-13,184 13,184"),
    open("-13,246 13,246"),
  );
  whole(
    k,
    F,
    "front",
    mirrored("0,92,60 32,90,8 37,62,3 37,44,2 39,38,4 39,12,3 35,9,3"),
    [0, 40],
  );
  k.tint(
    F,
    ...two(closed("1.5,84,1 30,84,3 33,65,2 1.5,65,1")),
    ...two(box(23, 26, 36, 35, 2)),
    ...two(box(24, 0, 38, 11, 3)),
  );
  k.line(
    F,
    box(-17, 22, 17, 57, 3),
    ...[-8.5, 0, 8.5].map((w) => open(`${w},24 ${w},55`)),
    open("-22,56 -20,62,4 20,62,4 22,56"),
    ...two(open("17,20 39,20")),
  );
  whole(
    k,
    B,
    "rear",
    mirrored(
      "0,92,60 32,90,8 37,62,3 37,32,2 39,30,1 39,5,2 15,5,1 15,18 0,18",
    ),
    [0, 54],
  );
  k.tint(B, box(-12, 62, 12, 76, 2), ...two(box(18, 23, 36, 28, 1)));
  k.line(
    B,
    box(-30, 36, 30, 86, 3),
    ...two(open("15,30 39,30")),
    ...two(open("27,5 27,22")),
    ...two(open("13,18 13,30")),
  );
  both(v, (side, S, Tm, Fm, Bm) => {
    k.zone(
      `${side}_mirror`,
      Tm,
      closed("37,88,1 47,86,2 48,94,2 37,96,1"),
      [46, 91],
      { hit: box(27, 68, 73, 114) },
    );
    const clip = k.clip(
      S,
      closed(
        "4,10,3 1,16,3 0.5,48,6 6,54,8 50,58,30 82,60,4 96,87,8 130,92,40 174,91,5 176,18,2 @44,16,19.5,6,174 22,13,3",
      ),
    );
    cuts(k, S, clip, side, [
      ["front_fender", "0,10 86,10 86,61 0,61", [44, 49], around([44, 49])],
      ["front_door", "86,10 176,10 176,92 80,92 80,61 86,61", [132, 46]],
    ]);
    const chassis = `${side}_chassis_side`;
    k.zone(chassis, S, closed("198,30 203,38,2 229,38,2 234,30"), [216, 49], {
      hit: box(177, 36, 252, 82),
    });
    k.zone(chassis, S, box(176, 18, 252, 30, 1), [214, 24]);
    wheel(k, S, `${side}_front_wheel`, 44, 16);
    const rear = `${side}_rear_wheel`;
    wheel(k, S, rear, 200, 16, box(177, -10, 256, 36));
    wheel(k, S, rear, 234, 16, "");
    k.zone(rear, Tm, box(15.5, 184, 39, 214, 3), [27, 199]);
    k.zone(rear, Tm, box(15.5, 218, 39, 248, 3), [27, 233]);
    k.line(Tm, open("27,186 27,212"), open("27,220 27,246"));
    k.zone(
      `${side}_mirror`,
      S,
      closed("84,62,1 84,80,2 89,80,2 89,62,1"),
      [86, 71],
    );
    k.zone(`${side}_mirror`, Fm, box(40, 58, 45, 78, 1.5), [42, 68]);
    k.zone(`${side}_mirror`, Bm, box(40, 58, 45, 78, 1.5), [42, 68]);
    k.tint(
      S,
      closed("92,64,2 100,83,3 122,83,2 122,64,2"),
      box(140, 66, 160, 80, 3),
      box(1.5, 30, 8, 40, 2),
      box(98, 7, 150, 18, 5),
    );
    k.line(
      S,
      open("8,52 80,57"),
      open("90,22 90,60"),
      open("127,22 127,89"),
      open("115,56 122,56"),
    );
  });
  return k.g;
}

export default tractor();
