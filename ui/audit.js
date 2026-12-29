import { createEl } from './dom.js';

export class PasswordTools {
  constructor(app) {
    this.app = app;
  }

  // ==========================================================================
  // Password Generator Logic (Defaults to 20 chars, plan.md section 9)
  // ==========================================================================
  handleGeneratePassword() {
    const generated = this.app.genOptPassphrase.checked
      ? VaultUtils.generatePassphrase(window.PASSPHRASE_WORDS)
      : VaultUtils.generatePassword({
        length: parseInt(this.app.genLengthSlider.value, 10),
        upper: this.app.genOptUpper.checked,
        lower: this.app.genOptLower.checked,
        numbers: this.app.genOptNumbers.checked,
        symbols: this.app.genOptSymbols.checked,
        noAmbiguous: this.app.genOptNoAmbiguous.checked
      });

    this.app.genPasswordDisplay.textContent = generated;
    this.updatePasswordStrength(generated, this.app.genStrengthFill);
  }

  // ==========================================================================
  // Password Strength & Audit Engine
  // ==========================================================================
  calculatePasswordStrength(password) {
    if (!password) return { score: 0, percent: 0, color: 'transparent', label: '' };

    let score = 0;
    const len = password.length;

    if (len >= 8) score += 20;
    if (len >= 14) score += 25;
    if (len >= 18) score += 15;

    if (/[A-Z]/.test(password)) score += 10;
    if (/[a-z]/.test(password)) score += 10;
    if (/[0-9]/.test(password)) score += 10;
    if (/[^A-Za-z0-9]/.test(password)) score += 15;

    if (/(.)\1{2,}/.test(password)) score -= 15;
    if (/12345|password|qwerty|admin|111111/i.test(password)) score -= 30;

    score = Math.max(5, Math.min(100, score));

    let color = 'var(--accent-rose)';
    const isTrStr = this.app.lang === 'tr';
    let label = isTrStr ? 'Çok Zayıf' : 'Very Weak';
    if (score >= 80) {
      color = 'var(--accent-emerald)';
      label = isTrStr ? 'Çok Güçlü' : 'Very Strong';
    } else if (score >= 60) {
      color = 'var(--accent-secondary)';
      label = isTrStr ? 'Güçlü' : 'Strong';
    } else if (score >= 40) {
      color = 'var(--accent-amber)';
      label = isTrStr ? 'Orta' : 'Fair';
    }

    return { score, percent: score, color, label };
  }

  updatePasswordStrength(password, fillElement) {
    const res = this.calculatePasswordStrength(password);
    fillElement.style.width = res.percent + '%';
    fillElement.style.backgroundColor = res.color;
  }

  collectAuditIssues() {
    const active = this.app.activeItems();
    const withPassword = active.filter(item => item.password);
    const totpCount = active.filter(item => this.app.totp.hasValidTotp(item)).length;
    const usage = new Map();
    withPassword.forEach(item => usage.set(item.password, [...(usage.get(item.password) || []), item]));

    const weakIssues = withPassword
      .map(item => ({ item, strength: this.calculatePasswordStrength(item.password) }))
      .filter(({ strength }) => strength.score < 60)
      .map(({ item, strength }) => ({
        type: 'weak',
        item,
        desc: `${item.title}: ${this.app.t('weakAlert')} (${strength.label})`
      }));

    const reusedGroups = [...usage.values()].filter(items => items.length > 1);
    const reusedIssues = reusedGroups.map(items => ({
      type: 'reused',
      item: items[0],
      desc: `${items.map(i => i.title).join(', ')}: ${this.app.t('reusedAlert')}`
    }));

    const missingTotpIssues = active
      .filter(item => item.type === 'login' && item.password && !this.app.totp.hasValidTotp(item))
      .map(item => ({
        type: 'missing-totp',
        item,
        desc: `${item.title}: ${this.app.t('missingTotpAlert')}`
      }));

    const lowRecoveryIssues = window.InfraUtils
      ? active
        .map(item => ({ item, stats: window.InfraUtils.countRecoveryCodes(item.recoveryCodes) }))
        .filter(({ stats }) => stats.isLow)
        .map(({ item, stats }) => ({
          type: 'low-recovery',
          item,
          desc: `${item.title}: ${this.app.tf('lowRecoveryAlert', { rem: stats.remaining, tot: stats.total })}`
        }))
      : [];

    const badAgeIssues = window.InfraUtils
      ? active
        .filter(item => item.type === 'ssh' && (
          (item.agePublicKey && !window.InfraUtils.validateAgePublicKey(item.agePublicKey))
          || (item.ageSecretKey && !window.InfraUtils.validateAgeSecretKey(item.ageSecretKey))
        ))
        .map(item => ({
          type: 'bad-age',
          item,
          desc: `${item.title}: ${this.app.t('badAgeKeyAlert')}`
        }))
      : [];

    const unprotectedSshIssues = active
      .filter(item => item.type === 'ssh' && item.sshPrivateKey && !item.sshPassphrase)
      .map(item => ({
        type: 'ssh-no-passphrase',
        item,
        desc: `${item.title}: ${this.app.t('sshNoPassphraseAlert')}`
      }));

    const bridgeExposedCount = active.filter(item => item.type === 'env' && item.bridgeExposed === true).length;

    return {
      totalItemsCount: active.length,
      totalLogins: withPassword.length,
      weakCount: weakIssues.length,
      strongCount: withPassword.length - weakIssues.length,
      reusedCount: reusedGroups.reduce((sum, items) => sum + items.length, 0),
      totpCount,
      missingTotpCount: missingTotpIssues.length,
      bridgeExposedCount,
      issues: [...badAgeIssues, ...weakIssues, ...reusedIssues, ...unprotectedSshIssues, ...lowRecoveryIssues, ...missingTotpIssues]
    };
  }

