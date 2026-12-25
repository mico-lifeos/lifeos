// The hundred points of a course: four blocks of the theme's own material, set edge to edge like gauge blocks, with a blade of light
// where the target stands. Won points are cast and polished, needed ones still run, those to spare are clear glass, lost ones are a gap.
import { THEMES, linear, wallLimit, type Theme, type ThemeId } from '../app/themes'
import { HEAD, SRGB, still, stuff, type Wall } from './engine'

/** Room around the blocks for their light, in page pixels. */
export const ROOM = { side: 28, top: 30, foot: 34 }

export const picture = (id: ThemeId) => `${HEAD}uniform sampler2D uH,uN;uniform float uPx,uT,uDark,uRun;uniform vec3 uKey,uLamp,uHot,uTone[4];uniform vec4 uBar,uAt,uLit;out vec4 o;
${stuff(id)}${SRGB}
float lum(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
/** Too much light turns pale instead of changing its colour. */
vec3 held(vec3 c){float m=max(c.r,max(c.g,c.b)); return m>1.?mix(c/m,vec3(1.),1.-exp(-(m-1.)*.8)):c;}
float index(float x,float y){return (1.-smoothstep(-.6,.6,abs(x)-y*.62))*step(0.,y)*step(y,9.);}
void main(){
  vec2 p=gl_FragCoord.xy/uPx; p.y=uSize.y-p.y; K=uKey; T=uT; C=0.; bool dark=uDark>.5; float py=p.y;
  // The blocks stand on a polished table: what lies below them is their mirror.
  float mirror=1.; if(p.y>uBar.w+1.){mirror=(dark?.30:.22)*exp(-(p.y-uBar.w-1.)/8.); p.y=2.*uBar.w+1.-p.y;}
  float e[5]=float[5](uBar.x,uAt.x,uAt.y,uAt.z,uBar.z); int k=3; for(int i=0;i<4;i++)if(p.x<e[i+1]){k=i;break;}
  float lo=e[k],hi=e[k+1],gap=min(1.,(hi-lo)*.18),tall=uBar.w-uBar.y;
  vec2 A=vec2(lo+(lo>uBar.x+.01?gap:0.),uBar.y),B=vec2(hi-(hi<uBar.z-.01?gap:0.),uBar.w),c2=(A+B)*.5,hw=max((B-A)*.5,vec2(.01));
  float r=min(3.,min(hw.x,hw.y)); vec2 s=sign(p-c2),dd=abs(p-c2)-hw+r; float d=length(max(dd,0.))+min(max(dd.x,dd.y),0.)-r,mask=clamp(.5-d*uPx,0.,1.);
  vec2 g=dd.x>0.&&dd.y>0.?normalize(dd)*s:dd.x>dd.y?vec2(s.x,0.):vec2(0.,s.y);
  float bev=clamp(1.+d/11.,0.,1.),edge=clamp(1.+d/1.6,0.,1.); bev*=bev;
  // Thick glass: near an edge the eye sees what lies further inside.
  vec2 w=p-g*bev*20.,u=vec2(w.x,uSize.y-w.y)/uCell; q=(w-uSize*vec2(.62,.46))/uScale; vec4 N=smoothAt(uN,u); a=smoothAt(uH,u); h=a.x; sh=N.z; ao=N.w;
  float lit=k==0?uLit.x:k==1?uLit.y:k==2?uLit.z:uLit.w,dx=p.x-uAt.w,x=(p.x-lo)/max(hi-lo,1.),v=(p.y-uBar.y)/tall;
  n=normalize(vec3(-N.xy*.9+g*bev*.9,1.)); L=k==0?.80:.5;
  float up=max(dot(g,vec2(-.30,-.95)),0.)*bev,down=max(dot(g,vec2(.30,.95)),0.)*bev,dif=max(dot(n,K),0.)*mix(.55,1.,sh);
  vec3 toLamp=normalize(vec3(-dx,(.5-v)*tall*.2,34.)); float span=(uBar.z-uBar.x)*.046+7.,shine=max(dot(n,toLamp),0.)/(1.+dx*dx/(span*span));
  vec3 tone=uTone[k],sky=uTone[1],c; float al=1.;
  if(k==0){ // cast and polished
    vec3 m=max(surface(),0.); float l=lum(m),grain=dark?l/(l+.30):smoothstep(.42,1.10,l),sheen=smoothstep(-.05,.55,gn(vec2((w.x+w.y*.9)/tall*.62-uRun*.035,2.7))),body=(.38+.30*dif+.48*grain+.26*sheen)*mix(.80,1.,ao)*mix(1.08,.88,v);
    if(dark){c=mix(mix(tone,sky,.36)*.36,tone*1.05,clamp(body,0.,1.)); c+=vec3(1.)*(.50*up+.28*pow(dif,12.)); c*=1.-.45*down;}
    else{c=tone*(.9+1.1*dif)+mix(tone,sky,.38)*(grain*grain*.50+.10*sheen)*mix(1.15,.75,v); c+=mix(vec3(1.),sky,.45)*(.34*up+.13*pow(dif,14.)); c*=1.-.45*down;}
  } else if(k==1){ // still running, and calmer the nearer it comes to the target
    vec2 f=vec2((w.x-uRun*22.)/tall,(w.y-uBar.y)/tall); float wild=mix(1.,.34,x*x);
    f.y+=wild*(.34*gn(vec2(f.x*.62,uRun*.05))+.20*gn(vec2(f.x*1.35+5.,f.y*1.4+uRun*.09))); float sum=0.,fine=0.;
    for(int j=0;j<5;j++){float z=float(j),at=.10+.20*z+.10*wild*sin(z*2.4+f.x*.55),y=f.y-at,pulse=.35+.65*smoothstep(-.25,.45,gn(vec2(f.x*.85+z*7.3,z*3.1+uRun*.06)));
      sum+=pulse*(y>0.?exp(-y*9.):exp(y*26.)); fine+=pulse*exp(-abs(y)*70.);}
    float push=mix(.86,1.18,x*x),body=.5+.45*gn(f*vec2(.55,1.7)+2.);
    c=mix(dark?tone*.50:mix(tone,uHot,.85),tone*(dark?1.05:.96),clamp(body*(dark?.6:.45)+sum*(dark?.55:.40),0.,1.))*(dark?push:1.); c=mix(c,dark?mix(tone,uHot,.80)*1.05:mix(tone,vec3(1.),.62),clamp(sum*(dark?.34:.22)+fine*.55,0.,1.)*(dark?.85:.80)*push);
    c+=mix(uHot,vec3(1.),.4)*(up*.60+down*.42+edge*.12)*(dark?1.:.5);
  } else if(k==2){ // clear: only its edges and what shines through it
    float ray=pow(max(1.-abs(gn(vec2((w.x+w.y*.55)/tall*1.25+4.,uRun*.02)))*2.6,0.),4.)*.55+pow(max(1.-abs(gn(q*4.+vec2(T*.03,0.)))*3.,0.),6.)*.45;
    float rim=up*.9+down*.7+edge*.35+bev*.12; c=tone*(dark?.50+.70*ray:.97+.1*ray)+mix(sky,vec3(1.),dark?.35:.75)*rim*.85; if(!dark)c-=(1.-sky)*(1.-ray)*.05; al=clamp((dark?.44:.74)+rim*.55+.22*ray,0.,1.);
  } else { // gone: a shut place
    float line=1.-smoothstep(.0,.16,abs(fract((p.y-uBar.y)/8.)-.5));
    c=dark?tone*.70:tone; c=mix(c,uTone[0],line*(dark?.055:.30)); c*=1.-(dark?.8:.20)*up; c+=uTone[0]*down*(dark?.06:0.); al=.92;
  }
  c+=uLamp*shine*(k==0?(dark?.12:.18):k==1?(dark?.66:.0):k==2?(dark?.5:.22):(dark?.07:.12)); if(k==2)al=clamp(al+shine*.55,0.,1.);
  float any=max(max(uLit.x,uLit.y),max(uLit.z,uLit.w)); c*=1.+(dark?.20:.08)*lit-(any-lit)*(dark?.34:0.); if(!dark)c=mix(c,vec3(1.),(any-lit)*(k==0?.05:.20));
  if(dark&&k==1){float l=lum(c); c*=clamp(.215/max(l,1e-3),1.,1.9);}
  vec4 px=vec4(shown(held(c)),1.)*al*mask*mirror;
  // Light and shadow that leave the blocks: each block has its own, they run into each other, and all are gone before the picture ends.
  float under=py-uBar.w,over=uBar.y-py,out_=smoothstep(-.5,.5,max(max(under,over),max(uBar.x-p.x,p.x-uBar.z))),near=0.,sum_=1e-4; vec3 cast_=vec3(0.);
  for(int i=0;i<4;i++){float f=max(1.-length(max(vec2(max(e[i]-p.x,p.x-e[i+1]),max(under,over)),0.))/27.,0.)*min((e[i+1]-e[i])/12.,1.); f*=f*f; near=max(near,f); sum_+=f;
    cast_+=f*(dark?mix(uTone[i],sky,.6)*(i==1?.30:i==3?0.:.07):mix(vec3(.02),uTone[i],.35)*(i==2?.6:i==3?.35:1.));}
  cast_*=near/sum_;
  if(dark)px.rgb+=shown(cast_)*out_*.8;
  else {float fall=near*mix(.07,.26,smoothstep(-14.,8.,under)); px+=vec4(shown(cast_/max(near,1e-4))*fall,fall)*(1.-px.a)*out_;}
  // The target: a blade of light through all blocks, with an index above and below as on a gauge.
  float ends=smoothstep(uBar.y-24.,uBar.y-9.,py)*smoothstep(uBar.w+20.,uBar.w+8.,py),core=(1.-smoothstep(.75,1.7,abs(dx)))*ends,halo=(exp(-abs(dx)/4.5)*.62+exp(-abs(dx)/24.)*.30)*pow(max(1.-max(max(under,over),0.)/28.,0.),3.)*smoothstep(uSize.x*.5,uSize.x*.5-20.,abs(p.x-uSize.x*.5))*(.86+.14*sin(uRun*.9));
  float mark=max(index(dx,uBar.y-3.-py),index(dx,py-uBar.w-3.));
  if(dark){px.rgb=1.-(1.-px.rgb)*(1.-shown(uLamp*halo)); px=mix(px,vec4(mix(shown(uLamp),vec3(1.),.82),1.),core); px=mix(px,vec4(shown(uLamp),1.),mark);}
  else {vec3 deep=shown(uLamp); px=mix(px,vec4(mix(deep,shown(sky),.35),1.),halo*.62); px=mix(px,vec4(deep*.80,1.),max(core,mark));}
  o=px;
}`

