import {
  both,
  box,
  closed,
  mirrored,
  open,
  ring,
  unfold,
  whole,
  type Geometry,
  two,
} from "./sketch";

function other(): Geometry {
  const v = unfold(86, 220);
  const { k, T, F, B } = v;
  whole(
    k,
    T,
    "top",
    mirrored("0,0 42,0,10 50,10,8 50,210,8 42,220,10 0,220"),
    [0, 110],
  );
  k.line(T, box(-40, 64, 40, 158, 6));
  const outline = mirrored("0,84 38,84,8 40,56,3 50,52,5 50,22,5 45,14,4");
  const glass = closed("-34,79,4 34,79,4 36,60,2 -36,60,2");
  whole(k, F, "front", outline, [0, 34]);
  k.tint(
    F,
    glass,
    ...two(box(34, 34, 46, 42, 2)),
    ...two(box(32, 0, 46, 15, 3)),
  );
  whole(k, B, "rear", outline, [0, 34]);
  k.tint(
    B,
    glass,
    ...two(box(36, 34, 46, 44, 2)),
    ...two(box(32, 0, 46, 15, 3)),
  );
  const body =
    "6,14,3 2,20,4 2,50,8 58,56,4 68,84,8 150,84,8 160,56,4 214,54,5 218,20,4 214,14,3 @172,17,20,-8.6,188.6 @48,17,20,-8.6,188.6";
  both(v, (side, S) => {
    whole(k, S, `${side}_side`, closed(body), [110, 40]);
    k.tint(
      S,
      ring(48, 17, 17),
      ring(172, 17, 17),
      closed("74,60,2 76,79,3 144,79,3 146,60,2"),
    );
    k.line(S, ring(48, 17, 9), ring(172, 17, 9), open("110,22 110,56"));
  });
  return k.g;
}

export default other();
