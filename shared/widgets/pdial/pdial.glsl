// One round dial of the Phantom theme for a cluster-render "effect" layer (GLSL ES 1.00): a thin chrome bezel, a lit
// pale ring of marks along each scale, and white blade needles from a dark hub. v_uv (0,0) is the top-left.
// Two passes from this one file: the face (opaque: black, the bezel, the rings and marks; it never changes while
// driving) and, with NEEDLE_LAYER, the needles and the hub alone on a see-through layer over the numbers (straight
// alpha, as rdash's needles). The numbers and readouts are image widgets. The face stays pure black (the car
// brightens dark tints). No textures, no uniform arrays, no loops.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec2 u_size;
uniform vec4 u_c;    // the dial's centre x, y (layer px), the bezel's radius, the hub's radius
uniform vec4 u_s1;   // scale 1: start (rad, clockwise from 12 o'clock), sweep (rad, negative = anticlockwise), long marks' spaces, short spaces in each
uniform vec4 u_s2;   // scale 2, the same (sweep 0: none)
uniform vec2 u_val;    // the needles, 0..1 along their scales

const float TAU = 6.28318530718;
const vec3 CHROME = vec3(0.86, 0.87, 0.89);
const vec3 RING = vec3(0.80, 0.86, 0.76);    // the lit ring: a pale green white
const vec3 MARK = vec3(0.97, 0.97, 0.95);
const vec3 NEEDLE = vec3(0.96, 0.96, 0.94);
const vec3 RIM = vec3(0.34, 0.35, 0.37);

float cov(float d) { return clamp(0.5 - d, 0.0, 1.0); }

#ifdef NEEDLE_LAYER
// a needle's coverage: from the centre at angle a (clockwise from 12 o'clock) out to r1: a broad blade as the
// Phantom's, narrowing a little along its length, hollow near the tip and ending in a point
float needle(vec2 q, float a, float r1) {
    vec2 dir = vec2(sin(a), -cos(a));
    float al = dot(q, dir), pe = abs(dot(q, vec2(-dir.y, dir.x)));
    float hw = min(u_c.z * mix(0.036, 0.016, clamp(al / r1, 0.0, 1.0)), (r1 - al) * 0.3);
    // the hollow near the tip: a see-through slot with round ends
    float slot = length(vec2(max(abs(al - r1 * 0.80) - r1 * 0.07, 0.0), pe)) - u_c.z * 0.009;
    return min(cov(max(pe - hw, -al)), 1.0 - cov(slot));
}
#else
// a scale's lit ring (x) and marks (y) at radius r, angle ang
vec2 scale(float r, float ang, vec4 s) {
    float sw = abs(s.y), R = u_c.z, r0 = R * 0.8, r1 = R * 0.925;
    // the angle along the scale, the wrap put in the middle of the part the scale leaves free
    float rel = mod((ang - s.x) * sign(s.y), TAU);
    if (rel > sw + (TAU - sw) * 0.5) rel -= TAU;
    float past = max(-rel, rel - sw) * r;   // px past the scale's ends
    float t = clamp((r - r0) / (r1 - r0), 0.0, 1.0);
    float ring = cov(max(r0 - r, r - r1)) * cov(past - R * 0.035) * mix(0.16, 0.5, t * t);
    float n = s.z * s.w, step = sw / n;
    float k = clamp(floor(rel / step + 0.5), 0.0, n);
    float lg = mod(k, s.w) < 0.5 ? 1.0 : 0.0;   // a long mark
    float d = max(abs(rel - k * step) * r - mix(1.3, 2.6, lg), max(mix(r0 + (r1 - r0) * 0.4, r0, lg) - r, r - r1));
    return vec2(ring, cov(d));
}
#endif

void main() {
    vec2 q = v_uv * u_size - u_c.xy;
    float r = length(q), R = u_c.z;
#ifdef NEEDLE_LAYER
    float a = needle(q, u_s1.x + u_s1.y * u_val.x, R * 0.9);
    if (u_s2.y != 0.0) a = max(a, needle(q, u_s2.x + u_s2.y * u_val.y, R * 0.9));
    // the hub over the needles' roots: black, a thin grey rim
    float hub = cov(r - u_c.w);
    vec3 c = mix(NEEDLE, RIM * cov(abs(r - u_c.w + 1.5) - 1.0), hub);
    gl_FragColor = vec4(c, max(a, hub));
#else
    float ang = atan(q.x, -q.y);
    vec3 c = vec3(0.0);
    vec2 s = scale(r, ang, u_s1);
    if (u_s2.y != 0.0) s = max(s, scale(r, ang, u_s2));
    c = mix(c, RING, s.x);
    c = mix(c, MARK, s.y);
    // the bezel: a bright chrome ring, lit from the upper left and lower right, and a thin dim line inside it
    float lit = 0.55 + 0.45 * abs(cos(ang + 0.8));
    c = mix(c, CHROME * lit, cov(abs(r - R + 3.5) - 2.5));
    c = mix(c, RIM, cov(abs(r - R + 9.0) - 0.7));
    gl_FragColor = vec4(c, 1.0);
#endif
}
