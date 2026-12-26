# Gives the text face a plain 0 in place of its slashed one (docs/design-system.md, "Type"): python plain-zero.py <font.woff2> (needs fonttools and brotli).
import sys

from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._g_l_y_f import GlyphCoordinates
from fontTools.varLib.iup import iup_delta

# The outline's lowest middle and leftmost points, and the top right quarter of the slashed counter, from its right side to its top.
FOOT, LEFT = 0, 4
QUARTER = [31, 32, 33, 34, 35, 36]


def plain(points):
    """The zero's own outline, with one whole counter made of that quarter and its mirrors; linear, so it holds for a variation's deltas too."""
    cx, cy = points[FOOT][0], points[LEFT][1]
    top_right = [points[i] for i in QUARTER]
    top_left = [(2 * cx - x, y) for x, y in reversed(top_right)][1:]
    bottom_left = [(2 * cx - x, 2 * cy - y) for x, y in top_right][1:]
    bottom_right = [(x, 2 * cy - y) for x, y in reversed(top_right)][1:-1]
    return points[:16] + top_right + top_left + bottom_left + bottom_right


path = sys.argv[1]
font = TTFont(path)
glyf, gvar = font["glyf"], font["gvar"]
zero = glyf["zero"]
zero.expand(glyf)
assert zero.endPtsOfContours == [15, 26, 38], "not the slashed zero this knows"

was, ends = list(zero.coordinates), zero.endPtsOfContours
for v in gvar.variations["zero"]:
    # Every point's delta, the left-out ones worked out from their neighbours, then the four of the metrics.
    full = iup_delta(v.coordinates, was + [(0, 0), (font["hmtx"]["zero"][0], 0), (0, 0), (0, 0)], ends)
    v.coordinates = [(round(x), round(y)) for x, y in plain(full[:39])] + full[39:]
now = plain(was)
on = [zero.flags[i] for i in QUARTER]
zero.flags = type(zero.flags)([*zero.flags[:16], *on, *on[::-1][1:], *on[1:], *on[::-1][1:-1]])
zero.coordinates = GlyphCoordinates(now)
zero.endPtsOfContours, zero.numberOfContours = [15, len(now) - 1], 2
zero.recalcBounds(glyf)
font.save(path)
