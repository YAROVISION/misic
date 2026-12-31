/**
 * SCENE MANAGER (THREE.JS 3D MULTI-VISUALIZER ENGINE)
 * Renders multiple audio-reactive 3D & video-layered scenes:
 * 1. Galaxy Warp (from galaxy-visualizer)
 * 2. Universe Nebula (from universe-preset)
 * 3. Cyber Sound Vortex
 * 4. Pulsing Center Artwork / Logo
 * 5. RGB Dancer (from _in_box/dance_girl)
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export class SceneManager {
    constructor(canvas, audioManager) {
        this.canvas = canvas;
        this.audio = audioManager;

        this.currentMode = 'auto'; // 'auto' | 'galaxy' | 'universe' | 'vortex' | 'artwork' | 'dancer'
        this.activeSceneKey = 'galaxy';
        this.availableScenes = ['galaxy', 'universe', 'vortex', 'artwork', 'dancer'];
        this.sceneIndex = 0;

        // Auto-Director state
        this.autoDirectorTimer = 0;
        this.sceneDuration = 16.0; // switch scene every 16 seconds or on drop
        this.dropCount = 0;

        // Artwork texture & normalization state
        this.customArtworkTexture = null;
        this.customArtworkSource = null;
        this.artworkFitMode = 'cover'; // 'cover' | 'contain'

        // Mobile detection for GPU / DPR / particle budget optimization
        this.isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || window.innerWidth <= 768;

        // RGB Dancer WebGL state (single hardware H.264 silhouette + GPU ring buffer + Gemini neon motion-synced wave bg)
        this.dancerVideo = null;
        this.dancerVideoTex = null;
        this.dancerCopyScene = null;
        this.dancerCopyCamera = null;
        this.dancerCopyMat = null;
        this.dancerRingTargets = [];
        this.dancerRingSize = 6;
        this.dancerRingHead = 0;
        this.dancerRingPrimed = false;
        this.dancerCaptureAcc = 0;
        this.dancerCaptureInterval = 0.056; // ~56ms per slot -> graceful wide Gold/Ruby/Cyan trails at 0.52x tempo
        this.dancerPlaybackRate = 0.52;
        this.dancerTargetX = 0;
        this.dancerCurrentX = 0;
        this.dancerBeatKick = 0;
        this.dancerKickDir = 1;
        this.dancerQuad = null;
        this.dancerQuadMat = null;

        // Live 24x16 silhouette motion tracker (drives Gemini neon background waves in sync with dancer's movements)
        this.dancerTrackCanvas = null;
        this.dancerTrackCtx = null;
        this.dancerPrevLuma = null;
        this.dancerRawCenterX = 0.5;
        this.dancerRawCenterY = 0.5;
        this.dancerCenterX = 0.5;
        this.dancerCenterY = 0.5;
        this.dancerPrevCenterX = 0.5;
        this.dancerPrevCenterY = 0.5;
        this.dancerRawSwayX = 0;
        this.dancerRawSwayY = 0;
        this.dancerSwayX = 0;
        this.dancerSwayY = 0;
        this.dancerRawMotion = 0;
        this.dancerMotionSmooth = 0;
        this.dancerWavePhase = 0;
        this.dancerSwayAccumX = 0;
        this.dancerSwayAccumY = 0;

        // Three.js Core
        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.controls = null;
        this.clock = new THREE.Clock();

        // Scene Groups
        this.galaxyGroup = new THREE.Group();
        this.universeGroup = new THREE.Group();
        this.vortexGroup = new THREE.Group();
        this.artworkGroup = new THREE.Group();
        this.dancerGroup = new THREE.Group();

        // Mouse coordinates
        this.mouseX = 0;
        this.mouseY = 0;
        this.targetMouseX = 0;
        this.targetMouseY = 0;

        // Camera shake
        this.shakeIntensity = 0;

        // Smooth GPU Crossfade Transition state
        this.isTransitioning = false;
        this.transitionFromKey = null;
        this.transitionToKey = null;
        this.transitionProgress = 0;
        this.transitionDuration = 1.15; // seconds for silky cross-dissolve
        this.transitionFromRT = null;
        this.transitionToRT = null;
        this.transitionScene = null;
        this.transitionCamera = null;
        this.transitionMat = null;
        this.transitionFromCamPos = new THREE.Vector3(0, 0, 700);
        this.transitionFromCamQuat = new THREE.Quaternion();
        this.transitionToCamPos = new THREE.Vector3(0, 0, 700);
        this.transitionToCamQuat = new THREE.Quaternion();

        // UI callbacks
        this.onSceneSwitch = null;

        this.init();
    }

    init() {
        // Renderer (opaque sRGB buffer prevents premultiplied-alpha color loss in AdditiveBlending recordings)
        this.renderer = new THREE.WebGLRenderer({
            canvas: this.canvas,
            antialias: !this.isMobile,
            alpha: false,
            powerPreference: 'high-performance'
        });
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.isMobile ? 1.5 : 2));
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.15;
        this.renderer.setClearColor(0x020308, 1);

        // Scene & Camera
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x020308);
        this.scene.fog = new THREE.FogExp2(0x02030a, 0.0015);

        this.camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 3000);
        this.camera.position.set(0, 0, 700);

        // OrbitControls
        this.controls = new OrbitControls(this.camera, this.renderer.domElement);
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.05;
        this.controls.enablePan = false;
        this.controls.maxDistance = 1800;
        this.controls.minDistance = 50;

        // Add root groups
        this.scene.add(this.galaxyGroup);
        this.scene.add(this.universeGroup);
        this.scene.add(this.vortexGroup);
        this.scene.add(this.artworkGroup);
        this.scene.add(this.dancerGroup);

        // Build all scene layers
        this.buildGalaxyScene();
        this.buildUniverseScene();
        this.buildVortexScene();
        this.buildArtworkScene();
        this.buildDancerScene();
        this.initDancerLayer();
        this.initTransitionCompositor();

        // Set initial visibility
        this.showScene('galaxy', false);

        // Event listeners
        window.addEventListener('resize', () => this.onResize());
        window.addEventListener('mousemove', (e) => {
            this.targetMouseX = (e.clientX / window.innerWidth - 0.5) * 2;
            this.targetMouseY = (e.clientY / window.innerHeight - 0.5) * 2;
        });
    }

    /* Helper: create circular soft particle texture */
    createCircleTexture() {
        const canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = 64;
        const ctx = canvas.getContext('2d');
        const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
        grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
        grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.85)');
        grad.addColorStop(0.75, 'rgba(255, 255, 255, 0.25)');
        grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(32, 32, 32, 0, Math.PI * 2);
        ctx.fill();
        const texture = new THREE.CanvasTexture(canvas);
        return texture;
    }

    /* =========================================================================
       SCENE 1: GALAXY WARP (Round Neon Particles & Rich Palette)
       ========================================================================= */
    buildGalaxyScene() {
        const count = 30000;
        const geom = new THREE.BufferGeometry();
        const positions = new Float32Array(count * 3);
        const colors = new Float32Array(count * 3);
        const sizes = new Float32Array(count);

        // Rich Vibrant Neon Palette
        const neonPalette = [
            new THREE.Color('#00f0ff'), // Electric Cyan
            new THREE.Color('#ff007f'), // Neon Pink
            new THREE.Color('#9d4edd'), // Neon Purple / Violet
            new THREE.Color('#00ff66'), // Neon Green / Matrix Lime
            new THREE.Color('#ffd000'), // Neon Gold / Electric Yellow
            new THREE.Color('#ff4500'), // Laser Orange
            new THREE.Color('#0088ff'), // Deep Sky Neon Blue
            new THREE.Color('#ff00ea'), // Hot Magenta
            new THREE.Color('#ffffff')  // Star White
        ];

        for (let i = 0; i < count; i++) {
            // Spiral galaxy + spherical volumetric spread
            const radius = Math.pow(Math.random(), 1.4) * 1600 + 25;
            const theta = Math.random() * Math.PI * 2;
            const phi = (Math.random() - 0.5) * Math.PI * 0.85;

            positions[i * 3] = radius * Math.cos(theta) * Math.cos(phi);
            positions[i * 3 + 1] = radius * Math.sin(phi) * 0.65;
            positions[i * 3 + 2] = radius * Math.sin(theta) * Math.cos(phi);

            // Varied Neon Color Assignment
            const baseCol = neonPalette[Math.floor(Math.random() * neonPalette.length)];
            const col = baseCol.clone();
            if (Math.random() < 0.25) {
                col.lerp(new THREE.Color('#ffffff'), 0.35);
            }

            colors[i * 3] = col.r;
            colors[i * 3 + 1] = col.g;
            colors[i * 3 + 2] = col.b;

            sizes[i] = Math.random() * 4.0 + 1.5;
        }

        geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        geom.setAttribute('size', new THREE.BufferAttribute(sizes, 1));

        // Circular smooth PointsMaterial
        const circleTex = this.createCircleTexture();
        const mat = new THREE.PointsMaterial({
            size: 4.8,
            map: circleTex,
            vertexColors: true,
            transparent: true,
            opacity: 0.92,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        });

        this.galaxyStars = new THREE.Points(geom, mat);
        this.galaxyGroup.add(this.galaxyStars);

        // Center glowing multi-colored neon wireframe sphere & inner core
        const sphereGeo = new THREE.SphereGeometry(42, 18, 14);
        const wireGeo = new THREE.WireframeGeometry(sphereGeo);
        const posAttr = wireGeo.attributes.position;
        const wireCount = posAttr.count;
        const wireColors = new Float32Array(wireCount * 3);

        for (let i = 0; i < wireCount; i++) {
            const x = posAttr.getX(i);
            const y = posAttr.getY(i);
            const z = posAttr.getZ(i);

            // Compute spherical angle & normalized latitude
            const angle = Math.atan2(z, x); // -PI to PI
            const normAngle = (angle + Math.PI) / (Math.PI * 2); // 0 to 1
            const normY = (y / 42.0) * 0.5 + 0.5; // 0 to 1

            // Sample multi-colored neon spectrum smoothly across longitude & latitude
            const hueVal = (normAngle * 3.0 + normY * 2.0) % 1.0;
            const palIndex = Math.floor(hueVal * neonPalette.length) % neonPalette.length;
            const nextIndex = (palIndex + 1) % neonPalette.length;
            const frac = (hueVal * neonPalette.length) - palIndex;

            const col = neonPalette[palIndex].clone().lerp(neonPalette[nextIndex], frac);

            wireColors[i * 3] = col.r;
            wireColors[i * 3 + 1] = col.g;
            wireColors[i * 3 + 2] = col.b;
        }

        wireGeo.setAttribute('color', new THREE.BufferAttribute(wireColors, 3));

        const wireMat = new THREE.LineBasicMaterial({
            vertexColors: true,
            transparent: true,
            opacity: 0.95,
            blending: THREE.AdditiveBlending
        });

        this.galaxyCore = new THREE.LineSegments(wireGeo, wireMat);
        this.galaxyGroup.add(this.galaxyCore);

        // Inner counter-rotating neon icosahedron core for layered depth
        const innerGeo = new THREE.IcosahedronGeometry(22, 1);
        const innerWireGeo = new THREE.WireframeGeometry(innerGeo);
        const innerPosAttr = innerWireGeo.attributes.position;
        const innerCount = innerPosAttr.count;
        const innerColors = new Float32Array(innerCount * 3);

        for (let i = 0; i < innerCount; i++) {
            const x = innerPosAttr.getX(i);
            const y = innerPosAttr.getY(i);
            const z = innerPosAttr.getZ(i);

            const angle = Math.atan2(x, z);
            const normAngle = (angle + Math.PI) / (Math.PI * 2);
            const normY = (y / 22.0) * 0.5 + 0.5;

            // Inverted neon gradient for high contrast inner layer
            const hueVal = (1.0 - (normAngle * 2.5 + normY * 2.0) % 1.0) % 1.0;
            const palIndex = Math.floor(hueVal * neonPalette.length) % neonPalette.length;
            const col = neonPalette[palIndex];

            innerColors[i * 3] = col.r;
            innerColors[i * 3 + 1] = col.g;
            innerColors[i * 3 + 2] = col.b;
        }

        innerWireGeo.setAttribute('color', new THREE.BufferAttribute(innerColors, 3));
        const innerWireMat = new THREE.LineBasicMaterial({
            vertexColors: true,
            transparent: true,
            opacity: 0.9,
            blending: THREE.AdditiveBlending
        });

        this.galaxyInnerCore = new THREE.LineSegments(innerWireGeo, innerWireMat);
        this.galaxyGroup.add(this.galaxyInnerCore);
    }

    /* =========================================================================
       SCENE 2: UNIVERSE NEBULA (Procedural Shaders)
       ========================================================================= */
    buildUniverseScene() {
        // Nebula Background Dome
        const bgVertexShader = `
            varying vec2 vUv;
            void main() {
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `;
        const bgFragmentShader = `
            uniform float uTime;
            uniform float uBass;
            varying vec2 vUv;

            float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
            float noise(vec2 p) {
                vec2 i = floor(p); vec2 f = fract(p);
                f = f * f * (3.0 - 2.0 * f);
                return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                           mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
            }
            float fbm(vec2 p) {
                float v = 0.0; float a = 0.5;
                for (int i = 0; i < 4; i++) {
                    v += a * noise(p); p *= 2.0; a *= 0.5;
                }
                return v;
            }
            void main() {
                vec2 uv = vUv * 2.0;
                float t = uTime * 0.03;
                float equator = smoothstep(0.5, 0.0, abs(vUv.y - 0.5));
                float n1 = fbm(uv * 2.5 + vec2(t, t));
                float n2 = fbm(uv * 4.0 - vec2(t * 1.2, t * 0.8) + n1);

                vec3 baseSpace = vec3(0.005, 0.0, 0.015);
                vec3 color1 = mix(vec3(0.18, 0.02, 0.35), vec3(0.0, 0.8, 1.0), uBass * 0.375);
                vec3 color2 = vec3(0.02, 0.22, 0.45);

                vec3 finalColor = baseSpace + color1 * n1 * (0.4 + 0.6 * equator) + color2 * n2 * (0.4 + 0.4 * equator);
                gl_FragColor = vec4(finalColor, 1.0);
            }
        `;

        const bgGeo = new THREE.SphereGeometry(1800, 32, 32);
        this.universeBgMat = new THREE.ShaderMaterial({
            vertexShader: bgVertexShader,
            fragmentShader: bgFragmentShader,
            uniforms: {
                uTime: { value: 0 },
                uBass: { value: 0 }
            },
            side: THREE.BackSide,
            depthWrite: false
        });
        const nebulaDome = new THREE.Mesh(bgGeo, this.universeBgMat);
        this.universeGroup.add(nebulaDome);

        // 60,000 Twinkle Stars with Custom Shader
        const pCount = 50000;
        const pGeom = new THREE.BufferGeometry();
        const pPos = new Float32Array(pCount * 3);
        const pCol = new Float32Array(pCount * 3);
        const pSizes = new Float32Array(pCount);
        const pPhases = new Float32Array(pCount);
        const pSpeeds = new Float32Array(pCount);

        const palette = ['#ff1e4a', '#23ff4b', '#2a6fff', '#ffd900', '#00ffea', '#ffffff'].map(c => new THREE.Color(c));
        const radius = 1400;

        for (let i = 0; i < pCount; i++) {
            const r = radius * Math.cbrt(Math.random());
            const theta = Math.random() * 2 * Math.PI;
            const phi = Math.acos(2 * Math.random() - 1);

            pPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
            pPos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
            pPos[i * 3 + 2] = r * Math.cos(phi);

            const col = palette[Math.floor(Math.random() * palette.length)];
            pCol[i * 3] = col.r;
            pCol[i * 3 + 1] = col.g;
            pCol[i * 3 + 2] = col.b;

            pSizes[i] = Math.pow(Math.random(), 5.0) * 22.0 + 2.0;
            pPhases[i] = Math.random() * Math.PI * 2;
            pSpeeds[i] = Math.random() * 3.0 + 0.8;
        }

        pGeom.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
        pGeom.setAttribute('customColor', new THREE.BufferAttribute(pCol, 3));
        pGeom.setAttribute('size', new THREE.BufferAttribute(pSizes, 1));
        pGeom.setAttribute('phase', new THREE.BufferAttribute(pPhases, 1));
        pGeom.setAttribute('twinkleSpeed', new THREE.BufferAttribute(pSpeeds, 1));

        const starVertShader = `
            uniform float uTime;
            uniform float uBass;
            attribute float size;
            attribute float phase;
            attribute float twinkleSpeed;
            attribute vec3 customColor;
            varying vec3 vColor;
            varying float vTwinkle;

            void main() {
                vColor = customColor;
                float t = uTime * twinkleSpeed + phase;
                float wave = sin(t) * 0.5 + 0.5;
                float flash = pow(wave, 8.0) * (2.0 + uBass * 2.25);
                vTwinkle = 0.2 + wave * 0.4 + flash;

                vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
                gl_Position = projectionMatrix * mvPosition;
                float dist = length(mvPosition.xyz);
                gl_PointSize = size * (450.0 / max(1.0, dist)) * (1.0 + uBass * 1.125) * vTwinkle;
            }
        `;

        const starFragShader = `
            varying vec3 vColor;
            varying float vTwinkle;
            void main() {
                vec2 uv = gl_PointCoord.xy * 2.0 - 1.0;
                float d = length(uv);
                if (d > 1.0) discard;
                float core = exp(-d * 15.0);
                float halo = exp(-d * 4.67) * 0.3;
                float alpha = (core + halo) * min(vTwinkle, 2.5);
                gl_FragColor = vec4(vColor, alpha);
                #include <colorspace_fragment>
            }
        `;

        this.universeStarsMat = new THREE.ShaderMaterial({
            vertexShader: starVertShader,
            fragmentShader: starFragShader,
            uniforms: {
                uTime: { value: 0 },
                uBass: { value: 0 }
            },
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        });

        this.universeStars = new THREE.Points(pGeom, this.universeStarsMat);
        this.universeGroup.add(this.universeStars);
    }

    /* =========================================================================
       SCENE 3: CYBER SOUND VORTEX (Circular Spectrum Bars & Tunnel)
       ========================================================================= */
    buildVortexScene() {
        // 1. Multi-Colored Starry Sky Background for Vortex
        const starCount = 20000;
        const starGeom = new THREE.BufferGeometry();
        const starPos = new Float32Array(starCount * 3);
        const starCols = new Float32Array(starCount * 3);
        const starSizes = new Float32Array(starCount);

        const neonStarPalette = [
            new THREE.Color('#00f0ff'), // Electric Cyan
            new THREE.Color('#ff007f'), // Neon Pink
            new THREE.Color('#9d4edd'), // Neon Violet / Purple
            new THREE.Color('#00ff66'), // Matrix Lime
            new THREE.Color('#ffd000'), // Electric Gold
            new THREE.Color('#ff4500'), // Laser Orange
            new THREE.Color('#0088ff'), // Deep Sky Blue
            new THREE.Color('#ff00ea'), // Hot Magenta
            new THREE.Color('#39ff14'), // Fluorescent Green
            new THREE.Color('#00ffff'), // Bright Aqua
            new THREE.Color('#ffffff')  // Pure Star White
        ];

        for (let i = 0; i < starCount; i++) {
            const radius = 600 + Math.random() * 1500;
            const theta = Math.random() * Math.PI * 2;
            const phi = Math.acos(2 * Math.random() - 1);

            starPos[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
            starPos[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
            starPos[i * 3 + 2] = radius * Math.cos(phi) - 200;

            const baseCol = neonStarPalette[Math.floor(Math.random() * neonStarPalette.length)];
            const c = baseCol.clone();
            if (Math.random() < 0.25) c.lerp(new THREE.Color('#ffffff'), 0.4);

            starCols[i * 3] = c.r;
            starCols[i * 3 + 1] = c.g;
            starCols[i * 3 + 2] = c.b;

            starSizes[i] = Math.random() * 4.2 + 1.2;
        }

        starGeom.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
        starGeom.setAttribute('color', new THREE.BufferAttribute(starCols, 3));
        starGeom.setAttribute('size', new THREE.BufferAttribute(starSizes, 1));

        const starMat = new THREE.PointsMaterial({
            size: 6.2,
            map: this.createCircleTexture(),
            vertexColors: true,
            transparent: true,
            opacity: 0.98,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            fog: false
        });

        this.vortexStars = new THREE.Points(starGeom, starMat);
        this.vortexGroup.add(this.vortexStars);

        // 2. Vibrant Multi-Colored Neon Circular Spectrum Bars
        this.vortexBars = [];
        const ringCount = 144;
        const radius = 180;
        const barGeom = new THREE.BoxGeometry(4.5, 32, 9);

        const neonBarPalette = [
            new THREE.Color('#00f0ff'), // Electric Cyan
            new THREE.Color('#0088ff'), // Sky Blue
            new THREE.Color('#9d4edd'), // Purple
            new THREE.Color('#ff00ea'), // Magenta
            new THREE.Color('#ff007f'), // Pink
            new THREE.Color('#ff4500'), // Orange
            new THREE.Color('#ffd000'), // Gold
            new THREE.Color('#00ff66'), // Lime Green
            new THREE.Color('#00ffff')  // Aqua
        ];

        for (let i = 0; i < ringCount; i++) {
            const angle = (i / ringCount) * Math.PI * 2;
            const palIdx = Math.floor((i / ringCount) * neonBarPalette.length) % neonBarPalette.length;
            const nextIdx = (palIdx + 1) % neonBarPalette.length;
            const frac = ((i / ringCount) * neonBarPalette.length) - palIdx;
            const col = neonBarPalette[palIdx].clone().lerp(neonBarPalette[nextIdx], frac);

            const barMat = new THREE.MeshBasicMaterial({
                color: col,
                transparent: true,
                opacity: 0.95,
                blending: THREE.AdditiveBlending
            });
            const bar = new THREE.Mesh(barGeom, barMat);

            bar.position.x = Math.cos(angle) * radius;
            bar.position.y = Math.sin(angle) * radius;
            bar.position.z = 0;
            bar.rotation.z = angle + Math.PI / 2;

            this.vortexGroup.add(bar);
            this.vortexBars.push(bar);
        }

        // 3. Multi-Colored Concentric Glowing Neon Tunnel Rings
        this.tunnelRings = [];
        const ringColors = [
            '#00f0ff', '#ff007f', '#9d4edd', '#00ff66',
            '#ffd000', '#ff4500', '#ff00ea', '#00ffff',
            '#39ff14', '#0088ff', '#ff1493', '#7928ca',
            '#00f0ff', '#ff007f', '#9d4edd', '#00ff66'
        ];

        for (let r = 0; r < 16; r++) {
            const tRingGeo = new THREE.TorusGeometry(80 + r * 28, 2.0, 16, 72);
            const colHex = ringColors[r % ringColors.length];
            const tRingMat = new THREE.MeshBasicMaterial({
                color: new THREE.Color(colHex),
                transparent: true,
                opacity: 0.85,
                wireframe: true,
                blending: THREE.AdditiveBlending
            });
            const tRing = new THREE.Mesh(tRingGeo, tRingMat);
            tRing.position.z = -r * 75;
            this.vortexGroup.add(tRing);
            this.tunnelRings.push(tRing);
        }
    }

    /* =========================================================================
       SCENE 5: PULSING CENTER ARTWORK / LOGO (Vibrant Multi-Color Neon)
       ========================================================================= */
    buildArtworkScene() {
        // Rich Vibrant Neon Palette
        const neonPalette = [
            new THREE.Color('#00f0ff'), // Electric Cyan
            new THREE.Color('#ff007f'), // Neon Pink
            new THREE.Color('#9d4edd'), // Neon Purple / Violet
            new THREE.Color('#00ff66'), // Neon Green
            new THREE.Color('#ffd000'), // Neon Gold / Yellow
            new THREE.Color('#ff4500'), // Laser Orange
            new THREE.Color('#00d4ff'), // Electric Blue
            new THREE.Color('#ff00ea'), // Hot Magenta
            new THREE.Color('#ffffff')  // Star White
        ];

        // Center Circular Disc for Artwork
        const discGeo = new THREE.CircleGeometry(130, 64);
        
        // High-Vibrancy Multi-Colored Neon Canvas Texture for Artwork Disc
        const defCanvas = document.createElement('canvas');
        defCanvas.width = 512;
        defCanvas.height = 512;
        const ctx = defCanvas.getContext('2d');

        // Deep cyber radial gradient background
        const bgGrad = ctx.createRadialGradient(256, 256, 10, 256, 256, 256);
        bgGrad.addColorStop(0, '#150630');
        bgGrad.addColorStop(0.5, '#0a011a');
        bgGrad.addColorStop(1, '#020008');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, 512, 512);

        // Neon glowing multi-color aura sweeps
        const auraGrad = ctx.createLinearGradient(0, 0, 512, 512);
        auraGrad.addColorStop(0, 'rgba(0, 240, 255, 0.55)');
        auraGrad.addColorStop(0.35, 'rgba(157, 78, 221, 0.6)');
        auraGrad.addColorStop(0.7, 'rgba(255, 0, 127, 0.65)');
        auraGrad.addColorStop(1, 'rgba(255, 208, 0, 0.55)');
        ctx.fillStyle = auraGrad;
        ctx.fillRect(0, 0, 512, 512);

        // Concentric neon rings on texture
        const ringColors = ['#00f0ff', '#ff007f', '#00ff66', '#ffd000', '#9d4edd', '#ff00ea'];
        for (let r = 0; r < 6; r++) {
            ctx.beginPath();
            ctx.arc(256, 256, 80 + r * 28, 0, Math.PI * 2);
            ctx.strokeStyle = ringColors[r % ringColors.length];
            ctx.lineWidth = 3;
            ctx.shadowColor = ringColors[r % ringColors.length];
            ctx.shadowBlur = 18;
            ctx.stroke();
        }

        // Ambient neon specks
        for (let p = 0; p < 120; p++) {
            const px = Math.random() * 512;
            const py = Math.random() * 512;
            const pr = Math.random() * 3.5 + 1.2;
            ctx.fillStyle = ringColors[p % ringColors.length];
            ctx.shadowColor = ringColors[p % ringColors.length];
            ctx.shadowBlur = 12;
            ctx.beginPath();
            ctx.arc(px, py, pr, 0, Math.PI * 2);
            ctx.fill();
        }

        // Glowing Bold Neon Typography
        ctx.shadowColor = '#00f0ff';
        ctx.shadowBlur = 32;
        ctx.font = '900 52px "Segoe UI", Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // Gradient text fill
        const textGrad = ctx.createLinearGradient(100, 220, 412, 290);
        textGrad.addColorStop(0, '#00f0ff');
        textGrad.addColorStop(0.4, '#ffffff');
        textGrad.addColorStop(0.7, '#ff00ea');
        textGrad.addColorStop(1, '#ffd000');
        ctx.fillStyle = textGrad;
        ctx.fillText('COSMIC BEATS', 256, 256);

        // Neon text outline
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.strokeText('COSMIC BEATS', 256, 256);

        // Outer glowing rim on disc
        ctx.beginPath();
        ctx.arc(256, 256, 250, 0, Math.PI * 2);
        ctx.strokeStyle = '#00f0ff';
        ctx.lineWidth = 8;
        ctx.shadowColor = '#ff007f';
        ctx.shadowBlur = 36;
        ctx.stroke();

        this.artTexture = new THREE.CanvasTexture(defCanvas);
        this.artTexture.colorSpace = THREE.SRGBColorSpace;
        this.artTexture.needsUpdate = true;

        this.artDiscMat = new THREE.MeshBasicMaterial({
            map: this.artTexture,
            side: THREE.DoubleSide,
            toneMapped: false
        });
        this.artDisc = new THREE.Mesh(discGeo, this.artDiscMat);
        this.artworkGroup.add(this.artDisc);

        // Surrounding Multi-Colored Neon Pulse Halo Rings
        // 1. Inner Neon Pink/Magenta Halo
        const haloInnerGeo = new THREE.RingGeometry(136, 142, 80);
        const haloInnerMat = new THREE.MeshBasicMaterial({
            color: new THREE.Color('#ff007f'),
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.95,
            blending: THREE.AdditiveBlending
        });
        this.artHaloInner = new THREE.Mesh(haloInnerGeo, haloInnerMat);
        this.artworkGroup.add(this.artHaloInner);

        // 2. Mid Electric Cyan Halo
        const haloMidGeo = new THREE.RingGeometry(148, 155, 80);
        const haloMidMat = new THREE.MeshBasicMaterial({
            color: new THREE.Color('#00f0ff'),
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.9,
            blending: THREE.AdditiveBlending
        });
        this.artHaloMid = new THREE.Mesh(haloMidGeo, haloMidMat);
        this.artworkGroup.add(this.artHaloMid);

        // 3. Outer Neon Purple/Violet Pulse Halo
        const haloOuterGeo = new THREE.RingGeometry(162, 170, 80);
        const haloOuterMat = new THREE.MeshBasicMaterial({
            color: new THREE.Color('#9d4edd'),
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.85,
            blending: THREE.AdditiveBlending
        });
        this.artHaloOuter = new THREE.Mesh(haloOuterGeo, haloOuterMat);
        this.artworkGroup.add(this.artHaloOuter);

        // Legacy reference
        this.artHalo = this.artHaloMid;

        // 4. 360° Radial Frequency Spectrum Bars (Multi-Colored Neon)
        this.artRadialBars = [];
        const numBars = 128;
        const barBaseRadius = 176;
        const barWidth = 4.2;
        const barUnitHeight = 16;

        const barGeo = new THREE.PlaneGeometry(barWidth, barUnitHeight);
        barGeo.translate(0, barUnitHeight / 2, 0); // Base at origin

        for (let i = 0; i < numBars; i++) {
            const angle = (i / numBars) * Math.PI * 2;
            const palIdx = Math.floor((i / numBars) * (neonPalette.length - 1));
            const col = neonPalette[palIdx].clone();

            const barMat = new THREE.MeshBasicMaterial({
                color: col,
                side: THREE.DoubleSide,
                transparent: true,
                opacity: 0.95,
                blending: THREE.AdditiveBlending
            });

            const barMesh = new THREE.Mesh(barGeo, barMat);
            barMesh.position.x = Math.cos(angle) * barBaseRadius;
            barMesh.position.y = Math.sin(angle) * barBaseRadius;
            barMesh.rotation.z = angle - Math.PI / 2;

            this.artworkGroup.add(barMesh);
            this.artRadialBars.push(barMesh);
        }

        // 5. Orbiting Multi-Colored Neon Starfield & Swarm
        const partCount = 16000;
        const pGeo = new THREE.BufferGeometry();
        const pPos = new Float32Array(partCount * 3);
        const pCol = new Float32Array(partCount * 3);
        const pSizes = new Float32Array(partCount);

        for (let i = 0; i < partCount; i++) {
            const rad = 150 + Math.pow(Math.random(), 1.3) * 850;
            const theta = Math.random() * Math.PI * 2;
            const phi = (Math.random() - 0.5) * Math.PI * 0.85;

            pPos[i * 3] = Math.cos(theta) * rad * Math.cos(phi);
            pPos[i * 3 + 1] = Math.sin(theta) * rad * Math.cos(phi);
            pPos[i * 3 + 2] = Math.sin(phi) * rad * 0.6;

            const baseCol = neonPalette[Math.floor(Math.random() * neonPalette.length)];
            const c = baseCol.clone();
            if (Math.random() < 0.25) {
                c.lerp(new THREE.Color('#ffffff'), 0.5);
            }

            pCol[i * 3] = c.r;
            pCol[i * 3 + 1] = c.g;
            pCol[i * 3 + 2] = c.b;

            pSizes[i] = Math.random() * 5.0 + 2.0;
        }

        pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
        pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
        pGeo.setAttribute('size', new THREE.BufferAttribute(pSizes, 1));

        const pMat = new THREE.PointsMaterial({
            size: 5.0,
            map: this.createCircleTexture(),
            vertexColors: true,
            transparent: true,
            opacity: 0.95,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        });

        this.artParticles = new THREE.Points(pGeo, pMat);
        this.artworkGroup.add(this.artParticles);
    }

    /* =========================================================================
       SCENE 6: RGB DANCER + GEMINI NEON HALFTONE WAVE BACKGROUND
       Single hardware-decoded H.264 silhouette mask + GPU ring buffer +
       real-time dancer motion tracking driving bright neon Gemini silk &
       angled hexagonal RGB phosphor waves in sync with the dancer's movements.
       ========================================================================= */
    buildDancerScene() {
        // GPU Ring Buffer for time-staggered RGB trails (0ms Green, ~84ms Red, ~168ms Blue)
        const rtW = this.isMobile ? 480 : 720;
        const rtH = this.isMobile ? 320 : 480;
        this.dancerRingTargets = [];
        for (let i = 0; i < this.dancerRingSize; i++) {
            this.dancerRingTargets.push(new THREE.WebGLRenderTarget(rtW, rtH, {
                minFilter: THREE.LinearFilter,
                magFilter: THREE.LinearFilter,
                format: THREE.RGBAFormat,
                depthBuffer: false,
                stencilBuffer: false,
                generateMipmaps: false
            }));
        }

        // Unified Full-Viewport Shader: Gemini Vibrant Neon Undulating Halftone Background + RGB Dancer Silhouette
        const dancerVertShader = `
            varying vec2 vUv;
            void main() {
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `;

        const dancerFragShader = `
            uniform sampler2D uTexGreen;
            uniform sampler2D uTexRed;
            uniform sampler2D uTexBlue;
            uniform float uReady;
            uniform float uTime;
            uniform float uWavePhase;
            uniform vec2 uResolution;
            uniform float uScreenAspect;
            uniform float uVideoAspect;
            uniform float uScale;
            uniform vec2 uOffsetGreen;
            uniform vec2 uOffsetRed;
            uniform vec2 uOffsetBlue;
            uniform vec2 uDancerCenter;
            uniform vec2 uDancerSway;
            uniform vec2 uDancerSwayAccum;
            uniform float uDancerMotion;
            uniform float uBass;
            uniform float uMid;
            uniform float uBeatKick;
            varying vec2 vUv;

            // --- Fast 3D Simplex Noise (GPU port of _in_box/gemini SimplexNoise) ---
            vec4 permute(vec4 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
            vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

            float snoise(vec3 v) {
                const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
                const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

                vec3 i  = floor(v + dot(v, C.yyy));
                vec3 x0 = v - i + dot(i, C.xxx);

                vec3 g = step(x0.yzx, x0.xyz);
                vec3 l = 1.0 - g;
                vec3 i1 = min(g.xyz, l.zxy);
                vec3 i2 = max(g.xyz, l.zxy);

                vec3 x1 = x0 - i1 + C.xxx;
                vec3 x2 = x0 - i2 + C.yyy;
                vec3 x3 = x0 - D.yyy;

                i = mod(i, 289.0);
                vec4 p = permute(permute(permute(
                    i.z + vec4(0.0, i1.z, i2.z, 1.0))
                  + i.y + vec4(0.0, i1.y, i2.y, 1.0))
                  + i.x + vec4(0.0, i1.x, i2.x, 1.0));

                float n_ = 1.0 / 7.0;
                vec3 ns = n_ * D.wyz - D.xzx;

                vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
                vec4 x_ = floor(j * ns.z);
                vec4 y_ = floor(j - 7.0 * x_);

                vec4 x = x_ * ns.x + ns.yyyy;
                vec4 y = y_ * ns.x + ns.yyyy;
                vec4 h = 1.0 - abs(x) - abs(y);

                vec4 b0 = vec4(x.xy, y.xy);
                vec4 b1 = vec4(x.zw, y.zw);

                vec4 s0 = floor(b0) * 2.0 + 1.0;
                vec4 s1 = floor(b1) * 2.0 + 1.0;
                vec4 sh = -step(h, vec4(0.0));

                vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
                vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

                vec3 p0 = vec3(a0.xy, h.x);
                vec3 p1 = vec3(a0.zw, h.y);
                vec3 p2 = vec3(a1.xy, h.z);
                vec3 p3 = vec3(a1.zw, h.w);

                vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
                p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;

                vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
                m = m * m;
                return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
            }

            // Bright vivid multi-colored neon rainbow palette
            vec3 neonPalette(float t) {
                vec3 col = 0.54 + 0.48 * cos(6.2831853 * (t + vec3(0.00, 0.33, 0.67)));
                float luma = dot(col, vec3(0.299, 0.587, 0.114));
                return clamp(mix(vec3(luma), col, 1.55), 0.0, 1.0);
            }

            vec3 screenBlend(vec3 base, vec3 top) {
                return 1.0 - (1.0 - clamp(base, 0.0, 1.0)) * (1.0 - clamp(top, 0.0, 1.0));
            }

            // Replaces achromatic white overlap (min R/G/B) with a vivid saturated jewel tone (zero white)
            vec3 replaceWhiteWithJewel(vec3 c, vec3 jewelTint) {
                float lo = min(c.r, min(c.g, c.b));
                vec3 pureChroma = c - vec3(lo);
                return clamp(pureChroma + jewelTint * lo, 0.0, 1.0);
            }

            float sampleMask(sampler2D tex, vec2 uv) {
                if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
                float lum = texture2D(tex, uv).r;
                return smoothstep(0.14, 0.72, lum);
            }

            float phosphorDot(vec2 d, float radius) {
                float dist = length(d) / max(0.001, radius);
                if (dist >= 1.0) return 0.0;
                return smoothstep(1.0, 0.16, dist) * (0.62 + 0.38 * exp(-dist * dist * 3.4));
            }

            // Procedural diamond glitter & 4-point star glint field for shiny dancer shimmer
            float hash21(vec2 p) {
                p = fract(p * vec2(234.34, 435.345));
                p += dot(p, p + 34.23);
                return fract(p.x * p.y);
            }

            float diamondGlintLayer(vec2 uv, float density, float t) {
                vec2 gv = fract(uv * density) - 0.5;
                vec2 id = floor(uv * density);
                float rnd = hash21(id);
                float rnd2 = hash21(id + 19.37);

                // Offset glint center randomly inside cell
                vec2 offset = vec2(rnd - 0.5, rnd2 - 0.5) * 0.58;
                vec2 d = gv - offset;

                // Twinkling diamond flash pulse (only ~28% of cells flash brightly at any instant)
                float speed = 2.6 + rnd * 4.4;
                float pulse = pow(0.5 + 0.5 * sin(t * speed + rnd2 * 6.28318), 10.0);
                float activeCell = step(0.52, rnd);

                // Crisp pinpoint core + subtle 4-point star cross
                float core = exp(-dot(d, d) * 42.0);
                float crossX = exp(-abs(d.x) * 26.0) * exp(-abs(d.y) * 6.0);
                float crossY = exp(-abs(d.y) * 26.0) * exp(-abs(d.x) * 6.0);
                float star = core + (crossX + crossY) * 0.45;

                return star * pulse * activeCell;
            }

            // Evaluate undulating silk field synchronized with dancer's live sway, motion & radial body ripples
            void sampleSilkField(
                vec2 normPos,
                vec2 dancerScreenPos,
                float t,
                float localMotion,
                out float luminance,
                out vec2 warp,
                out float spreadFactor,
                out float iridPhase
            ) {
                // Push & sway silk coordinates with the woman's live movement
                vec2 p = normPos - uDancerSwayAccum * 0.42 - uDancerSway * 0.28;

                // Radial ripple wave radiating outward from the dancer's live center of mass
                vec2 toDancer = normPos - dancerScreenPos;
                float distD = length(toDancer);
                vec2 radialDir = toDancer / max(0.001, distD);
                float bodyRipple = sin(distD * 10.5 - t * 2.6) * exp(-distD * 1.45) * (0.35 + uDancerMotion * 1.15 + uBass * 0.45);

                float warpAmp = 0.48 + uDancerMotion * 0.36 + uBass * 0.16;
                float wx0 = snoise(vec3(p * 1.15 + vec2(t * 0.22, -t * 0.18), t * 0.15)) * warpAmp;
                float wy0 = snoise(vec3(p * 1.15 + vec2(-t * 0.16 + 13.7, t * 0.24), t * 0.15 + 5.2)) * warpAmp;
                warp = vec2(wx0, wy0) + radialDir * bodyRipple * 0.24 + uDancerSway * 0.22;

                vec2 wp = p + warp;

                // Broad diagonal silk fold + dancer-coupled ripple wave
                float primaryFold = sin((wp.x * 3.1 + wp.y * 2.4) - t * 0.95 + bodyRipple * 2.4);
                float secondaryWave = snoise(vec3(wp * 1.65 + vec2(-t * 0.28, t * 0.22), t * 0.18));

                float combined = primaryFold * 0.56 + secondaryWave * 0.44 + bodyRipple * 0.42 + localMotion * 0.55;
                float normalized = clamp((combined + 0.85) / 1.7, 0.0, 1.0);

                // Smooth S-curve creating bright crests and rich contrasting troughs
                luminance = normalized * normalized * (3.0 - 2.0 * normalized);

                // Dynamic convergence wave (pulls R/G/B phosphors together on crests, splits on slopes)
                float convergeWave = snoise(vec3(wp * 1.85 + vec2(7.1, -t * 0.25), t * 0.22));
                spreadFactor = clamp(0.68 + convergeWave * 0.65 + uDancerMotion * 0.42 + localMotion * 0.5, 0.08, 1.65);

                // Sweeping iridescent rainbow phase across the folds
                iridPhase = (wp.x * 4.2 - wp.y * 3.4) + secondaryWave * 2.8 + t * 0.85 + bodyRipple * 1.6;
            }

            void main() {
                // 1. Compute Dancer UVs & live silhouette masks first so background reacts directly to her body!
                float contentSpan = 0.46;
                float scaleX = uScreenAspect / uVideoAspect;
                float scaleY = 1.0;
                if (scaleX < contentSpan) {
                    float shrink = contentSpan / max(0.01, scaleX);
                    scaleX = contentSpan;
                    scaleY = shrink;
                }

                vec2 centered = (vUv - 0.5) / max(0.5, uScale);
                vec2 baseUv = vec2(centered.x * scaleX, centered.y * scaleY) + 0.5;

                float mG = 0.0;
                float mR = 0.0;
                float mB = 0.0;
                float localMotion = 0.0;
                float bodyAura = 0.0;

                if (uReady > 0.5) {
                    mG = sampleMask(uTexGreen, baseUv - uOffsetGreen);
                    mR = sampleMask(uTexRed,   baseUv - uOffsetRed);
                    mB = sampleMask(uTexBlue,  baseUv - uOffsetBlue);

                    // Measure live motion directly from current vs delayed silhouette frames around this pixel
                    float mNow = sampleMask(uTexGreen, baseUv);
                    float mPast = sampleMask(uTexBlue, baseUv);
                    float ring = 0.045;
                    float auraNow = (
                        sampleMask(uTexGreen, baseUv + vec2(ring, 0.0)) +
                        sampleMask(uTexGreen, baseUv - vec2(ring, 0.0)) +
                        sampleMask(uTexGreen, baseUv + vec2(0.0, ring)) +
                        sampleMask(uTexGreen, baseUv - vec2(0.0, ring))
                    ) * 0.25;
                    float auraPast = (
                        sampleMask(uTexBlue, baseUv + vec2(ring, 0.0)) +
                        sampleMask(uTexBlue, baseUv - vec2(ring, 0.0)) +
                        sampleMask(uTexBlue, baseUv + vec2(0.0, ring)) +
                        sampleMask(uTexBlue, baseUv - vec2(0.0, ring))
                    ) * 0.25;

                    localMotion = clamp(abs(mNow - mPast) * 0.8 + abs(auraNow - auraPast) * 1.4, 0.0, 1.0);
                    bodyAura = max(max(mG, max(mR, mB)), auraNow * 0.85);
                }

                // 2. Render Gemini Vibrant Multi-Colored Neon Silk & Angled Hexagonal RGB Halftone Background
                float minDim = max(1.0, min(uResolution.x, uResolution.y));
                vec2 fragPx = vUv * uResolution;
                vec2 normPos = fragPx / minDim;

                // Convert tracked dancer center from video UV to normalized screen space
                vec2 dancerScreenUv = vec2(
                    (uDancerCenter.x - 0.5) / max(0.01, scaleX) + 0.5,
                    (uDancerCenter.y - 0.5) / max(0.01, scaleY) + 0.5
                );
                vec2 dancerScreenPos = (dancerScreenUv * uResolution) / minDim;

                float t = uWavePhase;
                float luminance;
                vec2 warp;
                float spreadFactor;
                float iridPhase;
                sampleSilkField(normPos, dancerScreenPos, t, localMotion, luminance, warp, spreadFactor, iridPhase);

                // Vibrant multi-colored neon silk sheen underneath the phosphor lattice
                vec3 silkHueA = neonPalette(iridPhase * 0.14 + t * 0.08);
                vec3 silkHueB = neonPalette(iridPhase * 0.14 + 0.38 - t * 0.05);
                vec3 silkTint = mix(silkHueA, silkHueB, 0.45 + 0.45 * sin(iridPhase * 0.65));
                vec3 deepBase = vec3(0.025, 0.012, 0.065);
                float silkStrength = pow(luminance, 1.15) * (0.58 + uDancerMotion * 0.28 + uBass * 0.18 + localMotion * 0.25);
                vec3 bgCol = deepBase + silkTint * silkStrength;

                // Angled (~28 deg) Hexagonal RGB Phosphor Triad Lattice (exact geometry of _in_box/gemini)
                float spacing = clamp(minDim / 84.0, 9.5, 14.5);
                float cosA = 0.882333; // cos(0.49)
                float sinA = 0.470626; // sin(0.49)
                mat2 rotInv = mat2(cosA, -sinA, sinA, cosA);

                // Apply organic silk flex before mapping to hex grid
                vec2 centeredPx = fragPx - uResolution * 0.5;
                vec2 flexedPx = centeredPx - warp * spacing * (1.2 + uDancerMotion * 0.8);
                vec2 gridCoord = (rotInv * flexedPx) / spacing;

                // Evaluate 2 nearest hex lattice cells so wide RGB splits never clip at cell borders
                const vec2 hexR = vec2(1.0, 1.7320508);
                const vec2 hexH = hexR * 0.5;
                vec2 relA = mod(gridCoord, hexR) - hexH;
                vec2 relB = mod(gridCoord - hexH, hexR) - hexH;

                float convergencePull = 1.0 - pow(luminance, 2.2) * 0.58;
                float baseSplitNorm = (0.26 + uDancerMotion * 0.12 + uBeatKick * 0.08) * spreadFactor * convergencePull;
                float overlapBoost = 1.0 + (1.0 - convergencePull) * 0.34;
                float dotRadius = (0.27 + luminance * 0.17) * overlapBoost;
                float baseAlpha = pow(luminance, 0.72) * (0.95 + uDancerMotion * 0.22 + uBass * 0.15);

                // Iridescent tri-chromatic shimmer weights (120-degree offsets)
                float iridR = 0.78 + 0.34 * sin(iridPhase);
                float iridG = 0.78 + 0.34 * sin(iridPhase + 2.0944);
                float iridB = 0.78 + 0.34 * sin(iridPhase + 4.1888);

                vec2 offR = vec2(-0.52, -0.58) * baseSplitNorm;
                vec2 offG = vec2( 0.68, -0.05) * baseSplitNorm;
                vec2 offB = vec2(-0.22,  0.62) * baseSplitNorm;

                float dotR = max(phosphorDot(relA - offR, dotRadius), phosphorDot(relB - offR, dotRadius));
                float dotG = max(phosphorDot(relA - offG, dotRadius), phosphorDot(relB - offG, dotRadius));
                float dotB = max(phosphorDot(relA - offB, dotRadius), phosphorDot(relB - offB, dotRadius));

                // Super-saturated multi-colored neon phosphor triad hues
                vec3 pRed   = mix(vec3(1.00, 0.08, 0.44), neonPalette(iridPhase * 0.16 + 0.02), 0.38);
                vec3 pGreen = mix(vec3(0.06, 1.00, 0.46), neonPalette(iridPhase * 0.16 + 0.35), 0.38);
                vec3 pBlue  = mix(vec3(0.24, 0.45, 1.00), neonPalette(iridPhase * 0.16 + 0.68), 0.38);

                vec3 triadCol = vec3(0.0);
                triadCol = screenBlend(triadCol, pRed   * clamp(dotR * baseAlpha * iridR * 1.15, 0.0, 1.0));
                triadCol = screenBlend(triadCol, pGreen * clamp(dotG * baseAlpha * iridG * 1.15, 0.0, 1.0));
                triadCol = screenBlend(triadCol, pBlue  * clamp(dotB * baseAlpha * iridB * 1.15, 0.0, 1.0));

                // Keep bright triad overlaps pure saturated neon (no chalky white)
                vec3 bgJewel = neonPalette(iridPhase * 0.16 + 0.22);
                triadCol = replaceWhiteWithJewel(triadCol, bgJewel);

                // Screen-blend glowing neon triads over the neon silk fold and preserve rich neon chroma
                bgCol = replaceWhiteWithJewel(screenBlend(bgCol, triadCol), bgJewel);

                // Subtle macro edge vignette (keeps center electric & luminous)
                float edgeDist = length((vUv - 0.5) * vec2(1.15, 1.05));
                float vignette = 1.0 - smoothstep(0.45, 0.98, edgeDist) * 0.48;
                bgCol *= vignette;

                // 3. Composite Crisp Glowing Diamond Gold Dancer Silhouette (Zero White — Rich Jewel Core & Sparkles)
                float maxM = max(mG, max(mR, mB));
                vec3 finalCol = bgCol;

                // Iridescent Royal Amethyst-Orchid (#C414FF) <-> Molten Liquid Gold (#FFAA00) replaces any white core
                float jewelShift = 0.5 + 0.5 * sin(baseUv.y * 5.5 - uTime * 1.6 + baseUv.x * 3.0);
                vec3 coreJewel = mix(vec3(0.77, 0.08, 1.00), vec3(1.00, 0.67, 0.00), jewelShift);

                if (bodyAura > 0.01) {
                    // Subtle dark contrast rim + golden-cyan luminous outer glow behind the dancer
                    finalCol *= (1.0 - bodyAura * 0.58);
                    float outerHalo = clamp(bodyAura - maxM, 0.0, 1.0);
                    vec3 haloTint = mix(vec3(1.00, 0.78, 0.00), vec3(0.00, 0.94, 1.00), 0.5 + 0.5 * sin(uTime * 1.4 + baseUv.y * 5.0));
                    finalCol = replaceWhiteWithJewel(
                        screenBlend(finalCol, haloTint * outerHalo * (0.42 + uBass * 0.32 + uBeatKick * 0.25)),
                        coreJewel
                    );
                }

                if (maxM > 0.01) {
                    // Diamond Gold Palette: Sparkling Gold (#FFD000) + Hot Ruby Pink (#FF1C8E) + Ice Cyan (#00EEFF)
                    vec3 cGold = vec3(1.00, 0.82, 0.00) * mG;
                    vec3 cRuby = vec3(1.00, 0.11, 0.56) * mR;
                    vec3 cCyan = vec3(0.00, 0.93, 1.00) * mB;
                    vec3 dancerCol = screenBlend(screenBlend(cGold, cRuby), cCyan);

                    // Replace white core where all 3 layers overlap with luminous Amethyst-Gold jewel gradient
                    dancerCol = replaceWhiteWithJewel(dancerCol, coreJewel);

                    // Glossy liquid-gold & electric-cyan sheen sweeping diagonally across her silhouette (no white)
                    float sheenWave = sin(baseUv.x * 11.0 - baseUv.y * 7.5 - uTime * 2.6 + uDancerSway.x * 3.2);
                    float gloss = pow(max(0.0, sheenWave), 4.0) * (0.42 + uBass * 0.35 + uDancerMotion * 0.28);
                    vec3 glossCol = mix(vec3(1.00, 0.82, 0.00), vec3(0.00, 0.95, 1.00), 0.5 + 0.5 * sin(uTime * 1.9 + baseUv.x * 6.0));
                    dancerCol = mix(dancerCol, glossCol, clamp(gloss * 0.72 * maxM, 0.0, 0.78));

                    // Two-layer sparkling jewel glitter in Pure Gold, Hot Pink & Electric Cyan (no white)
                    vec2 glitterUv = baseUv * vec2(uVideoAspect, 1.0);
                    float glintFine = diamondGlintLayer(glitterUv, 48.0, uTime * 1.15);
                    float glintStar = diamondGlintLayer(glitterUv + vec2(0.37, 0.19), 22.0, uTime * 0.95);
                    float edgeBoost = smoothstep(0.08, 0.55, maxM) * (1.28 - 0.52 * smoothstep(0.65, 0.98, maxM));
                    float sparkleAmt = clamp((glintFine * 0.85 + glintStar * 1.35) * (0.88 + uBass * 0.65 + uDancerMotion * 0.6 + uBeatKick * 0.55) * edgeBoost, 0.0, 1.0);

                    vec3 sparkleTint = mix(vec3(1.00, 0.84, 0.00), vec3(0.00, 0.96, 1.00), clamp(glintStar * 1.1, 0.0, 1.0));
                    dancerCol = mix(dancerCol, sparkleTint, sparkleAmt * 0.92);
                    dancerCol = replaceWhiteWithJewel(dancerCol, coreJewel);

                    // Composite vibrant zero-white dancer cleanly over the neon background
                    finalCol = mix(finalCol, dancerCol, smoothstep(0.04, 0.60, maxM));
                }

                gl_FragColor = vec4(clamp(finalCol, 0.0, 1.0), 1.0);
            }
        `;

        this.dancerQuadMat = new THREE.ShaderMaterial({
            vertexShader: dancerVertShader,
            fragmentShader: dancerFragShader,
            uniforms: {
                uTexGreen: { value: this.dancerRingTargets[0].texture },
                uTexRed: { value: this.dancerRingTargets[0].texture },
                uTexBlue: { value: this.dancerRingTargets[0].texture },
                uReady: { value: 0.0 },
                uTime: { value: 0.0 },
                uWavePhase: { value: 0.0 },
                uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
                uScreenAspect: { value: window.innerWidth / Math.max(1, window.innerHeight) },
                uVideoAspect: { value: 720 / 480 },
                uScale: { value: 1.0 },
                uOffsetGreen: { value: new THREE.Vector2(0, 0) },
                uOffsetRed: { value: new THREE.Vector2(0, 0) },
                uOffsetBlue: { value: new THREE.Vector2(0, 0) },
                uDancerCenter: { value: new THREE.Vector2(0.5, 0.5) },
                uDancerSway: { value: new THREE.Vector2(0, 0) },
                uDancerSwayAccum: { value: new THREE.Vector2(0, 0) },
                uDancerMotion: { value: 0.0 },
                uBass: { value: 0.0 },
                uMid: { value: 0.0 },
                uBeatKick: { value: 0.0 }
            },
            transparent: false,
            depthWrite: false,
            depthTest: false,
            toneMapped: false
        });

        this.dancerQuad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.dancerQuadMat);
        this.dancerQuad.position.set(0, 0, 0);
        this.dancerQuad.renderOrder = 10;
        this.dancerGroup.add(this.dancerQuad);
        this.updateDancerQuadSize();
    }

    updateDancerQuadSize() {
        if (!this.dancerQuad || !this.camera) return;
        const dist = 700;
        const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
        const visibleH = 2 * Math.tan(vFovRad / 2) * dist;
        const w = Math.max(1, window.innerWidth);
        const h = Math.max(1, window.innerHeight);
        const aspect = w / h;
        const visibleW = visibleH * aspect;
        this.dancerQuad.scale.set(visibleW, visibleH, 1);
        if (this.dancerQuadMat) {
            this.dancerQuadMat.uniforms.uScreenAspect.value = aspect;
            this.dancerQuadMat.uniforms.uResolution.value.set(w, h);
        }
    }

    initDancerLayer() {
        this.dancerVideo = document.getElementById('dancerMaskVideo');
        if (!this.dancerVideo) return;

        this.dancerVideo.muted = true;
        this.dancerVideo.loop = true;
        this.dancerVideo.playsInline = true;
        this.dancerVideo.defaultPlaybackRate = this.dancerPlaybackRate;
        this.dancerVideo.playbackRate = this.dancerPlaybackRate;

        this.dancerVideo.addEventListener('error', () => {
            console.warn('RGB Dancer H.264 mask failed to load:', this.dancerVideo.currentSrc);
        });

        // Tiny 24x16 offscreen canvas for ultra-fast (<0.05ms) live dancer motion & sway analysis
        this.dancerTrackCanvas = document.createElement('canvas');
        this.dancerTrackCanvas.width = 24;
        this.dancerTrackCanvas.height = 16;
        this.dancerTrackCtx = this.dancerTrackCanvas.getContext('2d', { willReadFrequently: true });
        this.dancerPrevLuma = new Uint8Array(24 * 16);

        // Single GPU VideoTexture + Offscreen Copy Scene for Ring Buffer
        this.dancerVideoTex = new THREE.VideoTexture(this.dancerVideo);
        this.dancerVideoTex.minFilter = THREE.LinearFilter;
        this.dancerVideoTex.magFilter = THREE.LinearFilter;
        this.dancerVideoTex.generateMipmaps = false;

        this.dancerCopyScene = new THREE.Scene();
        this.dancerCopyCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        this.dancerCopyMat = new THREE.MeshBasicMaterial({
            map: this.dancerVideoTex,
            toneMapped: false
        });
        const copyMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.dancerCopyMat);
        this.dancerCopyScene.add(copyMesh);

        const updateParallaxFromClientX = (clientX) => {
            const centerX = window.innerWidth / 2;
            if (centerX <= 0) return;
            const dx = clientX - centerX;
            this.dancerTargetX = Math.max(-1, Math.min(1, dx / centerX));
        };

        window.addEventListener('mousemove', (e) => {
            updateParallaxFromClientX(e.clientX);
        }, { passive: true });

        window.addEventListener('touchmove', (e) => {
            if (this.activeSceneKey !== 'dancer') return;
            const touch = e.touches && e.touches[0];
            if (touch) updateParallaxFromClientX(touch.clientX);
        }, { passive: true });

        window.addEventListener('mouseout', (e) => {
            if (!e.relatedTarget) this.resetDancerTarget();
        });
        window.addEventListener('pointerout', (e) => {
            if (!e.relatedTarget) this.resetDancerTarget();
        });
        window.addEventListener('mouseleave', () => this.resetDancerTarget());
        window.addEventListener('blur', () => this.resetDancerTarget());
        window.addEventListener('touchend', () => this.resetDancerTarget(), { passive: true });
        window.addEventListener('touchcancel', () => this.resetDancerTarget(), { passive: true });
    }

    /**
     * Samples a tiny 24x16 grid of the current silhouette frame to compute the woman's
     * real-time center-of-mass, sway velocity, and movement energy.
     */
    analyzeDancerMotion() {
        if (!this.dancerTrackCtx || !this.dancerVideo || this.dancerVideo.readyState < 2) return;
        const tw = 24;
        const th = 16;
        try {
            this.dancerTrackCtx.drawImage(this.dancerVideo, 0, 0, tw, th);
            const data = this.dancerTrackCtx.getImageData(0, 0, tw, th).data;

            let sumW = 0;
            let sumX = 0;
            let sumY = 0;
            let diffSum = 0;
            let activeCount = 0;

            for (let y = 0; y < th; y++) {
                for (let x = 0; x < tw; x++) {
                    const pIdx = y * tw + x;
                    const lum = data[pIdx * 4];
                    const prev = this.dancerPrevLuma[pIdx];
                    diffSum += Math.abs(lum - prev);
                    this.dancerPrevLuma[pIdx] = lum;

                    if (lum > 70) {
                        const w = lum / 255;
                        sumW += w;
                        sumX += ((x + 0.5) / tw) * w;
                        // Flip Y to match WebGL UV coordinates (0 bottom -> 1 top)
                        sumY += (1.0 - (y + 0.5) / th) * w;
                        activeCount++;
                    }
                }
            }

            if (sumW > 0.01) {
                const cx = sumX / sumW;
                const cy = sumY / sumW;
                const vx = (cx - this.dancerPrevCenterX) * 32.0;
                const vy = (cy - this.dancerPrevCenterY) * 32.0;

                this.dancerPrevCenterX = cx;
                this.dancerPrevCenterY = cy;
                this.dancerRawCenterX = cx;
                this.dancerRawCenterY = cy;
                this.dancerRawSwayX = Math.max(-1.2, Math.min(1.2, vx));
                this.dancerRawSwayY = Math.max(-1.2, Math.min(1.2, vy));
            }

            const denom = Math.max(12, activeCount) * 32;
            this.dancerRawMotion = Math.max(0, Math.min(1.35, diffSum / denom));
        } catch (_) {
            // Ignore transient readback issues
        }
    }

    captureDancerFrame(delta) {
        if (!this.dancerVideo || !this.dancerCopyScene || !this.dancerRingTargets.length) return;
        if (this.dancerVideo.readyState < 2) return;

        // Keep video aspect synced once metadata is known
        if (this.dancerVideo.videoWidth > 0 && this.dancerVideo.videoHeight > 0 && this.dancerQuadMat) {
            this.dancerQuadMat.uniforms.uVideoAspect.value =
                this.dancerVideo.videoWidth / this.dancerVideo.videoHeight;
        }

        const prevTarget = this.renderer.getRenderTarget();

        if (!this.dancerRingPrimed) {
            // Prime all ring slots with the first decoded frame so all RGB channels appear immediately
            this.dancerVideoTex.needsUpdate = true;
            for (let i = 0; i < this.dancerRingSize; i++) {
                this.renderer.setRenderTarget(this.dancerRingTargets[i]);
                this.renderer.render(this.dancerCopyScene, this.dancerCopyCamera);
            }
            this.renderer.setRenderTarget(prevTarget);
            this.dancerRingHead = 0;
            this.dancerRingPrimed = true;
            this.dancerCaptureAcc = 0;
            this.analyzeDancerMotion();
            if (this.dancerQuadMat) {
                this.dancerQuadMat.uniforms.uReady.value = 1.0;
            }
            return;
        }

        this.dancerCaptureAcc += Math.min(delta, 0.1);
        if (this.dancerCaptureAcc >= this.dancerCaptureInterval) {
            this.dancerCaptureAcc = Math.min(
                this.dancerCaptureAcc - this.dancerCaptureInterval,
                this.dancerCaptureInterval
            );
            this.dancerVideoTex.needsUpdate = true;
            this.dancerRingHead = (this.dancerRingHead + 1) % this.dancerRingSize;
            this.renderer.setRenderTarget(this.dancerRingTargets[this.dancerRingHead]);
            this.renderer.render(this.dancerCopyScene, this.dancerCopyCamera);
            this.renderer.setRenderTarget(prevTarget);

            // Track live dancer silhouette movement at capture cadence (~24 Hz)
            this.analyzeDancerMotion();
        }

        if (this.dancerQuadMat) {
            const n = this.dancerRingSize;
            const gIdx = this.dancerRingHead;
            const rIdx = (this.dancerRingHead - 2 + n) % n;
            const bIdx = (this.dancerRingHead - 4 + n) % n;
            this.dancerQuadMat.uniforms.uTexGreen.value = this.dancerRingTargets[gIdx].texture;
            this.dancerQuadMat.uniforms.uTexRed.value = this.dancerRingTargets[rIdx].texture;
            this.dancerQuadMat.uniforms.uTexBlue.value = this.dancerRingTargets[bIdx].texture;
        }
    }

    resetDancerTarget(snap = false) {
        this.dancerTargetX = 0;
        if (snap) this.dancerCurrentX = 0;
    }

    activateDancerLayer() {
        this.dancerTargetX = 0;
        this.dancerCurrentX = 0;
        this.dancerBeatKick = 0.45;
        this.dancerRingPrimed = false;
        this.dancerCaptureAcc = 0;
        this.updateDancerQuadSize();
        if (this.dancerVideo) {
            this.dancerVideo.muted = true;
            this.dancerVideo.defaultPlaybackRate = this.dancerPlaybackRate;
            this.dancerVideo.playbackRate = this.dancerPlaybackRate;
            this.dancerVideo.play().catch(() => {});
        }
    }

    deactivateDancerLayer() {
        if (this.dancerVideo) {
            this.dancerVideo.pause();
        }
    }

    ensureDancerPlaying() {
        const dancerInUse = this.activeSceneKey === 'dancer' || this.transitionFromKey === 'dancer';
        if (!dancerInUse || !this.dancerVideo) return;
        if (this.dancerVideo.paused) {
            this.dancerVideo.muted = true;
            this.dancerVideo.playbackRate = this.dancerPlaybackRate;
            this.dancerVideo.play().catch(() => {});
        }
    }

    setVisibility(isVisible) {
        if (!isVisible) {
            this.resetDancerTarget();
            if (this.dancerVideo) this.dancerVideo.pause();
        } else if (this.activeSceneKey === 'dancer' || this.transitionFromKey === 'dancer') {
            this.ensureDancerPlaying();
        }
    }

    /* =========================================================================
       SMOOTH GPU CROSSFADE COMPOSITOR (Cinematic Dissolve Between All Scenes)
       ========================================================================= */
    initTransitionCompositor() {
        const rtOpts = {
            minFilter: THREE.LinearFilter,
            magFilter: THREE.LinearFilter,
            format: THREE.RGBAFormat,
            depthBuffer: true,
            stencilBuffer: false,
            generateMipmaps: false
        };
        const size = this.getTransitionRTSize();
        this.transitionFromRT = new THREE.WebGLRenderTarget(size.w, size.h, rtOpts);
        this.transitionToRT = new THREE.WebGLRenderTarget(size.w, size.h, rtOpts);

        const vertShader = `
            varying vec2 vUv;
            void main() {
                vUv = uv;
                gl_Position = vec4(position.xy, 0.0, 1.0);
            }
        `;

        const fragShader = `
            uniform sampler2D uTexFrom;
            uniform sampler2D uTexTo;
            uniform float uProgress;
            uniform float uFromLinear;
            uniform float uToLinear;
            varying vec2 vUv;

            // ACES Filmic approximation matching Three.js ACESFilmicToneMapping (exposure = 1.15)
            vec3 acesFilm(vec3 x) {
                x *= 1.15;
                float a = 2.51;
                float b = 0.03;
                float c = 2.43;
                float d = 0.59;
                float e = 0.14;
                return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
            }

            vec3 linearToSrgb(vec3 c) {
                return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
            }

            vec3 decodeSceneColor(vec3 col, float linearWeight) {
                if (linearWeight < 0.01) return col;
                vec3 mapped = linearToSrgb(acesFilm(col));
                return mix(col, mapped, linearWeight);
            }

            void main() {
                // Silky cubic S-curve ease-in-out
                float p = clamp(uProgress, 0.0, 1.0);
                float ease = p * p * (3.0 - 2.0 * p);
                float midBell = sin(p * 3.14159265);

                // Subtle cinematic optical zoom-breath: outgoing gently recedes, incoming glides into place
                vec2 centered = vUv - 0.5;
                vec2 uvFrom = centered / (1.0 + ease * 0.045) + 0.5;
                vec2 uvTo   = centered / (1.045 - ease * 0.045) + 0.5;

                vec3 cFrom = decodeSceneColor(texture2D(uTexFrom, clamp(uvFrom, 0.0, 1.0)).rgb, uFromLinear);
                vec3 cTo   = decodeSceneColor(texture2D(uTexTo,   clamp(uvTo,   0.0, 1.0)).rgb, uToLinear);

                vec3 blended = mix(cFrom, cTo, ease);

                // Delicate neon optical veil at midpoint so hard contrasts melt smoothly
                float rad = length(centered * vec2(1.15, 1.0));
                vec3 veilCol = mix(vec3(0.18, 0.05, 0.34), vec3(0.02, 0.24, 0.36), smoothstep(0.0, 0.75, rad));
                blended = clamp(blended + veilCol * midBell * 0.16 * (1.0 - smoothstep(0.2, 0.95, rad)), 0.0, 1.0);

                gl_FragColor = vec4(blended, 1.0);
            }
        `;

        this.transitionMat = new THREE.ShaderMaterial({
            vertexShader: vertShader,
            fragmentShader: fragShader,
            uniforms: {
                uTexFrom: { value: this.transitionFromRT.texture },
                uTexTo: { value: this.transitionToRT.texture },
                uProgress: { value: 0.0 },
                uFromLinear: { value: 1.0 },
                uToLinear: { value: 1.0 }
            },
            depthWrite: false,
            depthTest: false,
            toneMapped: false
        });

        this.transitionScene = new THREE.Scene();
        this.transitionCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.transitionMat);
        this.transitionScene.add(quad);
    }

    getTransitionRTSize() {
        const dpr = Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.25 : 1.75);
        return {
            w: Math.max(2, Math.floor(window.innerWidth * dpr)),
            h: Math.max(2, Math.floor(window.innerHeight * dpr))
        };
    }

    getSceneLinearWeight(sceneKey) {
        if (sceneKey === 'dancer') return 0.0;   // ShaderMaterial already outputs final sRGB
        if (sceneKey === 'universe') return 0.55; // Mix of raw sRGB nebula dome & linear twinkle stars
        return 1.0;                              // Standard Three.js linear materials (galaxy, vortex, artwork)
    }

    getSceneGroup(sceneKey) {
        switch (sceneKey) {
            case 'galaxy': return this.galaxyGroup;
            case 'universe': return this.universeGroup;
            case 'vortex': return this.vortexGroup;
            case 'artwork': return this.artworkGroup;
            case 'dancer': return this.dancerGroup;
            default: return this.galaxyGroup;
        }
    }

    setOnlyGroupVisible(sceneKey) {
        this.galaxyGroup.visible = sceneKey === 'galaxy';
        this.universeGroup.visible = sceneKey === 'universe';
        this.vortexGroup.visible = sceneKey === 'vortex';
        this.artworkGroup.visible = sceneKey === 'artwork';
        this.dancerGroup.visible = sceneKey === 'dancer';
    }

    finishTransition() {
        const outgoingKey = this.transitionFromKey;
        const incomingKey = this.transitionToKey || this.activeSceneKey;

        this.isTransitioning = false;
        this.transitionFromKey = null;
        this.transitionToKey = null;
        this.transitionProgress = 0;

        this.setOnlyGroupVisible(incomingKey);

        // Apply final camera & OrbitControls state for the incoming scene
        this.camera.position.copy(this.transitionToCamPos);
        this.camera.quaternion.copy(this.transitionToCamQuat);
        if (incomingKey === 'vortex' || incomingKey === 'dancer') {
            this.controls.target.set(0, 0, 0);
            this.controls.enabled = false;
        } else {
            this.controls.enabled = true;
        }

        // Only pause dancer video after fade-out completes so she never freezes mid-dissolve
        if (outgoingKey === 'dancer' && incomingKey !== 'dancer') {
            this.deactivateDancerLayer();
        }
    }

    /**
     * Load image source with EXIF orientation support and render proportionally
     * onto a high-resolution square canvas (zero stretching for any aspect ratio).
     * Returns a 512x512 PNG data URL for syncing with UI / Media Session lock screen.
     */
    async setArtworkImage(fileOrUrl, fitMode = this.artworkFitMode, switchToScene = true) {
        this.artworkFitMode = fitMode;

        const source = await this.decodeImageSource(fileOrUrl);
        if (!source) return null;

        if (this.customArtworkSource && typeof this.customArtworkSource.close === 'function') {
            this.customArtworkSource.close();
        }
        this.customArtworkSource = source;

        const pngDataUrl = this.applyNormalizedArtworkTexture(source, fitMode);
        if (switchToScene) {
            this.showScene('artwork', true);
        }
        return pngDataUrl;
    }

    setArtworkFitMode(fitMode) {
        if (fitMode !== 'cover' && fitMode !== 'contain') return null;
        this.artworkFitMode = fitMode;
        if (!this.customArtworkSource) return null;
        return this.applyNormalizedArtworkTexture(this.customArtworkSource, fitMode);
    }

    async decodeImageSource(fileOrUrl) {
        if (fileOrUrl instanceof Blob && typeof createImageBitmap === 'function') {
            try {
                return await createImageBitmap(fileOrUrl, { imageOrientation: 'from-image' });
            } catch (_) {
                // Fallback to HTMLImageElement below
            }
        }

        const isBlob = fileOrUrl instanceof Blob;
        const url = isBlob ? URL.createObjectURL(fileOrUrl) : fileOrUrl;

        return new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = async () => {
                try {
                    if (typeof img.decode === 'function') await img.decode();
                } catch (_) {}
                if (isBlob) URL.revokeObjectURL(url);
                resolve(img);
            };
            img.onerror = () => {
                if (isBlob) URL.revokeObjectURL(url);
                resolve(null);
            };
            img.src = url;
        });
    }

    applyNormalizedArtworkTexture(source, fitMode = 'cover') {
        const srcW = source.naturalWidth || source.width;
        const srcH = source.naturalHeight || source.height;
        if (!srcW || !srcH) return null;

        const maxTex = this.renderer?.capabilities?.maxTextureSize || 2048;
        const size = Math.min(1536, maxTex, Math.max(1024, Math.min(srcW, srcH)));

        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        // Dark backdrop for transparent PNGs or contain letterboxing
        ctx.fillStyle = '#080414';
        ctx.fillRect(0, 0, size, size);

        if (fitMode === 'contain') {
            const scale = Math.min(size / srcW, size / srcH);
            const dw = srcW * scale;
            const dh = srcH * scale;
            const dx = (size - dw) / 2;
            const dy = (size - dh) / 2;
            ctx.drawImage(source, 0, 0, srcW, srcH, dx, dy, dw, dh);
        } else {
            // Center-crop ('cover'): preserves exact 1:1 aspect ratio without stretching
            const cropSize = Math.min(srcW, srcH);
            const sx = (srcW - cropSize) / 2;
            const sy = (srcH - cropSize) / 2;
            ctx.drawImage(source, sx, sy, cropSize, cropSize, 0, 0, size, size);
        }

        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.generateMipmaps = true;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
        texture.needsUpdate = true;

        if (this.customArtworkTexture) {
            this.customArtworkTexture.dispose();
        }
        this.customArtworkTexture = texture;
        this.artDiscMat.map = texture;
        this.artDiscMat.needsUpdate = true;

        // Generate 512x512 PNG for Lock Screen Media Session metadata
        try {
            const previewCanvas = document.createElement('canvas');
            previewCanvas.width = 512;
            previewCanvas.height = 512;
            const pCtx = previewCanvas.getContext('2d');
            pCtx.imageSmoothingEnabled = true;
            pCtx.imageSmoothingQuality = 'high';
            pCtx.drawImage(canvas, 0, 0, 512, 512);
            return previewCanvas.toDataURL('image/png');
        } catch (_) {
            return null;
        }
    }

    resetClock() {
        this.clock.getDelta();
    }

    setMode(mode) {
        this.currentMode = mode;
        if (mode !== 'auto') {
            this.showScene(mode, true);
        }
    }

    showScene(sceneKey, triggerTransition = true) {
        const prevKey = this.activeSceneKey;
        const idx = this.availableScenes.indexOf(sceneKey);
        if (idx !== -1) this.sceneIndex = idx;

        // Avoid redundant transition when re-selecting the already active scene
        if (triggerTransition && prevKey === sceneKey && !this.isTransitioning) {
            if (this.onSceneSwitch) this.onSceneSwitch(sceneKey);
            return;
        }

        this.activeSceneKey = sceneKey;

        const isVor = sceneKey === 'vortex';
        const isDan = sceneKey === 'dancer';

        if (isDan) {
            this.activateDancerLayer();
        }

        const canCrossfade = Boolean(
            triggerTransition &&
            prevKey &&
            prevKey !== sceneKey &&
            this.transitionFromRT &&
            this.transitionToRT &&
            this.transitionMat
        );

        if (canCrossfade) {
            // If interrupting an in-progress crossfade, cleanly stop dancer if it was only the old outgoing scene
            if (this.isTransitioning && this.transitionFromKey === 'dancer' && prevKey !== 'dancer' && !isDan) {
                this.deactivateDancerLayer();
            }

            this.transitionFromKey = prevKey;
            this.transitionToKey = sceneKey;
            this.transitionProgress = 0;
            this.isTransitioning = true;

            // Preserve outgoing camera pose so outgoing scene never snaps at t=0
            this.transitionFromCamPos.copy(this.camera.position);
            this.transitionFromCamQuat.copy(this.camera.quaternion);

            // Prepare clean incoming camera pose
            if (isVor || isDan) {
                this.transitionToCamPos.set(0, 0, 700);
                this.transitionToCamQuat.identity();
                if (isVor) {
                    this.vortexGroup.position.set(0, 0, 0);
                    this.vortexGroup.rotation.set(0, 0, 0);
                }
            } else {
                this.transitionToCamPos.copy(this.camera.position);
                this.transitionToCamQuat.copy(this.camera.quaternion);
            }
            this.controls.enabled = false;

            this.transitionMat.uniforms.uFromLinear.value = this.getSceneLinearWeight(prevKey);
            this.transitionMat.uniforms.uToLinear.value = this.getSceneLinearWeight(sceneKey);
            this.transitionMat.uniforms.uProgress.value = 0.0;
        } else {
            // Immediate initial setup (no transition)
            this.isTransitioning = false;
            this.transitionFromKey = null;
            this.transitionToKey = null;
            this.setOnlyGroupVisible(sceneKey);

            if (!isDan) {
                this.deactivateDancerLayer();
            }

            if (isVor || isDan) {
                this.camera.position.set(0, 0, 700);
                this.controls.target.set(0, 0, 0);
                if (isVor) {
                    this.vortexGroup.position.set(0, 0, 0);
                    this.vortexGroup.rotation.set(0, 0, 0);
                }
                this.controls.enabled = false;
            } else {
                this.controls.enabled = true;
            }
        }

        if (triggerTransition) {
            const badge = document.getElementById('sceneBadge');
            if (badge && !document.body.classList.contains('ui-hidden')) {
                const names = {
                    galaxy: '🌌 GALAXY WARP',
                    universe: '🌠 UNIVERSE NEBULA',
                    vortex: '⚡ CYBER SOUND VORTEX',
                    artwork: '🖼️ PULSING ARTWORK',
                    dancer: '💃 RGB DANCER'
                };
                badge.textContent = names[sceneKey] || sceneKey.toUpperCase();
                badge.classList.add('show');
                clearTimeout(this.sceneBadgeTimer);
                this.sceneBadgeTimer = setTimeout(() => badge.classList.remove('show'), 2200);
            }
        }

        if (this.onSceneSwitch) this.onSceneSwitch(sceneKey);
    }

    nextScene() {
        this.sceneIndex = (this.sceneIndex + 1) % this.availableScenes.length;
        this.showScene(this.availableScenes[this.sceneIndex], true);
    }

    onBeatDrop() {
        this.shakeIntensity = 18.0;
        this.dancerBeatKick = 1.0;
        this.dancerKickDir *= -1;
        this.dropCount++;
        // If in auto mode and after every 4 heavy drops, trigger smooth scene change (avoid interrupting active crossfade)
        if (this.currentMode === 'auto' && !this.isTransitioning && this.dropCount % 4 === 0) {
            this.nextScene();
        }
    }

    onResize() {
        const w = window.innerWidth;
        const h = window.innerHeight;
        this.isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || w <= 768;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.isMobile ? 1.5 : 2));
        this.updateDancerQuadSize();

        if (this.transitionFromRT && this.transitionToRT) {
            const size = this.getTransitionRTSize();
            this.transitionFromRT.setSize(size.w, size.h);
            this.transitionToRT.setSize(size.w, size.h);
        }
    }

    updateSceneByKey(sceneKey, delta, time, bass, mid, high) {
        if (sceneKey === 'galaxy') {
            const rotSpeed = 0.001 + bass * 0.008;
            this.galaxyStars.rotation.y += rotSpeed;
            this.galaxyStars.rotation.x += rotSpeed * 0.3;

            const scale = 1.0 + bass * 0.65;
            this.galaxyStars.scale.set(scale, scale, scale);

            if (this.galaxyCore) {
                this.galaxyCore.rotation.y -= 0.015;
                this.galaxyCore.rotation.x += 0.008;
                const cScale = 1.0 + bass * 1.6;
                this.galaxyCore.scale.set(cScale, cScale, cScale);
            }
            if (this.galaxyInnerCore) {
                this.galaxyInnerCore.rotation.y += 0.025;
                this.galaxyInnerCore.rotation.z -= 0.015;
                const inScale = 1.0 + bass * 2.0;
                this.galaxyInnerCore.scale.set(inScale, inScale, inScale);
            }

            this.galaxyGroup.rotation.x = this.mouseY * 0.25;
            this.galaxyGroup.rotation.y = this.mouseX * 0.25;
        } else if (sceneKey === 'universe') {
            if (this.universeBgMat) {
                this.universeBgMat.uniforms.uTime.value = time;
                this.universeBgMat.uniforms.uBass.value = bass;
            }
            if (this.universeStarsMat) {
                this.universeStarsMat.uniforms.uTime.value = time;
                this.universeStarsMat.uniforms.uBass.value = bass;
            }
            this.universeStars.rotation.y += 0.0006 + bass * 0.002;
            this.universeGroup.rotation.x = this.mouseY * 0.15;
            this.universeGroup.rotation.y = this.mouseX * 0.15;
        } else if (sceneKey === 'vortex') {
            this.vortexGroup.position.set(0, 0, 0);
            this.vortexGroup.rotation.x = 0;
            this.vortexGroup.rotation.y = 0;

            if (this.vortexStars) {
                this.vortexStars.rotation.y += 0.0008 + bass * 0.002;
                this.vortexStars.rotation.x += 0.0004;
                const sScale = 1.0 + bass * 0.12;
                this.vortexStars.scale.set(sScale, sScale, sScale);
            }

            if (this.audio.frequencyData) {
                const freq = this.audio.frequencyData;
                for (let i = 0; i < this.vortexBars.length; i++) {
                    const bar = this.vortexBars[i];
                    const val = freq[i % freq.length] / 255;
                    const hScale = Math.max(0.25, val * 5.5 + bass * 2.2);
                    bar.scale.y = hScale;
                }
            }
            for (let r = 0; r < this.tunnelRings.length; r++) {
                const ring = this.tunnelRings[r];
                ring.rotation.z += (r % 2 === 0 ? 1 : -1) * (0.012 + bass * 0.035);
                const s = 1.0 + bass * 0.35;
                ring.scale.set(s, s, s);
            }
            this.vortexGroup.rotation.z += 0.004;
        } else if (sceneKey === 'artwork') {
            const artScale = 1.0 + Math.pow(bass, 1.4) * 0.45;
            this.artDisc.scale.set(artScale, artScale, artScale);

            if (this.artHaloInner) {
                const sIn = 1.0 + bass * 0.65;
                this.artHaloInner.scale.set(sIn, sIn, sIn);
                this.artHaloInner.rotation.z += 0.018 + high * 0.04;
            }
            if (this.artHaloMid) {
                const sMid = 1.0 + bass * 0.85;
                this.artHaloMid.scale.set(sMid, sMid, sMid);
                this.artHaloMid.rotation.z -= 0.022 + high * 0.05;
            }
            if (this.artHaloOuter) {
                const sOut = 1.0 + bass * 1.05;
                this.artHaloOuter.scale.set(sOut, sOut, sOut);
                this.artHaloOuter.rotation.z += 0.028 + mid * 0.04;
            }

            if (this.artRadialBars && this.audio.frequencyData) {
                const freq = this.audio.frequencyData;
                const num = this.artRadialBars.length;
                const half = num / 2;
                for (let i = 0; i < num; i++) {
                    const bar = this.artRadialBars[i];
                    const distFromCenter = Math.abs(i - half) / half;
                    const fIdx = Math.floor(distFromCenter * (freq.length * 0.7));
                    const val = (freq[fIdx] || 0) / 255;
                    const scaleY = Math.max(0.18, val * 6.5 + bass * 2.8);
                    bar.scale.y = scaleY;
                }
            }

            if (this.artParticles) {
                this.artParticles.rotation.z += 0.003 + mid * 0.012;
                this.artParticles.rotation.x += 0.001;
                const pScale = 1.0 + bass * 0.35;
                this.artParticles.scale.set(pScale, pScale, pScale);
            }

            this.artworkGroup.rotation.x = this.mouseY * 0.2;
            this.artworkGroup.rotation.y = this.mouseX * 0.2;
        } else if (sceneKey === 'dancer') {
            this.captureDancerFrame(delta);

            const safeDelta = Math.min(delta, 0.05);
            this.dancerCenterX += (this.dancerRawCenterX - this.dancerCenterX) * 0.16;
            this.dancerCenterY += (this.dancerRawCenterY - this.dancerCenterY) * 0.16;
            this.dancerSwayX += (this.dancerRawSwayX - this.dancerSwayX) * 0.14;
            this.dancerSwayY += (this.dancerRawSwayY - this.dancerSwayY) * 0.14;
            this.dancerMotionSmooth += (this.dancerRawMotion - this.dancerMotionSmooth) * 0.18;

            this.dancerWavePhase += safeDelta * (0.28 + this.dancerMotionSmooth * 1.75 + bass * 0.5);
            this.dancerSwayAccumX += this.dancerSwayX * safeDelta * 0.85;
            this.dancerSwayAccumY += this.dancerSwayY * safeDelta * 0.85;

            this.dancerCurrentX += (this.dancerTargetX - this.dancerCurrentX) * 0.1;
            this.dancerBeatKick *= 0.88;

            if (this.dancerQuadMat) {
                const u = this.dancerQuadMat.uniforms;
                const maxUvShift = 0.13;
                const mouseShift = this.dancerCurrentX * maxUvShift;
                const audioWave = this.audio.isPlaying ? Math.sin(time * 2.0) * (bass * 0.032 + mid * 0.012) : 0;
                const beatShift = audioWave + this.dancerKickDir * this.dancerBeatKick * 0.04;
                const verticalSplit = this.dancerBeatKick * 0.012;
                const beatScale = 1.0 + bass * 0.06 + this.dancerBeatKick * 0.045;

                u.uTime.value = time;
                u.uWavePhase.value = this.dancerWavePhase;
                u.uScale.value = beatScale;
                u.uOffsetRed.value.set(mouseShift + beatShift, -verticalSplit);
                u.uOffsetGreen.value.set(mouseShift * 0.6 - beatShift * 0.3, 0);
                u.uOffsetBlue.value.set(mouseShift * 0.4 - beatShift * 0.85, verticalSplit);
                u.uDancerCenter.value.set(this.dancerCenterX, this.dancerCenterY);
                u.uDancerSway.value.set(this.dancerSwayX, this.dancerSwayY);
                u.uDancerSwayAccum.value.set(this.dancerSwayAccumX, this.dancerSwayAccumY);
                u.uDancerMotion.value = this.dancerMotionSmooth;
                u.uBass.value = bass;
                u.uMid.value = mid;
                u.uBeatKick.value = this.dancerBeatKick;
            }
        }
    }

    render() {
        const delta = this.clock.getDelta();
        const time = this.clock.getElapsedTime();

        // Smooth mouse parallax
        this.mouseX += (this.targetMouseX - this.mouseX) * 0.05;
        this.mouseY += (this.targetMouseY - this.mouseY) * 0.05;

        const bass = this.audio.bassEnergy;
        const mid = this.audio.midEnergy;
        const high = this.audio.highEnergy;

        // Auto-Director scene switcher timer (paused while crossfade is running)
        if (this.currentMode === 'auto' && this.audio.isPlaying && !this.isTransitioning) {
            this.autoDirectorTimer += delta;
            if (this.autoDirectorTimer >= this.sceneDuration) {
                this.autoDirectorTimer = 0;
                this.nextScene();
            }
        }

        // Camera Shake decay
        if (this.shakeIntensity > 0.01) {
            if (!this.isTransitioning && this.activeSceneKey !== 'dancer') {
                this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
                this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity;
            }
            this.shakeIntensity *= 0.88;
        }

        // Smooth GPU Crossfade Render Path (renders both outgoing & incoming scenes and blends cleanly)
        if (this.isTransitioning && this.transitionFromKey && this.transitionToKey) {
            const safeDelta = Math.min(delta, 0.05);
            this.transitionProgress = Math.min(1.0, this.transitionProgress + safeDelta / this.transitionDuration);

            // Animate both scenes live during the dissolve
            this.updateSceneByKey(this.transitionFromKey, delta, time, bass, mid, high);
            this.updateSceneByKey(this.transitionToKey, delta, time, bass, mid, high);

            // 1. Render outgoing scene into transitionFromRT with its exact camera pose
            this.setOnlyGroupVisible(this.transitionFromKey);
            this.camera.position.copy(this.transitionFromCamPos);
            this.camera.quaternion.copy(this.transitionFromCamQuat);
            if (this.transitionFromKey === 'dancer' || this.transitionFromKey === 'vortex') {
                this.camera.position.set(0, 0, 700);
                this.camera.lookAt(0, 0, 0);
            }
            this.renderer.setRenderTarget(this.transitionFromRT);
            this.renderer.render(this.scene, this.camera);

            // 2. Render incoming scene into transitionToRT with its exact camera pose
            this.setOnlyGroupVisible(this.transitionToKey);
            this.camera.position.copy(this.transitionToCamPos);
            this.camera.quaternion.copy(this.transitionToCamQuat);
            if (this.transitionToKey === 'dancer' || this.transitionToKey === 'vortex') {
                this.camera.position.set(0, 0, 700);
                this.camera.lookAt(0, 0, 0);
            }
            this.renderer.setRenderTarget(this.transitionToRT);
            this.renderer.render(this.scene, this.camera);

            // 3. Composite silky cross-dissolve onto screen framebuffer
            this.renderer.setRenderTarget(null);
            this.transitionMat.uniforms.uProgress.value = this.transitionProgress;
            this.renderer.render(this.transitionScene, this.transitionCamera);

            if (this.transitionProgress >= 1.0) {
                this.finishTransition();
            }
            return;
        }

        // Standard Single-Scene Render Path (zero extra RT overhead when not transitioning)
        if (this.activeSceneKey === 'dancer') {
            this.camera.position.x *= 0.82;
            this.camera.position.y *= 0.82;
            this.camera.position.z = 700;
            this.camera.lookAt(0, 0, 0);
        }

        this.updateSceneByKey(this.activeSceneKey, delta, time, bass, mid, high);

        this.controls.update();
        this.renderer.render(this.scene, this.camera);
    }
}
