export const VERT = `#version 300 es
const vec2 verts[3] = vec2[](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
void main() {
  gl_Position = vec4(verts[gl_VertexID], 0.0, 1.0);
}
`;

export const FRAG = `#version 300 es
precision highp float;

uniform vec2 u_resolution;
uniform float u_time;
uniform vec2 u_pointer;
uniform float u_scroll;
uniform vec4 u_shocks[6];
uniform float u_wormsign;
uniform float u_flash;
uniform float u_wind;

out vec4 fragColor;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = m * p;
    a *= 0.5;
  }
  return v;
}

float ridged(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  for (int i = 0; i < 5; i++) {
    float n = 1.0 - abs(noise(p) * 2.0 - 1.0);
    v += a * n * n;
    p = p * 2.11 + vec2(1.7, 9.2);
    a *= 0.52;
  }
  return v;
}

float duneHeight(vec2 p, float t) {
  vec2 q = p;
  q += 0.42 * vec2(
    fbm(p * 0.85 + vec2(t * 0.03, 0.0)),
    fbm(p.yx * 0.9 - vec2(0.0, t * 0.02))
  );
  float h = 0.0;
  h += 0.70 * ridged(q * 0.92);
  h += 0.22 * ridged(q * 1.78 + 3.4);
  h += 0.045 * fbm(q * 3.2 + t * 0.03);
  h += 0.016 * sin(q.x * 13.0 + q.y * 4.0 + t * 1.1 + u_wind * 3.0);
  return h;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution;
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 suv = vec2((uv.x - 0.5) * aspect + 0.5, uv.y);

  vec2 par = (u_pointer - 0.5);
  float night = smoothstep(0.12, 0.88, u_scroll);
  float dusk = smoothstep(0.08, 0.42, u_scroll) * (1.0 - smoothstep(0.55, 0.92, u_scroll));
  float horizon = 0.455 - u_scroll * 0.07 + par.y * 0.018;

  vec2 warped = uv;
  vec2 shockGlow = vec2(0.0);
  float shockSpec = 0.0;
  float shockCobalt = 0.0;

  for (int i = 0; i < 6; i++) {
    vec4 s = u_shocks[i];
    if (s.w <= 0.001) continue;
    float age = u_time - s.z;
    if (age < 0.0 || age > 2.55) continue;
    vec2 sp = vec2(s.x, s.y);
    vec2 delta = (uv - sp) * vec2(aspect, 1.0);
    float dist = length(delta);
    float radius = age * 0.58;
    float fade = pow(1.0 - age / 2.55, 1.45) * s.w;
    float ring = 1.0 - smoothstep(0.0, 0.0068, abs(dist - radius));
    float ringB = 1.0 - smoothstep(0.0, 0.0048, abs(dist - radius * 0.70));
    float ringC = 1.0 - smoothstep(0.0, 0.0038, abs(dist - radius * 0.42));
    float wave = sin((dist - radius) * 68.0) * exp(-abs(dist - radius) * 22.0);
    vec2 dir = dist > 0.0001 ? delta / dist : vec2(0.0);
    warped += vec2(dir.x / aspect, dir.y) * (ring * 0.078 + wave * 0.042) * fade;
    float ground = 1.0 - smoothstep(horizon - 0.05, horizon + 0.14, uv.y);
    shockSpec += ring * fade * mix(0.16, 1.0, ground);
    shockCobalt += (ringB + ringC * 0.45) * fade * mix(0.12, 0.9, ground);
    shockGlow += vec2(ring, ringB) * fade;
  }

  float worm = clamp(u_wormsign, 0.0, 1.0);
  float wormX = mix(-0.08, 1.08, worm);
  float wormY = horizon - 0.012 - 0.018 * sin(worm * 6.28318);
  float wormDx = uv.x - wormX;
  float ridgeX = exp(-pow(wormDx * 8.4, 2.0));
  float ridgeY = exp(-pow((uv.y - wormY) * 11.0, 2.0));
  float wormBulge = ridgeX * ridgeY;
  float trail = exp(-pow((uv.y - (horizon - 0.028)) * 16.0, 2.0))
    * smoothstep(wormX - 0.34, wormX - 0.04, uv.x)
    * (1.0 - smoothstep(wormX - 0.02, wormX + 0.05, uv.x));
  if (worm > 0.001) {
    warped.y -= wormBulge * 0.20 + trail * 0.07;
    warped.x += wormDx * wormBulge * 0.16;
  }

  float hazeAmt = sin(warped.y * 90.0 + u_time * 2.4) * 0.0018;
  hazeAmt *= 1.0 - smoothstep(horizon - 0.04, horizon + 0.1, warped.y);
  warped.x += hazeAmt;

  vec3 col;
  vec3 skyTop = mix(vec3(0.16, 0.09, 0.05), vec3(0.035, 0.028, 0.024), night);
  vec3 skyHor = mix(vec3(0.86, 0.52, 0.22), vec3(0.28, 0.14, 0.08), night);
  skyHor = mix(skyHor, vec3(0.62, 0.28, 0.16), dusk * 0.45);
  vec3 sandLit = mix(vec3(0.91, 0.835, 0.718), vec3(0.55, 0.38, 0.24), night);
  vec3 sandMid = mix(vec3(0.851, 0.541, 0.212), vec3(0.42, 0.24, 0.12), night);
  vec3 sandDeep = mix(vec3(0.659, 0.369, 0.141), vec3(0.12, 0.08, 0.06), night);
  vec3 basalt = mix(vec3(0.071, 0.059, 0.047), vec3(0.027, 0.024, 0.020), night);

  if (warped.y > horizon) {
    float t = (warped.y - horizon) / max(1.0 - horizon, 0.001);
    col = mix(skyHor, skyTop, pow(clamp(t, 0.0, 1.0), 0.68));

    vec2 sun1 = vec2(0.66 + par.x * 0.03, horizon + 0.168 - u_scroll * 0.04);
    vec2 sun2 = vec2(0.80 + par.x * 0.02, horizon + 0.092 - u_scroll * 0.03);
    vec2 p1 = (suv - sun1) * vec2(1.0, 1.08);
    vec2 p2 = (suv - sun2) * vec2(1.0, 1.08);
    float d1 = length(p1);
    float d2 = length(p2);
    float sunFade = 1.0 - night * 0.62;
    vec3 solarCore = vec3(1.0, 0.953, 0.839);
    vec3 solarAmber = vec3(0.898, 0.604, 0.271);
    float disc1 = 1.0 - smoothstep(0.022, 0.032, d1);
    float limb1 = 1.0 - smoothstep(0.028, 0.052, d1);
    float disc2 = 1.0 - smoothstep(0.015, 0.023, d2);
    float limb2 = 1.0 - smoothstep(0.020, 0.038, d2);
    col += solarCore * disc1 * 1.18 * sunFade;
    col += mix(solarCore, solarAmber, 0.62) * limb1 * 0.28 * sunFade;
    col += solarAmber * exp(-d1 * 8.4) * 0.34 * sunFade;
    col += solarAmber * exp(-d1 * 2.8) * 0.12 * sunFade;
    col += solarCore * disc2 * 1.05 * sunFade;
    col += mix(solarCore, solarAmber, 0.58) * limb2 * 0.24 * sunFade;
    col += solarAmber * exp(-d2 * 10.2) * 0.26 * sunFade;
    col += solarAmber * exp(-d2 * 3.4) * 0.09 * sunFade;

    float cloud = fbm(vec2(warped.x * 3.2 + u_time * 0.01, warped.y * 4.0));
    col += vec3(0.18, 0.10, 0.05) * cloud * 0.08 * (1.0 - t);
  } else {
    float depth = (horizon - warped.y) / max(horizon, 0.001);
    vec2 gp;
    gp.x = (warped.x - 0.5) * aspect * (0.55 + depth * 1.8) + par.x * (0.08 + depth * 0.22);
    gp.y = depth * 2.65 + u_scroll * 0.35;

    float h = duneHeight(gp, u_time);
    float hx = duneHeight(gp + vec2(0.018, 0.0), u_time);
    float hy = duneHeight(gp + vec2(0.0, 0.018), u_time);
    float slope = (h - hx) * 1.6 + (h - hy) * 0.7;
    float light = clamp(0.38 + slope * 3.4 + (1.0 - depth) * 0.18 + h * 0.22, 0.0, 1.0);

    col = mix(basalt, sandDeep, smoothstep(0.05, 0.45, light));
    col = mix(col, sandMid, smoothstep(0.32, 0.72, light));
    col = mix(col, sandLit, pow(light, 2.4) * (0.5 + 0.5 * (1.0 - night)));

    float rip = sin(gp.x * 20.0 + gp.y * 5.6 + u_time * 1.15 + h * 4.6 + u_wind * 4.0);
    col += vec3(0.10, 0.06, 0.03) * rip * 0.032 * depth;

    float grain = hash(gl_FragCoord.xy + floor(u_time * 18.0));
    col += (grain - 0.5) * 0.016;

    col = mix(skyHor, col, smoothstep(0.0, 0.2, depth));
    col *= mix(1.0, 0.78, night * 0.65);
  }

  col += vec3(0.90, 0.66, 0.32) * shockSpec * 0.34;
  col += vec3(0.96, 0.86, 0.64) * shockSpec * 0.08;
  col += vec3(0.22, 0.74, 0.97) * shockCobalt * 0.20;

  if (worm > 0.001) {
    float dust = fbm(vec2(uv.x * 8.0 - worm * 3.2, uv.y * 10.0 + u_time * 0.7));
    float plumeX = exp(-pow(wormDx * 7.4, 2.0));
    float plumeY = smoothstep(horizon - 0.08, horizon + 0.02, uv.y)
      * (1.0 - smoothstep(horizon + 0.10, horizon + 0.46, uv.y));
    float plume = plumeX * plumeY * (0.62 + dust * 0.48);
    float crest = ridgeX * (1.0 - smoothstep(0.0, 0.046, abs(uv.y - wormY)));
    float swell = ridgeX * smoothstep(horizon - 0.18, horizon - 0.01, uv.y)
      * (1.0 - smoothstep(horizon + 0.01, horizon + 0.08, uv.y));
    float shadow = ridgeX * exp(-pow((uv.y - (wormY - 0.06)) * 12.0, 2.0));
    col -= vec3(0.34, 0.20, 0.10) * (shadow * 1.25 + trail * 0.6);
    col = mix(col, vec3(0.12, 0.07, 0.04), plume * 0.78);
    col += vec3(0.78, 0.42, 0.12) * plume * (0.28 + dust * 0.34);
    col += vec3(0.98, 0.74, 0.34) * swell * 0.55;
    col += vec3(1.0, 0.84, 0.46) * crest * 0.62;
    col += vec3(0.22, 0.74, 0.97) * (crest * 0.34 + plume * 0.26);
    col += vec3(0.96, 0.62, 0.18) * trail * 0.22;
  }

  for (int i = 0; i < 16; i++) {
    float fi = float(i);
    vec2 mp = vec2(hash(vec2(fi, 1.7)), hash(vec2(fi, 9.2)));
    mp.x = fract(mp.x + u_time * (0.012 + mp.y * 0.018) + u_wind * 0.01);
    mp.y = fract(mp.y * 0.72 + 0.08 + sin(u_time * 0.35 + fi) * 0.015);
    float md = length((uv - mp) * vec2(aspect, 1.0));
    float mote = 1.0 - smoothstep(0.0, 0.0055, md);
    vec3 mc = mix(vec3(0.96, 0.62, 0.04), vec3(0.22, 0.74, 0.97), step(0.7, hash(vec2(fi, 3.3))));
    col += mc * mote * 0.5;
  }

  float vig = 1.0 - smoothstep(0.32, 1.18, length((uv - vec2(0.5, 0.48)) * vec2(1.05, 1.0)));
  col *= mix(0.70, 1.0, vig);
  col += vec3(0.14, 0.07, 0.02) * u_flash * 0.45;

  fragColor = vec4(col, 1.0);
}
`;
