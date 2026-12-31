/**
 * MAIN APP CONTROLLER
 * Coordinates the frosted-glass player UI, full-screen 3D audio-reactive background,
 * circular playlist playback, auto-hiding UI, custom aspect-safe artwork,
 * full-color video recording, and mobile background playback optimization.
 */

import { AudioManager } from './audioManager.js';
import { SceneManager } from './sceneManager.js?v=3';
import { VideoRecorder } from './recorder.js';

class App {
    constructor() {
        this.canvas = document.getElementById('canvas');
        this.audio = new AudioManager();
        this.scene = new SceneManager(this.canvas, this.audio);
        this.recorder = new VideoRecorder(this.canvas, this.audio);

        // UI & interaction state
        this.HUD_IDLE_DELAY = 3500;
        this.hudIdleTimer = null;
        this.isUiHidden = false;
        this.isPointerOverUI = false;
        this.isDraggingSeek = false;
        this.isPageHidden = document.hidden;
        this.lastMouseReveal = 0;
        this.swallowNextClick = false;
        this.swallowClickTimer = null;

        // Artwork & favorites state
        this.artworkFitMode = 'cover';
        this.cardArtworkObjectUrl = null;
        this.favorites = this.loadFavorites();

        this.cacheDOM();
        this.initDefaultUI();
        this.bindEvents();
        this.renderPlaylist();

        // Preload initial track for instant playback on mobile & desktop
        this.audio.loadTrack(0);

        // Start render loop
        this.animate = this.animate.bind(this);
        requestAnimationFrame(this.animate);
    }

    cacheDOM() {
        // Card & Header
        this.playerCard = document.getElementById('player-card');
        this.btnCollapseUI = document.getElementById('btnCollapseUI');
        this.btnMoreMenu = document.getElementById('btnMoreMenu');
        this.moreDropdown = document.getElementById('moreDropdown');
        this.btnMenuArtwork = document.getElementById('btnMenuArtwork');
        this.btnMenuRecord = document.getElementById('btnMenuRecord');
        this.menuRecordLabel = document.getElementById('menuRecordLabel');
        this.btnFullscreen = document.getElementById('btnFullscreen');

        // Artwork & Favorite
        this.cardArtworkWrapper = document.getElementById('cardArtworkWrapper');
        this.cardArtworkImg = document.getElementById('cardArtworkImg');
        this.btnFavorite = document.getElementById('btnFavorite');
        this.artworkInput = document.getElementById('artworkInput');

        // Track info & Timeline
        this.hudTrackName = document.getElementById('hudTrackName');
        this.hudTrackArtist = document.getElementById('hudTrackArtist');
        this.timeCurrent = document.getElementById('timeCurrent');
        this.timeTotal = document.getElementById('timeTotal');
        this.seekBarWrapper = document.getElementById('seekBarWrapper');
        this.seekFill = document.getElementById('seekFill');
        this.seekHandle = document.getElementById('seekHandle');

        // Main transport controls
        this.btnShuffle = document.getElementById('btnShuffle');
        this.btnPrev = document.getElementById('btnPrev');
        this.btnPlay = document.getElementById('btnPlay');
        this.playIcon = document.getElementById('playIcon');
        this.pauseIcon = document.getElementById('pauseIcon');
        this.btnNext = document.getElementById('btnNext');
        this.btnRepeat = document.getElementById('btnRepeat');

        // Action Pill Dock
        this.btnPlaylistToggle = document.getElementById('btnPlaylistToggle');
        this.playlistCountBadge = document.getElementById('playlistCountBadge');
        this.btnSceneToggle = document.getElementById('btnSceneToggle');
        this.btnRecord = document.getElementById('btnRecord');
        this.btnSettingsToggle = document.getElementById('btnSettingsToggle');

        // Equalizer bars inside Dock
        this.meterBass = document.getElementById('meterBass');
        this.meterMid = document.getElementById('meterMid');
        this.meterHigh = document.getElementById('meterHigh');

        // Volume controls
        this.btnMute = document.getElementById('btnMute');
        this.volumeSlider = document.getElementById('volumeSlider');
        this.btnVolMax = document.getElementById('btnVolMax');

        // Internal Sheets
        this.playlistDropdown = document.getElementById('playlistDropdown');
        this.sceneDropdown = document.getElementById('sceneDropdown');
        this.settingsDropdown = document.getElementById('settingsDropdown');
        this.sheets = [this.playlistDropdown, this.sceneDropdown, this.settingsDropdown];
        this.sheetCloseBtns = document.querySelectorAll('[data-close-sheet]');

        // Playlist items & upload
        this.dropZone = document.getElementById('dropZone');
        this.audioFileInput = document.getElementById('audioFileInput');
        this.trackList = document.getElementById('trackList');

        // Scene & Settings controls
        this.sceneOptItems = document.querySelectorAll('.scene-opt-item');
        this.btnArtworkUpload = document.getElementById('btnArtworkUpload');
        this.artworkFitBtns = document.querySelectorAll('#artworkFitControl .seg-btn');
        this.btnSettingsRecord = document.getElementById('btnSettingsRecord');
        this.btnSettingsFullscreen = document.getElementById('btnSettingsFullscreen');

        // Recording Pill, Toast & Tap Feedback
        this.recordingModal = document.getElementById('recordingModal');
        this.recTimerDisplay = document.getElementById('recTimerDisplay');
        this.btnStopRecord = document.getElementById('btnStopRecord');
        this.toast = document.getElementById('toast');
        this.tapFeedback = document.getElementById('tapFeedback');
        this.tapPlaySvg = document.getElementById('tapPlaySvg');
        this.tapPauseSvg = document.getElementById('tapPauseSvg');
    }