export interface Points { /** Borders of the four parts and the target, 0–1 of the whole. */ at: [number, number, number, number]; /** Out of reach: the blade takes the colour of what is late. */ over: boolean; lit: number | null }
/** Obsidian's free light is nearly as pale as its won points, so the running part takes a deeper violet there. */
const RUN: Partial<Record<ThemeId, string>> = { obsidian: '#8a6ecb' }
export const inks = (id: ThemeId) => {
  const t: Theme = THEMES[id], sky = linear(RUN[id] ?? t.sky), ground = linear(t.ground), spare = sky.map((v, i) => t.scheme === 'dark' ? v * .55 + ground[i] * .45 : v * .22 + .78)
  return { tone: [linear(t.ink), sky, spare, t.scheme === 'dark' ? linear(t.shutter) : ground.map(v => v * .54)].flat(), hot: linear(t.hot), accent: linear(t.accent), late: linear(t.late) }
}
/** How large the material lies in the blocks: the fine ones as they are, the wide ones drawn together. */
const GRAIN: Partial<Record<ThemeId, number>> = { violet: .62, obsidian: .30, sapphire: .36, titanium: .32, champagne: .36 }
/** One picture. `at` as in Points; used by the running instrument and by the pictures for the design check. */
export function drawGauge(wall: Wall, id: ThemeId, at: number[], lit: number[], over: number, time: number, run: number, size: [number, number], dpr: number, side = ROOM.side) {
  const t = THEMES[id], i = inks(id), x0 = side, x1 = size[0] - side, x = (v: number) => x0 + (x1 - x0) * v
  wall.draw({ theme: id, dark: t.scheme === 'dark', limit: wallLimit(t), late: t.dusk }, still({ windows: [], slats: [], hour: .3 }, time), size, dpr, (GRAIN[id] ?? .46) * (size[0] < 620 ? .78 : 1), set => {
    set('uRun', run); set('uBar', [x0, ROOM.top, x1, size[1] - ROOM.foot], 4); set('uAt', at.map(x), 4); set('uLit', lit, 4)
    set('uTone', i.tone, 3); set('uHot', i.hot, 3); set('uLamp', i.accent.map((v, k) => v + (i.late[k] - v) * over), 3)
  })
}
