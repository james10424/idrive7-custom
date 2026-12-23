#!/usr/bin/env python3
"""Generates apps/custom_cluster/hud/layouts/phantom.json: the Phantom theme, after a Rolls-Royce Phantom's instrument
cluster: three round dials on black, a power reserve on the left, the speed in the middle (largest) and fuel with
oil temperature on the right. No monogram or wordmark anywhere: the hubs carry the gear number (left), the
selector position (middle) and the boost (right). Edit the numbers here and run it: python3 tools/gen_phantom.py"""
import json, math, os

W, H = 1920, 720                   # the cluster's size
# each dial: centre x, y, bezel radius, hub radius. The middle one's top clears the dash camera (y 135) and its bottom
# runs off the display, as the Phantom's do; the side ones sit so that BMW's gear box (x 1406-1597, y 342-419) falls in
# the right dial's empty upper middle, between F and H and clear of both needles' sweeps, and the left mirrors it
MID = (960, 445, 290, 40)
LEFT = (419, 480, 230, 34)
RIGHT = (W - LEFT[0], LEFT[1], LEFT[2], 40)   # a wider hub: the boost on it, up to 4 characters (14.5 psi)
NUM_R = 0.66                       # the numbers' middles, of the bezel radius (the lit ring starts at 0.8)
NUM_PAD = 40                       # the number layer's box: this far past the numbers' radius
NUM_H, HUB_H, TXT_H = 28, 32, 29   # the fonts' cell heights: p_num, p_hub, p_txt
LETTER_R, LETTER_PAST = 0.68, 12   # E, F, C, H: this far out, and this many degrees past their scale's end, so a needle
                                   # at the end points beside its letter, not over it (F stays left of BMW's gear box)
FACE_PAD = 2                       # a dial's layer: this far past its bezel

# the engine starting or stopping takes the needle 0 to 100 at once: one slow sweep of 2.6 s in place of the jump
# (the needles' layer only: the face is baked, and a new sweep must not ask for a new bake)
POWER = {'signal': 'powerReserve', 'range': [0, 100], 'start': 250, 'sweep': 200, 'major': 5, 'minor': 4, 'step': 20,
         'engineSweep': 2600}
POWER_FACE = {k: v for k, v in POWER.items() if k != 'engineSweep'}
# 0..260 km/h or 0..160 mph over the same sweep, a number every 20, a short mark every 5; the needle keeps up with the
# speed as Grand National's does (tau 50 ms)
SPEED = {'signal': 'speedShown', 'unit': 'speed', 'range': [0, 260], 'rangeUs': [0, 160], 'start': 222, 'sweep': 276,
         'major': 13, 'majorUs': 8, 'minor': 4, 'step': 20, 'stepUs': 20, 'tau': 50}
# fuel up the left side (E low, F high), oil temperature up the right (C low, H high) as Grand National's gauge:
# 50 to 150 C with 110 C at the middle, straight out to the right
FUEL = {'signal': 'fuel', 'range': [0, 1], 'start': 240, 'sweep': 60, 'major': 4, 'minor': 2}
OIL = {'signal': 'oil', 'range': [50, 150], 'mid': 110, 'start': 120, 'sweep': -60, 'major': 4, 'minor': 2}

widgets = []


def box(dial, pad):
    """A square round a dial, pad px past its bezel, cut at the display's edges: x, y, w, h."""
    x0, y0 = max(0, dial[0] - dial[2] - pad), max(0, dial[1] - dial[2] - pad)
    x1, y1 = min(W, dial[0] + dial[2] + pad), min(H, dial[1] + dial[2] + pad)
    return {'x': x0, 'y': y0, 'w': x1 - x0, 'h': y1 - y0}


def at(dial, deg, frac):
    """The point at deg (clockwise from 12 o'clock), frac of the bezel radius from the dial's centre."""
    a = math.radians(deg)
    return dial[0] + dial[2] * frac * math.sin(a), dial[1] - dial[2] * frac * math.cos(a)


def text(id, cx, cy, w, h, txt, font, color='fg', z=5, align='center', **more):
    """A text widget with its box's middle at cx, cy."""
    widget = {'id': id, 'type': 'text', 'z': z, 'x': round(cx - w / 2), 'y': round(cy - h / 2), 'w': w, 'h': h,
              'text': txt, 'font': font, 'color': color, 'align': align}
    widget.update(more)
    widgets.append(widget)


def dial(id, d, scales):
    """A dial's two effect layers: the face under the numbers, the needles and hub over them."""
    face = {'id': id, 'type': 'pdial', 'class': 'ambient', 'z': -10}
    face.update(box(d, FACE_PAD))
    face.update({'dial': list(d), 'scales': scales})
    widgets.append(face)


def needles(id, d, scales):
    layer = {'id': id + '_needle', 'type': 'pdial', 'class': 'content', 'z': 8}
    layer.update(box(d, FACE_PAD))
    layer.update({'dial': list(d), 'scales': scales, 'needleOnly': True})
    widgets.append(layer)


def numbers(id, d, scale):
    """The numbers round a scale, one image widget."""
    r = d[2] * NUM_R
    layer = {'id': id + '_nums', 'type': 'pdiallabels', 'z': 5}
    layer.update(box((d[0], d[1], round(r)), NUM_PAD))
    layer.update({'dial': [d[0], d[1], round(r)], 'scale': scale, 'font': 'p_num', 'color': 'fg'})
    widgets.append(layer)


