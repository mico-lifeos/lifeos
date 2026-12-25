// The wall behind the words. A material lies in the dark; the free part of the day is the light that falls on it.
// Three passes: the relief (small), its slopes with cast shadow and depth (small), the surface (full size).
import { COMMON, MATERIALS, type ThemeId } from './materials'

/** All in page pixels. A window lets light in at `x` from `from` to `to`; a slat closes part of it. */
export interface Scene {
  windows: [x: number, from: number, to: number, strength: number][]
  slats: [key: string, slat: [x: number, from: number, to: number, closed: number]][]
  /** Places. `light` 0–1: no words here, so the material may be as bright as it likes and is lit that much. −1: words lie here, so it is calm. `soft` = width of the edge. */
  open?: [key: string, place: [x0: number, y0: number, x1: number, y1: number, light: number, soft: number]][]
  tan?: number; reach?: number; soft?: number; cut?: number
  /** 0 = light travels to the left, 1 = down the page. */
  axis?: 0 | 1
  lamp?: number; src?: number; dist?: number
  /** Where the sun stands: 0 = above, 1 = below. */
  hour?: number
  still?: boolean; now?: boolean; sweep?: boolean
}
export interface Look { theme: ThemeId; dark: boolean; /** Brightest (dark themes) or darkest (light themes) relative luminance allowed behind words. */ limit: number; late: [number, number, number] }

