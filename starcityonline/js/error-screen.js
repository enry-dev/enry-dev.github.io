(() => {
  let fatal = false;
  let overlay = null;
  let reloadButton = null;

  window.__gameFatalError = false;

  function showGameError(error, context = 'Errore JavaScript') {
    if (fatal) return;
    fatal = true;
    window.__gameFatalError = true;

    const message = error && error.stack
      ? error.stack
      : error && error.message
        ? error.message
        : String(error || 'Errore JavaScript non identificato');
    const host = document.body || document.documentElement;
    overlay = document.createElement('section');
    overlay.id = 'game-error-overlay';
    overlay.setAttribute('role', 'alertdialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'game-error-title');
    overlay.innerHTML = `
      <div class="pause-panel game-error-panel">
        <div class="game-error-kicker">STAR CITY // ERRORE CRITICO</div>
        <h1 id="game-error-title">ERRORE DI GIOCO</h1>
        <p>Il gioco è stato bloccato per evitare altri problemi. Ricarica la pagina per riprendere.</p>
        <div class="game-error-details">
          <div class="game-error-details-label">DETTAGLI TECNICI</div>
          <pre id="game-error-details"></pre>
        </div>
        <div class="pause-actions game-error-actions">
          <button id="game-error-reload" type="button">RICARICA LA PAGINA</button>
        </div>
      </div>`;
    host.appendChild(overlay);
    overlay.querySelector('#game-error-details').textContent = `${context}\n\n${message}`;
    reloadButton = overlay.querySelector('#game-error-reload');
    reloadButton.focus();

    if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
    window.dispatchEvent(new Event('gamefatalerror'));
  }

  function blockGameplayInput(event) {
    if (!fatal) return;
    if (reloadButton && reloadButton.contains(event.target)) {
      event.stopImmediatePropagation();
      if (event.type === 'click') {
        event.preventDefault();
        window.location.reload();
      }
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  [
    'keydown', 'keyup', 'keypress', 'mousedown', 'mouseup', 'click',
    'dblclick', 'contextmenu', 'wheel', 'pointerdown', 'pointerup',
    'pointermove', 'pointercancel', 'touchstart', 'touchmove', 'touchend'
  ].forEach(type => window.addEventListener(type, blockGameplayInput, {capture: true, passive: false}));

  window.addEventListener('error', event => {
    if (event.target !== window || (!event.error && !event.message)) return;
    showGameError(event.error || event.message, event.filename
      ? `${event.filename}:${event.lineno || 0}:${event.colno || 0}`
      : 'Errore JavaScript');
  }, true);

  window.addEventListener('unhandledrejection', event => {
    showGameError(event.reason, 'Promise rifiutata senza gestione');
  });

  window.__triggerGameError = () => {
    showGameError(new Error('Errore di test richiesto dalla console.'), 'Test manuale');
  };
})();
