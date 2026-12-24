#version 300 es
// One clay bot head. What it is made of comes in as numbers from heads.json.
precision highp float; precision highp int;
uniform vec2 res, jit; uniform int body, ears, hat, pin; uniform vec3 col, col2, col3; out vec4 o;
const float PI = 3.14159265;
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
float rbox(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - r; }
float rrect(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
float ell(vec3 p, vec3 r) { float a = length(p / r), b = length(p / (r * r)); return a * (a - 1.) / max(b, 1e-4); }
float cap(vec3 p, vec3 a, vec3 b, float r) { vec3 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0., 1.)) - r; }
float tor(vec3 p, float R, float r) { return length(vec2(length(p.xy) - R, p.z)) - r; }
float extr(float d, float z, float h, float r) { vec2 w = vec2(d, abs(z) - h) + r; return min(max(w.x, w.y), 0.) + length(max(w, 0.)) - r; }
float star5(vec2 p, float r, float rf) { vec2 k1 = vec2(.809016994, -.587785252), k2 = vec2(-k1.x, k1.y); p.x = abs(p.x); p -= 2. * max(dot(k1, p), 0.) * k1; p -= 2. * max(dot(k2, p), 0.) * k2; p.x = abs(p.x); p.y -= r; vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0, 1); float h = clamp(dot(p, ba) / dot(ba, ba), 0., r); return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y); }
float heart(vec2 p) { p.x = abs(p.x); p.y += .5; if (p.y + p.x > 1.) return length(p - vec2(.25, .75)) - .35355; return sqrt(min(dot(p - vec2(0, 1), p - vec2(0, 1)), dot(p - .5 * max(p.x + p.y, 0.), p - .5 * max(p.x + p.y, 0.)))) * sign(p.x - p.y); }
float tri(vec2 p, vec2 a, vec2 b, vec2 c) { vec2 e0 = b - a, e1 = c - b, e2 = a - c, v0 = p - a, v1 = p - b, v2 = p - c; vec2 q0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0., 1.), q1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0., 1.), q2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0., 1.); float s = sign(e0.x * e2.y - e0.y * e2.x); vec2 d = min(min(vec2(dot(q0, q0), s * (v0.x * e0.y - v0.y * e0.x)), vec2(dot(q1, q1), s * (v1.x * e1.y - v1.y * e1.x))), vec2(dot(q2, q2), s * (v2.x * e2.y - v2.y * e2.x))); return -sqrt(d.x) * sign(d.y); }
float hexa(vec2 p, float r) { const vec3 k = vec3(-.866025404, .5, .577350269); p = abs(p.yx); p -= 2. * min(dot(k.xy, p), 0.) * k.xy; p -= vec2(clamp(p.x, -k.z * r, k.z * r), r); return length(p) * sign(p.y); }