const VERT = '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}'
export const HEAD = '#version 300 es\nprecision highp float;precision highp sampler2D;\nuniform vec2 uSize,uGrid;uniform float uCell,uScale;\n'
// The slope is taken from the formula itself: heights kept in half precision would show steps like a fingerprint.
const relief = (id: ThemeId) => `${HEAD}uniform float uT,uRelief;layout(location=0) out vec4 o;layout(location=1) out vec4 e;${COMMON}${MATERIALS[id].field}
void main(){vec2 p=gl_FragCoord.xy*uCell;p.y=uSize.y-p.y;vec2 z=(p-uSize*vec2(.62,.46))/uScale;float d=uCell/uScale;o=field(z,uT);e=vec4((vec2(field(z+vec2(d,0),uT).x,field(z+vec2(0,d),uT).x)-o.x)/d*uRelief,0,1);}`
const SLOPE = `${HEAD}uniform sampler2D uH,uE;uniform vec3 uKey;uniform float uRelief;out vec4 o;
float at(vec2 d){return texture(uH,(gl_FragCoord.xy+d)/uGrid).r*uRelief;}
void main(){
  float c=at(vec2(0)),k=uScale/uCell; vec2 g=texelFetch(uE,ivec2(gl_FragCoord.xy),0).xy;
  vec2 dir=normalize(vec2(uKey.x,-uKey.y)); float up=uKey.z/length(uKey.xy),s=1.;
  for(int i=1;i<=22;i++){float d=float(i)*(1.+float(i)*.13); float over=at(dir*d)-(c+up*d/k); s=min(s,1.-clamp(over*k/(3.+d*.30),0.,1.));} s=s*s*(3.-2.*s);
  float ao=0.; for(int i=0;i<8;i++){float a=float(i)*.785398; vec2 e=vec2(cos(a),sin(a)); ao+=max(0.,at(e*5.)-c)+.6*max(0.,at(e*14.)-c);}
  o=vec4(g,s,exp(-ao*k*.0125));
}`
/** What every picture of a material shares: the slots it reads, smooth reading of the two small passes, and the material itself. */
export const stuff = (id: ThemeId) => `vec2 q;vec3 n,K;float h,sh,ao,L,C,T;vec4 a;${COMMON}
vec4 smoothAt(sampler2D s,vec2 u){vec2 p=u-.5,i=floor(p),f=p-i,f2=f*f,f3=f2*f;vec2 w0=(1.-f)*(1.-f)*(1.-f)/6.,w1=(4.-6.*f2+3.*f3)/6.,w2=(1.+3.*f+3.*f2-3.*f3)/6.,w3=f3/6.;vec2 g0=w0+w1,g1=w2+w3,h0=i-.5+w1/g0,h1_=i+1.5+w3/g1;
  return g0.y*(g0.x*texture(s,(vec2(h0.x,h0.y)+.0)/uGrid)+g1.x*texture(s,vec2(h1_.x,h0.y)/uGrid))+g1.y*(g0.x*texture(s,vec2(h0.x,h1_.y)/uGrid)+g1.x*texture(s,h1_/uGrid));}
${MATERIALS[id].surface}`
export const SRGB = 'vec3 shown(vec3 c){return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}'
const surface = (id: ThemeId) => `${HEAD}uniform sampler2D uH,uN;uniform float uPx,uT,uTan,uReach,uSoft,uCut,uAxis,uDark,uLimit,uFade;uniform int uSn,uWn,uOn;uniform vec4 uW[7],uS[48],uO[16];uniform vec2 uOl[16];uniform vec3 uLamp,uKey,uLate;out vec4 o;
${stuff(id)}${SRGB}
float band(float y,float a,float b,float w){return smoothstep(a-w,a+w,y)-smoothstep(b-w,b+w,y);}
void main(){
  vec2 p=gl_FragCoord.xy/uPx,u=p/uCell; p.y=uSize.y-p.y; q=(p-uSize*vec2(.62,.46))/uScale; K=uKey; T=uT;
  float light=0.,late=0.;
  for(int j=0;j<uWn;j++){
    vec4 W=uW[j]; bool down=uAxis>.5; float d=down?p.y-W.x:W.x-p.x; if(d<-1.||d>uCut)continue;
    // By day the rays run parallel. In the evening they open out from a lamp behind the window: uLamp is how much of that, where it stands, how far back.
    float v=down?p.x:p.y,k=mix(1.,uLamp.z/(uLamp.z+d),uLamp.x),y=mix(down?v+uTan*d:v-uTan*d,uLamp.y+(v-uLamp.y)*k,uLamp.x),w=(uSoft+d*.1)*k,I=band(y,W.y,W.z,w);
    for(int i=0;i<uSn;i++){vec4 z=uS[i]; if(abs(z.x-W.x)<1.)I-=band(y,z.y,z.z,w)*z.w;}
    I=max(I,0.)*exp(-d/uReach)*W.w; late+=I*smoothstep(.52,.92,(y-W.y)/max(1.,W.z-W.y)); light+=I;
  }
  float free=0.,lit=clamp(light,0.,1.)*.62,inner=1.; C=0.;
  for(int i=0;i<uOn;i++){vec4 r=uO[i]; float w=max(uOl[i].y,.5),m=smoothstep(-w,w,min(min(p.x-r.x,r.z-p.x),min(p.y-r.y,r.w-p.y))); if(uOl[i].x<0.){C=max(C,m);continue;} free=max(free,m); if(uOl[i].y<2.){lit=mix(lit,uOl[i].x,m); inner=mix(inner,.55+.45*smoothstep(0.,26.,min((p.x-r.x)*1.6,p.y-r.y)),m);}}
  vec4 N=smoothAt(uN,u); a=smoothAt(uH,u); h=a.x; L=lit*uFade; sh=N.z; ao=N.w; C*=1.-free; L*=1.-.45*C; n=normalize(vec3(-N.xy*(1.-.45*C),1.));
  vec3 c=max(surface(),0.)*inner; c=mix(c,c*mix(vec3(1),uLate,.65),clamp(late/max(light,.001),0.,1.)*clamp(light,0.,1.));
  // Behind words the brightness is held on the right side of a line that keeps every text readable.
  float l=max(dot(c,vec3(.2126,.7152,.0722)),1e-5),to=uDark>.5?uLimit*(1.-exp(-l/uLimit)):1.-(1.-uLimit)*(1.-exp(-(1.-min(l,1.))/(1.-uLimit)));
  vec3 calm=uDark>.5?c*to/l:mix(c,vec3(1),clamp((to-l)/max(1.-l,1e-4),0.,1.)); vec3 wild=uDark>.5?1.-exp(-c*1.25):min(c,1.);
  if(uDark>.5){float m=max(calm.r,max(calm.g,calm.b));if(m>1.)calm/=m;}
  c=mix(calm,wild,free);
  o=vec4(shown(c)+(h1(gl_FragCoord.xy+fract(T)*7.)-.5)*.010,1);
}`

