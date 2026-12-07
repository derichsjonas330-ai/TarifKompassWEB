/* Konfigurator: Tarif- und Kontaktdaten in einem Schritt, anschließend Versandbestätigung */
(function(){
  const form = document.getElementById('konfForm');
  if(!form) return;
  const card  = document.querySelector('.konf');
  const steps = Array.prototype.slice.call(form.querySelectorAll('.konf-step'));
  const bar   = Array.prototype.slice.call(card.querySelectorAll('.konf-bar i'));
  const submitButton = form.querySelector('button[type="submit"]');
  const submitLabel = submitButton ? submitButton.textContent : 'Sparangebot kostenlos anfordern';
  let cur = 0;
  let submitting = false;

  /* Kachel-Auswahl */
  function syncTiles(){
    form.querySelectorAll('.tile input').forEach(function(inp){
      inp.closest('.tile').classList.toggle('sel', inp.checked);
    });
    syncConsumption();
  }
  form.querySelectorAll('.tile input').forEach(function(inp){
    inp.addEventListener('change', syncTiles);
  });
  syncTiles();

  function syncConsumption(){
    const both = document.getElementById('k-beide').checked;
    const sparte = form.sparte.value;
    const kwh = document.getElementById('k-kwh');
    document.getElementById('k-kwh-lbl').textContent = (sparte === 'Gas' ? 'Gasverbrauch' : sparte === 'Heizstrom' ? 'Heizstromverbrauch' : 'Stromverbrauch') + ' pro Jahr (kWh) – optional';
    kwh.placeholder = sparte === 'Gas' ? 'z. B. 12000' : sparte === 'Heizstrom' ? 'z. B. 5000' : 'z. B. 3200';
    document.getElementById('k-verbrauch-hint').textContent = 'Freiwillige Angabe. Sie können Ihre Anfrage auch ohne Jahresverbrauch senden.'
      + (both ? ' Die Abrechnung der zweiten Sparte können Sie später nachreichen.' : '');
    mark(kwh, false);
    setErr('err2', '');
  }
  document.getElementById('k-beide').addEventListener('change', function(){
    // "Strom und Gas" must never silently replace a heat-pump request.
    if(document.getElementById('k-beide').checked && form.sparte.value === 'Heizstrom'){
      form.querySelector('input[name="sparte"][value="Strom"]').checked = true;
    }
    syncTiles();
  });
  form.querySelector('input[name="sparte"][value="Heizstrom"]').addEventListener('change', function(){
    if(form.sparte.value === 'Heizstrom') document.getElementById('k-beide').checked = false;
    syncConsumption();
  });

  /* Formular und Versandbestätigung */
  function showIntroduction(){
    window.scrollTo({top:0, left:0, behavior:'instant'});
  }
  function show(i){
    steps.forEach(function(s,n){ s.hidden = n !== i; });
    bar.forEach(function(b,n){ b.className = n < i ? 'done' : (n === i ? 'now' : ''); });
    cur = i;
    steps[i].focus({preventScroll:true});
    showIntroduction();
  }
  // Entry links return to the same complete view and keep previously entered data.
  document.addEventListener('click', function(e){
    if(e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = e.target.closest('a[href]');
    if(!link || link.hasAttribute('download') || (link.getAttribute('target') && link.getAttribute('target') !== '_self')) return;
    const target = new URL(link.href, window.location.href);
    if(target.origin !== window.location.origin || target.pathname !== window.location.pathname || target.search !== window.location.search || target.hash !== '#analyse') return;
    if(submitting){ e.preventDefault(); return; }
    e.preventDefault();
    clearErr();
    show(0);
  });
  form.addEventListener('click', function(e){
    const again = e.target.closest('[data-restart]');
    if(submitting) return;
    if(again){
      form.reset(); syncTiles(); clearErr(); submitting = false;
      if(submitButton){ submitButton.disabled = false; submitButton.textContent = submitLabel; }
      show(0);
    }
  });

  /* Prüfung */
  function setErr(id, msg){
    const el = document.getElementById(id);
    if(!el) return;
    el.textContent = msg || '';
    el.classList.toggle('on', !!msg);
  }
  function clearErr(){
    setErr('err2',''); setErr('err4','');
    form.querySelectorAll('.field.bad').forEach(function(f){ f.classList.remove('bad'); });
  }
  function mark(el, bad){
    const f = el.closest('.field');
    if(f) f.classList.toggle('bad', bad);
  }
  function focusError(el){
    // The single-step form may exceed the mobile viewport. Let the browser
    // scroll the invalid input into view so it can be corrected immediately.
    el.focus();
  }
  function check(){
    clearErr();
    const plz = document.getElementById('k-plz'), kwh = document.getElementById('k-kwh');
    const okPlz = /^\d{5}$/.test(plz.value.trim());
    const entered = kwh.value.trim();
    const raw = entered.replace(/[.\s']/g,'');
    const okKwh = entered === '' || (/^\d{1,6}$/.test(raw) && +raw > 0);
    mark(plz, !okPlz); mark(kwh, !okKwh);
    if(!okPlz){ setErr('err2','Bitte geben Sie eine 5-stellige Postleitzahl ein.'); focusError(plz); return false; }
    if(!okKwh){ setErr('err2','Bitte geben Sie einen gültigen Jahresverbrauch ein, z. B. 3200, oder lassen Sie das optionale Feld leer.'); focusError(kwh); return false; }

    const tel = document.getElementById('k-telefon'), email = document.getElementById('k-email'), cs = document.getElementById('k-consent');
    const phoneValue = tel.value.trim(), emailValue = email.value.trim();
    const okTel = phoneValue.length <= 100 && /^[+0(][\d\s\/().-]{6,}$/.test(phoneValue)
      && phoneValue.replace(/\D/g,'').length >= 7;
    const okEmail = emailValue === '' || (emailValue.length <= 254 && /^[^@\s]+@[^@\s]+\.[a-zA-Z]{2,}$/.test(emailValue));
    mark(tel, !okTel); mark(email, !okEmail);
    if(!phoneValue){ setErr('err4','Bitte geben Sie Ihre Telefonnummer an. Sie ist für die persönliche Rückmeldung erforderlich.'); focusError(tel); return false; }
    if(!okTel){ setErr('err4','Bitte geben Sie eine gültige Telefonnummer ein.'); focusError(tel); return false; }
    if(!okEmail){ setErr('err4','Bitte geben Sie eine gültige E-Mail-Adresse ein.'); focusError(email); return false; }
    if(!cs.checked){ setErr('err4','Bitte bestätigen Sie, dass Sie die Datenschutzerklärung zur Kenntnis genommen haben.'); focusError(cs); return false; }
    return true;
  }

  const nf = new Intl.NumberFormat('de-DE');

  function angaben(){
    const eigen = document.getElementById('k-kwh').value.trim().replace(/[.\s']/g,'');
    const beide = document.getElementById('k-beide').checked;
    return {
      sparte: beide ? 'Strom und Gas' : form.sparte.value,
      objekt: form.objekt.value,
      verbrauch: eigen ? nf.format(+eigen) + ' kWh ' + form.sparte.value + ' (Ihre Angabe)' : 'Nicht bekannt, persönlich klären'
    };
  }

  function ergebnis(){
    const r = angaben();
    document.getElementById('k-est').textContent = 'In Prüfung';
    document.getElementById('k-verbrauch-berechnet').value = r.verbrauch;
    document.getElementById('k-sparpotenzial').value = 'Noch nicht ermittelt';
    const zeilen = [
      ['Sparte', r.sparte === 'Heizstrom' ? 'Heizstrom (Wärmepumpe)' : r.sparte],
      ['Objekt', r.objekt],
      ['Postleitzahl', document.getElementById('k-plz').value.trim()],
      ['Jahresverbrauch', r.verbrauch]
    ];
    document.getElementById('k-sum').innerHTML = zeilen.map(function(z){
      return '<li><span>' + z[0] + '</span><span>' + z[1].replace(/[<>&]/g,'') + '</span></li>';
    }).join('');
  }

  form.addEventListener('submit', async function(e){
    e.preventDefault();
    if(submitting || cur !== 0 || !check()) return;

    // Keep the original contact field available for existing form notifications.
    document.getElementById('k-kontakt').value = [
      document.getElementById('k-telefon').value.trim(),
      document.getElementById('k-email').value.trim()
    ].filter(Boolean).join(' / ');

    if(window.PaschenCookieConsent){
      window.PaschenCookieConsent.syncLeadFields(form);
      window.PaschenCookieConsent.ensureRequestId(form);
    }
    ergebnis();
    submitting = true;
    setErr('err4','');
    if(submitButton){ submitButton.disabled = true; submitButton.textContent = 'Anfrage wird gesendet …'; }

    try{
      const response = await fetch('/', {
        method:'POST',
        headers:{'Content-Type':'application/x-www-form-urlencoded'},
        body:new URLSearchParams(new FormData(form)).toString()
      });
      if(!response.ok) throw new Error('Übermittlung fehlgeschlagen: ' + response.status);
      // Measurement must never turn an accepted inquiry into a visible form error.
      try{
        if(window.PaschenCookieConsent && window.PaschenCookieConsent.recordSuccessfulSubmission){
          window.PaschenCookieConsent.recordSuccessfulSubmission();
        }
      } catch(_error){ /* Inquiry delivery is independent of optional tracking. */ }
      show(1);
      // Keep the confirmation visible while the success page loads.
      window.location.assign(form.getAttribute('action') || '/danke');
    } catch(err){
      submitting = false;
      if(submitButton){ submitButton.disabled = false; submitButton.textContent = submitLabel; }
      setErr('err4','Die Anfrage konnte gerade nicht übermittelt werden. Bitte versuchen Sie es erneut oder kontaktieren Sie mich telefonisch.');
    }
  });
})();
