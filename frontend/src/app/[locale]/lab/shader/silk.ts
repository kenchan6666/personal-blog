const vertex = `
attribute vec2 p;
void main(){ gl_Position=vec4(p,0.,1.); }
`;
const fragment = `
precision highp float;
uniform vec2 size;
uniform float time,warp,sheen;
void main(){
 vec2 p=(gl_FragCoord.xy-.5*size)/min(size.x,size.y);
 float t=time*.55;
 vec2 q=mat2(.91,-.41,.41,.91)*p;
 for(int i=1;i<=4;i++){
 float f=float(i);
 q+=warp*.22/f*vec2(sin(2.9*f*q.y+.7*t+f),cos(2.7*f*q.x-.8*t+f));
 }
 float v=3.9*q.y+.68*sin(3.1*q.x+t)+.35*t;
 float fold=.5+.5*cos(v*2.);
 float glow=pow(fold,5.)*sheen;
 vec3 col=mix(vec3(.018,.048,.24),vec3(.095,.25,.99),smoothstep(.0,.85,fold));
 col=mix(col,vec3(.43,.86,1.),smoothstep(.5,1.,sin(2.*v+.35))*.8);
 col=mix(col,vec3(.97,.89,1.),smoothstep(.05,1.05,glow));
 col+=vec3(.38,.18,.19)*pow(.5+.5*cos(v*6.+.32),14.)*glow;
 col+=.021*sin(520.*v)+.032*(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.54)-.5);
 gl_FragColor=vec4(col,1.);
}`;

export function makeSilk(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", {
    alpha: false,
    antialias: false,
    depth: false,
  });
  if (!gl) return null;
  const program = gl.createProgram(),
    buffer = gl.createBuffer();
  const dispose = () => {
    gl.useProgram(null);
    gl.deleteBuffer(buffer);
    gl.deleteProgram(program);
  };
  if (!program || !buffer) {
    dispose();
    return null;
  }
  for (const [kind, code] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(kind);
    if (!shader) {
      dispose();
      return null;
    }
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    dispose();
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  const pos = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(pos);
  gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
  const [size, time, warp, sheen] = ["size", "time", "warp", "sheen"].map(
    (name) => gl.getUniformLocation(program, name),
  );
  return {
    dispose,
    draw(w: number, h: number, seconds: number, fold: number, light: number) {
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.uniform2f(size, w, h);
      gl.uniform1f(time, seconds);
      gl.uniform1f(warp, fold / 55);
      gl.uniform1f(sheen, light / 70);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
