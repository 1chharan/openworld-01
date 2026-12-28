import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GraphicsSettings } from '../types/game';

/**
 * Subtle linear-space cinematic color grading applied before OutputPass ACES tone mapping.
 */
const ColorGradingShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSaturation: { value: 1.07 },
    uContrast: { value: 1.04 },
    uWarmth: { value: 0.015 },
    uVignette: { value: 0.1 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uSaturation;
    uniform float uContrast;
    uniform float uWarmth;
    uniform float uVignette;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = max(tex.rgb, vec3(0.0));

      // Gentle contrast pivot around mid-grey in linear space
      col = max(vec3(0.0), (col - 0.18) * uContrast + 0.18);

      // Slight warm-highlight / cool-shadow split tone
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float hiMask = smoothstep(0.25, 1.0, luma);
      col.r += uWarmth * hiMask;
      col.b += uWarmth * (0.45 - hiMask * 0.85);

      // Subtle saturation lift
      col = mix(vec3(luma), col, uSaturation);

      // Very light edge vignette preserving bright open skies
      vec2 d = vUv - 0.5;
      float vig = 1.0 - dot(d, d) * uVignette * 1.6;
      col *= clamp(vig, 0.78, 1.0);

      gl_FragColor = vec4(max(col, vec3(0.0)), tex.a);
    }
  `,
};

/**
 * EffectComposer post-processing stack:
 *   RenderPass -> SSAOPass (High preset only) -> UnrealBloomPass -> ColorGradingPass -> OutputPass (ACES + sRGB)
 */
export class PostProcessingPipeline {
  private composer: EffectComposer;
  private renderTarget: THREE.WebGLRenderTarget;
  private renderPass: RenderPass;
  private ssaoPass: SSAOPass;
  private bloomPass: UnrealBloomPass;
  private colorGradingPass: ShaderPass;
  private outputPass: OutputPass;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
    pixelRatio: number,
  ) {
    const rtW = Math.max(1, Math.floor(width * pixelRatio));
    const rtH = Math.max(1, Math.floor(height * pixelRatio));

    this.renderTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.HalfFloatType,
      samples: 0,
    });

    this.composer = new EffectComposer(renderer, this.renderTarget);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);

    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    // SSAO tuned for large open-world camera (near=0.15, far=6800) so sky stays untouched
    // Enabled ONLY on the 'high' graphics preset (see configure()).
    this.ssaoPass = new SSAOPass(scene, camera, width, height, 16);
    this.ssaoPass.kernelRadius = 10;
    this.ssaoPass.minDistance = 0.0008;
    this.ssaoPass.maxDistance = 0.018;
    this.ssaoPass.output = SSAOPass.OUTPUT.Default;
    this.ssaoPass.enabled = false;
    this.composer.addPass(this.ssaoPass);

    // Subtle HDR bloom targeting sun disc, headlights, brake lights & sharp specular glints
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(width / 2)), Math.max(1, Math.floor(height / 2))),
      0.16,
      0.38,
      0.92,
    );
    this.composer.addPass(this.bloomPass);

    // Subtle cinematic color grading prior to ACES tone mapping
    this.colorGradingPass = new ShaderPass(ColorGradingShader);
    this.composer.addPass(this.colorGradingPass);

    // OutputPass applies renderer.toneMapping (ACESFilmicToneMapping) & linear->sRGB transfer
    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);
  }

  public configure(graphics: GraphicsSettings): void {
    // SSAO runs strictly on the 'high' graphics preset only
    this.ssaoPass.enabled = graphics.preset === 'high' && graphics.ambientOcclusion;
    this.bloomPass.enabled = graphics.postProcessing;
    this.colorGradingPass.enabled = graphics.postProcessing;
  }

  public setSize(width: number, height: number, pixelRatio: number): void {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    this.ssaoPass.setSize(width, height);
    this.bloomPass.resolution.set(
      Math.max(1, Math.floor(width / 2)),
      Math.max(1, Math.floor(height / 2)),
    );
  }

  public render(): void {
    this.composer.render();
  }

  public dispose(): void {
    this.ssaoPass.dispose?.();
    this.bloomPass.dispose?.();
    this.colorGradingPass.material?.dispose();
    this.outputPass.dispose?.();
    this.renderTarget.dispose();
    this.composer.dispose();
  }
}
