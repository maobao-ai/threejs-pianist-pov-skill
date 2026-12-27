import * as T from "three";

// Work in piano centimetres (Z up). Cache a symmetric dolly path, independent
// of playback order: a still, a seek and continuous playback must match.
function trajectory(pads, fps) {
  const points = [];
  for (let i = 0; i < pads.length; i += 15) {
    const p = new T.Vector3();
    for (let k = 0; k < 5; k++) p.add(new T.Vector3().fromArray(pads, i + 3 * k));
    points.push(p.multiplyScalar(0.2));
  }
  const sigma = fps * 0.32, radius = Math.ceil(3 * sigma);
  return points.map((p, i) => {
    const center = new T.Vector3();
    let total = 0;
    for (let k = -radius; k <= radius; k++) {
      const w = Math.exp(-0.5 * (k / sigma) ** 2);
      center.addScaledVector(points[T.MathUtils.clamp(i + k, 0, points.length - 1)], w);
      total += w;
    }
    center.divideScalar(total);
    // Keep the subject inside the frame even during large register changes.
    center.x = p.x - 6 * Math.tanh((p.x - center.x) / 6);
    return center;
  });
}

// Warm defocused fairy lights, behind the focus plane. The disc and faint
// halo are on the same sprite so subpixel bulbs cannot shimmer during pans.
function garland(scene, mark) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d"), a = g.createRadialGradient(64,64,0,64,64,64);
  for (const [r, opacity] of [[0,.85],[.29,.87],[.34,1],[.36,.12],[.55,.04],[1,0]])
    a.addColorStop(r, `rgba(255,255,255,${opacity})`);
  g.fillStyle = a;
  g.fillRect(0,0,128,128);
  const map = new T.CanvasTexture(c);
  let seed = 209;
  const rng = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let k = 0; k < 2; k++) {
    for (let x = -72; x < 76; x += 2.6 + rng() * 3.7) {
      const z = 18.5 + 3.6 * k + 2.6 * Math.sin(.215 * x + 2.3 * k) + .7 * rng();
      if (Math.abs(x-mark) < 9 && z < 19.3) continue;
      const o = new T.Sprite(new T.SpriteMaterial({
        map, color: new T.Color(0xffbf6d).multiplyScalar(.055 + rng() ** 2 * .92),
        blending: T.AdditiveBlending, depthWrite: false,
      }));
      o.scale.setScalar(1.65 + rng() * 2.6);
      o.position.set(x, 25.4 - rng(), z);
      scene.add(o);
    }
  }
}

function lens(renderer, camera, W, H) {
  const hdr = renderer.extensions.has("EXT_color_buffer_float");
  const film = new T.WebGLRenderTarget(W, H, {
    type: hdr ? T.HalfFloatType : T.UnsignedByteType, samples: 4,
    depthTexture: new T.DepthTexture(W, H, T.UnsignedIntType),
  });
  const post = new T.Scene(), screen = new T.OrthographicCamera(-1,1,1,-1,0,1);
  const lensMaterial = new T.ShaderMaterial({
    uniforms: {
      image: { value: film.texture }, depthMap: { value: film.depthTexture },
      clip: { value: new T.Vector2(camera.near, camera.far) },
      focus: { value: 40 }, aspect: { value: W / H },
    },
    depthTest: false, depthWrite: false,
    vertexShader: `varying vec2 v;
      void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader: `
      varying vec2 v;
      uniform sampler2D image, depthMap;
      uniform vec2 clip;
      uniform float focus, aspect;
      float distanceAt(vec2 q){
        float d=texture2D(depthMap,q).r;
        return clip.x*clip.y/(clip.y-d*(clip.y-clip.x));
      }
      void main(){
        float z=distanceAt(v);
        float coc=clamp((abs(1.-focus/z)-.118)*.049,0.,.021);
        if(z>focus) coc*=.29;
        vec3 c=texture2D(image,v).rgb;
        if(coc>.00035){
          vec2 dir=vec2(1.,0.);
          float norm=1.;
          for(int i=0;i<32;i++){
            dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
            vec2 q=v+dir*sqrt((float(i)+.5)/32.)*vec2(1.,aspect)*coc;
            float weight=smoothstep(-4.,-.5,distanceAt(q)-z);
            c+=weight*texture2D(image,q).rgb;
            norm+=weight;
          }
          c/=norm;
        }
        vec2 d=(v-vec2(.51,.435))*vec2(1.1,1.);
        float falloff=exp(-2.55*dot(d,d));
        c*=falloff*vec3(1.03,.94,.9);
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb+=vec3(.023,.016,.012);
        vec3 h=fract(gl_FragCoord.xyx*.1031);
        h+=dot(h,h.yzx+33.33);
        float grain=fract((h.x+h.y)*h.z);
        gl_FragColor.rgb+=(grain-.5)*.014;
      }`,
  });
  post.add(new T.Mesh(new T.PlaneGeometry(2,2),lensMaterial));
  return (scene, focus) => {
    lensMaterial.uniforms.focus.value = focus;
    renderer.setRenderTarget(film);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(post, screen);
  };
}

export function nocturne({ renderer, scene, camera, score, pads, logo, fabrics, W, H }) {
  for (const m of fabrics) m.color.multiplyScalar(.84);
  const path = trajectory(pads, score.fps);
  // Focus reacts sooner than the dolly so big leaps stay lit and sharp.
  const tracking = trajectory(pads, score.fps * .45);
  const center = path.map(p=>p.x).sort((a,b)=>a-b)[Math.floor(path.length/2)];
  scene.environmentIntensity = .043;
  scene.background.set(0x160f0b);
  renderer.toneMappingExposure = .78;
  logo.position.set(Math.min(61, center + 30), -.41, 8.3);
  logo.scale.setScalar(1.19);
  logo.material.color.set(0x876637);
  garland(scene, logo.position.x);
  const spot = new T.SpotLight(0xffc784, 2600, 82, .40, .93, 2);
  spot.castShadow = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  spot.shadow.mapSize.set(2048,2048);
  spot.shadow.radius = 4;
  spot.shadow.camera.near = 8;
  spot.shadow.bias = -.00018;
  spot.shadow.normalBias = .017;
  const edge = new T.SpotLight(0xffc987, 180, 58, .52, .91, 2);
  edge.target = spot.target;
  scene.add(spot, spot.target, edge, new T.HemisphereLight(0xffd5a8,0x73462f,.088));
  const bounce = new T.SpotLight(0xffd2a5, 117, 42, .98, .92, 2);
  scene.add(bounce, bounce.target);
  const render = lens(renderer, camera, W, H);
  camera.fov = 53;
  camera.updateProjectionMatrix();
  const focal = new T.Vector3(), direction = new T.Vector3();
  return f => {
    const {x,y,z} = path[f];
    const t = f/score.fps;
    const sx = tracking[f].x;
    const cy = 5 + (y-5)*.62;
    camera.position.set(x-32+.27*Math.sin(.42*t), cy-24, 20.4+.22*Math.cos(.55*t));
    camera.lookAt(x+.25, cy-1.9, 5.29);
    spot.position.set(sx-14,cy+12,23);
    spot.target.position.set(sx-.8,cy-1.8,1.35);
    edge.position.set(sx+2,cy+12,16);
    bounce.position.set(sx-11,cy-15,13);
    bounce.target.position.set(sx+1,cy-10,3);
    focal.set(sx,y-4.8,z+1.4).sub(camera.position);
    render(scene, focal.dot(camera.getWorldDirection(direction)));
  };
}