type GL = WebGL2RenderingContext
interface Prog { p: WebGLProgram; at: Map<string, WebGLUniformLocation | null>; made: WebGLShader[]; ok: boolean }
/** How fine to draw, from best to cheapest. The last one stands still. */
const LEVELS = [{ px: 1.5, cell: 2 }, { px: 1, cell: 2.4 }, { px: .7, cell: 3.2 }, { px: .5, cell: 4 }]
const lerpable = ['tan', 'reach', 'soft', 'cut', 'lamp', 'src', 'dist', 'hour'] as const
const DEFAULTS = { tan: .22, reach: 1500, soft: 5, cut: 9999, lamp: 0, src: 0, dist: 150, hour: .3 }

export class Wall {
  readonly canvas: HTMLCanvasElement
  private g: GL
  private half: boolean
  private par: { COMPLETION_STATUS_KHR: number } | null
  private slope!: Prog
  private made = new Map<ThemeId, { relief: Prog; surface: Prog }>()
  private texH: WebGLTexture | null = null; private texE: WebGLTexture | null = null; private texN: WebGLTexture | null = null
  private fboH: WebGLFramebuffer | null = null; private fboN: WebGLFramebuffer | null = null
  private grid = [0, 0]
  private picture: (id: ThemeId) => string
  lost = false
  level = 0
  /** Drawn by the processor, not by a graphics chip: one good picture, and no motion. */
  soft = false