  runSecurityAudit() {
    const { totalItemsCount, totalLogins, weakCount, strongCount, reusedCount, totpCount, missingTotpCount, issues } = this.collectAuditIssues();

    let healthScore = 100;
    if (totalLogins > 0) {
      const totpPenalty = Math.min(10, missingTotpCount * 3);
      const penalty = (weakCount * 25) + (reusedCount * 15) + totpPenalty;
      healthScore = Math.max(10, 100 - penalty);
    }

    this.app.statTotalItems.textContent = totalItemsCount;
    this.app.statWeakCount.textContent = weakCount;
    this.app.statReusedCount.textContent = reusedCount;
    this.app.statStrongCount.textContent = strongCount;
    if (this.app.statTotpCount) this.app.statTotpCount.textContent = totpCount;

    const tr = this.app.lang === 'tr';
    this.app.auditScoreVal.textContent = totalLogins ? healthScore : '—';
    const level = healthScore < 50 ? 'poor' : healthScore < 80 ? 'fair' : 'excellent';
    const colors = { poor: 'rose', fair: 'amber', excellent: 'emerald' };
    const circleColor = totalLogins ? 'var(--accent-' + colors[level] + ')' : 'var(--text-muted)';
    const ratingText = totalLogins
      ? this.app.t(level + 'Security')
      : (tr ? 'Kayıtlı parola yok' : 'No saved passwords');
    const summaryText = tr
      ? 'Puan zayıf ve tekrarlanan parolalara, ayrıca kayıtlardaki 2FA bilgisine dayanır.'
      : 'The score uses weak and reused passwords and whether login records include TOTP.';

    this.app.auditScoreCircle.style.borderColor = circleColor;
    this.app.auditHealthRating.textContent = ratingText;
    this.app.auditHealthRating.style.color = circleColor;
    this.app.auditHealthSummary.textContent = summaryText;

    this.app.auditIssuesList.replaceChildren();
    if (issues.length === 0) {
      this.app.auditIssuesList.append(createEl('div', {
        text: `✓ ${this.app.t('noIssues')}`,
        style: 'text-align: center; padding: 24px; color: var(--accent-emerald); font-size: 0.95rem;'
      }));
      return;
    }

    const borderColors = {
      'bad-age': 'var(--accent-rose)',
      weak: 'var(--accent-rose)',
      reused: 'var(--accent-amber)',
      'ssh-no-passphrase': 'var(--accent-amber)',
      'low-recovery': 'var(--accent-amber)',
      'missing-totp': 'var(--accent-purple)'
    };

    issues.forEach(iss => {
      const isTotpIssue = iss.type === 'missing-totp';
      const isRecoveryIssue = iss.type === 'low-recovery';
      const fixBtn = createEl('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm fix-btn',
        style: isTotpIssue ? 'color: var(--accent-purple);' : 'color: var(--text-main);',
        text: isTotpIssue ? this.app.t('addTotpNow') : this.app.t('fixNow')
      });
      fixBtn.addEventListener('click', () => this.app.editor.openEditModal(iss.item, {
        focusTotp: isTotpIssue,
        openRecovery: isRecoveryIssue
      }));

      const div = createEl('div', { className: 'audit-alert-card' }, [
        createEl('div', {}, [
          createEl('h4', { text: iss.desc, style: 'font-size: 0.92rem; font-weight: 600;' })
        ]),
        fixBtn
      ]);
      div.style.borderLeftColor = borderColors[iss.type] || 'var(--accent-amber)';
      this.app.auditIssuesList.appendChild(div);
    });
  }
}