float core(vec3 p) {
  if (body == 2) return ell(p, vec3(1.06, .92, .84));
  if (body == 3) { vec3 q = p; q.x *= 1. + .17 * p.y; q.y += .02; return ell(q, vec3(.95, .99, .84)) * .86; }
  if (body == 4) return rbox(p, vec3(1.16, .74, .74), .72);
  if (body == 6) { vec3 q = p; q.y += .16; return smax(ell(q, vec3(1.05, 1.1, .86)), -(p.y + .8), .42); }
  if (body == 10) { vec3 q = p; q.y += .08; return smin(ell(q, vec3(1.02, .84, .84)), cap(p, vec3(0, .5, 0), vec3(.05, 1.06, 0), .07), .62); }
  return rbox(p, vec3(.99, .85, .8), .52);
}
float shape(vec3 p) {
  if (body == 1) { float d = ell(p, vec3(.92, .76, .78)); for (int i = 0; i < 8; i++) { float a = (float(i) + .35) * PI / 4.; d = smin(d, ell(p - vec3(cos(a) * .74, sin(a) * .58, -.02), vec3(.38, .37, .5)), .1); } return d; }
  if (body == 5) { return extr(hexa(p.xy / vec2(1.1, 1.), .46) - .42, p.z, .78, .4) * .85; }
  if (body == 7) { vec3 q = p; q.x *= .86; q.xy = rot(PI / 4.) * q.xy; return rbox(q, vec3(.83, .83, .79), .5) * .86; }
  if (body == 8) { float d = 1e3; for (int i = -1; i < 2; i++) { float y = float(i) * .52; d = smin(d, ell(p - vec3(0, y, 0), vec3(1.04 - .1 * abs(float(i)), .4, .84)), .09); } return smin(d, ell(p, vec3(.9, .8, .74)), .08); }
  if (body == 9) { float d = ell(p, vec3(.86, .78, .78)); for (int i = 0; i < 5; i++) { float a = PI / 2. + float(i) * PI * .4; d = smin(d, ell(p - vec3(cos(a) * .62, sin(a) * .52, -.03), vec3(.5, .47, .56)), .12); } return d; }
  return core(p);
}
float topAt() { return body == 3 ? .97 : body == 4 ? .74 : body == 10 ? 1.1 : body == 6 ? .93 : body == 7 ? 1.02 : body == 9 ? .97 : body == 8 ? .9 : body == 1 ? .93 : body == 5 ? .86 : body == 2 ? .91 : .85; }
float sideAt() { return body == 4 ? 1.16 : body == 7 ? 1.12 : body == 3 ? .96 : body == 9 ? 1.02 : body == 1 ? 1.08 : body == 5 ? .99 : body == 6 ? .95 : 1.03; }