  private constructor(canvas: HTMLCanvasElement, g: GL, picture: (id: ThemeId) => string) {
    this.canvas = canvas; this.g = g; this.picture = picture
    this.half = !!(g.getExtension('EXT_color_buffer_float') || g.getExtension('EXT_color_buffer_half_float'))
    this.par = g.getExtension('KHR_parallel_shader_compile')
    const e = g.getExtension('WEBGL_debug_renderer_info'); this.soft = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(String(g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER))); if (this.soft) this.level = 2
    this.build()
  }
  /** Null where the browser cannot draw it; the page then keeps its plain ground. `picture` replaces the wall by something else made of the same material, on a clear ground. */
  static on(canvas: HTMLCanvasElement, picture?: (id: ThemeId) => string): Wall | null {
    try {
      const g = canvas.getContext('webgl2', { alpha: !!picture, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' })
      return g ? new Wall(canvas, g, picture ?? surface) : null
    } catch (e) { console.warn('Plain background in use:', e instanceof Error ? e.message : e); return null }
  }
  /** Starts building; asking for the result here would stop the page until the driver is done. */
  private program(frag: string): Prog {
    const g = this.g, p = g.createProgram()!
    const made = ([[g.VERTEX_SHADER, VERT], [g.FRAGMENT_SHADER, frag]] as const).map(([type, code]) => { const s = g.createShader(type)!; g.shaderSource(s, code); g.compileShader(s); g.attachShader(p, s); return s })
    g.linkProgram(p); return { p, at: new Map(), made, ok: false }
  }
  /** True when the program can draw. Waits for it only where the browser cannot say how far it is. */
  private done(pr: Prog): boolean {
    const g = this.g; if (pr.ok || g.isContextLost()) return pr.ok
    if (this.par && !g.getProgramParameter(pr.p, this.par.COMPLETION_STATUS_KHR)) return false
    if (!g.getProgramParameter(pr.p, g.LINK_STATUS)) throw Error(pr.made.map(s => g.getShaderInfoLog(s)).find(Boolean) || g.getProgramInfoLog(pr.p) || 'shader')
    for (const s of pr.made) g.deleteShader(s); pr.made = []; return (pr.ok = true)
  }
  /** After a lost context everything is made again. */
  build() { this.lost = false; this.made.clear(); this.texH = this.texE = this.texN = this.fboH = this.fboN = null; this.grid = [0, 0]; this.slope = this.program(SLOPE) }
  private material(id: ThemeId) { let m = this.made.get(id); if (!m) { m = { relief: this.program(relief(id)), surface: this.program(this.picture(id)) }; this.made.set(id, m) } return m }
  /** Starts a theme, or says whether it is ready. Ask again on the next frame. */
  ready(id: ThemeId): boolean { const m = this.material(id); return [this.slope, m.relief, m.surface].map(p => this.done(p)).every(Boolean) }
  forget(keep: ThemeId) { for (const [id, m] of this.made) if (id !== keep) { this.g.deleteProgram(m.relief.p); this.g.deleteProgram(m.surface.p); this.made.delete(id) } }

  private use(pr: Prog) { this.g.useProgram(pr.p) }
  private set(pr: Prog, name: string, v: number | ArrayLike<number>, size?: 1 | 2 | 3 | 4) {
    let l = pr.at.get(name); if (l === undefined) { l = this.g.getUniformLocation(pr.p, name); pr.at.set(name, l) }
    if (!l) return
    if (typeof v === 'number') { if (size === 1) this.g.uniform1i(l, v); else this.g.uniform1f(l, v) }
    else { const f = v instanceof Float32Array ? v : new Float32Array(v), k = size ?? f.length; if (k === 2) this.g.uniform2fv(l, f); else if (k === 3) this.g.uniform3fv(l, f); else this.g.uniform4fv(l, f) }
  }
  private target(w: number, h: number) {
    const g = this.g; if (this.grid[0] === w && this.grid[1] === h) return
    this.grid = [w, h]
    for (const t of [this.texH, this.texE, this.texN]) if (t) g.deleteTexture(t)
    for (const f of [this.fboH, this.fboN]) if (f) g.deleteFramebuffer(f)
    const texture = () => {
      const t = g.createTexture(); g.bindTexture(g.TEXTURE_2D, t)
      if (this.half) g.texImage2D(g.TEXTURE_2D, 0, g.RGBA16F, w, h, 0, g.RGBA, g.HALF_FLOAT, null); else g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, w, h, 0, g.RGBA, g.UNSIGNED_BYTE, null)
      for (const [k, v] of [[g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, v)
      return t
    }
    const frame = (...into: WebGLTexture[]) => {
      const f = g.createFramebuffer(); g.bindFramebuffer(g.FRAMEBUFFER, f)
      into.forEach((t, i) => g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0 + i, g.TEXTURE_2D, t, 0)); g.drawBuffers(into.map((_, i) => g.COLOR_ATTACHMENT0 + i)); return f
    }
    this.texH = texture(); this.texE = texture(); this.texN = texture(); this.fboH = frame(this.texH, this.texE); this.fboN = frame(this.texN)
  }

  /** One picture. `size` in page pixels. */
  draw(look: Look, s: State, size: [number, number], dpr: number, scale = 1, more?: (set: (name: string, v: number | ArrayLike<number>, size?: 1 | 2 | 3 | 4) => void) => void) {
    const g = this.g; if (this.lost || g.isContextLost()) return
    while (!this.ready(look.theme)) { /* only when asked to draw before ready() said yes */ }
    const m = this.material(look.theme), mat = MATERIALS[look.theme], lv = LEVELS[Math.min(this.level, LEVELS.length - 1)]
    const px = Math.min(dpr, lv.px), w = Math.max(1, Math.round(size[0] * px)), h = Math.max(1, Math.round(size[1] * px)), cell = lv.cell * Math.min(1, scale * 1.15)
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h }
    const gw = Math.ceil(size[0] / cell) + 1, gh = Math.ceil(size[1] / cell) + 1; this.target(gw, gh)
    const az = -.62 + s.hour * 1.25 + s.hand[1], el = mat.high + s.hand[0], key = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)]
    const shared = (p: Prog) => { this.use(p); this.set(p, 'uSize', size, 2); this.set(p, 'uGrid', [gw, gh], 2); this.set(p, 'uCell', cell); this.set(p, 'uScale', mat.scale * scale); this.set(p, 'uT', s.time * mat.speed); this.set(p, 'uKey', key, 3) }
    const pass = (f: WebGLFramebuffer | null, vw: number, vh: number) => { g.bindFramebuffer(g.FRAMEBUFFER, f); g.viewport(0, 0, vw, vh); g.drawArrays(g.TRIANGLES, 0, 3) }
    g.disable(g.BLEND); g.activeTexture(g.TEXTURE0)
    g.bindTexture(g.TEXTURE_2D, null); g.activeTexture(g.TEXTURE1); g.bindTexture(g.TEXTURE_2D, null)
    shared(m.relief); this.set(m.relief, 'uRelief', mat.relief); pass(this.fboH, gw, gh)
    g.bindTexture(g.TEXTURE_2D, this.texE); g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D, this.texH)
    shared(this.slope); this.set(this.slope, 'uH', 0, 1); this.set(this.slope, 'uE', 1, 1); this.set(this.slope, 'uRelief', mat.relief); pass(this.fboN, gw, gh)
    const f = m.surface; shared(f); g.activeTexture(g.TEXTURE1); g.bindTexture(g.TEXTURE_2D, this.texN); this.set(f, 'uH', 0, 1); this.set(f, 'uN', 1, 1)
    this.set(f, 'uPx', w / size[0]); for (const [k, v] of [['uTan', s.tan], ['uReach', s.reach], ['uSoft', s.soft], ['uCut', s.cut], ['uAxis', s.axis], ['uDark', look.dark ? 1 : 0], ['uLimit', look.limit], ['uFade', s.fade]] as const) this.set(f, k, v)
    this.set(f, 'uLamp', [s.lamp, s.src, s.dist], 3); this.set(f, 'uLate', look.late, 3)
    const sl = s.slats.slice(0, 48), op = s.open.slice(0, 16), wi = s.windows.slice(0, 7)
    this.set(f, 'uSn', sl.length, 1); this.set(f, 'uWn', wi.length, 1); this.set(f, 'uOn', op.length, 1)
    if (sl.length) this.set(f, 'uS', sl.flat(), 4)
    if (wi.length) this.set(f, 'uW', wi.flat(), 4)
    if (op.length) { this.set(f, 'uO', op.flatMap(r => r.slice(0, 4)), 4); this.set(f, 'uOl', op.flatMap(r => r.slice(4)), 2) }
    more?.((name, v, k) => this.set(f, name, v, k)); pass(null, w, h); g.activeTexture(g.TEXTURE0)
  }
  /** Gives the memory back at once instead of whenever the browser gets to it. */
  free() { this.lost = true; this.g.getExtension('WEBGL_lose_context')?.loseContext() }
  /** Milliseconds one picture really takes: reading a pixel back waits for the graphics chip. */
  time(run: () => void): number {
    const once = () => { const t = performance.now(); run(); this.g.readPixels(0, 0, 1, 1, this.g.RGBA, this.g.UNSIGNED_BYTE, new Uint8Array(4)); return performance.now() - t }, ms = once()
    return ms > 14 ? Math.min(ms, once()) : ms // one slow picture may be the fault of another program
  }
  /** Darkest and brightest relative luminance in a part of the page, straight after drawing. Used by the readability test. */
  range(run: () => void, [x0, y0, x1, y1]: [number, number, number, number], cssWidth: number): [number, number] {
    run(); const k = this.canvas.width / cssWidth, w = Math.max(1, Math.round((x1 - x0) * k)), h = Math.max(1, Math.round((y1 - y0) * k)), d = new Uint8Array(w * h * 4)
    this.g.readPixels(Math.round(x0 * k), Math.round(this.canvas.height - y1 * k), w, h, this.g.RGBA, this.g.UNSIGNED_BYTE, d)
    const f = (v: number) => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; let lo = 1, hi = 0
    for (let i = 0; i < d.length; i += 4) { const l = .2126 * f(d[i]) + .7152 * f(d[i + 1]) + .0722 * f(d[i + 2]); if (l < lo) lo = l; if (l > hi) hi = l }
    return [lo, hi]
  }
}

/** What is on the wall at this moment, already eased. */
export interface State { tan: number; reach: number; soft: number; cut: number; lamp: number; src: number; dist: number; hour: number; axis: 0 | 1; time: number; fade: number; hand: [number, number]; windows: number[][]; slats: number[][]; open: number[][] }
export const still = (s: Scene, time = 60): State => ({ ...DEFAULTS, ...Object.fromEntries(lerpable.filter(k => s[k] !== undefined).map(k => [k, s[k]])), axis: s.axis ?? 0, time, fade: 1, hand: [0, 0], windows: s.windows, slats: s.slats.map(x => x[1]), open: (s.open ?? []).map(x => x[1]) })
export { DEFAULTS, LEVELS, lerpable }
