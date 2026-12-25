/*
 * Converts rendered frames to YUV 4:2:0 (the format H.264 video is stored in) on the graphics chip,
 * before they leave the window. A 1080p frame is then 3.1 MB instead of 8.3 MB of RGBA, so sending
 * it to FFmpeg takes about a third of the time, and FFmpeg no longer has to convert it either.
 *
 * Same maths as FFmpeg's `scale=out_color_matrix=bt709:out_range=tv`: BT.709 coefficients, limited
 * range (Y 16..235, Cb/Cr 16..240), chroma averaged over each 2×2 block.
 *
 * Layout of the read-back buffer = a planar yuv420p frame: Y (w·h), then Cb (w·h/4), then Cr (w·h/4).
 * It is packed four samples per RGBA texel, so the output texture is (w/4) × (1.5·h).
 */

const VERT = `#version 300 es
in vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }`

const FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D src;
uniform int W;
uniform int H;
out vec4 outColor;

vec3 rgbAt(int x, int y) {
  // texelFetch: exact pixels, no filtering. Row 0 of the texture is the top of the frame.
  return texelFetch(src, ivec2(x, y), 0).rgb;
}
float lumaOf(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float toY(vec3 c) { return (16.0 + 219.0 * lumaOf(c)) / 255.0; }
float toCb(vec3 c) { return (128.0 + 224.0 * (c.b - lumaOf(c)) / 1.8556) / 255.0; }
float toCr(vec3 c) { return (128.0 + 224.0 * (c.r - lumaOf(c)) / 1.5748) / 255.0; }

float chroma(int plane, int i) {
  // i = index into a (W/2)×(H/2) plane; average the 2×2 source block it covers
  int cw = W / 2;
  int cx = i % cw;
  int cy = i / cw;
  vec3 a = rgbAt(2 * cx, 2 * cy);
  vec3 b = rgbAt(2 * cx + 1, 2 * cy);
  vec3 c = rgbAt(2 * cx, 2 * cy + 1);
  vec3 d = rgbAt(2 * cx + 1, 2 * cy + 1);
  vec3 m = (a + b + c + d) * 0.25;
  return plane == 1 ? toCb(m) : toCr(m);
}

void main() {
  int ox = int(gl_FragCoord.x);
  // readPixels returns framebuffer row 0 first, so framebuffer row n = output row n
  int oy = int(gl_FragCoord.y);
  vec4 v;
  if (oy < H) {
    for (int k = 0; k < 4; k++) v[k] = toY(rgbAt(4 * ox + k, oy));
  } else {
    int plane = oy < H + H / 4 ? 1 : 2;
    int r = plane == 1 ? oy - H : oy - H - H / 4;
    int base = r * W + 4 * ox; // W/4 texels × 4 samples = W chroma samples per output row
    for (int k = 0; k < 4; k++) v[k] = chroma(plane, base + k);
  }
  outColor = v;
}`

export class YuvConverter {
  private gl: WebGL2RenderingContext
  private tex: WebGLTexture
  private fb: WebGLFramebuffer
  readonly bytes: number

  private constructor(
    gl: WebGL2RenderingContext,
    readonly width: number,
    readonly height: number
  ) {
    this.gl = gl
    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!
      gl.shaderSource(sh, src)
      gl.compileShader(sh)
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) || 'shader error')
      return sh
    }
    const prog = gl.createProgram()!
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT))
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG))
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link error')
    gl.useProgram(prog)
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(prog, 'p')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    gl.uniform1i(gl.getUniformLocation(prog, 'W'), width)
    gl.uniform1i(gl.getUniformLocation(prog, 'H'), height)
    gl.uniform1i(gl.getUniformLocation(prog, 'src'), 0)

    this.tex = gl.createTexture()!
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)

    const outTex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, outTex)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width / 4, height * 1.5)
    this.fb = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, outTex, 0)
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('framebuffer incomplete')
    gl.bindTexture(gl.TEXTURE_2D, this.tex)
    gl.viewport(0, 0, width / 4, height * 1.5)
    this.bytes = (width * height * 3) / 2
  }

  /** A converter for frames of this size, or null if this computer can't (then send RGBA as before) */
  static create(width: number, height: number): YuvConverter | null {
    if (width % 8 || height % 4) return null
    try {
      const canvas = document.createElement('canvas')
      canvas.width = width / 4
      canvas.height = height * 1.5
      const gl = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: true })
      if (!gl) return null
      const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number
      if (width > max || height * 1.5 > max) return null
      return new YuvConverter(gl, width, height)
    } catch (err) {
      console.warn('YUV conversion on the GPU is unavailable, exporting RGBA:', err)
      return null
    }
  }

  /** Converts the frame on `source` (a w×h canvas) and returns its yuv420p bytes */
  convert(source: HTMLCanvasElement): Uint8Array {
    const gl = this.gl
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    const out = new Uint8Array(this.bytes)
    gl.readPixels(0, 0, this.width / 4, this.height * 1.5, gl.RGBA, gl.UNSIGNED_BYTE, out)
    return out
  }

  dispose(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
