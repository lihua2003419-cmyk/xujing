import * as THREE from "./node_modules/three/build/three.module.js";

const PERIODIC_NOISE_GLSL = `
  float periodicNoise(vec3 p, float time) {
    float noise = 0.0;
    noise += sin(p.x * 2.0 + time) * cos(p.z * 1.5 + time);
    noise += sin(p.x * 3.2 + time * 2.0) * cos(p.z * 2.1 + time) * 0.6;
    noise += sin(p.x * 1.7 + time) * cos(p.z * 2.8 + time * 3.0) * 0.4;
    noise += sin(p.x * p.z * 0.5 + time * 2.0) * 0.3;
    return noise * 0.3;
  }
`;

function createPlaneData(size = 512, scale = 10.8) {
  const count = size * size;
  const data = new Float32Array(count * 4);

  for (let index = 0; index < count; index += 1) {
    const offset = index * 4;
    const x = (index % size) / (size - 1);
    const z = Math.floor(index / size) / (size - 1);

    data[offset + 0] = (x - 0.5) * 2 * scale;
    data[offset + 1] = 0;
    data[offset + 2] = (z - 0.5) * 2 * scale;
    data[offset + 3] = 1;
  }

  return data;
}

function createSimulationMaterial(positionTexture) {
  return new THREE.ShaderMaterial({
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D positions;
      uniform float uTime;
      uniform float uNoiseScale;
      uniform float uNoiseIntensity;
      uniform float uTimeScale;
      uniform float uLoopPeriod;
      varying vec2 vUv;
      ${PERIODIC_NOISE_GLSL}

      void main() {
        vec3 originalPos = texture2D(positions, vUv).rgb;
        float continuousTime = uTime * uTimeScale * (6.28318530718 / uLoopPeriod);
        vec3 noiseInput = originalPos * uNoiseScale;

        float displacementX = periodicNoise(noiseInput + vec3(0.0, 0.0, 0.0), continuousTime);
        float displacementY = periodicNoise(noiseInput + vec3(50.0, 0.0, 0.0), continuousTime + 2.094);
        float displacementZ = periodicNoise(noiseInput + vec3(0.0, 50.0, 0.0), continuousTime + 4.188);

        vec3 distortion = vec3(displacementX, displacementY, displacementZ) * uNoiseIntensity;
        vec3 finalPos = originalPos + distortion;
        gl_FragColor = vec4(finalPos, 1.0);
      }
    `,
    uniforms: {
      positions: { value: positionTexture },
      uTime: { value: 0 },
      uNoiseScale: { value: 0.6 },
      uNoiseIntensity: { value: 0.52 },
      uTimeScale: { value: 1.0 },
      uLoopPeriod: { value: 24.0 }
    }
  });
}

function createPointsMaterial(renderTargetTexture, initialPositionsTexture) {
  return new THREE.ShaderMaterial({
    vertexShader: `
      uniform sampler2D positions;
      uniform sampler2D initialPositions;
      uniform float uFocus;
      uniform float uBlur;
      uniform float uPointSize;
      varying float vDistance;
      varying float vPosY;
      varying vec3 vWorldPosition;
      varying vec3 vInitialPosition;

      void main() {
        vec3 pos = texture2D(positions, position.xy).xyz;
        vec3 initialPos = texture2D(initialPositions, position.xy).xyz;
        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        vDistance = abs(uFocus - -mvPosition.z);
        vPosY = pos.y;
        vWorldPosition = pos;
        vInitialPosition = initialPos;
        gl_PointSize = max(vDistance * uBlur * uPointSize, 2.2);
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform float uRevealFactor;
      uniform float uRevealProgress;
      uniform float uTime;
      varying float vDistance;
      varying float vPosY;
      varying vec3 vWorldPosition;
      varying vec3 vInitialPosition;
      ${PERIODIC_NOISE_GLSL}

      float sparkleNoise(vec3 seed, float time) {
        float hash = sin(seed.x * 127.1 + seed.y * 311.7 + seed.z * 74.7) * 43758.5453;
        hash = fract(hash);
        float slowTime = time * 1.0;
        float sparkle = 0.0;
        sparkle += sin(slowTime + hash * 6.28318) * 0.5;
        sparkle += sin(slowTime * 1.7 + hash * 12.56636) * 0.3;
        sparkle += sin(slowTime * 0.8 + hash * 18.84954) * 0.2;

        float hash2 = sin(seed.x * 113.5 + seed.y * 271.9 + seed.z * 97.3) * 37849.3241;
        hash2 = fract(hash2);
        float sparkleMask = sin(hash2 * 6.28318) * 0.7;
        sparkleMask += sin(hash2 * 12.56636) * 0.3;

        if (sparkleMask < 0.3) {
          sparkle *= 0.05;
        }

        float normalizedSparkle = (sparkle + 1.0) * 0.5;
        float smoothCurve = pow(normalizedSparkle, 4.0);
        float blendFactor = normalizedSparkle * normalizedSparkle;
        float finalBrightness = mix(normalizedSparkle, smoothCurve, blendFactor);

        return 0.7 + finalBrightness * 1.3;
      }

      float sdCircle(vec2 p, float r) {
        return length(p) - r;
      }

      void main() {
        vec2 cxy = 2.0 * gl_PointCoord - 1.0;
        float sdf = sdCircle(cxy, 0.5);
        if (sdf > 0.0) discard;

        float distanceFromCenter = length(vWorldPosition.xz);
        float noiseValue = periodicNoise(vInitialPosition * 4.0, 0.0);
        float revealThreshold = uRevealFactor + noiseValue * 0.3;
        float revealMask = 1.0 - smoothstep(revealThreshold - 0.2, revealThreshold + 0.1, distanceFromCenter);

        float sparkleBrightness = sparkleNoise(vInitialPosition, uTime);
        float alpha =
          (1.04 - clamp(vDistance, 0.0, 1.0)) *
          clamp(smoothstep(-0.5, 0.25, vPosY), 0.0, 1.0) *
          uOpacity *
          revealMask *
          uRevealProgress *
          sparkleBrightness;

        gl_FragColor = vec4(vec3(1.0), alpha);
      }
    `,
    uniforms: {
      positions: { value: renderTargetTexture },
      initialPositions: { value: initialPositionsTexture },
      uTime: { value: 0 },
      uFocus: { value: 3.8 },
      uBlur: { value: 1.79 },
      uPointSize: { value: 8.2 },
      uOpacity: { value: 0.86 },
      uRevealFactor: { value: 0.0 },
      uRevealProgress: { value: 0.0 }
    },
    transparent: true,
    depthWrite: false
  });
}

export function initBackgroundEffect(canvas) {
  if (!canvas) return () => {};

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance"
  });

  renderer.setClearColor(0x000000, 1);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.01, 300);
  camera.position.set(1.18, 3.05, -2.58);
  camera.lookAt(new THREE.Vector3(0, 0, 0));

  const simulationScene = new THREE.Scene();
  const simulationCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1 / Math.pow(2, 53), 1);

  const simSize = 512;
  const planeScale = 10.8;
  const positionsTexture = new THREE.DataTexture(
    createPlaneData(simSize, planeScale),
    simSize,
    simSize,
    THREE.RGBAFormat,
    THREE.FloatType
  );
  positionsTexture.needsUpdate = true;

  const renderTarget = new THREE.WebGLRenderTarget(simSize, simSize, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    format: THREE.RGBAFormat,
    type: THREE.FloatType,
    depthBuffer: false,
    stencilBuffer: false
  });

  const simulationMaterial = createSimulationMaterial(positionsTexture);
  const simPlane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), simulationMaterial);
  simulationScene.add(simPlane);

  const particles = new Float32Array(simSize * simSize * 3);
  for (let index = 0; index < simSize * simSize; index += 1) {
    const i3 = index * 3;
    particles[i3 + 0] = (index % simSize) / simSize;
    particles[i3 + 1] = index / simSize / simSize;
    particles[i3 + 2] = 0;
  }

  const pointsGeometry = new THREE.BufferGeometry();
  pointsGeometry.setAttribute("position", new THREE.BufferAttribute(particles, 3));

  const pointsMaterial = createPointsMaterial(renderTarget.texture, positionsTexture);
  const points = new THREE.Points(pointsGeometry, pointsMaterial);
  scene.add(points);

  const clock = new THREE.Clock();
  const revealDuration = 3.5;
  const pointer = new THREE.Vector2(0, 0);
  let disposed = false;

  function updateSize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function handlePointerMove(event) {
    pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
    pointer.y = -(event.clientY / window.innerHeight) * 2 + 1;
  }

  function handlePointerLeave() {
    pointer.set(0, 0);
  }

  function animate() {
    if (disposed) return;

    const elapsed = clock.getElapsedTime();
    const revealProgress = Math.min(elapsed / revealDuration, 1);
    const easedProgress = 1 - Math.pow(1 - revealProgress, 3);

    simulationMaterial.uniforms.uTime.value = elapsed;

    pointsMaterial.uniforms.uTime.value = elapsed;
    pointsMaterial.uniforms.uRevealProgress.value = easedProgress;
    pointsMaterial.uniforms.uRevealFactor.value = easedProgress * 4.0;

    const targetRotationY = pointer.x * 0.028;
    const targetRotationX = -0.08 + pointer.y * 0.012;
    points.rotation.y += (targetRotationY - points.rotation.y) * 0.04;
    points.rotation.x += (targetRotationX - points.rotation.x) * 0.04;

    renderer.setRenderTarget(renderTarget);
    renderer.render(simulationScene, simulationCamera);
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);

    window.requestAnimationFrame(animate);
  }

  updateSize();
  window.addEventListener("resize", updateSize);
  window.addEventListener("pointermove", handlePointerMove);
  window.addEventListener("pointerleave", handlePointerLeave);
  animate();

  return () => {
    disposed = true;
    window.removeEventListener("resize", updateSize);
    window.removeEventListener("pointermove", handlePointerMove);
    window.removeEventListener("pointerleave", handlePointerLeave);
    pointsGeometry.dispose();
    pointsMaterial.dispose();
    simulationMaterial.dispose();
    renderTarget.dispose();
    positionsTexture.dispose();
    renderer.dispose();
  };
}