    initDefaultUI() {
        // Set default generated cosmic artwork in the glass player card
        const defaultArt = this.audio.getDefaultArtworkDataUrl();
        if (defaultArt && this.cardArtworkImg) {
            this.cardArtworkImg.src = defaultArt;
        }
        this.updateVolumeTrackVisual(parseFloat(this.volumeSlider.value));
        this.updateRepeatButtonUI(this.audio.repeatMode);
        this.updateShuffleButtonUI(this.audio.isShuffle);
    }

    loadFavorites() {
        try {
            const raw = localStorage.getItem('nasoloda_favorites');
            return new Set(raw ? JSON.parse(raw) : []);
        } catch (_) {
            return new Set();
        }
    }

    saveFavorites() {
        try {
            localStorage.setItem('nasoloda_favorites', JSON.stringify([...this.favorites]));
        } catch (_) {}
    }

    updateFavoriteButtonUI() {
        const track = this.audio.playlist[this.audio.currentIndex];
        const isFav = track && this.favorites.has(track.id);
        this.btnFavorite.classList.toggle('active', Boolean(isFav));
    }

    /* =========================================================================
       INTERNAL SHEETS & MORE MENU MANAGEMENT
       ========================================================================= */

    hasOpenPanel() {
        const sheetOpen = this.sheets.some(s => s && s.classList.contains('open'));
        const moreOpen = this.moreDropdown && this.moreDropdown.classList.contains('open');
        return sheetOpen || moreOpen;
    }

    openSheet(targetSheet) {
        this.closeMoreMenu();
        this.sheets.forEach(sheet => {
            if (!sheet) return;
            const shouldOpen = sheet === targetSheet && !sheet.classList.contains('open');
            sheet.classList.toggle('open', shouldOpen);
            sheet.setAttribute('aria-hidden', String(!shouldOpen));
        });
        this.resetHudIdleTimer();
    }

    closeAllSheets() {
        this.sheets.forEach(sheet => {
            if (!sheet) return;
            sheet.classList.remove('open');
            sheet.setAttribute('aria-hidden', 'true');
        });
        this.resetHudIdleTimer();
    }

    closeMoreMenu() {
        if (this.moreDropdown) {
            this.moreDropdown.classList.remove('open');
        }
    }

    /* =========================================================================
       AUTO-HIDE UI MANAGEMENT (SHOW / HIDE ALL ON-SCREEN CONTROLS)
       ========================================================================= */

