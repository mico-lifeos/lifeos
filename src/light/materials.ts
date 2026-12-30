// Eight materials. Each has a relief (`field`, drawn small) and a surface (`surface`, drawn at full size).
// One idea joins them: free time wakes the material. L is that light: 0 = taken or past, 1 = open.
// field returns (height, three values of its own). surface reads: q place, n normal, h height, a own values, sh cast shadow,
// ao depth, L light, C calm (1 = words lie on it), T time, K towards the light.

export const COMMON = `
float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec2 h2(vec2 p){float n=h1(p);return vec2(n,h1(p+n*7.+17.1));}
float vn(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
vec2 gr(vec2 i){float a=6.2831853*h1(i);return vec2(cos(a),sin(a));}
float gn(vec2 p){vec2 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.-15.)+10.);return 1.5*mix(mix(dot(gr(i),f),dot(gr(i+vec2(1,0)),f-vec2(1,0)),u.x),mix(dot(gr(i+vec2(0,1)),f-vec2(0,1)),dot(gr(i+vec2(1,1)),f-vec2(1,1)),u.x),u.y);}
const mat2 M=mat2(1.6,1.2,-1.2,1.6);
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*gn(p);p=M*p+11.3;a*=.5;}return s;}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
vec3 film(float x){return .5+.5*cos(6.2831853*(x+vec3(0.,.33,.67)));}
float hump(float x,float a,float b,float w){return smoothstep(a-w,a+w,x)*(1.-smoothstep(b-w,b+w,x));}
`
/** Reflection of a dark studio: u runs towards the window, v along it. */
const STUDIO = 'vec3 r=reflect(vec3(0,0,-1),n); vec2 kd=normalize(K.xy); float u=dot(r.xy,kd),v=dot(r.xy,vec2(-kd.y,kd.x));'

export type ThemeId = 'copper' | 'sapphire' | 'obsidian' | 'violet' | 'emerald' | 'titanium' | 'champagne' | 'nacre'

/** relief: how steep the heights are drawn; speed: how fast the material lives; high: how high the light stands (0 = grazing). */
export interface Material { relief: number; speed: number; high: number; scale: number; field: string; surface: string }

