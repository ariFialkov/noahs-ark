import * as THREE from 'three';

// dirX, dirZ, k, omega, amp — mirrored exactly in GLSL below
const W = [[0.8, 0.6, 0.085, 1.15, 0.62], [-0.5, 0.866, 0.16, 1.7, 0.34], [0.2, -0.98, 0.29, 2.4, 0.17], [0.95, -0.3, 0.52, 3.3, 0.08]];
const MAXS = 8, MAXR = 4;
const sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

const VERT = /* glsl */`
uniform float uTime, uAmp; uniform vec2 uOffset; uniform vec3 uSteps[${MAXS}]; uniform vec2 uRapids[${MAXR}]; uniform vec4 uWave;
varying vec3 vPos; varying vec3 vN; varying float vH; varying float vRapid; varying float vSlope; varying float vFog;
float level(float z){ float y=0.; for(int i=0;i<${MAXS};i++){ vec3 s=uSteps[i]; y -= s.z*smoothstep(s.x,s.y,z);} return y; }
float rapid(float z){ float r=0.; for(int i=0;i<${MAXR};i++){ vec2 s=uRapids[i]; r=max(r, smoothstep(s.x,s.x+30.,z)*(1.-smoothstep(s.y-20.,s.y+20.,z))); } return r; }
float waves(vec2 p){ float t=uTime; return
  ${W.map((w) => `${w[4].toFixed(3)}*sin(dot(vec2(${w[0].toFixed(3)},${w[1].toFixed(3)}),p)*${w[2].toFixed(3)}+t*${w[3].toFixed(3)})`).join('+\n  ')}; }
float chop(vec2 p){ return 0.5*sin(p.x*0.31+uTime*4.1)*sin(p.y*0.37-uTime*5.3)+0.3*sin(p.x*0.83-p.y*0.61+uTime*6.7); }
float H(vec2 p){ float r=rapid(p.y); float g=(p.y-uWave.x)/uWave.z;
  return level(p.y) + waves(p)*uAmp*(1.+r*0.8) + chop(p)*r*0.9 + uWave.y*exp(-g*g); }
void main(){
  vec2 p = position.xz + uOffset;
  float h = H(p); float e = 1.6;
  float hx = H(p+vec2(e,0.)), hz = H(p+vec2(0.,e));
  vN = normalize(vec3(h-hx, e, h-hz));
  float lv = level(p.y);
  vSlope = abs(level(p.y+1.) - level(p.y-1.))*0.5;
  vH = (h - lv - uWave.y*exp(-pow((p.y-uWave.x)/uWave.z,2.))) / max(uAmp,0.2);
  vRapid = rapid(p.y);
  vPos = vec3(p.x, h, p.y);
  vec4 mv = viewMatrix * vec4(vPos,1.); vFog = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */`