    canHideUI() {
        if (!this.audio.isPlaying) return false;
        if (this.hasOpenPanel()) return false;
        if (this.isDraggingSeek) return false;
        if (this.isPointerOverUI) return false;
        return true;
    }

    showUI() {
        if (this.isUiHidden) {
            this.isUiHidden = false;
            document.body.classList.remove('ui-hidden');
        }
        this.resetHudIdleTimer();
    }

    hideUI(manual = false) {
        if (!manual && !this.canHideUI()) return;
        clearTimeout(this.hudIdleTimer);
        this.closeAllSheets();
        this.closeMoreMenu();
        this.isUiHidden = true;
        this.isPointerOverUI = false;
        document.body.classList.add('ui-hidden');
    }

    resetHudIdleTimer() {
        clearTimeout(this.hudIdleTimer);
        if (this.canHideUI()) {
            this.hudIdleTimer = setTimeout(() => {
                this.hideUI(false);
            }, this.HUD_IDLE_DELAY);
        }
    }

    /* =========================================================================
       EVENT BINDINGS
       ========================================================================= */

    bindEvents() {
        // 1. Main Playback Controls
        this.btnPlay.addEventListener('click', (e) => {
            e.stopPropagation();
            this.audio.togglePlay();
            this.resetHudIdleTimer();
        });

        this.btnNext.addEventListener('click', (e) => {
            e.stopPropagation();
            this.audio.next();
            this.resetHudIdleTimer();
        });

        this.btnPrev.addEventListener('click', (e) => {
            e.stopPropagation();
            this.audio.prev();
            this.resetHudIdleTimer();
        });

        this.btnShuffle.addEventListener('click', (e) => {
            e.stopPropagation();
            const active = this.audio.toggleShuffle();
            this.updateShuffleButtonUI(active);
            this.showToast(active ? 'Перемішування увімкнено' : 'Послідовне відтворення');
        });

        this.btnRepeat.addEventListener('click', (e) => {
            e.stopPropagation();
            const mode = this.audio.toggleRepeat();
            this.updateRepeatButtonUI(mode);
            this.showToast(mode === 'one' ? 'Повтор поточного треку' : 'Повтор плейлиста по колу');
        });

        // Collapse card immediately (top-left chevron button)
        this.btnCollapseUI.addEventListener('click', (e) => {
            e.stopPropagation();
            this.hideUI(true);
        });

        // Top-right More Menu
        this.btnMoreMenu.addEventListener('click', (e) => {
            e.stopPropagation();
            this.moreDropdown.classList.toggle('open');
            this.resetHudIdleTimer();
        });

        this.btnMenuArtwork.addEventListener('click', (e) => {
            e.stopPropagation();
            this.closeMoreMenu();
            this.artworkInput.click();
        });

        this.btnMenuRecord.addEventListener('click', (e) => {
            e.stopPropagation();
            this.closeMoreMenu();
            this.toggleRecording();
        });

        // Favorite toggle
        this.btnFavorite.addEventListener('click', (e) => {
            e.stopPropagation();
            const track = this.audio.playlist[this.audio.currentIndex];
            if (!track) return;
            if (this.favorites.has(track.id)) {
                this.favorites.delete(track.id);
                this.showToast('Видалено з улюблених');
            } else {
                this.favorites.add(track.id);
                this.showToast('Додано в улюблені');
            }
            this.saveFavorites();
            this.updateFavoriteButtonUI();
        });

        // Click artwork frame to upload custom photo
        this.cardArtworkWrapper.addEventListener('click', (e) => {
            if (e.target.closest('#btnFavorite')) return;
            this.artworkInput.click();
        });

        // 2. Audio Callbacks
        this.audio.onPlayStateChange = (isPlaying) => {
            this.playIcon.style.display = isPlaying ? 'none' : 'block';
            this.pauseIcon.style.display = isPlaying ? 'block' : 'none';
            if (isPlaying) {
                this.resetHudIdleTimer();
            } else {
                clearTimeout(this.hudIdleTimer);
                this.showUI();
            }
        };

        this.audio.onTrackChange = (track) => {
            this.hudTrackName.textContent = track.title;
            this.hudTrackArtist.textContent = track.artist || 'НАСОЛОДА';
            this.updateFavoriteButtonUI();
            this.renderPlaylist();
            if (!this.isUiHidden) {
                this.showToast(`Відтворюється: ${track.title}`);
            }
        };

        this.audio.onTimeUpdate = (current, total) => {
            if (!this.isDraggingSeek) {
                this.timeCurrent.textContent = this.formatTime(current);
                this.timeTotal.textContent = this.formatTime(total);
                const pct = total > 0 ? Math.min(100, (current / total) * 100) : 0;
                this.seekFill.style.width = `${pct}%`;
                this.seekHandle.style.left = `${pct}%`;
            }
        };

        this.audio.onBeat = () => {
            this.scene.onBeatDrop();
        };

        // 3. Auto-hide UI Hover & Activity Listeners
        this.playerCard.addEventListener('pointerenter', (e) => {
            if (e.pointerType === 'mouse') {
                this.isPointerOverUI = true;
                clearTimeout(this.hudIdleTimer);
            }
        });

        this.playerCard.addEventListener('pointerleave', (e) => {
            if (e.pointerType === 'mouse') {
                this.isPointerOverUI = false;
                this.resetHudIdleTimer();
            }
        });

        // Reveal UI only on real mouse movement (never on mobile touch compatibility mousemove)
        window.addEventListener('pointermove', (e) => {
            if (e.pointerType !== 'mouse') return;
            const now = Date.now();
            if (now - this.lastMouseReveal < 100) return;
            this.lastMouseReveal = now;
            this.showUI();
        }, { passive: true });

        window.addEventListener('wheel', () => {
            this.showUI();
        }, { passive: true });

        // Capture-phase guard: swallows the browser's synthesized click from the first
        // wake-up tap so tap #1 only reveals the UI and tap #2 interacts with controls.
        window.addEventListener('click', (e) => {
            if (this.swallowNextClick) {
                this.swallowNextClick = false;
                clearTimeout(this.swallowClickTimer);
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
            }
        }, true);

        // Clear any leftover wake-up click guard as soon as a genuine second press begins
        window.addEventListener('pointerdown', () => {
            if (!this.isUiHidden && this.swallowNextClick) {
                this.swallowNextClick = false;
                clearTimeout(this.swallowClickTimer);
            }
        }, true);

        // 4. Screen Tap / Click anywhere on background
        let pointerStart = null;
        const isInteractive = (target) => {
            if (!target) return false;
            return !!target.closest('#player-card, #recordingModal, #toast, button, input, select, textarea, a');
        };

        window.addEventListener('pointerdown', (e) => {
            if (this.moreDropdown && !e.target.closest('.more-menu-wrap')) {
                this.closeMoreMenu();
            }
            if (this.isUiHidden && !e.target.closest('#recordingModal')) {
                pointerStart = { x: e.clientX, y: e.clientY, time: Date.now(), wokeUI: true };
                return;
            }
            if (isInteractive(e.target)) {
                pointerStart = null;
                return;
            }
            pointerStart = { x: e.clientX, y: e.clientY, time: Date.now(), wokeUI: false };
        });

        window.addEventListener('pointerup', (e) => {
            if (!pointerStart) return;
            const dt = Date.now() - pointerStart.time;
            const dist = Math.hypot(e.clientX - pointerStart.x, e.clientY - pointerStart.y);
            const wokeUI = pointerStart.wokeUI;
            pointerStart = null;

            if (wokeUI) {
                // Distinguish a tap from a 3D camera orbit drag while UI is hidden
                if (dt < 500 && dist < 16) {
                    this.swallowNextClick = true;
                    clearTimeout(this.swallowClickTimer);
                    this.swallowClickTimer = setTimeout(() => {
                        this.swallowNextClick = false;
                    }, 500);
                    this.showUI();
                }
                return;
            }

            // Distinguish quick tap (<350ms, <12px movement) from 3D camera orbit drag
            if (dt < 350 && dist < 12) {
                if (!isInteractive(e.target)) {
                    this.audio.togglePlay();
                    this.showTapFeedback(this.audio.isPlaying);
                }
            }
        });

        // 5. Seek Bar Scrubbing (Pointer Events for Mouse & Touch)
        const getSeekFraction = (clientX) => {
            const rect = this.seekBarWrapper.getBoundingClientRect();
            return Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
        };

        const updateSeekVisual = (pct) => {
            this.seekFill.style.width = `${pct * 100}%`;
            this.seekHandle.style.left = `${pct * 100}%`;
            const dur = this.audio.getDuration();
            if (dur > 0) {
                this.timeCurrent.textContent = this.formatTime(pct * dur);
            }
        };

        this.seekBarWrapper.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
            this.isDraggingSeek = true;
            clearTimeout(this.hudIdleTimer);
            this.seekBarWrapper.setPointerCapture?.(e.pointerId);
            updateSeekVisual(getSeekFraction(e.clientX));
        });

        this.seekBarWrapper.addEventListener('pointermove', (e) => {
            if (!this.isDraggingSeek) return;
            updateSeekVisual(getSeekFraction(e.clientX));
        });

        const finishSeek = (e) => {
            if (!this.isDraggingSeek) return;
            this.isDraggingSeek = false;
            const pct = getSeekFraction(e.clientX);
            updateSeekVisual(pct);
            this.audio.seek(pct * this.audio.getDuration());
            this.resetHudIdleTimer();
        };

        this.seekBarWrapper.addEventListener('pointerup', finishSeek);
        this.seekBarWrapper.addEventListener('pointercancel', () => {
            this.isDraggingSeek = false;
            this.resetHudIdleTimer();
        });

        // Auto-unlock audio engine on first user gesture (mobile requirement)
        const unlockHandler = () => {
            if (this.audio) this.audio.unlockAudio();
            if (this.scene) this.scene.ensureDancerPlaying();
        };
        ['touchstart', 'touchend', 'pointerdown', 'click'].forEach(evt => {
            window.addEventListener(evt, unlockHandler, { once: true, passive: true });
        });

        // 6. Volume Controls
        this.volumeSlider.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            this.audio.setVolume(val);
            this.updateVolumeTrackVisual(val);
            this.resetHudIdleTimer();
        });

        this.btnMute.addEventListener('click', () => {
            if (parseFloat(this.volumeSlider.value) > 0) {
                this.prevVolume = parseFloat(this.volumeSlider.value);
                this.volumeSlider.value = 0;
                this.audio.setVolume(0);
                this.updateVolumeTrackVisual(0);
            } else {
                const restored = this.prevVolume || 0.8;
                this.volumeSlider.value = restored;
                this.audio.setVolume(restored);
                this.updateVolumeTrackVisual(restored);
            }
            this.resetHudIdleTimer();
        });

        this.btnVolMax.addEventListener('click', () => {
            this.volumeSlider.value = 1;
            this.audio.setVolume(1);
            this.updateVolumeTrackVisual(1);
            this.resetHudIdleTimer();
        });

        // 7. Dock Buttons & Internal Sheets
        this.btnPlaylistToggle.addEventListener('click', (e) => {
            e.stopPropagation();
            this.openSheet(this.playlistDropdown);
        });

        this.btnSceneToggle.addEventListener('click', (e) => {
            e.stopPropagation();
            this.openSheet(this.sceneDropdown);
        });

        this.btnSettingsToggle.addEventListener('click', (e) => {
            e.stopPropagation();
            this.openSheet(this.settingsDropdown);
        });

        this.sheetCloseBtns.forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.closeAllSheets();
            });
        });

        // Scene Options
        this.sceneOptItems.forEach(item => {
            item.addEventListener('click', (e) => {
                e.stopPropagation();
                const mode = item.dataset.mode;
                this.scene.setMode(mode);
                this.updateSceneDropdownActive(mode);
                this.closeAllSheets();
                const name = item.querySelector('.scene-opt-name')?.textContent || mode;
                this.showToast(`Ефект: ${name}`);
            });
        });

        this.scene.onSceneSwitch = (key) => {
            const activeMode = this.scene.currentMode === 'auto' ? 'auto' : key;
            this.updateSceneDropdownActive(activeMode);
        };

        // 8. Custom Photo / Artwork Upload & Fit Mode
        this.btnArtworkUpload.addEventListener('click', () => {
            this.artworkInput.click();
        });

        this.artworkInput.addEventListener('change', async (e) => {
            const file = e.target.files?.[0];
            e.target.value = ''; // Allow re-selecting the same image
            if (!file) return;

            // Update card square artwork immediately (with object-fit: cover/contain)
            if (this.cardArtworkObjectUrl) {
                URL.revokeObjectURL(this.cardArtworkObjectUrl);
            }
            this.cardArtworkObjectUrl = URL.createObjectURL(file);
            this.cardArtworkImg.src = this.cardArtworkObjectUrl;

            // Normalize proportionally onto 3D Artwork scene + Lock Screen Media Session
            const pngDataUrl = await this.scene.setArtworkImage(file, this.artworkFitMode, true);
            if (pngDataUrl) {
                this.audio.setMediaSessionArtwork(pngDataUrl);
            }

            this.updateSceneDropdownActive('artwork');
            this.closeAllSheets();
            this.showToast('Фото завантажено без спотворень!');
        });

        this.artworkFitBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const fit = btn.dataset.fit;
                if (!fit) return;
                this.artworkFitMode = fit;

                this.artworkFitBtns.forEach(b => b.classList.toggle('active', b === btn));
                this.cardArtworkImg.classList.toggle('fit-cover', fit === 'cover');
                this.cardArtworkImg.classList.toggle('fit-contain', fit === 'contain');

                const pngDataUrl = this.scene.setArtworkFitMode(fit);
                if (pngDataUrl) {
                    this.audio.setMediaSessionArtwork(pngDataUrl);
                }
                this.showToast(fit === 'cover' ? 'Режим фото: Заповнити' : 'Режим фото: Вписати цілком');
            });
        });

        // 9. Video Recording
        this.btnRecord.addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggleRecording();
        });

        this.btnSettingsRecord.addEventListener('click', () => {
            this.closeAllSheets();
            this.toggleRecording();
        });

        this.btnStopRecord.addEventListener('click', (e) => {
            e.stopPropagation();
            this.recorder.stop();
        });

        this.recorder.onStart = () => {
            this.btnRecord.classList.add('recording');
            this.btnRecord.title = 'Зупинити запис';
            if (this.menuRecordLabel) this.menuRecordLabel.textContent = 'Зупинити запис';
            this.recordingModal.classList.add('active');
            // Collapse player card so user sees the live 3D visual clip clearly while recording
            this.hideUI(true);
        };

        this.recorder.onStop = () => {
            this.btnRecord.classList.remove('recording');
            this.btnRecord.title = 'Записати відеокліп (60 FPS)';
            if (this.menuRecordLabel) this.menuRecordLabel.textContent = 'Записати відеокліп';
            this.recordingModal.classList.remove('active');
            this.showUI();
            this.showToast('Відео збережено та завантажується!');
        };

        this.recorder.onTick = (ms) => {
            const sec = Math.floor(ms / 1000);
            const m = Math.floor(sec / 60);
            const s = sec % 60;
            this.recTimerDisplay.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        };

        // 10. Drag & Drop Audio Upload
        this.dropZone.addEventListener('click', () => this.audioFileInput.click());
        this.audioFileInput.addEventListener('change', async (e) => {
            if (e.target.files.length > 0) {
                const added = await this.audio.addFiles(e.target.files);
                e.target.value = '';
                this.renderPlaylist();
                this.showToast(`Додано ${added.length} трек(ів) до плейлиста`);
            }
        });

        ['dragenter', 'dragover'].forEach(name => {
            this.dropZone.addEventListener(name, (e) => {
                e.preventDefault();
                this.dropZone.classList.add('dragover');
            });
        });
        ['dragleave', 'drop'].forEach(name => {
            this.dropZone.addEventListener(name, (e) => {
                e.preventDefault();
                this.dropZone.classList.remove('dragover');
            });
        });

        this.dropZone.addEventListener('drop', async (e) => {
            const files = e.dataTransfer.files;
            if (files && files.length > 0) {
                const added = await this.audio.addFiles(files);
                this.renderPlaylist();
                this.showToast(`Додано ${added.length} трек(ів) до плейлиста`);
            }
        });

        // 11. Fullscreen Toggle
        const toggleFullscreen = () => {
            this.closeMoreMenu();
            this.closeAllSheets();
            if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen?.().catch(() => {});
            } else {
                document.exitFullscreen?.().catch(() => {});
            }
        };

        if (this.btnFullscreen) this.btnFullscreen.addEventListener('click', toggleFullscreen);
        if (this.btnSettingsFullscreen) this.btnSettingsFullscreen.addEventListener('click', toggleFullscreen);

        // 12. Mobile Background Visibility Optimization
        document.addEventListener('visibilitychange', () => {
            this.isPageHidden = document.hidden;
            this.scene.setVisibility(!document.hidden);
            if (!document.hidden) {
                this.scene.resetClock();
            }
        });

        // 13. Keyboard Shortcuts
        window.addEventListener('keydown', (e) => {
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;

            this.showUI();

            if (e.code === 'Space' || e.key === ' ') {
                e.preventDefault();
                if (document.activeElement && typeof document.activeElement.blur === 'function') {
                    document.activeElement.blur();
                }
                this.audio.togglePlay();
                this.showTapFeedback(this.audio.isPlaying);
            } else if (e.code === 'ArrowRight') {
                e.preventDefault();
                this.audio.next();
            } else if (e.code === 'ArrowLeft') {
                e.preventDefault();
                this.audio.prev();
            } else if (e.key === 'Escape') {
                if (this.hasOpenPanel()) {
                    this.closeAllSheets();
                    this.closeMoreMenu();
                } else {
                    this.hideUI(true);
                }
            } else if (e.key === 'f' || e.key === 'F') {
                toggleFullscreen();
            } else if (e.key === '1') {
                this.scene.setMode('galaxy');
            } else if (e.key === '2') {
                this.scene.setMode('universe');
            } else if (e.key === '3') {
                this.scene.setMode('vortex');
            } else if (e.key === '4') {
                this.scene.setMode('artwork');
            } else if (e.key === '5') {
                this.scene.setMode('dancer');
            } else if (e.key === '0') {
                this.scene.setMode('auto');
            }
        });
    }

    toggleRecording() {
        if (!this.recorder.isRecording) {
            this.recorder.start();
        } else {
            this.recorder.stop();
        }
    }

    updateVolumeTrackVisual(val) {
        const pct = Math.max(0, Math.min(100, Math.round(val * 100)));
        this.volumeSlider.style.background = `linear-gradient(to right, #ffffff 0%, #ffffff ${pct}%, rgba(255, 255, 255, 0.26) ${pct}%, rgba(255, 255, 255, 0.26) 100%)`;
    }

    updateRepeatButtonUI(mode) {
        this.btnRepeat.classList.add('active');
        this.btnRepeat.classList.toggle('repeat-one', mode === 'one');
        this.btnRepeat.title = mode === 'one' ? 'Повтор поточного треку' : 'Повтор плейлиста по колу';
    }

    updateShuffleButtonUI(isShuffle) {
        this.btnShuffle.classList.toggle('active', Boolean(isShuffle));
    }

    showTapFeedback(isPlaying) {
        if (!this.tapFeedback) return;
        if (this.tapPlaySvg) this.tapPlaySvg.style.display = isPlaying ? 'block' : 'none';
        if (this.tapPauseSvg) this.tapPauseSvg.style.display = isPlaying ? 'none' : 'block';

        this.tapFeedback.classList.remove('show');
        void this.tapFeedback.offsetWidth;
        this.tapFeedback.classList.add('show');

        clearTimeout(this.tapFeedbackTimer);
        this.tapFeedbackTimer = setTimeout(() => {
            this.tapFeedback.classList.remove('show');
        }, 420);
    }

    updateSceneDropdownActive(mode) {
        if (!this.sceneOptItems) return;
        this.sceneOptItems.forEach(item => {
            item.classList.toggle('active', item.dataset.mode === mode);
        });
    }

    renderPlaylist() {
        this.playlistCountBadge.textContent = this.audio.playlist.length;
        this.trackList.innerHTML = '';

        if (this.audio.playlist.length === 0) {
            const emptyEl = document.createElement('div');
            emptyEl.className = 'playlist-empty';
            emptyEl.textContent = 'Плейлист порожній. Додайте аудіофайли вище.';
            this.trackList.appendChild(emptyEl);
            return;
        }

        this.audio.playlist.forEach((track, idx) => {
            const item = document.createElement('div');
            item.className = `playlist-item ${idx === this.audio.currentIndex ? 'active' : ''}`;
            item.innerHTML = `
                <div class="playlist-item-left">
                    <span class="playlist-item-index">${idx + 1}</span>
                    <div class="playlist-item-meta">
                        <span class="playlist-item-title">${this.escapeHtml(track.title)}</span>
                        <span class="playlist-item-artist">${this.escapeHtml(track.artist || 'НАСОЛОДА')}</span>
                    </div>
                </div>
                <div class="playlist-item-right">
                    <span class="playlist-item-dur">${track.duration ? this.formatTime(track.duration) : '--:--'}</span>
                    <button class="playlist-item-del-btn" type="button" title="Видалити з плейлиста" data-index="${idx}">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M18 6L6 18M6 6l12 12"/></svg>
                    </button>
                </div>
            `;

            item.addEventListener('click', (e) => {
                if (e.target.closest('.playlist-item-del-btn')) return;
                this.audio.switchToTrack(idx, true);
                this.closeAllSheets();
            });

            const delBtn = item.querySelector('.playlist-item-del-btn');
            if (delBtn) {
                delBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const removed = this.audio.removeTrack(idx);
                    if (removed) {
                        this.renderPlaylist();
                        this.showToast(`Видалено: ${removed.title}`);
                    }
                });
            }

            this.trackList.appendChild(item);
        });
    }

    escapeHtml(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    formatTime(sec) {
        if (!sec || isNaN(sec)) return '0:00';
        const m = Math.floor(sec / 60);
        const s = Math.floor(sec % 60);
        return `${m}:${String(s).padStart(2, '0')}`;
    }

    showToast(msg) {
        if (this.isUiHidden) return;
        this.toast.textContent = msg;
        this.toast.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => {
            this.toast.classList.remove('show');
        }, 2300);
    }

    animate() {
        requestAnimationFrame(this.animate);

        // Save mobile battery & keep background audio alive when screen is off / tab hidden
        if (this.isPageHidden && !this.recorder.isRecording) {
            return;
        }

        // Update Audio Analysis
        this.audio.update();

        // Animate equalizer icon inside dock when UI is visible
        if (!this.isUiHidden && this.meterBass) {
            const idle = this.audio.isPlaying ? 0 : 1;
            this.meterBass.style.height = `${idle ? 8 : Math.max(5, Math.min(18, 5 + this.audio.bassEnergy * 15))}px`;
            this.meterMid.style.height = `${idle ? 13 : Math.max(5, Math.min(18, 6 + this.audio.midEnergy * 15))}px`;
            this.meterHigh.style.height = `${idle ? 17 : Math.max(5, Math.min(18, 5 + this.audio.highEnergy * 16))}px`;
        }

        // Render 3D Scene
        this.scene.render();

        // Synchronously capture opaque sRGB composited frame during video recording
        if (this.recorder.isRecording) {
            this.recorder.captureFrame();
        }
    }
}

window.addEventListener('DOMContentLoaded', () => {
    window.app = new App();
});