export const MATERIALS: Record<ThemeId, Material> = {
  // Poured copper. Sheets lie over each other with thick lips; taken hours have cooled and darkened, free hours are still molten.
  copper: { relief: 1.45, speed: 1, high: .36, scale: 900,
    field: `
vec4 field(vec2 q,float t){
  q=rot(-.42)*q; vec2 w=vec2(fbm(q*.75+vec2(t*.012,3.)),fbm(q*.75+vec2(9.,-t*.010)));
  float h=.05*gn(q*1.4+w*1.2),seam=0.,id=0.;
  for(int i=0;i<5;i++){
    float k=float(i); vec2 s=q*(.80+.10*k)+w*(1.0+.12*k)+vec2(k*3.7-t*.020*(1.+.25*k),k*1.93+t*.006);
    float e=gn(s*vec2(.75,1.9))+.24*gn(s*vec2(1.9,3.9)+5.)-.02;
    float lip=1.-exp(-max(e,0.)*7.),m=smoothstep(-.002,.010,e);
    float body=.085*k+.19*lip+.012*gn(s*vec2(1.6,5.)+w*3.);
    seam=mix(max(seam,exp(-max(-e,0.)*16.)*(1.-m)),0.,m); h=mix(h,body,m); id=mix(id,k+1.,m);
  }
  return vec4(h,seam,id,w.x);
}`,
    surface: `
vec3 surface(){
  ${STUDIO}
  float key=hump(u,.34,.86,.24),line=hump(u,.66,.82,.05)*hump(v,-.55,.45,.35),low=hump(u,.10,.24,.07),cold=smoothstep(-.42,-.92,u);
  vec3 F=mix(vec3(1.,.37,.165),vec3(.86,.225,.085),smoothstep(-.5,.5,gn(q*1.1+a.z*2.7)));
  float lit=mix(.25,1.,sh)*ao;
  vec3 c=F*(.004+.022*n.z*n.z*ao)+F*(key*(.155+1.0*L)+low*(.050+.32*L))*lit+vec3(1.,.70,.47)*line*lit*(.12+1.5*L)+vec3(.13,.25,.45)*cold*.13*ao;
  float crust=smoothstep(.72,.97,a.y)*(.28+.72*smoothstep(-.16,.24,gn(q*13.+a.w*5.)+.45*gn(q*31.)));
  float heat=a.y*(1.-.62*crust)*(.09+1.02*L)+L*L*.12*(1.-smoothstep(.0,.5,h));
  c+=vec3(1.,.22,.030)*heat*heat*1.35+vec3(1.,.60,.22)*pow(heat,5.)*.9;
  return c*mix(1.,.62,C);
}` },

  // The inside of a sapphire. Facets rock by a hair, so their light changes hands; free hours light the stone from within.
  sapphire: { relief: .55, speed: 1, high: .55, scale: 900,
    field: `
vec4 field(vec2 q,float t){return vec4(.20*fbm(q*1.1+3.),0.,0.,0.);}`,
    surface: `
vec4 facet(vec2 p,float t,float z){
  vec2 i=floor(p),f=p-i,id=vec2(0); float d1=9.,d2=9.;
  vec2 c0=vec2(0);
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y),r=g+h2(i+g+z)*.9+.05-f; float d=abs(r.x*.9+r.y*.35)+abs(r.y*.85-r.x*.25); if(d<d1){d2=d1;d1=d;id=i+g;c0=r;}else if(d<d2)d2=d;}
  float k=h1(id+3.3+z); vec2 tilt=(h2(id+7.7+z)-.5)*1.9+.16*vec2(sin(t*.21+k*40.),cos(t*.17+k*31.))+c0*vec2(.55,-.75)*(k-.3);
  return vec4(tilt,d2-d1,k);
}
vec3 surface(){
  vec2 g=rot(.5)*q*vec2(1.05,2.1)+.10*vec2(gn(q*.8),gn(q*.8+5.));
  vec4 A=facet(g,T,0.); vec2 bend=A.xy*.34; vec4 B=facet(g*1.7+bend+4.,T*.8,9.); vec4 D=facet(g*2.9-bend*1.6+B.xy*.3+8.,T*.6,21.);
  n=normalize(vec3(n.xy*.5+A.xy*.95,1.)); ${STUDIO}
  vec3 nb=normalize(vec3(B.xy*1.1-A.xy*.5,1.)); vec3 nd=normalize(vec3(D.xy*1.2,1.));
  float inner=.5+.5*dot(nb.xy,-kd),core=smoothstep(.15,.95,.5+.5*dot(nd.xy,-kd)),hot=pow(max(dot(nb,normalize(vec3(-kd*.55,.8))),0.),18.);
  vec3 c=vec3(.0016,.0045,.022)+vec3(.010,.048,.32)*inner*inner*inner*(.36+.95*L)+vec3(.022,.15,.92)*pow(core,3.)*(.10+.95*L)*(.3+.7*inner);
  c+=vec3(.12,.44,1.)*hot*(.05+.95*L);
  float key=hump(u,.38,.95,.20)*hump(v,-.7,.6,.4),fr=pow(1.-n.z,3.);
  c+=vec3(.08,.30,1.)*key*(.030*(1.-C)+.50*L)+vec3(.62,.84,1.)*pow(key,5.)*(.012+.86*L*L)*(1.-.9*C)+vec3(.30,.10,.52)*smoothstep(-.35,-.95,u)*(.05+.16*L);
  float e1=1.-smoothstep(.0,.016,A.z),e2=1.-smoothstep(.0,.020,B.z),e3=1.-smoothstep(0.,.03,D.z);
  c+=vec3(.42,.70,1.)*e1*(.035+.62*L)*(.25+.75*smoothstep(-.5,.7,u))+vec3(.10,.34,.95)*e2*(.018+.32*L)*inner+vec3(.05,.22,.8)*e3*(.006+.12*L);
  c+=vec3(1.)*step(.975,h1(floor(q*230.)))*pow(vn(q*60.+T*.25),7.)*(.02+1.3*L)*core;
  return c*mix(1.,.72,C);
}` },

  // Volcanic glass, broken and left alone. Ripples run out from where it was struck. Nearly still, for quiet work.
  obsidian: { relief: 1.15, speed: .35, high: .50, scale: 900,
    field: `
vec4 field(vec2 q,float t){
  q=rot(-.2)*q*.92+vec2(.30,.06); float h=-9.,e=9.,id=0.,rr=0.;
  for(int i=0;i<7;i++){
    float k=float(i); vec2 c=vec2(cos(k*2.4+.6),sin(k*2.4+.6))*(.52+.20*k)*vec2(1.25,.72);
    vec2 s=(q-c)*rot(k*.7)*vec2(1.,1.25); float d=length(s)+.06*gn(q*1.6+k*5.);
    float cup=.42-.60*d*d+.0065*sin(d*(27.-k*1.5)-t*.10+gn(q*2.+k))*smoothstep(.02,.25,d)*exp(-d*.9)+.022*k+.035*gn(s*2.1+k);
    if(cup>h){e=cup-h;h=cup;id=k;rr=d;}else e=min(e,h-cup);
  }
  return vec4(h,e,id,rr);
}`,
    surface: `
vec3 surface(){
  ${STUDIO}
  float strip=hump(u,.30,.74,.17),line=hump(u,.80,.94,.045)*hump(v,-.6,.6,.35),under=hump(u,-.62,-.34,.14),fr=pow(1.-n.z,2.4);
  float edge=(1.-smoothstep(0.,.010,a.y));
  vec3 sheen=film(u*.55+a.w*.42+.21*a.z+.05*gn(q*3.)); sheen=mix(vec3(dot(sheen,vec3(.3,.5,.2))),sheen,.72)*vec3(1.05,.88,.96)+.05;
  vec3 c=vec3(.0036,.0036,.0048)+vec3(.34,.42,.60)*under*.030*ao+vec3(.5,.55,.66)*fr*.022*ao;
  c+=mix(vec3(.80,.86,.98),sheen,.30+.55*min(L*1.4,1.))*strip*(.030*(1.-.75*C)+.72*L*(1.-.7*C))*mix(.35,1.,sh)*ao;
  c+=vec3(1.,.97,.92)*line*(.010+1.05*L*(1.-.6*C))*sh+vec3(.86,.92,1.)*edge*(.020+.30*L)*smoothstep(-.5,.4,u);
  return c*mix(1.,.80,C);
}` },

  // Gas that lights up where the day is open. Curtains of filaments in three depths, with stars behind them.
  violet: { relief: .4, speed: 1.2, high: .5, scale: 900,
    field: `
float curtain(vec2 q,float t,float k){
  float s=0.; vec2 b=vec2(.42*gn(vec2(q.y*.62+k*4.,t*.020+k))+.16*gn(vec2(q.y*1.9-k*2.,t*.034+k*3.)),0.); q.x+=b.x+.055*gn(vec2(q.y*5.2+k,t*.06))+.018*gn(vec2(q.y*15.,t*.08+k));
  for(int i=0;i<7;i++){
    float j=float(i),o=(j-3.)*.34+.24*gn(vec2(q.y*.9+j*7.,t*.018+k*5.+j)),d=q.x-o,w=.0055+.010*h1(vec2(j,k));
    float glow=(d>0.?exp(-d/(.05+.16*h1(vec2(j,k+3.)))):exp(d/.012)),core=exp(-abs(d)/w),power=.25+.75*vn(vec2(j*3.7+k,q.y*1.5+t*.035));
    s+=(glow*.42+core*.75)*power*power;
  }
  return s;
}
vec4 field(vec2 q,float t){
  q=rot(.34)*q; float x=q.x+.42*gn(vec2(q.y*.62,t*.020));
  float ray=.50+.50*vn(vec2(x*30.,q.y*.7+t*.05))*1.2*vn(vec2(x*85.+3.,q.y*1.3-t*.04))+.35*vn(vec2(x*9.,q.y*.4));
  return vec4(curtain(q,t,0.)*ray,curtain(q*1.5+vec2(.3,.8),t*.8,1.)*(.5+.6*ray),curtain(q*2.3+vec2(-.5,2.),t*.6,2.),fbm(q*1.2+vec2(t*.01,0.)));
}`,
    surface: `
float stars(vec2 p,float g){vec2 i=floor(p*g),f=fract(p*g)-.5;float s=h1(i+g);vec2 o=(h2(i+g*3.)-.5)*.7;float d=length(f-o);return step(.88,s)*smoothstep(.06,.0,d)*(.35+.65*h1(i+5.))*(.75+.25*sin(T*.8+s*90.));}
vec3 surface(){
  float g=smoothstep(-.45,.6,a.w),dust=smoothstep(.15,-.5,fbm(q*2.3+a.w*1.3));
  vec3 c=mix(vec3(.0050,.0030,.0150),vec3(.026,.008,.070),g)*(1.-.55*dust);
  c+=(stars(q,38.)*.55+stars(q+3.,21.)*.9)*(1.-clamp(h*.9,0.,1.))*vec3(.80,.82,1.)*(.35+.6*L);
  float on=.19*(1.-.35*C)+1.55*L;
  c+=vec3(.10,.07,.80)*a.z*on*.46*(1.-.5*dust)+mix(vec3(.26,.05,.72),vec3(.66,.07,.52),g)*a.y*on*.46;
  c+=mix(vec3(.36,.12,1.),vec3(1.,.22,.68),smoothstep(-.25,.5,gn(q*1.1+4.)))*h*on*.62+vec3(.82,.84,1.)*pow(clamp(h*.80,0.,1.7),4.)*(.015+.50*L);
  return c*mix(1.,.72,C);
}` },

  // Malachite: a stone that grew in rings around several hearts. Free hours show its polish, the others rest in dark green.
  emerald: { relief: .75, speed: .8, high: .42, scale: 900,
    field: `
vec4 field(vec2 q,float t){
  q=q*.92+vec2(-.12,.08); vec2 w=.22*vec2(gn(q*1.5+3.),gn(q*1.5+vec2(8.,t*.01)))+.035*vec2(gn(q*6.),gn(q*6.+4.)); float s=0.;
  for(int i=0;i<8;i++){float k=float(i); vec2 c=vec2(sin(k*2.3+.5)*1.35,cos(k*3.7+1.1)*.66),d=(q+w-c)*rot(k)*vec2(1.,1.35); float r=length(d)*(1.+.12*sin(k*5.)); s+=exp(-r*7.);}
  float f=-log(s)/7.,b=f*7.2-t*.010+.35*gn(q*2.3+9.);
  float wide=.5+.5*sin(b*6.2831853),fine=.5+.5*sin(b*6.2831853*3.+1.5*gn(q*3.));
  return vec4(.05*wide+.014*fine-.10*f+.05*gn(q*1.3),b,wide,fine);
}`,
    surface: `
vec3 surface(){
  float i=floor(a.y),r1=h1(vec2(i,2.)),r2=h1(vec2(i,9.)),x=fract(a.y);
  float band=smoothstep(.05,.13+.5*r1,x)*smoothstep(1.,.96-.4*r2,x),thin=smoothstep(.86,1.,a.w)*(.4+.6*r2),fibre=vn(vec2(a.y*40.,dot(q,vec2(9.,5.))))*.45+.55;
  float cc=C*.72;
  vec3 dark=vec3(.0022,.019,.0135),mid=mix(vec3(.009,.145,.082),vec3(.005,.062,.038),cc),pale=vec3(.16,.56,.36);
  vec3 stone=mix(dark,mid,band*(.55+.6*r1)*fibre); stone=mix(stone,pale,thin*.55*(.4+.6*band)*(1.-cc*.85));
  ${STUDIO}
  float dif=max(dot(n,K),0.)*mix(.35,1.,sh),coat=pow(max(dot(n,normalize(K+vec3(0,0,1))),0.),46.),soft=hump(u,.24,.85,.16);
  vec3 c=stone*(.24+.55*dif+(1.15+1.5*dif)*L)*ao+vec3(.70,1.,.86)*(coat*(.02+.55*L)+soft*(.008+.15*L))*sh;
  c+=vec3(.98,.80,.34)*thin*smoothstep(.45,1.,vn(q*9.+i))*(.012*(1.-cc)+.75*L)*(.35+.7*soft+coat);
  return c;
}` },

  // Titanium, liquid and bright. Warmth draws the colours of heated metal on it: straw, rose, blue.
  titanium: { relief: 1.0, speed: 1, high: .50, scale: 900,
    field: `
vec4 field(vec2 q,float t){
  q=rot(-.30)*q; vec2 w=vec2(gn(q*.62+vec2(t*.016,0.)),gn(q*.62+vec2(4.,t*.013))); vec2 s=q+w*.85+.24*vec2(gn(q*1.5+w*2.+2.),gn(q*1.5-w*2.+6.));
  float x=s.y*3.6+.8*gn(s*vec2(.5,1.1)+7.); float a1=sin(x*1.9+t*.030),a2=sin(x*4.3+s.x*1.3-t*.022);
  float h=.13*a1+.026*a2*(.4+.6*smoothstep(-.6,.6,a1))+.07*gn(s*1.1);
  return vec4(h,x,a1,gn(s*.9+3.));
}`,
    surface: `
vec3 surface(){
  ${STUDIO}
  float brush=vn(vec2(a.y*150.,q.x*7.))*.6+vn(vec2(a.y*330.,q.x*15.))*.4;
  // What a polished surface shows: a bright sky, a dark line where sky and ground meet, a grey ground. Heat colours only as thin lines along that edge.
  float sky=smoothstep(.02,.46,u),line=hump(u,-.13,.04,.085)*(1.-.35*C),ground=smoothstep(-.18,-.85,u);
  float room=.655+.20*sky+.045*hump(u,.40,.62,.10)-.05*smoothstep(.1,.8,abs(v))*sky-(.24+.20*L)*line-.12*ground+.050*(brush-.5);
  vec3 c=mix(vec3(.80,.835,.885),vec3(.945,.960,.985),sky)*room*mix(.84,1.,ao)*mix(.88,1.,sh);
  float warm=(.10+.90*L)*(1.-.70*C),x=u+.10*a.w;
  c*=mix(vec3(1),vec3(1.13,.93,.70),warm*.80*exp(-pow((x-.17)/.075,2.)));
  c*=mix(vec3(1),vec3(1.02,.72,.72),warm*.60*exp(-pow((x-.06)/.050,2.)));
  c*=mix(vec3(1),vec3(.62,.80,1.20),warm*.75*exp(-pow((x+.17)/.075,2.)));
  float key=hump(u,.40,.80,.13)*hump(v,-.42,.30,.26);
  c+=vec3(1.,.99,.97)*key*(.08+.26*L)*sh+vec3(1.)*pow(max(dot(n,normalize(K+vec3(0,0,1))),0.),70.)*(.04+.40*L);
  return c;
}` },

  // Heavy champagne satin. The folds hang from the upper left; open hours put the sun on them.
  champagne: { relief: 1.05, speed: .9, high: .44, scale: 900,
    field: `
vec4 field(vec2 q,float t){
  q=rot(.62)*q; vec2 w=vec2(gn(q*vec2(.6,.9)+vec2(0.,t*.014)),gn(q*vec2(.8,.6)+vec2(5.,-t*.011)));
  float x=q.x*3.3+w.x*1.5+.46*gn(q*vec2(2.0,.7)+w+9.),fan=1.+.26*q.y;
  float p1=x*fan*1.5,p2=x*fan*3.7+w.y*2.6; float f1=1.-pow(abs(sin(p1)),.80),f2=1.-pow(abs(sin(p2)),.90);
  float h=.215*(1.-f1)+.070*(1.-f2)*(1.-.5*f1)+.09*w.y+.008*gn(q*vec2(9.,2.)+w*3.);
  return vec4(h,x,f1,p2);
}`,
    surface: `
vec3 surface(){
  ${STUDIO}
  float weave=.5+.5*sin((q.x+q.y)*2150.)*sin((q.x-q.y)*1650.);
  float dif=clamp(dot(n,K)*.62+.40,0.,1.);
  vec3 H=normalize(K+vec3(0,0,1)),t1=normalize(vec3(n.z,0.,-n.x)); float th=dot(t1,H),satin=pow(sqrt(max(1.-th*th,0.)),30.)*smoothstep(-.1,.5,dot(n,K));
  float back=smoothstep(-.25,-.85,u),s=mix(.70,1.,sh)*mix(.74,1.,ao);
  vec3 deep=vec3(.64,.455,.295),base=vec3(.915,.78,.575),pale=vec3(1.,.965,.895);
  vec3 c=mix(deep,base,smoothstep(.10,.62,dif*s)); c=mix(c,pale,(.14+.70*L)*smoothstep(.45,.95,dif)*s);
  c*=1.+.018*(weave-.5); c+=vec3(1.,.94,.82)*satin*(.05+.40*L)*s; c=mix(c,vec3(.97,.72,.60),back*(.10+.30*L));
  return c;
}` },

  // The inside of a shell, laid down in thin terraces. In open hours its colours come out.
  nacre: { relief: .62, speed: .7, high: .50, scale: 900,
    field: `
vec4 field(vec2 q,float t){
  q=rot(.30)*q; vec2 w=vec2(gn(q*.7+vec2(t*.010,1.)),gn(q*.7+vec2(6.,t*.009)));
  float f=.85*gn(q*vec2(.55,1.15)+w*.95+2.)+.22*gn(q*vec2(1.3,2.4)+w*1.6)+.75*q.y,s=f*6.,i=floor(s),x=s-i;
  float e=smoothstep(.0,.16,x); return vec4((i+e)*.030+.030*x*(1.-smoothstep(.84,1.,x))+.05*w.y,w.x,w.y,f);
}`,
    surface: `
vec3 surface(){
  ${STUDIO}
  float s=a.w*6.,i=floor(s),x=s-i,k=h1(vec2(i,4.)),ang=dot(n.xy,kd),silk=gn(q*vec2(3.,9.)+a.yz*3.);
  vec3 i1=film(a.w*1.15+k*.55+ang*.8+.07*silk),i2=film(a.y*.8-ang*1.3+.42+k*.3);
  vec3 col=mix(i1,i2,.38); col=mix(vec3(dot(col,vec3(.3,.55,.15))),col,.74)*vec3(1.07,.95,1.02);
  float lip=(1.-smoothstep(.0,.055,x)),dif=clamp(.52+.55*dot(n,K),0.,1.);
  vec3 base=mix(vec3(.80,.765,.785),vec3(.965,.945,.945),dif)*mix(.84,1.,ao)*mix(.90,1.,sh);
  vec3 c=mix(base,base*(.50+.84*col),(.16+.74*L)*(1.-.55*C)); c*=1.-lip*(.14-.10*C); c+=vec3(1.,.985,.97)*smoothstep(.055,.075,x)*(1.-smoothstep(.075,.13,x))*(.05+.22*L);
  c+=vec3(1.,.985,.97)*(hump(u,.40,.85,.14)*(.05+.20*L)+pow(max(dot(n,normalize(K+vec3(0,0,1))),0.),80.)*(.04+.45*L));
  return c;
}` },
}
