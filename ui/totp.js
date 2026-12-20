import { TOTP_PLACEHOLDER, TOTP_RING_CIRCUMFERENCE, createEl, createIcon } from './dom.js';

export class TotpWidgets {
  totpInterval = null;
  cardTotpWidgets = [];
  modalTotpWidget = null;
  qrDetector = null;

  constructor(app) {
    this.app = app;
  }

  // ==========================================================================
  // 2FA / TOTP Live Countdown & QR Helpers
  // ==========================================================================
  hasValidTotp(item) {
    return Boolean(item && typeof item.totp === 'string' && item.totp.trim() && window.TotpEngine && window.TotpEngine.isValidTotpInput(item.totp));
  }

  async initQrScannerSupport() {
    if (typeof window.BarcodeDetector !== 'function' || !this.app.btnScanTotpQr) return;
    try {
      const formats = await window.BarcodeDetector.getSupportedFormats();
      if (Array.isArray(formats) && formats.includes('qr_code')) {
        this.qrDetector = new window.BarcodeDetector({ formats: ['qr_code'] });
        this.app.btnScanTotpQr.hidden = false;
      }
    } catch {
      // Optional native capability unavailable
    }
  }

  async handleTotpQrFile(event) {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file || !this.qrDetector) return;

    let bitmap = null;
    try {
      bitmap = await createImageBitmap(file);
      const codes = await this.qrDetector.detect(bitmap);
      const match = codes.find(c => c && window.TotpEngine.isValidTotpInput(c.rawValue));
      if (!match) throw new Error('QR_NOT_FOUND');

      this.app.itemTotp.value = match.rawValue.trim();
      this.app.editor.handleModalTotpInput(true);
      this.app.showToast(this.app.t('totpQrLoaded'), 'success');
    } catch {
      this.app.showToast(this.app.t('totpQrFailed'), 'error');
    } finally {
      if (bitmap && typeof bitmap.close === 'function') bitmap.close();
    }
  }

  createTotpRing() {
    const svg = createIcon(
      '<svg class="totp-ring-svg" viewBox="0 0 24 24" aria-hidden="true">' +
        '<circle class="totp-ring-track" cx="12" cy="12" r="9.5"></circle>' +
        '<circle class="totp-ring-progress" cx="12" cy="12" r="9.5"></circle>' +
      '</svg>'
    );
    const progressCircle = svg.querySelector('.totp-ring-progress');
    progressCircle.style.strokeDasharray = String(TOTP_RING_CIRCUMFERENCE);
    progressCircle.style.strokeDashoffset = '0';
    const secEl = createEl('span', { className: 'totp-ring-sec', text: '30' });
    const wrap = createEl('div', { className: 'totp-ring-wrap' }, [svg, secEl]);
    return { wrap, progressCircle, secEl };
  }

  registerTotpWidget({ rawInput, period, container, codeEl, progressCircle, secEl, isModal = false }) {
    const widget = {
      rawInput,
      period,
      container,
      codeEl,
      progressCircle,
      secEl,
      lastCounter: null,
      currentCode: '',
      isAlive: true
    };
    if (isModal) {
      if (this.modalTotpWidget) this.modalTotpWidget.isAlive = false;
      this.modalTotpWidget = widget;
    } else {
      this.cardTotpWidgets.push(widget);
    }
    this.tickSingleTotpWidget(widget, Date.now());
    this.syncTotpTicker();
    return widget;
  }

  tickSingleTotpWidget(widget, nowMs) {
    if (!widget || !widget.isAlive || !window.TotpEngine) return;
    const timing = window.TotpEngine.getWindowTiming(nowMs, widget.period);
    const dashOffset = TOTP_RING_CIRCUMFERENCE * (1 - timing.progress);
    widget.progressCircle.style.strokeDashoffset = dashOffset.toFixed(2);
    widget.secEl.textContent = String(timing.remainingSeconds);

    widget.container.classList.toggle('totp-urgent', timing.remainingSeconds <= 5);
    widget.container.classList.toggle('totp-warn', timing.remainingSeconds > 5 && timing.remainingSeconds <= 10);

    if (widget.lastCounter !== timing.counter) {
      const targetCounter = timing.counter;
      widget.lastCounter = targetCounter;
      window.TotpEngine.generateTotp(widget.rawInput, nowMs)
        .then(res => {
          if (!this.app.vaultKey || !widget.isAlive || widget.lastCounter !== targetCounter) return;
          widget.currentCode = res.code;
          widget.codeEl.textContent = res.formatted;
        })
        .catch(() => {
          if (widget.isAlive) widget.codeEl.textContent = TOTP_PLACEHOLDER;
        });
    }
  }

  tickAllTotpWidgets() {
    if (!this.app.vaultKey) {
      this.stopTotpTicker();
      return;
    }
    const nowMs = Date.now();
    this.cardTotpWidgets.forEach(w => this.tickSingleTotpWidget(w, nowMs));
    if (this.modalTotpWidget) this.tickSingleTotpWidget(this.modalTotpWidget, nowMs);
  }

  syncTotpTicker() {
    const hasActive = Boolean(this.app.vaultKey) && (this.cardTotpWidgets.length > 0 || Boolean(this.modalTotpWidget));
    if (hasActive && !this.totpInterval) {
      this.totpInterval = setInterval(() => this.tickAllTotpWidgets(), 1000);
    } else if (!hasActive && this.totpInterval) {
      this.stopTotpTicker();
    }
  }

  stopTotpTicker() {
    if (this.totpInterval) {
      clearInterval(this.totpInterval);
      this.totpInterval = null;
    }
  }

  disposeCardTotpWidgets() {
    this.cardTotpWidgets.forEach(w => {
      w.isAlive = false;
      w.currentCode = '';
    });
    this.cardTotpWidgets = [];
  }

  disposeTotpWidgets() {
    this.disposeCardTotpWidgets();
    if (this.modalTotpWidget) {
      this.modalTotpWidget.isAlive = false;
      this.modalTotpWidget.currentCode = '';
      this.modalTotpWidget = null;
    }
  }

  async copyTotpFromWidget(widget, copyBtn = null) {
    try {
      const code = widget.currentCode || (await window.TotpEngine.generateTotp(widget.rawInput)).code;
      await this.app.clipboard.copyToClipboard(code, true, this.app.t('totpCopied'));
      widget.container.classList.add('copied-flash');
      const prevText = copyBtn ? copyBtn.textContent : '';
      if (copyBtn) copyBtn.textContent = '✓';
      setTimeout(() => {
        widget.container.classList.remove('copied-flash');
        if (copyBtn) copyBtn.textContent = this.app.t('copyBtn') || prevText;
      }, 1100);
    } catch {
      this.app.showToast(this.app.t('copyFailed'), 'error');
    }
  }
}
