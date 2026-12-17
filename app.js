import { buildCalendar, formatEventTime, parseEventDate, parseEventTime } from './calendar.js?v=am-pm';
import { API_BASE, TURNSTILE_SITE_KEY } from './config.js?v=turnstile';
import { createTimeZonePicker } from './time-zones.js';
const $ = selector => document.querySelector(selector);
const form = $('#event-form');
const timeZonePicker = createTimeZonePicker($('#zone-search'), form.elements.timeZone, $('#zone-options'), $('#zone-empty'));
const zoneHint = 'Try Kathmandu, Eastern Time, or Pacific Time.';
let images = []; let selectedPlace = null;
let imagePreparation;
const inputStatus = $('#input-status');
const startupStatus = $('#startup-status');
const localPreview = location.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(location.hostname) && location.port === '8000';
const usesRenderHealthCheck = !localPreview && Boolean(API_BASE);
let backendStartup;
let backendReadyUntil = 0;
let verificationInProgress = false;
let turnstileScript;
function loadTurnstile() {
  if (turnstileScript) return turnstileScript;
  turnstileScript = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    const fail = () => {
      clearTimeout(timeout);
      script.remove();
      turnstileScript = null;
      reject(new Error('Verification could not load. Try again.'));
    };
    const timeout = setTimeout(fail, 12_000);
    script.onload = () => {
      clearTimeout(timeout);
      if (window.turnstile) resolve();
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  });
  return turnstileScript;
}
async function verificationToken() {
  if (localPreview) return '';
  if (!API_BASE || !TURNSTILE_SITE_KEY) throw new Error('Couldn’t find event details right now. Try again later.');
  if (verificationInProgress) throw new Error('Please wait for the current request to finish.');
  verificationInProgress = true;
  let widget;
  try {
    await loadTurnstile();
    return await new Promise((resolve, reject) => {
      const container = $('#verification');
      const timer = setTimeout(() => reject(new Error('Verification timed out. Please try again.')), 120000);
      const done = callback => value => { clearTimeout(timer); callback(value); };
      try {
        widget = window.turnstile.render(container, {
          sitekey: TURNSTILE_SITE_KEY, action: 'event_creator', execution: 'execute', appearance: 'interaction-only',
          theme: 'dark', size: 'flexible', retry: 'never', 'response-field': false,
          callback: done(resolve),
          'error-callback': done(() => reject(new Error('Verification failed. Please try again.'))),
          'expired-callback': done(() => reject(new Error('Verification expired. Please try again.'))),
          'timeout-callback': done(() => reject(new Error('Verification timed out. Please try again.')))
        });
        window.turnstile.execute('#verification');
      } catch { clearTimeout(timer); reject(new Error('Verification could not start. Please try again.')); }
    });
  } finally {
    if (widget !== undefined) window.turnstile.remove(widget);
    verificationInProgress = false;
  }
}
async function api(path, payload, ready = Promise.resolve(true)) {
  const token = await verificationToken();
  if (!await ready) return null;
  const base = localPreview ? '' : API_BASE;
  const signal = AbortSignal.timeout(50_000);
  let response;
  let result;
  try {
    response = await fetch(base + path, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,turnstileToken:token}),signal});
    result = await response.json().catch(() => null);
  } catch {
    // Use the same short message for server and connection errors.
  }
  if (signal.aborted || response?.status === 504) throw new Error('This took too long. Try again.');
  if (response?.ok && result) return result;
  if (response?.status < 500 && result?.error) throw new Error(result.error);
  throw new Error(path === '/extract' ? 'Couldn’t find event details. Try again.' : 'Couldn’t find locations. Try again.');
}

async function checkBackend() {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    try {
      const timeout = Math.min(20_000, deadline - Date.now());
      if (timeout <= 0) break;
      const response = await fetch(`${API_BASE}/health`, {cache: 'no-store', signal: AbortSignal.timeout(timeout)});
      if (response.ok && (await response.json()).ready === true) return true;
    } catch {
      // Render may serve a temporary loading page while the process starts.
    }
    const pause = Math.min(2_000, deadline - Date.now());
    if (pause > 0) await new Promise(resolve => setTimeout(resolve, pause));
  }
  return false;
}

function prepareBackend() {
  if (!usesRenderHealthCheck || Date.now() < backendReadyUntil) return Promise.resolve(true);
  if (backendStartup) return backendStartup;

  startupStatus.textContent = '';
  const notice = setTimeout(() => {
    startupStatus.textContent = 'Getting ready. This can take about a minute.';
  }, 800);

  backendStartup = checkBackend().then(ready => {
    if (ready) backendReadyUntil = Date.now() + 60_000;
    startupStatus.textContent = ready ? '' : 'Still getting ready. Try again in a moment.';
    return ready;
  }).finally(() => {
    clearTimeout(notice);
    backendStartup = undefined;
  });
  return backendStartup;
}

// Wake the free service with a health check as the page opens.
void prepareBackend();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void prepareBackend();
});

function prepareExtraction() {
  void prepareBackend();
  if (usesRenderHealthCheck && TURNSTILE_SITE_KEY) void loadTurnstile().catch(() => {});
}
$('#source-text').addEventListener('input', prepareExtraction);