// What: 0 body, 1 face, 2 second colour, 3 ear, 4 third colour, 5 shiny second colour, 6 white
vec2 un(vec2 a, vec2 b) { return a.x < b.x ? a : b; }
vec2 map(vec3 p) {
  float T = topAt(), X = sideAt();
  float d = shape(p);
  float cut = max(rrect(p.xy - vec2(.03, -.02), vec2(.77, .54), .4), .15 - p.z);
  vec2 r = vec2(smax(d, -cut, .09), 0.);
  float in2 = (body == 1 || body == 9 || body == 8 || body == 7 || body == 5) ? ell(p, vec3(1.3, 1.1, .82)) : core(p);
  r = un(r, vec2(max(in2 + .085, max(rrect(p.xy - vec2(.03, -.02), vec2(.8, .57), .42), .1 - p.z)), 1.));
  vec3 e = vec3(abs(p.x), p.yz);
  if (ears == 1) r = un(r, vec2(ell(e - vec3(X + .05, -.02, .02), vec3(.2, .34, .34)), 3.));
  if (ears == 2) r = un(r, vec2(rbox(e - vec3(X + .06, -.02, 0), vec3(.11, .22, .22), .1), 2.));
  if (ears == 3) { float c = rbox(e - vec3(X + .06, -.04, .02), vec3(.17, .38, .36), .16); vec3 q = p; q.y += .04; float R = X + .06; float k = length(vec2(length(q.xy * vec2(1., R / (T + .1))) - R, q.z)) - .07; r = un(r, vec2(max(k, -.1 - p.y), 2.)); r = un(r, vec2(c, 4.)); }
  vec3 h = p - vec3(0, T, 0);
  if (hat == 1) { r = un(r, vec2(smin(ell(h - vec3(-.02, .09, 0), vec3(.33, .17, .33)), ell(h - vec3(-.02, -.01, 0), vec3(.27, .09, .27)), .03), 3.)); }
  if (hat == 2) { r = un(r, vec2(cap(h, vec3(0, -.1, 0), vec3(.03, .26, 0), .045), 0.)); r = un(r, vec2(length(h - vec3(.03, .34, 0)) - .14, 2.)); }
  if (hat == 3) { for (int i = -1; i < 2; i += 2) { float s = float(i); r = un(r, vec2(cap(h, vec3(s * .26, -.2, 0), vec3(s * .42, .24, 0), .042), 0.)); r = un(r, vec2(length(h - vec3(s * .43, .29, 0)) - .115, 2.)); } }
  if (hat == 4) { r = un(r, vec2(cap(h, vec3(0, -.1, 0), vec3(.02, .16, 0), .04), 4.)); for (int i = -1; i < 2; i += 2) { vec3 q = h - vec3(.02, .16, 0); q.xy = rot(float(i) * .62) * q.xy; q.x -= float(i) * .23; q.y -= .02 + .25 * q.x * q.x; r = un(r, vec2(ell(q, vec3(.25, .075, .15)), 4.)); } }
  if (hat == 5) { vec3 q = h + vec3(0, .2, 0); q.xy = rot(.06) * q.xy; float dome = max(ell(q, vec3(.76, .52, .78)), -q.y); float ridge = max(ell(q, vec3(.14, .58, .84)), -q.y); r = un(r, vec2(smin(smin(dome, ridge, .05), ell(q - vec3(0, 0, .22), vec3(.98, .075, .95)), .07), 2.)); }
  if (hat == 6) { vec3 q = h - vec3(.02, .1, 0); q.xy = rot(-.1) * q.xy; r = un(r, vec2(ell(h + vec3(0, .06, 0), vec3(.6, .2, .6)), 2.)); q.yz = rot(-.16) * q.yz; q.xz = rot(PI / 4.) * q.xz; r = un(r, vec2(rbox(q, vec3(.66, .05, .66), .045), 2.)); vec3 t = h - vec3(.02, .14, 0); r = un(r, vec2(min(length(t) - .06, min(cap(t, vec3(0), vec3(.74, .02, .32), .025), cap(t, vec3(.74, .02, .32), vec3(.78, -.26, .34), .04))), 4.)); }
  if (hat == 7) { vec3 q = h - vec3(-.16, .03, 0); q.xy = rot(.2) * q.xy; r = un(r, vec2(smin(ell(q, vec3(.72, .2, .64)), cap(q, vec3(.02, .1, 0), vec3(.05, .3, 0), .035), .06), 2.)); }
  if (hat == 8) { r = un(r, vec2(cap(h, vec3(0, -.05, 0), vec3(0, .06, 0), .15), 4.)); r = un(r, vec2(smin(length(h - vec3(0, .33, 0)) - .22, cap(h, vec3(0, .1, 0), vec3(0, .2, 0), .12), .1), 5.)); }
  if (hat == 9) { float dome = max(ell(h + vec3(0, .13, 0), vec3(.58, .32, .58)), -(h.y + .13)); r = un(r, vec2(dome, 2.)); r = un(r, vec2(cap(h, vec3(0, .1, 0), vec3(0, .28, 0), .035), 4.)); vec3 q = h - vec3(0, .29, 0); q.xz = rot(.5) * q.xz; q.y -= .12 * sign(q.x) * q.z; r = un(r, vec2(ell(vec3(abs(q.x) - .26, q.yz), vec3(.27, .045, .12)), 4.)); }
  if (hat == 10) { vec3 q = h - vec3(0, .09, 0); float a = atan(q.x, q.z), R = .42; float y = .1 + .11 * abs(sin(a * 2.5)); r = un(r, vec2(max(abs(length(q.xz) - R) - .045, abs(q.y + .02) - y) * .7 - .02, 5.)); }
  if (hat == 11) { float t = abs(p.y - (T - .34)) - .1; r = un(r, vec2(max(d - .055, t) * .9 - .02, 2.)); r = un(r, vec2(max(d - .075, abs(p.y - (T - .34)) - .02) * .9 - .01, 4.)); }
  if (hat == 12) { vec3 q = p - vec3(.52, T - .02, .25); q.xy = rot(-.62) * q.xy; float g = q.y; float R = mix(.06, .27, smoothstep(-.18, .3, g)); float s = length(q.xz); r = un(r, vec2(max(abs(s - R) - .035, abs(g - .06) - .26) * .7 - .01, 2.)); r = un(r, vec2(ell(q - vec3(0, -.22, 0), vec3(.1, .11, .1)), 4.)); }
  if (hat == 13) { vec3 q = h - vec3(.1, .06, .16); q.xy = rot(-.12) * q.xy; q.x = abs(q.x); r = un(r, vec2(min(rbox(q - vec3(.24, 0, 0), vec3(.21, .05 + .15 * clamp(q.x * 2.3, 0., 1.), .11), .07) * .75, length(q) - .105), 2.)); }
  vec3 c = p - vec3(.72, .56, .62); c.xz = rot(.3) * c.xz; c.xy = rot(.16) * c.xy;
  if (pin == 1) r = un(r, vec2(extr(star5(c.xy, .27, .55) - .06, c.z, .085, .055), 2.));
  if (pin == 2) { float s = length(c.xy) - .24; r = un(r, vec2(extr(s, c.z, .07, .04), 5.)); r = un(r, vec2(extr(abs(length(c.xy) - .19) - .012, c.z - .055, .03, .012), 5.)); r = un(r, vec2(extr(rrect(c.xy, vec2(.03, .1), .02), c.z - .06, .03, .015), 4.)); }
  if (pin == 3) r = un(r, vec2(extr(heart(c.xy / .42) * .42 - .03, c.z, .075, .05), 2.));
  if (pin == 4) { vec2 q = rot(.12) * c.xy; float b = min(tri(q, vec2(.07, .34), vec2(-.17, -.05), vec2(.06, -.02)), tri(q, vec2(-.07, -.34), vec2(.17, .05), vec2(-.06, .02))); r = un(r, vec2(extr(b - .035, c.z, .08, .05), 2.)); }
  if (pin == 5) { float f = 1e3; for (int i = 0; i < 6; i++) { float a = float(i) * PI / 3.; f = smin(f, length(c.xy - .15 * vec2(cos(a), sin(a))) - .1, .02); } r = un(r, vec2(extr(f, c.z, .05, .04), 2.)); r = un(r, vec2(ell(c - vec3(0, 0, .06), vec3(.09, .09, .07)), 4.)); }
  if (pin == 6) { vec3 q = p - vec3(X + .02, .22, .3); q.xy = rot(-.5) * q.xy; r = un(r, vec2(cap(q, vec3(0, -.34, 0), vec3(0, .3, 0), .06), 2.)); r = un(r, vec2(cap(q, vec3(0, .3, 0), vec3(0, .37, 0), .062), 4.)); float n = max(length(q.xz) - .06 * clamp((q.y + .52) / .16, 0., 1.), max(-q.y - .52, q.y + .34)); r = un(r, vec2(n * .8, 6.)); }
  if (pin == 7) { float b = extr(rrect(c.xy, vec2(.27, .19), .13), c.z, .065, .05); vec2 t = c.xy - vec2(-.12, -.2); b = smin(b, extr(rrect(rot(.6) * t, vec2(.05, .1), .03), c.z, .06, .04), .04); r = un(r, vec2(b, 2.)); for (int i = -1; i < 2; i++) r = un(r, vec2(length(c - vec3(float(i) * .12, 0, .065)) - .033, 4.)); }
  if (pin == 8) { vec3 q = p - vec3(.02, -.8, .62); q.x = abs(q.x); r = un(r, vec2(min(rbox(q - vec3(.19, 0, 0), vec3(.17, .06 + .1 * clamp(q.x * 2.6, 0., 1.), .08), .05) * .8, length(q) - .085), 2.)); }
  if (pin == 11) { vec3 q = c; q.xy = rot(-.3) * q.xy; float y = q.y; float R = mix(.25, .11, smoothstep(-.2, .16, y)) + .05 * smoothstep(-.1, -.2, y); r = un(r, vec2(max(length(q.xz) - R, abs(y) - .2) * .7 - .025, 5.)); r = un(r, vec2(length(q - vec3(0, .24, 0)) - .055, 5.)); r = un(r, vec2(length(q - vec3(0, -.25, 0)) - .085, 4.)); }
  if (pin == 9 || pin == 10) { float z = .93; vec3 a = p - vec3(-.34, -.01, z), b = p - vec3(.4, -.01, z); a.z += .1 * a.x * a.x; float g = tor(b, .325, .042); if (pin == 9) { g = min(g, tor(a, .325, .042)); g = smin(g, cap(p, vec3(-.02, .05, z), vec3(.08, .05, z), .034), .03); } else g = min(g, cap(p, vec3(.68, -.18, z - .04), vec3(.76, -.76, .5), .018)); r = un(r, vec2(g, 5.)); }
  return r;
}
vec3 nor(vec3 p) { vec2 e = vec2(.0012, -.0012); return normalize(e.xyy * map(p + e.xyy).x + e.yyx * map(p + e.yyx).x + e.yxy * map(p + e.yxy).x + e.xxx * map(p + e.xxx).x); }
float shade(vec3 p, vec3 l) { float s = 1., t = .03; for (int i = 0; i < 40; i++) { float h = map(p + l * t).x; s = min(s, 5. * h / t); t += clamp(h, .02, .16); if (s < .005 || t > 3.) break; } s = clamp(s, 0., 1.); return s * s * (3. - 2. * s); }
float occ(vec3 p, vec3 n) { float a = 0., w = 1.; for (int i = 1; i < 7; i++) { float h = .055 * float(i); a += (h - map(p + n * h).x) * w; w *= .78; } return clamp(1. - 1.25 * a, 0., 1.); }
void main() {
  vec2 uv = ((gl_FragCoord.xy + jit) / res * 2. - 1.) * 1.42 + vec2(.0, .2);
  mat3 M = mat3(1); { mat2 a = rot(.105); mat3 R = mat3(a[0].x, a[0].y, 0, a[1].x, a[1].y, 0, 0, 0, 1); float c = cos(.13), s = sin(.13); mat3 P = mat3(1, 0, 0, 0, c, s, 0, -s, c); float cy = cos(.27), sy = sin(.27); mat3 Y = mat3(cy, 0, -sy, 0, 1, 0, sy, 0, cy); M = R * P * Y; }
  mat3 I = transpose(M); vec3 ro = I * vec3(uv, 4.), rd = I * vec3(0, 0, -1); float t = 1.4; vec2 h; bool hit = false;
  for (int i = 0; i < 150; i++) { h = map(ro + rd * t); if (h.x < .0008) { hit = true; break; } t += h.x * .8; if (t > 7.) break; }
  if (!hit) { o = vec4(0); return; }
  vec3 p = ro + rd * t, n = nor(p); int m = int(h.y + .5);
  vec3 key = I * normalize(vec3(-.5, .92, .82)), fill = I * normalize(vec3(.85, .1, .7)), v = -rd; vec3 up = I * vec3(0, 1, 0);
  vec3 a = m == 1 ? vec3(.0035, .0035, .0045) : m == 2 || m == 5 ? col2 : m == 4 ? col3 : m == 6 ? vec3(.85, .8, .72) : m == 3 ? col * 1.04 + .012 : col;
  float ao = occ(p, n), sh = shade(p + n * .01, key), nl = dot(n, key); float dif = clamp(nl * .86 + .14, 0., 1.) * mix(.18, 1., sh);
  vec3 hv = normalize(key + v); float fr = pow(1. - clamp(dot(n, v), 0., 1.), 3.); float sky = .5 + .5 * dot(n, up);
  // Clay lets a little light through, so what is turned away keeps its colour instead of going grey.
  vec3 deep = a * mix(vec3(1), normalize(a + .02) * 1.6, .45);
  vec3 c = a * dif * vec3(1.16, 1.1, 1.03) + deep * ao * (mix(vec3(.13, .11, .14), vec3(.47, .47, .52), sky)) + a * max(dot(n, fill), 0.) * vec3(.2, .21, .26) * ao;
  float gl = m == 1 ? 190. : m == 5 ? 60. : 16., gs = m == 1 ? .28 : m == 5 ? .55 : .085; c += gs * pow(max(dot(n, hv), 0.), gl) * sh; c += fr * (m == 1 ? .012 : .11) * ao * (m == 1 ? vec3(1) : mix(vec3(1), a * 2., .6));
  if (m == 1) { vec3 q = p; c += vec3(.013, .013, .016) * smoothstep(.1, .5, q.y - q.x * .25) ; }
  if (m == 0 || m == 3) c *= .985 + .03 * fract(sin(dot(floor(p.xy * 90.), vec2(12.98, 78.2))) * 43758.5);
  c = c / (1. + .16 * c); o = vec4(pow(clamp(c, 0., 1.), vec3(1. / 2.2)), 1);
}
