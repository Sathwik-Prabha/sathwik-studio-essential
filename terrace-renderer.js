// Sky Terraces II. The stage owns a single bounded WebGL scene, never file data.
export function createTerraces(canvas) {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
  });
  if (!gl) throw new Error("WebGL 2 unavailable");
  const destroy = [];
  const dispose = () => {
    for (const release of destroy.splice(0).reverse()) release();
  };
  try {
    const { PI, sin, cos, sqrt, abs, min, max, pow, hypot } = Math,
      tau = 2 * PI,
      clamp = (x) => min(1, max(0, x)),
      lerp = (a, b, t) => a + (b - a) * t,
      smooth = (a, b, t) => {
        let x = clamp((t - a) / (b - a));
        return x * x * (3 - 2 * x);
      },
      ease = (a, b, t) => {
        let x = clamp((t - a) / (b - a));
        return x * x * x * (10 + x * (-15 + 6 * x));
      };
    let W, H, unit, cy;

    // Surface nets on a signed distance field, with per-vertex cavity occlusion.
    const smin = (a, b, k) => min(a, b) - max(0, k - abs(a - b)) ** 2 / (4 * k);
    function cloud(x, y, z) {
      // Three lobes merge into a broad, continuous apron along the lower edge.
      const core = hypot(x + 0.24, y - 0.51, z) - 1.145;
      const left = hypot(x + 1.25, y - 0.095, z) - 0.795;
      const right = hypot(x - 1.09, y - 0.235, z) - 0.962;
      const lobes = smin(smin(core, left, 0.205), right, 0.225);
      const apron = hypot(max(abs(x) - 1.15, 0), y + 0.14, z) - 0.855;
      return -smin(-smin(lobes, apron, 0.31), y + 0.43, 0.31);
    }
    function buffer() {
      const b = gl.createBuffer();
      destroy.push(() => gl.deleteBuffer(b));
      return b;
    }
    function mesh(V, I) {
      const vao = gl.createVertexArray();
      destroy.push(() => gl.deleteVertexArray(vao));
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.STATIC_DRAW);
      for (let i = 0; i < 3; i++) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 36, i * 12);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer());
      gl.bufferData(
        gl.ELEMENT_ARRAY_BUFFER,
        new Uint32Array(I),
        gl.STATIC_DRAW,
      );
      return { vao, count: I.length };
    }
    function sculpt() {
      const h = 0.054,
        nx = 85,
        ny = 46,
        nz = 53,
        jump = nx * ny,
        F = new Float32Array(jump * nz),
        id = new Int32Array(F.length);
      const X = (i) => (i - 42) * h,
        Y = (j) => (j - 10) * h,
        Z = (k) => (k - 26) * h;
      for (let k = 0; k < nz; k++)
        for (let j = 0; j < ny; j++)
          for (let i = 0; i < nx; i++) {
            let x = X(i),
              y = Y(j),
              z = Z(k);
            F[i + nx * j + jump * k] =
              y > 0.4 && abs(x) > 2.1 ? 1 : cloud(x, y, z);
          }
      const V = [],
        I = [],
        str = [1, nx, jump],
        of = [0, 1, nx, nx + 1, jump, jump + 1, jump + nx, jump + nx + 1];
      for (let k = 0; k < nz - 1; k++)
        for (let j = 0; j < ny - 1; j++)
          for (let i = 0; i < nx - 1; i++) {
            let n = i + nx * j + jump * k,
              mask = 0;
            for (let a = 0; a < 8; a++) if (F[n + of[a]] < 0) mask |= 1 << a;
            if (!mask || mask === 255) continue;
            let x = 0,
              y = 0,
              z = 0,
              m = 0;
            for (let a = 0; a < 8; a++)
              for (let b = 0; b < 3; b++) {
                const bit = 1 << b;
                if (a & bit) continue;
                const p = F[n + of[a]],
                  q = F[n + of[a] + str[b]];
                if (p < 0 === q < 0) continue;
                let t = p / (p - q);
                x += (a & 1) + (b === 0 ? t : 0);
                y += ((a >> 1) & 1) + (b === 1 ? t : 0);
                z += ((a >> 2) & 1) + (b === 2 ? t : 0);
                m++;
              }
            x = X(i + x / m);
            y = Y(j + y / m);
            z = Z(k + z / m);
            let e = 0.002,
              a = cloud(x + e, y, z) - cloud(x - e, y, z),
              b = cloud(x, y + e, z) - cloud(x, y - e, z),
              c = cloud(x, y, z + e) - cloud(x, y, z - e),
              len = hypot(a, b, c);
            a /= len;
            b /= len;
            c /= len;
            let occ = 0;
            for (let t of [0.09, 0.22, 0.5, 0.85])
              occ +=
                clamp(1 - cloud(x + a * t, y + b * t, z + c * t) / t) * 0.25;
            id[n] = V.length / 9;
            V.push(x, y, z, a, b, c, 0, occ, 0);
            for (let d = 0; d < 3; d++)
              if (F[n] < 0 !== F[n + str[d]] < 0) {
                const u = str[(d + 1) % 3],
                  v = str[(d + 2) % 3];
                I.push(
                  id[n],
                  id[n - u],
                  id[n - u - v],
                  id[n],
                  id[n - u - v],
                  id[n - v],
                );
              }
          }
      return mesh(V, I);
    }
    function grid(N, M, fn) {
      const v = [],
        ix = [];
      for (let j = 0; j <= M; j++)
        for (let i = 0; i <= N; i++) {
          v.push(...fn(i / N, j / M));
          let a = j * (N + 1) + i;
          if (j && i) ix.push(a - N - 2, a - N - 1, a, a - N - 2, a, a - 1);
        }
      return mesh(v, ix);
    }
    const crown = sculpt();
    function cushion(w, h, d, round, r) {
      return grid(160, 44, (u, v) => {
        let t = tau * u,
          a = cos(t),
          b = sin(t),
          ang = PI * (v - 0.5),
          f = cos(ang),
          g = sin(ang);
        // Offset a rounded rectangle outline and roll the edge into the faces.
        const sign = (x) => Math.sign(x) * min(1, abs(x) * 100);
        let x = sign(a) * (w - round) + a * (round - r + r * f),
          z = sign(b) * (d - round) + b * (round - r + r * f),
          y = g * r + sign(g) * (h - r);
        if (v === 0 || v === 1) {
          x = 0;
          z = 0;
          y = g * h;
        }
        return [x, y, z, a * f, g, b * f, u, v, 0];
      });
    }
    const layer = cushion(1.96, 0.105, 1.11, 1.04, 0.099),
      liner = cushion(1.938, 0.037, 1.09, 1.02, 0.036);
    const dock = cushion(1.05, 0.048, 0.49, 0.48, 0.046);
    // A rolled paper edge connects both faces. UVs follow the curved perimeter.
    const sheet = grid(112, 56, (u, v) => {
      const a = tau * (u + 0.5 / 112),
        dx = cos(a),
        dy = sin(a);
      const face = clamp((v - 0.375) * 4) * PI - PI / 2;
      const r = 0.075 + 0.019 * cos(face),
        k = 1 - max(0, abs(v - 0.5) - 0.125) / 0.375;
      const X = (Math.sign(dx) * 0.406 + dx * r) * k,
        Y = (Math.sign(dy) * 0.541 + dy * r) * k;
      return [
        X,
        Y,
        0.019 * sin(face),
        dx * cos(face),
        dy * cos(face),
        sin(face),
        X + 0.5,
        0.5 - Y / 1.27,
        sin(face),
      ];
    });
    const plane = grid(1, 1, (u, v) => [u - 0.5, 0.5 - v, 0, 0, 0, 1, u, v, 0]);
    const coin = cushion(0.428, 0.112, 0.428, 0.428, 0.098);
    const labels = ["JPG", "PDF", "ZIP", "PNG", "WebP"];
    function texture(kind, photo) {
      const c = document.createElement("canvas");
      c.width = 700;
      c.height = 889;
      const x = c.getContext("2d");
      x.imageSmoothingQuality = "high";
      const zip = kind === 2,
        pdf = kind === 1;
      function gradient(y, h, ...stops) {
        const g = x.createLinearGradient(0, y, 0, y + h);
        stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s));
        return g;
      }
      function box(a, b, w, h, r, color) {
        x.fillStyle = color;
        x.beginPath();
        x.roundRect(a, b, w, h, r);
        x.fill();
      }
      box(0, 0, 700, 889, 0, gradient(0, 889, "#ffffff", "#fbfdff", "#d9e8fc"));
      const ink = pdf ? "#b12542" : "#123d96";
      // Keep the high-contrast format word clear of the folded corner.
      box(
        35,
        36,
        630,
        538,
        51,
        pdf
          ? gradient(36, 538, "#ff9478", "#ea3953", "#bd1646")
          : gradient(36, 538, "#1055dc", "#39a5fb", "#a0ecff"),
      );
      x.save();
      x.clip();
      if (zip) {
        for (let i = 0; i < 6; i++)
          box(310 + 46 * (i % 2), 28 + i * 42, 84, 33, 10, "#e8fbff");
        x.shadowColor = "#003eb6aa";
        x.shadowBlur = 26;
        x.shadowOffsetY = 17;
        box(265, 264, 170, 222, 50, gradient(264, 222, "white", "#b6dfff"));
        x.shadowColor = "transparent";
        box(310, 388, 80, 52, 20, "#2884e0");
      } else if (pdf) {
        x.shadowColor = "#8f13367f";
        x.shadowBlur = 28;
        x.shadowOffsetY = 16;
        box(174, 114, 320, 372, 30, "#ffd0c7");
        box(210, 84, 321, 372, 30, "#fff");
        x.shadowColor = "transparent";
        for (let j = 0; j < 3; j++)
          box(
            260,
            167 + 74 * j,
            j === 2 ? 144 : 220,
            36,
            16,
            j === 0 ? "#bd153e" : "#f4646b",
          );
      } else if (photo) {
        const w = photo.naturalWidth,
          h = photo.naturalHeight,
          ratio = Math.max(630 / w, 538 / h);
        x.drawImage(
          photo,
          350 - (w * ratio) / 2,
          305 - (h * ratio) / 2,
          w * ratio,
          h * ratio,
        );
      } else {
        x.fillStyle = "#fff4cc";
        x.beginPath();
        x.arc(478, 206, 67, 0, tau);
        x.fill();
        for (let j = 0; j < 4; j++) {
          x.beginPath();
          x.moveTo(0, 650);
          for (let p = 0; p <= 700; p += 3)
            x.lineTo(
              p,
              301 +
                j * 77 +
                58 * sin(0.012 * p + j * 3) +
                19 * cos(0.031 * p + j) +
                7 * sin(0.09 * p) +
                2 * sin(0.25 * p),
            );
          x.lineTo(700, 650);
          x.fillStyle = ["#edfaff", "#91d8ff", "#3489ed", "#1249b1"][j];
          x.fill();
        }
      }
      x.restore();
      x.fillStyle = ink;
      x.textAlign = "center";
      x.font = '900 195px "Segoe UI", sans-serif';
      x.fillText(labels[kind], 350, 795, 576);
      // A curled paper corner with a contact shadow over the image.
      x.save();
      x.beginPath();
      x.moveTo(492, 0);
      x.lineTo(700, 208);
      x.lineTo(540, 208);
      x.quadraticCurveTo(492, 208, 492, 160);
      x.closePath();
      x.shadowColor = "#0b245b70";
      x.shadowBlur = 24;
      x.shadowOffsetY = 14;
      x.fillStyle = gradient(0, 208, "#cddff5", "#fff", "#e4efff");
      x.fill();
      x.restore();
      const tex = gl.createTexture();

      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      for (const mode of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
        gl.texParameteri(gl.TEXTURE_2D, mode, gl.CLAMP_TO_EDGE);
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        gl.LINEAR_MIPMAP_LINEAR,
      );
      if (aniso)
        gl.texParameterf(
          gl.TEXTURE_2D,
          aniso.TEXTURE_MAX_ANISOTROPY_EXT,
          Math.min(4, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)),
        );
      gl.generateMipmap(gl.TEXTURE_2D);
      c.width = c.height = 0;
      return tex;
    }
    const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    // Only retain textures in use. No second decoder, file copy or new object URL.
    const pics = new Map();
    function prune(keep) {
      for (const [key, tex] of pics)
        if (!keep.has(key)) {
          gl.deleteTexture(tex);
          pics.delete(key);
        }
    }
    destroy.push(() => prune(new Set()));
    function setCards(cards, archive) {
      const keep = new Set();
      for (const { id, kind } of cards) {
        const image =
          kind === "pdf"
            ? null
            : document.querySelector('[data-landing="' + id + '"] img.photo');
        const photo =
          image?.complete &&
          image.naturalWidth &&
          image.naturalHeight &&
          image.naturalWidth * image.naturalHeight <= 24000000
            ? image
            : null;
        const key = photo ? id : kind;
        if (!pics.has(key)) pics.set(key, texture(art(kind), photo));
        keep.add(key);
        if (!photo && image) keep.add(id);
      }
      if (archive) {
        keep.add("zip");
        if (!pics.has("zip")) pics.set("zip", texture(2));
      }
      prune(keep);
    }
    const art = (kind) =>
      Math.max(
        0,
        labels.findIndex((label) => label.toLowerCase() === kind),
      );

    const vert = `#version 300 es
precision highp float;precision highp int;
layout(location=0) in vec3 pos;layout(location=1) in vec3 normal;layout(location=2) in vec3 att;
uniform vec3 move,angle,scale;
uniform vec4 camera,anim;
uniform vec2 view;
uniform int type;
out vec3 P,N,A,Q;
mat2 spin(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
void main(){
 vec3 p=pos*scale,n=normalize(normal/scale);
 if(type==3){
 float d=p.x*2.7+p.y*1.6+anim.y;
 p.z+=anim.x*(.13*sin(d)+.2*p.y*p.y-.23*p.x*p.y);
 n=normalize(n-n.z*vec3(anim.x*(.351*cos(d)-.23*p.y),anim.x*(.208*cos(d)+.4*p.y-.23*p.x),0.));
 }
 Q=p;A=att;
 p.xy=spin(angle.z)*p.xy;n.xy=spin(angle.z)*n.xy;
 p.yz=spin(angle.x)*p.yz;n.yz=spin(angle.x)*n.yz;
 p.xz=spin(angle.y)*p.xz;n.xz=spin(angle.y)*n.xz;
 p+=move;
 if(type!=4&&type!=5&&type!=7){
 p.xz=spin(camera.z)*p.xz;n.xz=spin(camera.z)*n.xz;
 p.yz=spin(camera.w)*p.yz;n.yz=spin(camera.w)*n.yz;}
 P=p;N=n;
 float w=1.-p.z/14.;
 gl_Position=vec4(p.x*camera.x,p.y*camera.y+w*view.y,-p.z*.08,w);
}`;
    const frag = `#version 300 es
precision highp float;precision highp int;
in vec3 P,N,A,Q;
uniform int type;uniform vec4 anim,light;
uniform sampler2D pic;
out vec4 color;
float beam(vec3 n,vec3 v,vec3 l,float r){return pow(max(dot(n,normalize(v+normalize(l))),0.),r);}
float line(vec2 p,vec2 a,vec2 b){vec2 d=b-a;return length(p-a-d*clamp(dot(p-a,d)/max(dot(d,d),.0000001),0.,1.));}
void main(){
 vec3 v=normalize(vec3(0.,0.,14.)-P),n=normalize(N);
 float ndv=max(dot(n,v),0.);
 vec3 refl=reflect(-v,n);
 float fres=pow(1.-ndv,3.);
 float key=dot(n,normalize(vec3(-.52,.83,.5)));
 float rim=beam(n,v,vec3(.78,.53,-.53),50.);
 float strip=exp(-pow(abs(refl.y-.65+refl.x*.24)*9.,2.))*smoothstep(-.6,.9,refl.x);
 float shine=beam(n,v,vec3(-.64,.92,.16),58.)+.65*beam(n,v,vec3(.82,.39,.2),115.);
 vec3 c;float alpha=1.;
 if(type==4){
 vec2 uv=(A.xy-.5)*2.;float d=dot(uv,uv);
 c=vec3(.135,.32,.61);alpha=(exp(-d*3.9)*.32+exp(-d*13.)*.25)*anim.x;
 }else if(type==5){
 vec2 uv=(A.xy-.5)*2.;float d=length(uv);
 float ray=exp(-abs(uv.x*uv.y)*155.)*pow(max(1.-d,0.),2.);
 c=vec3(.98,.998,1.);alpha=anim.x*(ray*1.5+exp(-d*d*16.)*.34);
 }else if(type==7){
 vec2 uv=(A.xy-.5)*2.;float d=length(uv);alpha=anim.x*exp(-abs(d-.82)*45.);c=vec3(.96,1.,1.);
 }else if(type==3){
 vec2 uv=A.xy;
 if(uv.x-uv.y*1.27>.701)discard;
 vec3 paper=texture(pic,uv,-.28).rgb;
 float face=smoothstep(.0,.95,A.z);
 c=mix(vec3(.48,.68,.93)+key*.2,paper,face);
 c*=.945+.057*key+.021*n.z;
 c+=vec3(.15,.18,.21)*fres+.068*shine+.022*strip;
 c=mix(c,vec3(.46,.68,.97),anim.z*.23);
 }else if(type==9){
 vec2 p=abs(Q.xz)-vec2(.52,.015);
 float d=length(max(p,0.))+min(max(p.x,p.y),0.)-.385;
 c=mix(vec3(.15,.41,.82),vec3(.66,.9,1.),.53+.42*n.y);
 c+=.26*fres+.23*shine+.14*strip;
 c+=vec3(.42,.27,.16)*smoothstep(-.04,.0,d);
 c-=vec3(.26,.23,.14)*anim.x*exp(-dot(Q.xz,Q.xz)*3.);

 }else if(type==8){
 vec2 a=vec2(-.196,.001),b=vec2(-.054,-.135),d=vec2(.2,.14);
 float len=line(A.xy*vec2(1.,-1.)+vec2(-.5,.5),a,mix(a,b,min(1.,anim.x*3.)));
 if(anim.x>.333)len=min(len,line(A.xy*vec2(1.,-1.)+vec2(-.5,.5),b,mix(b,d,clamp((anim.x-.333)*1.5,0.,1.))));
 alpha=1.-smoothstep(.038,.045,len);c=vec3(1.);
 }else if(type==2||type==6){
 c=mix(vec3(.025,.19,.76),vec3(.18,.67,1.),clamp(.45+key*.46+n.y*.24,0.,1.));
 c+=shine*.51+strip*.18+fres*.31+rim*.24;
 if(type==2){
 float top=smoothstep(.03,.96,n.y);
 float edge=length(vec2(max(abs(Q.x)-.91,0.),Q.z));
 vec3 tray=mix(vec3(.35,.60,.88),vec3(.73,.868,.978),smoothstep(-1.,1.,Q.z));
 tray-=vec3(.42,.33,.18)*anim.x*(1.-smoothstep(.75,1.12,edge));
 vec2 delta=Q.xz-anim.yz;
 float shadow=exp(-dot(delta,delta)*2.5)+.65*exp(-pow(abs(delta.x)*1.85,4.)-pow(abs(delta.y)*1.46,4.));
 tray-=vec3(.41,.35,.23)*shadow*anim.w;
 vec3 ice=mix(vec3(.14,.46,.93),vec3(.68,.96,1.),.5+.48*n.y);
 c=mix(ice,tray,top)+.095*fres+.13*strip+.09*shine;
 c+=vec3(.27,.22,.16)*exp(-pow(abs(edge-1.01)*38.,2.));
 float band=exp(-pow(abs(abs(Q.x)-light.x)*4.,2.))*light.y;
 c+=vec3(.36,.32,.21)*(band+light.z*.17);
 }else c+=.19*exp(-pow(abs(Q.x+Q.z*.42-.4)*6.,2.));
 }else{
 float sky=clamp(.32+.20*n.y+key*.43+.088*Q.y,0.,1.);
 vec3 pearl=mix(vec3(.34,.49,.756),vec3(.764,.855,.99),smoothstep(-.22,.62,sky));
 c=mix(pearl,vec3(.989,.978,.98),smoothstep(.43,.99,sky));
 c+=vec3(.073,.062,.041)*beam(n,v,vec3(-.8,1.,.38),10.);
 c+=vec3(.175,.17,.165)*shine+vec3(.088,.082,.07)*strip+.26*rim;
 c+=vec3(.23,.225,.2)*fres+vec3(.17,.19,.225)*pow(max(0.,-n.y),5.);
 if(type==0){
 // Broad cool skylight, warm key and violet grazing reflections.
 float diffuse=smoothstep(-.72,1.14,key+.14*n.y+.11*Q.y);
 c=mix(vec3(.464,.609,.827),vec3(.967,.954,.954),diffuse);
 c+=vec3(.033,.031,.042)*beam(n,v,vec3(-.6,.86,.12),13.);
 c+=vec3(.113,.126,.154)*rim+.039*strip+.031*shine;
 c+=vec3(.19,.19,.17)*fres;
 c+=vec3(.083,.064,.04)*smoothstep(.35,.91,-n.y);
 c-=vec3(.18,.155,.083)*A.y;
 c-=vec3(.19,.142,.066)*exp(-max(0.,Q.y+.43)*6.)*anim.x;
 c+=vec3(.07,.16,.21)*exp(-abs(Q.y+.43)*10.)*light.z;
 vec2 shadow=(P.xy-anim.yz)*vec2(1.13,.94);
 c-=vec3(.35,.28,.15)*anim.w*exp(-dot(shadow,shadow)*1.8)*smoothstep(.1,.85,P.z);
 }else{
 float top=smoothstep(.06,.86,n.y);
 float edge=length(vec2(max(abs(Q.x)-.88,0.),Q.z));
 float shade=anim.x*(.38+.62*top)*(.36+.64*(1.-smoothstep(.65,1.14,edge)));
 c-=vec3(.39,.30,.12)*shade;
 float foot=length((Q.xz-anim.yz)*vec2(.82,1.05));
 c-=vec3(.36,.29,.16)*exp(-foot*foot*2.3)*top*anim.w;
 c+=light.z*vec3(.06,.13,.14)*(1.-top)*.52;
 }
 }
 color=vec4(c,clamp(alpha,0.,1.));
}`;
    const program = gl.createProgram();
    destroy.push(() => {
      gl.useProgram(null);
      gl.deleteProgram(program);
    });
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vert],
      [gl.FRAGMENT_SHADER, frag],
    ]) {
      const shader = gl.createShader(type);
      destroy.push(() => gl.deleteShader(shader));
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const loc = Object.fromEntries(
      ["move", "angle", "scale", "type", "view", "camera", "anim", "light"].map(
        (k) => [k, gl.getUniformLocation(program, k)],
      ),
    );
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(
      gl.SRC_ALPHA,
      gl.ONE_MINUS_SRC_ALPHA,
      gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA,
    );
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);
    const zero = [0, 0, 0],
      one = [1, 1, 1];
    function draw(m, t, x, y, z, s = one, r = zero, a = [0, 0, 0, 0]) {
      if (s[0] < 0.0001) return;
      gl.uniform1i(loc.type, t);
      gl.uniform3f(loc.move, x, y, z);
      gl.uniform3fv(loc.scale, s);
      gl.uniform3fv(loc.angle, r);
      gl.uniform4fv(loc.anim, a);
      gl.bindVertexArray(m.vao);
      gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0);
    }

    const D = 8.8;
    function render(t, inputs, output, light) {
      W = canvas.clientWidth;
      H = canvas.clientHeight;
      if (!W || !H) return;
      const d = min(
        light ? 1.75 : 3,
        max(2, devicePixelRatio || 1),
        sqrt(650000 / (W * H)),
      );
      const w = Math.round(W * d),
        h = Math.round(H * d);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
      cy = H * 0.53;
      unit = min(W / 7.45, H / 4.38);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const phase = (t * tau) / D;
      const ready = ease(3.45, 3.91, t) - ease(3.91, 4.27, t);
      const open = ease(0.13, 1.44, t) - ease(3.83, 4.51, t);
      const press = ease(4.12, 4.55, t) - ease(4.62, 5.18, t);
      const dt = max(0, t - 4.56),
        kick = sin(dt * 13) * Math.exp(-dt * 4.8) * 0.101;
      const pulse = ease(4.31, 4.57, t) - ease(4.62, 5.5, t);
      const emerge = ease(4.82, 5.96, t),
        land = ease(6.36, 7.48, t);
      const finish = ease(7.95, 8.67, t),
        result = emerge - finish;

      const yaw = 0.125 * cos(phase) - 0.165 * sin(phase) - 0.16 * result;
      const pitch = 0.177 + 0.083 * open + 0.033 * sin(phase) - 0.075 * result;
      const U = unit * (1 - 0.158 * open + 0.022 * press - 0.075 * result);
      gl.uniform4f(loc.camera, (U * 2) / W, (U * 2) / H, yaw, pitch);
      gl.uniform2f(loc.view, 0, 1 - (2 * cy) / H);
      gl.uniform4f(
        loc.light,
        lerp(-0.22, 2.5, smooth(4.37, 5.15, t)),
        pulse,
        pulse,
        0,
      );
      const rise = 0.048 * sin(phase * 2) + kick - 0.05 * press;
      const shift =
        (output.includes(",") ? -1.11 : -0.73) *
        ease(5.14, 6.54, t) *
        (1 - finish);
      const base = -0.94 - 0.693 * open - 0.055 * ready + 0.085 * press + rise;
      const mid = -0.622 + 0.019 * open + 0.005 * press + rise + 0.29 * kick;
      const releaseGap = 0.159 * (ease(4.53, 4.96, t) - ease(5.11, 5.44, t));
      const high =
        releaseGap +
        0.004 +
        0.775 * open +
        0.106 * ready -
        0.054 * press +
        rise +
        kick;
      const skin = 1 - 0.21 * press;
      const stretch = 1 + 0.032 * press;
      function flight(i) {
        const side = i ? 1 : -1,
          delay = i * 0.43;
        const entry = ease(0.23 + delay, 1.54 + delay, t);
        const turn = smooth(1.63 + delay, 2.62 + delay, t);
        const slide = ease(1.87 + delay, 3.11 + delay, t);
        const settle = ease(2.67 + delay, 3.28 + delay, t);
        const flutter = sin(PI * turn);
        const size =
          1.57 * entry * (1 - 0.31 * turn) * (1 - 0.48 * ease(4.19, 4.54, t));
        let x = side * (3.95 - 0.81 * entry - 0.17 * flutter) * (1 - slide);
        let z =
          lerp(0.76 + 0.31 * sin(entry * PI), 0.05, turn) +
          0.15 * sin(slide * PI);
        const tray = (i ? base : mid) + 0.14 * skin;
        const y =
          lerp(
            (i ? -0.45 : 0.48) + 0.48 * sin(entry * PI) + 0.085 * flutter,
            tray + 0.31,
            turn,
          ) -
          0.288 * settle + 0.026 * sin(PI * settle) * settle;
        return { x, y, z, size, slide, turn, side, entry, settle, flutter };
      }
      const cards = [flight(0), flight(1)];
      if (!inputs[1]) cards[1].slide = 0;
      gl.depthMask(false);
      draw(plane, 4, shift, -1.39 - 0.69 * open, -0.5, [5.61, 0.57, 1], zero, [
        0.72 + 0.22 * press - 0.22 * open,
        0,
        0,
        0,
      ]);
      gl.depthMask(true);
      for (let j = 0; j < 2; j++) {
        const y = j ? base : mid,
          card = cards[j],
          gap = j ? mid - base : high - mid;
        const R = [0, (j ? -0.058 : 0.064) * open, 0];
        const shade = [
          1 - smooth(j ? 0.3 : 0.57, 1.25, gap),
          card.x,
          card.z,
          card.slide * (0.42 + 0.58 * card.settle) * (1 - ease(4.18, 4.48, t)),
        ];
        draw(layer, 1, shift, y, 0, [stretch, skin, stretch], R, shade);
        draw(
          liner,
          2,
          shift,
          y + 0.106 * skin,
          0,
          [stretch, skin, stretch],
          R,
          shade,
        );
      }
      const archive = output === "zip";
      const stacked = !archive && inputs.length > 1;
      const zipX =
        (stacked ? 2.12 : 1.64) * emerge + (stacked ? 0.46 : 0.52) * land;
      const zipZ = 0.32 + 1.64 * smooth(4.68, 5.35, t) - 0.88 * land;
      const badge = ease(5.83, 6.25, t);
      const exit = 1 - ease(7.89, 8.42, t);
      const landingTime = max(0, t - 7.42);
      const zipSize =
        (0.72 +
          (archive ? 1.105 : stacked ? 0.655 : 0.93) * emerge -
          (archive ? 0.42 : stacked ? 0.22 : 0.36) * land) *
        exit;
      const zipY =
        mid +
        0.18 +
        0.884 * ease(5.06, 5.96, t) +
        0.18 * sin(PI * ease(5.06, 5.96, t)) -
        (archive ? 0.52 : stacked ? 0.69 : 0.59) * land +
        0.11 * sin(PI * land) +
        -0.068 * sin(landingTime * 19) * Math.exp(-landingTime * 6);
      const round = 1 - 0.103 * press + 0.35 * kick;
      draw(
        crown,
        0,
        shift,
        high - 0.43 * (1 - round),
        0,
        [stretch, round, stretch],
        [0, 0, 0.013 * sin(open * PI)],
        [1 - open, zipX, zipY - zipZ * pitch, result * 0.92],
      );
      function paper(card, x, y, z, size, angles, bend, shade) {
        const kind = art(card.kind);
        const tex = pics.get(card.id) ?? pics.get(card.kind);
        if (!tex) return;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        draw(sheet, 3, x, y, z, [size, size, size], angles, [
          bend,
          3 * t + kind,
          shade,
          size,
        ]);
      }
      if (t < 4.48)
        cards.forEach(
          ({ x, y, z, size, turn, slide, side, entry, settle, flutter }, i) => {
            if (!inputs[i]) return;
            let bank =
              side * (0.132 - 0.39 * sin(PI * entry)) * (1 - turn) +
              side * 0.12 * sin(slide * tau);
            paper(
              inputs[i],
              x,
              y,
              z,
              size,
              [
                -0.09 - (PI / 2 - 0.09) * turn,
                side * (0.11 + 0.19 * sin(entry * PI)) * (1 - turn),
                bank,
              ],
              (0.084 + 0.28 * sin(entry * PI) + 0.34 * flutter) * (1 - settle),
              turn,
            );
          },
        );
      const dockIn = ease(5.87, 6.86, t) * (1 - finish);
      if (dockIn > 0) {
        draw(
          dock,
          9,
          stacked ? 1.99 : 2.16,
          -1.106 - 0.24 * (1 - dockIn),
          1.08,
          [dockIn * (stacked ? 1.36 : 1.12), dockIn, dockIn],
          zero,
          [land * exit, 0, 0, 0],
        );
      }
      if (t > 4.66 && exit > 0) {
        const flip = ease(5.07, 5.94, t);
        const angle = -PI / 2 + (PI / 2 - pitch) * flip + 0.16 * sin(PI * flip);
        const roll = -0.23 * sin(PI * flip) + 0.11 * (flip - land);
        if (stacked) {
          paper(
            inputs[1],
            zipX - 1.17 * flip,
            zipY + 0.025 * flip,
            zipZ - 0.195 * flip,
            zipSize * 0.97,
            [angle, -yaw * flip, roll + 0.087 * flip],
            0.08 * sin(PI * flip),
            0.14,
          );
        }
        paper(
          archive ? { kind: "zip" } : inputs[0],
          zipX,
          zipY,
          zipZ,
          zipSize,
          [
            angle,
            -0.38 * sin(PI * flip) - yaw * flip,
            roll - (stacked ? 0.088 * flip : 0),
          ],
          0.12 * sin(PI * flip),
          0,
        );
        if (badge > 0) {
          const b = max(0, t - 6.18),
            r =
              0.415 *
              zipSize *
              badge *
              (1 + 0.145 * sin(17 * b) * Math.exp(-6 * b));
          const bx = zipX + 0.487 * zipSize,
            by = zipY - 0.412 * zipSize,
            bz = zipZ + 0.15 * exit;
          draw(coin, 6, bx, by, bz, [r, r, r], [PI / 2 - pitch, -yaw, 0]);
          const write = ease(6.04, 6.42, t);
          if (write > 0)
            draw(
              plane,
              8,
              bx,
              by,
              bz + 0.122 * r,
              [r, r, r],
              [-pitch, -yaw, 0],
              [write, 0, 0, 0],
            );
        }
      }
      gl.depthMask(false);
      const sparkle = (x, y, z, w, k, r) =>
        draw(plane, 5, x, y, z, [w, w, 1], [0, 0, r], [k, 0, 0, 0]);
      if (!light)
        for (let i = 0; i < 9; i++) {
          const u = smooth(6.02 + 0.07 * (i % 3), 6.84 + 0.08 * (i % 4), t);
          if (u > 0 && u < 1) {
            const a = i * 2.4,
              rad = 0.53 + (0.42 + 0.14 * (i % 4)) * u;
            sparkle(
              1.54 + rad * cos(a),
              -0.28 + rad * sin(a) + 0.22 * u,
              2.9,
              0.19 + 0.11 * (i % 3),
              1.32 * sin(PI * u),
              a + 0.62 * u,
            );
          }
        }
      if (!light)
        for (const [i, [x, y]] of [
          [-2.37, 0.61],
          [-1.94, 1.5],
          [2.15, 1.12],
          [2.53, -0.48],
          [-2.2, -0.8],
        ].entries()) {
          sparkle(
            x + shift,
            y + 0.055 * cos(phase * 2 + i),
            0.1,
            0.13 + 0.13 * (i % 2),
            (0.54 + 0.44 * sin(3 * phase + i * 2)) * (1 - open) * (1 - result),
            0.04,
          );
        }
      gl.depthMask(true);
    }
    return { render, setCards, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