function renderImages() {
  const host = $('#attachments'); host.replaceChildren();
  images.forEach((image, index) => { const tag = document.createElement('span'); tag.className = 'attachment'; tag.textContent = image.name; const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '×'; remove.setAttribute('aria-label',`Remove ${image.name}`); remove.onclick = () => { images.splice(index,1); renderImages(); }; tag.append(remove); host.append(tag); });
}
async function compactScreenshot(file) {
  if (file.size < 500_000 || !['image/png', 'image/jpeg'].includes(file.type) || !window.createImageBitmap) return file;
  try {
    const image = await createImageBitmap(file);
    try {
      const {width, height} = image;
      const scale = Math.min(1, 4096 / Math.max(width, height), Math.sqrt(3_000_000 / (width * height)));
      if (scale === 1) return file;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      const resized = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.94));
      return resized?.type === 'image/webp' && resized.size < file.size ? resized : file;
    } finally { image.close(); }
  } catch { return file; }
}

async function prepareFiles(added) {
  if (images.length + added.length > 4) { inputStatus.textContent = 'Add up to four images at a time.'; return; }
  if (added.some(file => !['image/png','image/jpeg','image/webp','image/gif'].includes(file.type))) { inputStatus.textContent = 'Please use PNG, JPG, WEBP, or GIF images.'; return; }
  if (images.reduce((sum, item) => sum + item.size, 0) + added.reduce((sum, file) => sum + file.size, 0) > 5_500_000) { inputStatus.textContent = 'Images must total less than 5.5 MB.'; return; }
  try {
    const read = async file => {
      const image = await compactScreenshot(file);
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve({name:file.name || 'Pasted image',type:image.type,size:image.size,data:reader.result.split(',')[1]});
        reader.onerror = reject;
        reader.readAsDataURL(image);
      });
    };
    images.push(...await Promise.all(added.map(read))); inputStatus.textContent = ''; renderImages();
  } catch { inputStatus.textContent = 'Could not read that image. Please try again.'; }
}

