/**
 * AUDIO MANAGER & BEAT DETECTOR ENGINE
 * Powered by HTML5 Audio streaming + Web Audio API AnalyserNode.
 * Supports continuous circular playlist looping, shuffle/repeat modes,
 * mobile background playback (iOS/Android), and Media Session API lock-screen controls.
 */

export class AudioManager {
    constructor() {
        this.ctx = null;
        this.analyser = null;
        this.gainNode = null;
        this.mediaStreamDest = null;
        this.audioElement = null;
        this.mediaElementSource = null;

        this.playlist = [];
        this.currentIndex = 0;
        this.isPlaying = false;
        this.duration = 0;
        this.volume = 0.8;

        // Playback modes & track switching guards
        this.repeatMode = 'all'; // 'all' (circular playlist loop) | 'one' (single track loop)
        this.isShuffle = false;
        this.isSwitchingTrack = false;
        this.loadRequestId = 0;
        this.activeObjectUrl = null;
        this.consecutiveErrors = 0;

        // Media Session state
        this.mediaSessionArtworkUrl = null;
        this.lastPositionSyncTime = 0;

        // Frequency analysis
        this.fftSize = 512;
        this.frequencyData = null;
        this.timeDomainData = null;

        // Beat Detection state
        this.bassEnergy = 0;
        this.midEnergy = 0;
        this.highEnergy = 0;
        this.overallEnergy = 0;
        this.beatHistory = new Float32Array(30);
        this.historyIndex = 0;
        this.isBeat = false;
        this.beatThreshold = 1.25;
        this.beatHoldFrames = 0;

        // Event callbacks
        this.onTrackChange = null;
        this.onPlayStateChange = null;
        this.onTimeUpdate = null;
        this.onBeat = null;
        this.onRepeatChange = null;
        this.onShuffleChange = null;

        this.initDemoTracks();
        this.initAudioElement();
        this.initMediaSession();
        this.bindVisibilityRecovery();
    }

    initAudioElement() {
        if (this.audioElement) return;
        this.audioElement = document.getElementById('audioElement');
        if (!this.audioElement) {
            this.audioElement = new Audio();
            this.audioElement.id = 'audioElement';
            document.body.appendChild(this.audioElement);
        }

        this.audioElement.preload = 'auto';
        this.audioElement.crossOrigin = 'anonymous';
        this.audioElement.volume = this.volume;
        this.audioElement.setAttribute('playsinline', '');
        this.audioElement.setAttribute('webkit-playsinline', '');

        this.audioElement.addEventListener('timeupdate', () => {
            const current = this.getCurrentTime();
            const total = this.getDuration();
            if (this.onTimeUpdate) {
                this.onTimeUpdate(current, total);
            }
            const now = Date.now();
            if (this.isPlaying && now - this.lastPositionSyncTime > 5000) {
                this.updateMediaSessionPosition();
            }
        });

        this.audioElement.addEventListener('loadedmetadata', () => {
            this.duration = this.audioElement.duration || 0;
            if (this.playlist[this.currentIndex]) {
                this.playlist[this.currentIndex].duration = this.duration;
            }
            if (this.onTimeUpdate) {
                this.onTimeUpdate(this.getCurrentTime(), this.duration);
            }
            this.updateMediaSessionPosition();
        });

        this.audioElement.addEventListener('ended', () => {
            this.handleTrackEnded();
        });

        this.audioElement.addEventListener('play', () => {
            this.isSwitchingTrack = false;
            this.isPlaying = true;
            this.consecutiveErrors = 0;
            this.updateMediaSessionPlaybackState('playing');
            this.updateMediaSessionPosition();
            if (this.onPlayStateChange) this.onPlayStateChange(true);
        });

        this.audioElement.addEventListener('pause', () => {
            // Browser fires `pause` right before `ended` and during src reload.
            // Ignore transient pauses during seamless track transitions.
            if (this.isSwitchingTrack || this.audioElement.ended) return;
            this.isPlaying = false;
            this.updateMediaSessionPlaybackState('paused');
            this.updateMediaSessionPosition();
            if (this.onPlayStateChange) this.onPlayStateChange(false);
        });

        this.audioElement.addEventListener('error', (e) => {
            console.warn('Audio element error:', e);
            this.consecutiveErrors++;
            if ((this.isPlaying || this.isSwitchingTrack) && this.playlist.length > 1 && this.consecutiveErrors < this.playlist.length) {
                this.next(true);
            } else {
                this.isSwitchingTrack = false;
            }
        });
    }

