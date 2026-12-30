/**
 * VIDEO RECORDER MODULE
 * Captures 60 FPS full-color sRGB composited video synchronized with Web Audio stream.
 * Uses an opaque (alpha: false) even-dimension Full HD compositor canvas so all WebGL
 * AdditiveBlending neon colors and subtle ambient glow are preserved accurately.
 */

export class VideoRecorder {
    constructor(canvas, audioManager) {
        this.canvas = canvas;
        this.audio = audioManager;
        this.mediaRecorder = null;
        this.recordedChunks = [];
        this.isRecording = false;
        this.startTime = 0;
        this.timerInterval = null;

        // Dedicated opaque sRGB compositor canvas for faithful color capture
        this.recordCanvas = document.createElement('canvas');
        this.recordCtx = null;
        this.recordStream = null;
        this.glowOverlayCanvas = null;

        this.onStart = null;
        this.onStop = null;
        this.onTick = null;
    }

    initRecordCanvas() {
        const srcW = this.canvas.width || window.innerWidth;
        const srcH = this.canvas.height || window.innerHeight;
        const aspect = srcW / Math.max(1, srcH);

        // Cap max side at 1920px (Full HD) so bitrate concentrates on crisp neon detail
        const maxSide = 1920;
        let targetW = srcW;
        let targetH = srcH;

        if (targetW >= targetH && targetW > maxSide) {
            targetW = maxSide;
            targetH = targetW / aspect;
        } else if (targetH > targetW && targetH > maxSide) {
            targetH = maxSide;
            targetW = targetH * aspect;
        }

        // Video encoders (YUV 4:2:0) require strictly even dimensions
        const evenW = Math.max(2, Math.floor(targetW / 2) * 2);
        const evenH = Math.max(2, Math.floor(targetH / 2) * 2);

        this.recordCanvas.width = evenW;
        this.recordCanvas.height = evenH;

        try {
            this.recordCtx = this.recordCanvas.getContext('2d', {
                alpha: false,
                colorSpace: 'srgb'
            });
        } catch (_) {
            this.recordCtx = this.recordCanvas.getContext('2d', { alpha: false });
        }

        this.buildGlowOverlay(evenW, evenH);
    }

    buildGlowOverlay(w, h) {
        const glow = document.createElement('canvas');
        glow.width = w;
        glow.height = h;
        const gCtx = glow.getContext('2d');
        const maxDim = Math.max(w, h);

        const drawRadial = (cx, cy, r, color) => {
            const grad = gCtx.createRadialGradient(cx, cy, 0, cx, cy, r);
            grad.addColorStop(0, color);
            grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
            gCtx.fillStyle = grad;
            gCtx.fillRect(0, 0, w, h);
        };

        drawRadial(w * 0.5, h * 0.55, maxDim * 0.55, 'rgba(0, 240, 255, 0.06)');
        drawRadial(w * 0.2, h * 0.8, maxDim * 0.45, 'rgba(255, 0, 123, 0.06)');
        drawRadial(w * 0.8, h * 0.2, maxDim * 0.45, 'rgba(157, 78, 221, 0.07)');

        this.glowOverlayCanvas = glow;
    }

    /**
     * Must be called synchronously inside requestAnimationFrame right after WebGL render().
     */
    captureFrame() {
        if (!this.isRecording || !this.recordCtx) return;

        const w = this.recordCanvas.width;
        const h = this.recordCanvas.height;
        const ctx = this.recordCtx;

        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = '#020308';
        ctx.fillRect(0, 0, w, h);

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(this.canvas, 0, 0, w, h);

        if (this.glowOverlayCanvas) {
            ctx.globalCompositeOperation = 'screen';
            ctx.drawImage(this.glowOverlayCanvas, 0, 0, w, h);
            ctx.globalCompositeOperation = 'source-over';
        }
    }

    start() {
        if (this.isRecording) return;
        this.audio.init();

        this.initRecordCanvas();
        this.isRecording = true;

        // Paint an immediate valid opaque frame before capturing stream
        this.captureFrame();

        // 1. Capture Compositor Canvas Video Stream at 60 FPS
        this.recordStream = this.recordCanvas.captureStream(60);

        // 2. Combine Video & Web Audio Tracks
        const combinedStream = new MediaStream();
        this.recordStream.getVideoTracks().forEach(track => combinedStream.addTrack(track));
        if (this.audio.mediaStreamDest?.stream) {
            this.audio.mediaStreamDest.stream.getAudioTracks().forEach(track => combinedStream.addTrack(track));
        }

        // Prefer high-color-fidelity profiles (H.264 High Profile / VP9)
        const mimeTypes = [
            'video/mp4;codecs=avc1.640032,mp4a.40.2',
            'video/webm;codecs=vp9,opus',
            'video/mp4;codecs=avc1.4d402a,mp4a.40.2',
            'video/mp4;codecs=avc1,mp4a.40.2',
            'video/webm;codecs=vp8,opus',
            'video/webm'
        ];

        let selectedMimeType = '';
        for (const mime of mimeTypes) {
            if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
                selectedMimeType = mime;
                break;
            }
        }

        const options = {
            mimeType: selectedMimeType || undefined,
            videoBitsPerSecond: 20000000, // 20 Mbps Full HD 60 FPS for rich neon particles
            audioBitsPerSecond: 192000    // 192 kbps crisp stereo audio
        };

        try {
            this.mediaRecorder = new MediaRecorder(combinedStream, options);
        } catch (_) {
            try {
                this.mediaRecorder = new MediaRecorder(combinedStream, {
                    mimeType: selectedMimeType || undefined,
                    videoBitsPerSecond: 16000000
                });
            } catch (_) {
                this.mediaRecorder = new MediaRecorder(combinedStream);
            }
        }

        this.recordedChunks = [];
        this.mediaRecorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) {
                this.recordedChunks.push(e.data);
            }
        };

        this.mediaRecorder.onstop = () => {
            this.cleanupVideoTracks();
            this.downloadVideo();
            if (this.onStop) this.onStop();
        };

        this.mediaRecorder.start(1000);
        this.startTime = Date.now();

        this.timerInterval = setInterval(() => {
            const elapsedMs = Date.now() - this.startTime;
            if (this.onTick) this.onTick(elapsedMs);
        }, 200);

        if (this.onStart) this.onStart();

        if (!this.audio.isPlaying) {
            this.audio.play();
        }
    }

    cleanupVideoTracks() {
        if (this.recordStream) {
            this.recordStream.getVideoTracks().forEach(track => track.stop());
            this.recordStream = null;
        }
    }

    stop() {
        if (!this.isRecording) return;
        clearInterval(this.timerInterval);
        this.isRecording = false;
        if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
            this.mediaRecorder.stop();
        } else {
            this.cleanupVideoTracks();
        }
    }

    downloadVideo() {
        if (this.recordedChunks.length === 0) return;
        const mimeType = this.mediaRecorder?.mimeType || 'video/webm';
        const blob = new Blob(this.recordedChunks, { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.style.display = 'none';
        a.href = url;
        const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        a.download = `music-video-${timestamp}.${ext}`;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }, 1000);
    }
}
