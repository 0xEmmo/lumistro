import type { PostChain, ShaderPass } from "../../core/post";

/*
 * The swallow's light (#2): the dark closing in from the edges as the mouth shuts over the lens, then light blooming
 * out of the centre with a hot rim as the camera comes out into the noon vista. HDR, so the rim feeds the bloom.
 */

const FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 uRes;
uniform float uTime;
uniform float uClose;
uniform float uOpen;
uniform float uFlash;
uniform float uMode;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tInput, vUv).rgb;
  vec2 asp = vec2(uRes.x / uRes.y, 1.0);
  vec2 q = (vUv - 0.5) * asp;
  float r = length(q);
  float span = length(asp) * 0.5;
  // A slightly ragged edge, like light between closing petals.
  float a = atan(q.y, q.x);
  float rag = 0.035 * sin(a * 3.0 + uTime * 0.6) + 0.02 * sin(a * 7.0 - uTime);
  if (uMode < 0.5) {
    float rc = mix(span + 0.2, -0.15, uClose) + rag * uClose;
    float m = 1.0 - smoothstep(rc - 0.3, rc, r);
    c *= m * (1.0 - 0.75 * uClose * uClose);
  } else {
    float ro = mix(-0.05, span + 0.3, uOpen) + rag * (1.0 - uOpen);
    float m = 1.0 - smoothstep(ro - 0.22, ro + 0.02, r);
    float rim = exp(-pow((r - ro) / (0.05 + 0.22 * uOpen), 2.0));
    vec3 hot = vec3(1.0, 0.86, 0.66);
    c = c * m * (1.0 + 0.8 * uFlash) + hot * (rim * 4.0 + 1.6 * exp(-r * r * 22.0)) * uFlash;
  }
  gl_FragColor = vec4(c, 1.0);
}
`;

export class SwallowPass {
  readonly pass: ShaderPass;
  private remove: () => void;

  constructor(post: PostChain) {
    this.pass = post.shaderPass({
      id: "swallow:light",
      slot: "haze",
      order: 50,
      enabled: false,
      fragmentShader: FRAG,
      uniforms: { uClose: { value: 0 }, uOpen: { value: 0 }, uFlash: { value: 0 }, uMode: { value: 0 } },
    });
    this.remove = post.add(this.pass);
  }

  /** close: 0 clear .. 1 black from the edges. open: 0 black .. 1 clear from the centre (wins when > 0). */
  set(close: number, open: number, flash: number) {
    const u = this.pass.uniforms;
    const opening = open > 0;
    u.uMode.value = opening ? 1 : 0;
    u.uClose.value = close;
    u.uOpen.value = open;
    u.uFlash.value = flash;
    this.pass.enabled = opening ? open < 0.999 || flash > 0.001 : close > 0.001;
  }

  dispose() {
    this.remove();
  }
}