uniform float uTime, uStorm, uArkSpeed, uFogNear, uFogFar; uniform vec3 uDeep, uShallow, uSky, uSunDir, uSunCol, uFogColor, uFoamCol; uniform vec4 uArk; uniform vec4 uWave;
varying vec3 vPos; varying vec3 vN; varying float vH; varying float vRapid; varying float vSlope; varying float vFog;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ return noise(p)*0.6 + noise(p*2.13+7.)*0.4; }
void main(){
  vec2 p = vPos.xz;
  float n1 = fbm(p*0.22 + vec2(uTime*0.25, -uTime*0.9));
  float n2 = fbm(p*0.6 + vec2(-uTime*0.4, -uTime*1.6));
  vec3 N = normalize(vN + vec3(n1-0.5, 0., n2-0.5)*0.22);
  vec3 V = normalize(cameraPosition - vPos);
  float fres = pow(1.-max(dot(N,V),0.), 3.);
  vec3 col = mix(uDeep, uShallow, smoothstep(-0.9, 1.1, vH + (n1-0.5)*0.7));
  col = mix(col, uSky, 0.18 + fres*0.6);
  col *= 0.78 + 0.3*max(dot(N,uSunDir),0.);
  col += uSunCol * pow(max(dot(reflect(-uSunDir,N),V),0.), 80.) * 0.9;
  // cartoon foam: crests, whitewater, falls
  float n3 = fbm(p*1.3 + vec2(uTime*0.5, -uTime*1.1));
  float crest = smoothstep(0.7, 0.78, vH*0.36 + n1*0.34 + n3*0.42 + uStorm*0.06);
  float streak = fbm(vec2(p.x*0.55, p.y*0.07 - uTime*2.4));
  float white = smoothstep(0.62, 0.72, vRapid*0.34 + streak*0.5 + n2*0.25) * vRapid;
  float fall = smoothstep(0.25, 0.9, vSlope);
  float fstreak = fbm(vec2(p.x*0.8, vPos.y*0.25 + uTime*6.));
  float foam = max(crest*0.85, white);
  // megawave crest
  float g = (p.y-uWave.x)/uWave.z; float wv = exp(-g*g)*step(1.,uWave.y);
  foam = max(foam, smoothstep(0.55,0.75, wv*0.9 + n2*0.35 - 0.1));
  // ark: hull foam + wake
  vec2 d = p - uArk.xy; vec2 dir = uArk.zw; float al = dot(d,dir); float la = dot(d, vec2(dir.y,-dir.x));
  float e = length(vec2(la/7.2, al/19.5));
  float ring = smoothstep(1.2,1.06,e)*smoothstep(0.9,1.02,e);
  float back = -al - 12.;
  float vk = smoothstep(2.6, 0.4, abs(abs(la) - (5.5 + back*0.32))) * step(0.,back) * exp(-back*0.022);
  float trail = smoothstep(7.,1.5,abs(la)) * step(0.,back) * exp(-back*0.03) * smoothstep(0.42,0.6,n2*0.7+streak*0.5);
  foam = max(foam, smoothstep(0.5,0.62, clamp(ring*0.9 + (vk*0.8 + trail)*uArkSpeed, 0., 1.) * (0.45 + n3*0.75)));
  col = mix(col, uFoamCol, clamp(foam,0.,1.)*0.92);
  vec3 fallCol = mix(uShallow*1.08, uFoamCol, smoothstep(0.3,0.7,fstreak));
  col = mix(col, fallCol, fall);
  col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, vFog));
  gl_FragColor = vec4(col, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Water {
  constructor(size = 1100, seg = 220) {
    const geo = new THREE.PlaneGeometry(size, size, seg, seg); geo.rotateX(-Math.PI / 2);
    this.cell = size / seg;
    this.steps = []; this.rapids = [];
    this.wave = { z: 1e6, amp: 0, w: 14 };
    this.amp = 0.6; this.time = 0;
    const u = this.u = {
      uTime: { value: 0 }, uAmp: { value: 0.6 }, uStorm: { value: 0 }, uOffset: { value: new THREE.Vector2() },
      uSteps: { value: Array.from({ length: MAXS }, () => new THREE.Vector3(1e6, 1e6 + 1, 0)) },
      uRapids: { value: Array.from({ length: MAXR }, () => new THREE.Vector2(1e6, 1e6 + 1)) },
      uWave: { value: new THREE.Vector4(1e6, 0, 14, 0) }, uArk: { value: new THREE.Vector4(0, 0, 0, 1) }, uArkSpeed: { value: 1 },
      uDeep: { value: new THREE.Color() }, uShallow: { value: new THREE.Color() }, uSky: { value: new THREE.Color() }, uFoamCol: { value: new THREE.Color('#ffffff') },
      uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() }, uSunCol: { value: new THREE.Color('#fff2d0') },
      uFogColor: { value: new THREE.Color() }, uFogNear: { value: 100 }, uFogFar: { value: 500 },
    };
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG }));
    this.mesh.frustumCulled = false;
  }
  setPath(path) {
    this.steps = path.steps; this.rapids = path.rapids;
    this.u.uSteps.value.forEach((v, i) => { const s = path.steps[i]; s ? v.set(s.z0, s.z1, s.drop) : v.set(1e6, 1e6 + 1, 0); });
    this.u.uRapids.value.forEach((v, i) => { const s = path.rapids[i]; s ? v.set(s.z0, s.z1) : v.set(1e6, 1e6 + 1); });
    this.wave.amp = 0; this.wave.z = 1e6;
  }
  level(z) { let y = 0; for (const s of this.steps) y -= s.drop * sm(s.z0, s.z1, z); return y; }
  rapid(z) { let r = 0; for (const s of this.rapids) r = Math.max(r, sm(s.z0, s.z0 + 30, z) * (1 - sm(s.z1 - 20, s.z1 + 20, z))); return r; }
  height(x, z) {
    const t = this.time, r = this.rapid(z);
    let w = 0; for (const a of W) w += a[4] * Math.sin((a[0] * x + a[1] * z) * a[2] + t * a[3]);
    const chop = 0.5 * Math.sin(x * 0.31 + t * 4.1) * Math.sin(z * 0.37 - t * 5.3) + 0.3 * Math.sin(x * 0.83 - z * 0.61 + t * 6.7);
    const g = (z - this.wave.z) / this.wave.w;
    return this.level(z) + w * this.amp * (1 + r * 0.8) + chop * r * 0.9 + this.wave.amp * Math.exp(-g * g);
  }
  update(time, focus, arkPos, arkDir, arkSpeed) {
    this.time = time; const u = this.u;
    u.uTime.value = time; u.uAmp.value = this.amp;
    u.uOffset.value.set(Math.round(focus.x / this.cell) * this.cell, Math.round(focus.z / this.cell) * this.cell);
    u.uWave.value.set(this.wave.z, this.wave.amp, this.wave.w, 0);
    if (arkPos) { u.uArk.value.set(arkPos.x, arkPos.z, arkDir.x, arkDir.z); u.uArkSpeed.value = arkSpeed; }
  }
}