# the effect layers first (docs/DEVELOPING.md, layer packing): black over BMW's own gauges, then the three faces
widgets.append({'id': 'black', 'type': 'fill', 'class': 'ambient', 'z': -20, 'x': 0, 'y': 0, 'w': W, 'h': H, 'color': 'bg',
                'base': True})
dial('power', LEFT, [POWER_FACE])
dial('speed', MID, [SPEED])
dial('tank', RIGHT, [FUEL, OIL])
needles('power', LEFT, [POWER])
needles('speed', MID, [SPEED])
needles('tank', RIGHT, [FUEL, OIL])

# left: the power reserve, its label lower right, the gear number on the hub
numbers('power', LEFT, POWER_FACE)
text('power_l1', LEFT[0] + 97, LEFT[1] + 56, 130, TXT_H, 'POWER', 'p_txt', align='left')
text('power_l2', LEFT[0] + 97, LEFT[1] + 86, 130, TXT_H, 'RESERVE %', 'p_txt', align='left')
text('power_gear', LEFT[0], LEFT[1], 48, HUB_H, '{{gearInD}}', 'p_hub', z=9, own=True)

# middle: the speed, its unit under the top numbers, the range where the Phantom has Trip and Total, the selector
# position on the hub
numbers('speed', MID, SPEED)
text('speed_unit', MID[0], MID[1] - 136, 80, TXT_H, '{{u:speedLc}}', 'p_txt')
text('range_label', MID[0], MID[1] + 192, 180, TXT_H, 'Range', 'p_txt', color='dim')
text('range', MID[0], MID[1] + 224, 180, TXT_H, '{{range}} {{u:distLc}}', 'p_txt')
text('speed_stage', MID[0], MID[1], 48, HUB_H, '{{stage}}', 'p_hub', z=9, own=True)

# right: E and F, C and H at their scales' ends, the pump and the oil can under the low ends, the clock and the
# outside temperature at the bottom (above BMW's gear letter, y 668)
for letter, scale, frac in (('E', FUEL, 0), ('F', FUEL, 1), ('C', OIL, 0), ('H', OIL, 1)):
    past = LETTER_PAST * (1 if scale['sweep'] > 0 else -1) * (1 if frac else -1)
    x, y = at(RIGHT, scale['start'] + scale['sweep'] * frac + past, LETTER_R)
    text('tank_' + letter, x, y, 24, NUM_H, letter, 'p_num')
widgets.append({'id': 'tank_pump', 'type': 'icon', 'icon': 'fuel', 'z': 5, 'x': RIGHT[0] - 108, 'y': RIGHT[1] + 136,
                'w': 25, 'h': 29, 'color': 'fg'})
widgets.append({'id': 'tank_oil', 'type': 'icon', 'icon': 'oilcan', 'z': 5, 'x': RIGHT[0] + 78, 'y': RIGHT[1] + 138,
                'w': 40, 'h': 26, 'color': 'fg'})
# the boost on the hub, one decimal in either unit, its unit just under the hub
text('boost', RIGHT[0], RIGHT[1], 72, NUM_H, '{{boost1}}', 'p_num', z=9, own=True)
text('boost_unit', RIGHT[0], RIGHT[1] + RIGHT[3] + 18, 60, TXT_H, '{{u:boostLc}}', 'p_txt', color='dim', z=9, own=True)
text('clock', RIGHT[0], RIGHT[1] + 104, 150, TXT_H, '{{time}} {{ampmLc}}', 'p_txt', color='pale')
text('outside', RIGHT[0], RIGHT[1] + 136, 150, TXT_H, '{{ambient}} {{u:temp}}', 'p_txt', color='pale')

# the backdrop: what never changes while driving (the black, the faces, the scales' numbers, the labels with no
# {{token}}, the icons) is baked on the bench into one ETC2 image for each speed unit (hud/backdrops/phantom.etc2 and
# phantom-us.etc2, bench "bake backdrop"); on the car the black layer draws it and those widgets aren't drawn, so the
# only shaders left running are the needles'
for w in widgets:
    if (w['type'] == 'pdial' and not w.get('needleOnly')) or w['type'] in ('pdiallabels', 'icon') or \
            (w['type'] == 'text' and '{{' not in w['text']):
        w['backdrop'] = True

layout = {
    'schemaVersion': 2,
    'name': 'Phantom',
    'theme': 'phantom',
    'backdrop': True,
    '_about': "After a Rolls-Royce Phantom's instrument cluster (generated by tools/gen_phantom.py, edit that): three "
              "round dials on black, each a pdial face (chrome bezel, a lit ring of marks) with its needles and hub on "
              "a layer of their own over the numbers. Left: the power reserve, 0 to 100 % (100 less the engine's power "
              "in % of its peak, 0 with the engine off), the gear number on its hub. Middle: the speed, 0 to 260 km/h "
              "or 0 to 160 mph, the unit under the top numbers, the range at the bottom, the selector position on its "
              "hub. Right: fuel up the left side (E to F) and oil temperature up the right (C 50 to H 150 C, 110 C "
              "straight out, as Grand National's), two needles from one hub with the boost on "
              "it (one decimal, bar or psi under it), the clock and the outside temperature at the bottom. The black, the "
              "faces, the scales' numbers and the fixed labels are one baked backdrop for each speed unit; no map "
              "window.",
    'widgets': widgets,
}
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'apps', 'custom_cluster', 'hud', 'layouts', 'phantom.json')
with open(out, 'w') as f:
    json.dump(layout, f, indent=1)
    f.write('\n')
print('wrote', os.path.normpath(out), len(widgets), 'widgets')