    init() {
        this.initAudioElement();

        // Hint iOS Safari 17+ that this app is a continuous music player
        if ('audioSession' in navigator) {
            try {
                navigator.audioSession.type = 'playback';
            } catch (_) {}
        }

        if (this.ctx) return;

        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;

        this.ctx = new AudioCtx();

        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = this.fftSize;
        this.analyser.smoothingTimeConstant = 0.82;

        // Keep gain at 1.0 and control volume via audioElement.volume to avoid double attenuation
        this.gainNode = this.ctx.createGain();
        this.gainNode.gain.value = 1.0;

        this.mediaStreamDest = this.ctx.createMediaStreamDestination();

        try {
            this.mediaElementSource = this.ctx.createMediaElementSource(this.audioElement);
            this.mediaElementSource.connect(this.analyser);
        } catch (e) {
            console.warn('createMediaElementSource note:', e);
        }

        this.analyser.connect(this.gainNode);
        this.gainNode.connect(this.ctx.destination);
        if (this.mediaStreamDest) {
            this.gainNode.connect(this.mediaStreamDest);
        }

        this.frequencyData = new Uint8Array(this.analyser.frequencyBinCount);
        this.timeDomainData = new Uint8Array(this.analyser.frequencyBinCount);
    }

    bindVisibilityRecovery() {
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden && this.isPlaying) {
                if (this.ctx && this.ctx.state === 'suspended') {
                    this.ctx.resume().catch(() => {});
                }
                this.updateMediaSessionPosition();
            }
        });
    }

    /**
     * Unlock Web Audio context for mobile devices (iOS Safari / Android Chrome)
     */
    unlockAudio() {
        this.init();
        if (this.ctx && this.ctx.state === 'suspended' && !document.hidden) {
            this.ctx.resume().catch(() => {});
        }
    }

    /**
     * Generate a crisp 512x512 PNG default cover for Lock Screen Media Session
     */
    getDefaultArtworkDataUrl() {
        if (this._defaultArtworkUrl) return this._defaultArtworkUrl;
        try {
            const c = document.createElement('canvas');
            c.width = 512;
            c.height = 512;
            const ctx = c.getContext('2d');

            const bg = ctx.createLinearGradient(0, 0, 512, 512);
            bg.addColorStop(0, '#1c1042');
            bg.addColorStop(0.5, '#3b1566');
            bg.addColorStop(1, '#091a3a');
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, 512, 512);

            const glow1 = ctx.createRadialGradient(160, 170, 10, 160, 170, 250);
            glow1.addColorStop(0, 'rgba(255, 80, 170, 0.65)');
            glow1.addColorStop(1, 'rgba(255, 80, 170, 0)');
            ctx.fillStyle = glow1;
            ctx.fillRect(0, 0, 512, 512);

            const glow2 = ctx.createRadialGradient(360, 340, 10, 360, 340, 260);
            glow2.addColorStop(0, 'rgba(0, 240, 255, 0.55)');
            glow2.addColorStop(1, 'rgba(0, 240, 255, 0)');
            ctx.fillStyle = glow2;
            ctx.fillRect(0, 0, 512, 512);

            // Subtle vinyl / cosmic rings
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
            ctx.lineWidth = 3;
            [95, 145, 195].forEach(r => {
                ctx.beginPath();
                ctx.arc(256, 256, r, 0, Math.PI * 2);
                ctx.stroke();
            });

            ctx.fillStyle = '#ffffff';
            ctx.font = '800 42px Inter, -apple-system, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('НАСОЛОДА', 256, 256);

            this._defaultArtworkUrl = c.toDataURL('image/png');
            return this._defaultArtworkUrl;
        } catch (_) {
            return '';
        }
    }

    initMediaSession() {
        if (!('mediaSession' in navigator)) return;

        const safeHandler = (action, fn) => {
            try {
                navigator.mediaSession.setActionHandler(action, fn);
            } catch (_) {}
        };

        safeHandler('play', () => this.play());
        safeHandler('pause', () => this.pause());
        safeHandler('previoustrack', () => this.prev(true));
        safeHandler('nexttrack', () => this.next(true));
        safeHandler('seekto', (details) => {
            if (details && typeof details.seekTime === 'number') {
                this.seek(details.seekTime);
            }
        });
        safeHandler('seekbackward', (details) => {
            const offset = (details && details.seekOffset) || 10;
            this.seek(Math.max(0, this.getCurrentTime() - offset));
        });
        safeHandler('seekforward', (details) => {
            const offset = (details && details.seekOffset) || 10;
            this.seek(Math.min(this.getDuration(), this.getCurrentTime() + offset));
        });
    }

    setMediaSessionArtwork(pngDataUrl) {
        this.mediaSessionArtworkUrl = pngDataUrl || null;
        this.updateMediaSessionMetadata();
    }

    updateMediaSessionMetadata() {
        if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
        const track = this.playlist[this.currentIndex];
        if (!track) return;

        const artworkSrc = this.mediaSessionArtworkUrl || this.getDefaultArtworkDataUrl();
        const artwork = artworkSrc
            ? [{ src: artworkSrc, sizes: '512x512', type: 'image/png' }]
            : [];

        try {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: track.title || 'Без назви',
                artist: track.artist || 'НАСОЛОДА',
                album: 'НАСОЛОДА',
                artwork
            });
        } catch (_) {}
    }

    updateMediaSessionPlaybackState(state) {
        if (!('mediaSession' in navigator)) return;
        try {
            navigator.mediaSession.playbackState = state;
        } catch (_) {}
    }

    updateMediaSessionPosition() {
        if (!('mediaSession' in navigator) || typeof navigator.mediaSession.setPositionState !== 'function') return;
        const duration = this.getDuration();
        const position = this.getCurrentTime();
        if (!Number.isFinite(duration) || duration <= 0) return;

        const clampedPos = Math.max(0, Math.min(position, duration));
        try {
            navigator.mediaSession.setPositionState({
                duration,
                playbackRate: this.audioElement?.playbackRate || 1,
                position: clampedPos
            });
            this.lastPositionSyncTime = Date.now();
        } catch (_) {}
    }

    /**
     * Default playlist with direct local paths
     */
    initDemoTracks() {
        this.playlist = [
            {
                id: 'track-lynnic-maze',
                title: 'Maze Of Memories',
                artist: 'Lynnic ft. Itsarius',
                url: 'audio/Lynnic Maze Of Memories Ft Itsarius.mp3'
            },
            {
                id: 'track-reflekt-need-to-feel-loved',
                title: 'Need To Feel Loved',
                artist: 'Reflekt (Adam K)',
                url: 'audio/Reflekt Need To Feel Loved (Adam K.mp3'
            },
            {
                id: 'track-dj-vtch',
                title: 'Король Своєї Долі',
                artist: 'Dj Vtch',
                url: 'audio/Dj Vtch Король Своєї Долі.mp3'
            },
            {
                id: 'track-alan-walker',
                title: 'Faded',
                artist: 'Alan Walker',
                url: 'audio/1760090903_alan-walker-faded.mp3'
            },
            {
                id: 'track-cut-off',
                title: 'Lonely',
                artist: 'Cut Off',
                url: 'audio/1763640907_cut-off-lonely.mp3'
            },
            {
                id: 'track-iyeoka',
                title: 'Simply Falling',
                artist: 'Iyeoka',
                url: 'audio/Iyeoka - Simply Falling.mp3'
            },
            {
                id: 'track-acdc',
                title: 'Thunderstruck',
                artist: 'AC/DC',
                url: 'audio/acdc_-_thunderstruck.mp3'
            },
            {
                id: 'track-bad-boys-blue',
                title: "You're a Woman",
                artist: 'Bad Boys Blue',
                url: "audio/bad_boys_blue_-_youre_a_woman_-_80-e_(z3.fm).mp3"
            }
        ];
    }

    toggleRepeat() {
        this.repeatMode = this.repeatMode === 'all' ? 'one' : 'all';
        if (this.onRepeatChange) this.onRepeatChange(this.repeatMode);
        return this.repeatMode;
    }

    toggleShuffle() {
        this.isShuffle = !this.isShuffle;
        if (this.onShuffleChange) this.onShuffleChange(this.isShuffle);
        return this.isShuffle;
    }

    revokeActiveObjectUrl() {
        if (this.activeObjectUrl) {
            URL.revokeObjectURL(this.activeObjectUrl);
            this.activeObjectUrl = null;
        }
    }

    removeTrack(index) {
        if (index < 0 || index >= this.playlist.length) return null;

        const isCurrent = index === this.currentIndex;
        const wasPlaying = this.isPlaying;
        const removedTrack = this.playlist.splice(index, 1)[0];

        if (this.playlist.length === 0) {
            this.isSwitchingTrack = false;
            this.pause();
            this.revokeActiveObjectUrl();
            if (this.audioElement) this.audioElement.src = '';
            this.duration = 0;
            this.currentIndex = 0;
            if (this.onTrackChange) {
                this.onTrackChange({ title: 'Плейлист порожній', artist: 'Додайте аудіофайли' }, 0);
            }
            if (this.onTimeUpdate) this.onTimeUpdate(0, 0);
            return removedTrack;
        }

        if (index < this.currentIndex) {
            this.currentIndex--;
        } else if (isCurrent) {
            if (this.currentIndex >= this.playlist.length) {
                this.currentIndex = 0;
            }
            this.switchToTrack(this.currentIndex, wasPlaying);
        }

        return removedTrack;
    }

    async loadTrack(index) {
        if (index < 0 || index >= this.playlist.length) return;
        this.initAudioElement();

        this.currentIndex = index;
        const track = this.playlist[index];

        this.revokeActiveObjectUrl();

        if (track.file) {
            this.activeObjectUrl = URL.createObjectURL(track.file);
            this.audioElement.src = this.activeObjectUrl;
        } else if (track.url) {
            this.audioElement.src = encodeURI(track.url);
        }

        this.audioElement.load();
        this.updateMediaSessionMetadata();

        if (this.onTrackChange) this.onTrackChange(track, index);
    }

    async switchToTrack(index, shouldPlay) {
        if (index < 0 || index >= this.playlist.length) return;
        const reqId = ++this.loadRequestId;
        this.isSwitchingTrack = Boolean(shouldPlay);

        await this.loadTrack(index);
        if (reqId !== this.loadRequestId) return;

        if (shouldPlay) {
            await this.play(reqId);
        } else {
            this.isSwitchingTrack = false;
        }
    }

    async play(expectedReqId = null) {
        if (this.playlist.length === 0) return;

        // Initialize audio context only if not hidden or already created;
        // NEVER await ctx.resume() before audioElement.play(), because on mobile
        // locked screens ctx.resume() stays pending and blocks background playback.
        if (!document.hidden || this.ctx) {
            this.unlockAudio();
        } else {
            this.initAudioElement();
        }

        const track = this.playlist[this.currentIndex];
        if (!track) return;

        if (!this.audioElement.src || this.audioElement.src === '' || this.audioElement.src === window.location.href) {
            await this.loadTrack(this.currentIndex);
        }

        if (expectedReqId !== null && expectedReqId !== this.loadRequestId) return;

        try {
            await this.audioElement.play();
            this.isSwitchingTrack = false;
            this.isPlaying = true;
            this.updateMediaSessionPlaybackState('playing');
            this.updateMediaSessionPosition();
            if (this.onPlayStateChange) this.onPlayStateChange(true);
        } catch (err) {
            if (err && err.name === 'AbortError') return;
            this.isSwitchingTrack = false;
            console.warn('Audio play request prevented or pending user interaction:', err);
        }
    }

    pause() {
        this.isSwitchingTrack = false;
        if (this.audioElement) {
            this.audioElement.pause();
        }
        this.isPlaying = false;
        this.updateMediaSessionPlaybackState('paused');
        this.updateMediaSessionPosition();
        if (this.onPlayStateChange) this.onPlayStateChange(false);
    }

    togglePlay() {
        if (this.isPlaying) {
            this.pause();
        } else {
            this.play();
        }
    }

    seek(timeSeconds) {
        if (!this.audioElement) return;
        const dur = this.getDuration();
        const clamped = Math.max(0, Math.min(timeSeconds, dur > 0 ? dur : timeSeconds));
        this.audioElement.currentTime = clamped;
        if (this.onTimeUpdate) this.onTimeUpdate(clamped, dur);
        this.updateMediaSessionPosition();
    }

    setVolume(val) {
        const clamped = Math.max(0, Math.min(1, Number(val)));
        this.volume = clamped;
        if (this.audioElement) {
            this.audioElement.volume = clamped;
        }
    }

    handleTrackEnded() {
        if (this.playlist.length === 0) return;

        if (this.repeatMode === 'one' || this.playlist.length === 1) {
            this.isSwitchingTrack = true;
            this.audioElement.currentTime = 0;
            this.play();
            return;
        }

        // Always force continuous playback into the next track (wrapping back to 0)
        this.next(true);
    }

    getNextIndex() {
        const len = this.playlist.length;
        if (len <= 1) return 0;

        if (this.isShuffle) {
            let nextIdx = this.currentIndex;
            for (let tries = 0; tries < 6 && nextIdx === this.currentIndex; tries++) {
                nextIdx = Math.floor(Math.random() * len);
            }
            if (nextIdx === this.currentIndex) {
                nextIdx = (this.currentIndex + 1) % len;
            }
            return nextIdx;
        }

        return (this.currentIndex + 1) % len;
    }

    next(forcePlay = null) {
        if (this.playlist.length === 0) return;
        const shouldPlay = forcePlay !== null ? forcePlay : this.isPlaying;
        const nextIdx = this.getNextIndex();
        this.switchToTrack(nextIdx, shouldPlay);
    }

    prev(forcePlay = null) {
        if (this.playlist.length === 0) return;
        if (this.getCurrentTime() > 3 && forcePlay !== true) {
            this.seek(0);
            return;
        }
        const shouldPlay = forcePlay !== null ? forcePlay : this.isPlaying;
        const prevIdx = (this.currentIndex - 1 + this.playlist.length) % this.playlist.length;
        this.switchToTrack(prevIdx, shouldPlay);
    }

    getCurrentTime() {
        return this.audioElement ? this.audioElement.currentTime : 0;
    }

    getDuration() {
        if (this.audioElement && this.audioElement.duration && !isNaN(this.audioElement.duration)) {
            return this.audioElement.duration;
        }
        if (this.playlist[this.currentIndex] && this.playlist[this.currentIndex].duration) {
            return this.playlist[this.currentIndex].duration;
        }
        return 0;
    }

    async addFiles(files) {
        const newTracks = [];
        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            const name = file.name.replace(/\.[^/.]+$/, '');
            const track = {
                id: 'custom-' + Date.now() + '-' + i,
                title: name,
                artist: 'Uploaded Track',
                duration: 0,
                file: file
            };
            this.playlist.push(track);
            newTracks.push(track);
        }

        if (!this.isPlaying && this.playlist.length === newTracks.length) {
            await this.loadTrack(0);
        }
        return newTracks;
    }

    /**
     * Frame-by-frame analysis: calculates frequencies, bands, and beat transients.
     */
    update() {
        if (!this.analyser || !this.isPlaying) {
            this.bassEnergy *= 0.92;
            this.midEnergy *= 0.92;
            this.highEnergy *= 0.92;
            this.overallEnergy *= 0.92;
            this.isBeat = false;
            return;
        }

        this.analyser.getByteFrequencyData(this.frequencyData);
        this.analyser.getByteTimeDomainData(this.timeDomainData);

        const binCount = this.frequencyData.length;
        let bassSum = 0, bassCount = 0;
        let midSum = 0, midCount = 0;
        let highSum = 0, highCount = 0;
        let totalSum = 0;

        for (let i = 0; i < binCount; i++) {
            const val = this.frequencyData[i] / 255;
            totalSum += val;
            if (i >= 1 && i <= 8) {
                bassSum += val;
                bassCount++;
            } else if (i > 8 && i <= 50) {
                midSum += val;
                midCount++;
            } else if (i > 50 && i <= 180) {
                highSum += val;
                highCount++;
            }
        }

        const instantBass = bassCount > 0 ? (bassSum / bassCount) : 0;
        const instantMid = midCount > 0 ? (midSum / midCount) : 0;
        const instantHigh = highCount > 0 ? (highSum / highCount) : 0;
        const instantOverall = totalSum / binCount;

        // Smooth energy values
        this.bassEnergy += (instantBass - this.bassEnergy) * 0.45;
        this.midEnergy += (instantMid - this.midEnergy) * 0.35;
        this.highEnergy += (instantHigh - this.highEnergy) * 0.35;
        this.overallEnergy += (instantOverall - this.overallEnergy) * 0.35;

        // Beat detection via rolling average of bass energy
        let historySum = 0;
        for (let i = 0; i < this.beatHistory.length; i++) {
            historySum += this.beatHistory[i];
        }
        const averageBass = historySum / this.beatHistory.length;
        this.beatHistory[this.historyIndex] = instantBass;
        this.historyIndex = (this.historyIndex + 1) % this.beatHistory.length;

        // Check if current bass is an energy peak above threshold
        this.isBeat = false;
        if (this.beatHoldFrames > 0) {
            this.beatHoldFrames--;
        } else {
            if (instantBass > 0.35 && instantBass > averageBass * this.beatThreshold) {
                this.isBeat = true;
                this.beatHoldFrames = 8; // hold for ~130ms to avoid retriggering on same transient
                if (this.onBeat) this.onBeat({ bass: instantBass, overall: instantOverall });
            }
        }
    }
}