function addFiles(files) {
  const added = [...files].filter(Boolean);
  if (!added.length) return;
  prepareExtraction();
  const batch = (imagePreparation ?? Promise.resolve()).then(() => prepareFiles(added));
  imagePreparation = batch;
  void batch.finally(() => { if (imagePreparation === batch) imagePreparation = undefined; });
}
$('#image-input').addEventListener('change', e => { addFiles(e.target.files); e.target.value = ''; });
const drop = $('#drop-zone'); drop.addEventListener('click', () => $('#image-input').click()); drop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#image-input').click(); } });
for (const name of ['dragenter','dragover']) drop.addEventListener(name,e => { e.preventDefault(); drop.classList.add('drag'); });
for (const name of ['dragleave','drop']) drop.addEventListener(name,e => { e.preventDefault(); drop.classList.remove('drag'); });
drop.addEventListener('drop', e => addFiles(e.dataTransfer.files));
document.addEventListener('paste', e => { const files = [...(e.clipboardData?.items || [])].filter(item => item.kind === 'file' && item.type.startsWith('image/')).map(item => item.getAsFile()).filter(Boolean); if (files.length) { e.preventDefault(); addFiles(files); } });
function localDate() { const d = new Date(); return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'); }
const dateFields = ['startDate', 'endDate'];
const timeFields = ['startTime', 'endTime'];
const temporalFields = [...dateFields, ...timeFields];

function parseTemporalField(field) {
  return dateFields.includes(field.name) ? parseEventDate(field.value, localDate()) : parseEventTime(field.value);
}

function setFieldValue(field, value) {
  field.value = timeFields.includes(field.name) ? formatEventTime(value) : value;
}

for (const name of temporalFields) {
  const field = form.elements[name];
  const picker = field.parentElement.querySelector('.native-picker');
  const button = field.parentElement.querySelector('.picker-button');
  button.hidden = typeof picker.showPicker !== 'function';
  field.addEventListener('input', () => field.removeAttribute('aria-invalid'));
  field.addEventListener('blur', () => {
    const value = parseTemporalField(field);
    if (value) setFieldValue(field, value);
  });
  button.addEventListener('click', () => {
    picker.value = parseTemporalField(field);
    try { picker.showPicker(); }
    catch { field.focus(); }
  });
  picker.addEventListener('change', () => {
    setFieldValue(field, picker.value);
    field.removeAttribute('aria-invalid');
  });
}

function setAllDay() {
  const allDay = form.elements.allDay.checked;
  $('#time-fields').hidden = allDay;
  $('#zone-field').hidden = allDay;
}
form.elements.allDay.addEventListener('change',setAllDay);
$('#extract').addEventListener('click', async () => {
  inputStatus.textContent = ''; const text = $('#source-text').value;
  const button = $('#extract');
  button.disabled = true;
  button.textContent = 'Finding event details…';
  try {
    const ready = prepareBackend();
    if (imagePreparation) await imagePreparation;
    if (!text.trim() && !images.length) {
      if (!inputStatus.textContent) inputStatus.textContent = 'Paste some details or add an image first.';
      return;
    }
    const payload = {text, images:images.map(({type,data})=>({type,data})), today:localDate()};
    const result = await api('/extract', payload, ready);
    if (!result) return;
    const {event} = result;
    for (const key of ['title', ...temporalFields, 'location', 'notes']) {
      setFieldValue(form.elements[key], typeof event[key] === 'string' ? event[key] : '');
    }
    for (const name of temporalFields) form.elements[name].removeAttribute('aria-invalid');
    const eventZone = typeof event.timeZone === 'string' ? event.timeZone.trim() : '';
    timeZonePicker.set(eventZone || Intl.DateTimeFormat().resolvedOptions().timeZone);
    form.elements.allDay.checked = event.allDay === true; setAllDay();
    const warnings = Array.isArray(event.warnings) ? event.warnings.filter(x => typeof x === 'string') : [];
    $('#warnings').textContent = warnings.length ? 'Review: ' + warnings.join(' · ') : ''; $('#warnings').hidden = !warnings.length;
    $('#empty-state').hidden = true; form.hidden = false; selectedPlace = null; $('#location-state').textContent = 'Not verified'; $('#places').replaceChildren(); $('#place-status').textContent = ''; $('#form-status').textContent = '';
    $('#zone-hint').textContent = !eventZone && form.elements.timeZone.value
      ? 'Defaults to your device’s time zone when the event doesn’t specify one.'
      : zoneHint;
  } catch (error) { inputStatus.textContent = error.message || 'Couldn’t find event details. Try again.'; }
  finally { button.disabled = false; button.innerHTML = 'Find event details <span>↗</span>'; }
});
form.elements.location.addEventListener('input', () => { selectedPlace = null; $('#location-state').textContent = 'Not verified'; $('#places').replaceChildren(); });
$('#find-places').addEventListener('click', async () => {
  const query = form.elements.location.value.trim(); const status = $('#place-status'); const list = $('#places');
  if (!query) { status.textContent = 'Enter a venue or address first.'; return; }
  status.textContent = 'Searching Google Maps…'; list.replaceChildren();
  try {
    const {places} = await api('/places',{query});
    if (!places.length) { status.textContent = 'No places found. Refine the search or keep the location unverified.'; return; }
    status.textContent = 'Select the correct place. Results provided by Google Maps.';
    for (const place of places) { const button = document.createElement('button'); button.type = 'button'; button.className = 'place'; button.textContent = place.name; const detail = document.createElement('small'); detail.textContent = [place.address,place.timeZone].filter(Boolean).join(' · '); button.append(detail); button.onclick = () => {
      selectedPlace = place; form.elements.location.value = [place.name,place.address].filter(Boolean).join(', '); $('#location-state').textContent = '✓ Selected on Google Maps'; list.replaceChildren();
      if (place.timeZone && !form.elements.timeZone.value.trim()) { timeZonePicker.set(place.timeZone); $('#zone-hint').textContent = 'Time zone from the selected Google Maps place. Check it against the invitation.'; }
      else if (place.timeZone && form.elements.timeZone.value.trim() !== place.timeZone) $('#zone-hint').textContent = `Google Maps reports ${place.timeZone} for this venue. Your event uses ${form.elements.timeZone.value}; check the invitation and choose the correct zone.`;
      status.textContent = 'Place selected. Confirm this is the venue from your invitation.';
    }; list.append(button); }
  } catch (error) { status.textContent = error.message || 'Could not search for this location.'; }
});
form.addEventListener('submit', e => {
  e.preventDefault();
  const allDay = form.elements.allDay.checked;
  const status = $('#form-status');
  const parsedFields = {};
  for (const name of allDay ? dateFields : temporalFields) {
    const field = form.elements[name];
    const value = parseTemporalField(field);
    if (!value) {
      field.setAttribute('aria-invalid', 'true');
      status.style.color = '';
      status.textContent = dateFields.includes(name)
        ? 'Enter a date like Dec 20, 2026 or tomorrow.'
        : 'Enter a time like 8 PM or 9:30 AM.';
      field.focus();
      return;
    }
    parsedFields[name] = value;
    setFieldValue(field, value);
  }
  if (!allDay && !timeZonePicker.validate()) {
    $('#form-status').style.color = '';
    $('#form-status').textContent = 'Choose an event time zone from the list.';
    return;
  }
  const values = {...Object.fromEntries(new FormData(form).entries()), ...parsedFields, allDay};
  if (selectedPlace?.url) values.notes = [values.notes, `Google Maps: ${selectedPlace.url}`].filter(Boolean).join('\n\n');
  try { const content = buildCalendar(values); const url = URL.createObjectURL(new Blob([content],{type:'text/calendar;charset=utf-8'})); const a = document.createElement('a'); a.href = url; a.download = 'gather-event.ics'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url),1000); $('#form-status').style.color = '#a7d5b1'; $('#form-status').textContent = 'Downloaded. Open the file to add it to Apple Calendar.'; }
  catch (error) { $('#form-status').style.color = ''; $('#form-status').textContent = error.message; }
});
