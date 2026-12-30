import {
  both,
  box,
  closed,
  open,
  unfold,
  wheel,
  whole,
  type Geometry,
  two,
} from "./sketch";

function quad(): Geometry {
  const v = unfold(92, 176, { faces: false });
  const { k, T } = v;
  const body =
    "4,44,3 6,57,4 42,62,5 54,72,4 58,89,3 67,92,3 71,81,3 86,77,6 98,71,5 136,71,6 147,65,3 172,63,3 175,54,3 172,39,2 @142,26,31,22,165 108,24,3 70,24,3 @34,26,31,15,160";
  both(v, (side, S, Tm) => {
    wheel(k, S, `${side}_front_wheel`, 34, 26);
    wheel(k, S, `${side}_rear_wheel`, 142, 26);
    whole(k, S, `${side}_side`, closed(body), [90, 48]);
    k.zone(
      `${side}_side`,
      Tm,
      closed("16,60,3 30,58,3 30,116,3 16,118,3"),
      [23, 88],
    );
    k.zone(`${side}_front_wheel`, Tm, box(30, 8, 46, 58, 6), [38, 33]);
    k.zone(`${side}_rear_wheel`, Tm, box(27, 118, 46, 170, 7), [36, 144]);
    k.tint(S, closed("4,46,1 4,54,2 12,56,2 12,47,1"));
    k.line(S, open("86,77 98,64,4 136,64,4 147,66"), box(76, 30, 106, 58, 4));
  });
  k.zone(
    "front",
    T,
    closed("-28,3,8 28,3,8 31,30,6 30,56,6 -30,56,6 -31,30,6"),
    [0, 28],
  );
  k.zone(
    "rear",
    T,
    closed(
      "-28,120,8 -17,126,4 -15,144,3 15,144,3 17,126,4 28,120,8 30,150,6 26,173,8 -26,173,8 -30,150,6",
    ),
    [0, 160],
  );
  k.zone(
    "seat",
    T,
    closed("-13,96,5 13,96,5 15,120,5 13,146,6 -13,146,6 -15,120,5"),
    [0, 121],
    { hit: box(-23, 98, 23, 144) },
  );
  k.zone("handlebar", T, closed("-11,50,3 11,50,3 14,96,4 -14,96,4"), [0, 76], {
    hit: box(-23, 50, 23, 96),
  });
  k.zone(
    "handlebar",
    T,
    closed("-42,66,2 -8,58,4 8,58,4 42,66,2 42,73,2 8,66,4 -8,66,4 -42,73,2"),
    [0, 62],
  );
  k.tint(T, ...two(closed("13,2.5,1 24,3,2 25,8,2 14,7,1")));
  k.line(
    T,
    box(-20, 10, 20, 32, 3),
    open("-20,17.5 20,17.5"),
    open("-20,24.5 20,24.5"),
    box(-20, 148, 20, 170, 3),
    open("-20,155.5 20,155.5"),
    open("-20,163 20,163"),
  );
  return k.g;
}

export default quad();
