import { buildCalendar, formatEventTime, parseEventDate, parseEventTime } from './calendar.js?v=share-1';
import { API_BASE, TURNSTILE_SITE_KEY } from './config.js?v=edge';
import { createShareLink, eventFragment, expiredShareLink, invalidShareLink, isShareToken, readLegacyShareLink, sharedEvent, shareFragment, shareLifetime } from './share.js?v=secure-share';
import { createTimeZonePicker, timeZoneLabel } from './time-zones.js?v=share-1';
const $ = selector => document.querySelector(selector);
const form = $('#event-form');
const timeZonePicker = createTimeZonePicker($('#zone-search'), form.elements.timeZone, $('#zone-options'), $('#zone-empty'));
const zoneHint = 'Try Kathmandu, Eastern Time, or Pacific Time.';
let images = []; let selectedPlace = null;
let imagePreparation;
let eventIdentity;
const inputStatus = $('#input-status');
const localPreview = location.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(location.hostname) && location.port === '8000';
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
async function verificationToken(selector) {
  if (localPreview) return '';
  if (!API_BASE || !TURNSTILE_SITE_KEY) throw new Error('Couldn’t find event details right now. Try again later.');
  if (verificationInProgress) throw new Error('Please wait for the current request to finish.');
  verificationInProgress = true;
  let widget;
  try {
    await loadTurnstile();
    return await new Promise((resolve, reject) => {
      const container = $(selector);
      const timer = setTimeout(() => reject(new Error('Verification timed out. Please try again.')), 120000);
      const done = callback => value => { clearTimeout(timer); callback(value); };
      try {
        widget = window.turnstile.render(container, {
          sitekey: TURNSTILE_SITE_KEY, action: 'event_creator', execution: 'execute', appearance: 'interaction-only',
          theme: 'dark', size: container.clientWidth < 300 ? 'compact' : 'flexible', retry: 'never', 'response-field': false,
          callback: done(resolve),
          'error-callback': done(() => reject(new Error('Verification failed. Please try again.'))),
          'expired-callback': done(() => reject(new Error('Verification expired. Please try again.'))),
          'timeout-callback': done(() => reject(new Error('Verification timed out. Please try again.')))
        });
        window.turnstile.execute(selector);
      } catch { clearTimeout(timer); reject(new Error('Verification could not start. Please try again.')); }
    });
  } finally {
    if (widget !== undefined) window.turnstile.remove(widget);
    verificationInProgress = false;
  }
}
async function api(path, payload) {
  const token = await verificationToken(path === '/shares' ? '#share-verification' : '#verification');
  const base = localPreview ? '' : API_BASE;
  let headers;
  let body;
  if (path === '/extract') {
    headers = {'X-Turnstile-Token': token};
    const files = payload.images.map(image => image.blob);
    const metadata = new TextEncoder().encode(JSON.stringify({
      text: payload.text, today: payload.today, images: files.map(({type, size}) => ({type, size})),
    }));
    const prefix = new DataView(new ArrayBuffer(4));
    prefix.setUint32(0, metadata.byteLength);
    body = new Blob([prefix, metadata, ...files], {type:'application/octet-stream'});
  } else {
    headers = {'Content-Type': 'application/json'};
    body = JSON.stringify({...payload, turnstileToken: token});
  }
  const signal = AbortSignal.timeout(50_000);
  let response;
  let result;
  try {
    response = await fetch(base + path, {method:'POST', headers, body, signal});
    result = await response.json().catch(() => null);
  } catch {
    // Use the same short message for server and connection errors.
  }
  if (signal.aborted || response?.status === 504) throw new Error('This took too long. Try again.');
  if (response?.ok && result) return result;
  if (response?.status < 500 && result?.error) throw new Error(result.error);
  if (path === '/shares') throw new Error('Couldn’t create a link. Try again.');
  throw new Error(path === '/extract' ? 'Couldn’t find event details. Try again.' : 'Couldn’t find locations. Try again.');
}

function preloadVerification() {
  if (!localPreview && API_BASE && TURNSTILE_SITE_KEY) void loadTurnstile().catch(() => {});
}
$('#source-text').addEventListener('input', preloadVerification);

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
    const prepared = await Promise.all(added.map(compactScreenshot));
    images.push(...prepared.map((blob, index) => ({name:added[index].name || 'Pasted image', size:blob.size, blob})));
    inputStatus.textContent = '';
    renderImages();
  } catch { inputStatus.textContent = 'Could not read that image. Please try again.'; }
}

function addFiles(files) {
  const added = [...files].filter(Boolean);
  if (!added.length) return;
  preloadVerification();
  const batch = (imagePreparation ?? Promise.resolve()).then(() => prepareFiles(added));
  imagePreparation = batch;
  void batch.finally(() => { if (imagePreparation === batch) imagePreparation = undefined; });
}
$('#image-input').addEventListener('change', e => { addFiles(e.target.files); e.target.value = ''; });
const drop = $('#drop-zone'); drop.addEventListener('click', () => $('#image-input').click());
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
  if (temporalFields.includes(field.name)) {
    field.parentElement.querySelector('.native-picker').value = parseTemporalField(field);
  }
}

const touchPicker = matchMedia('(any-pointer: coarse)');
for (const name of temporalFields) {
  const field = form.elements[name];
  const control = field.parentElement;
  const picker = control.querySelector('.native-picker');
  const button = control.querySelector('.picker-button');
  function setPickerMode() {
    const direct = touchPicker.matches || typeof picker.showPicker !== 'function';
    control.classList.toggle('direct-picker', direct);
    button.hidden = direct;
    picker.tabIndex = direct ? 0 : -1;
    picker.setAttribute('aria-hidden', String(!direct));
  }
  setPickerMode();
  touchPicker.addEventListener('change', setPickerMode);
  field.addEventListener('input', () => {
    field.removeAttribute('aria-invalid');
    picker.value = parseTemporalField(field);
  });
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
    if (imagePreparation) await imagePreparation;
    if (!text.trim() && !images.length) {
      if (!inputStatus.textContent) inputStatus.textContent = 'Paste some details or add an image first.';
      return;
    }
    const payload = {text, images, today:localDate()};
    const {event} = await api('/extract', payload);
    for (const key of ['title', ...temporalFields, 'location', 'notes']) {
      setFieldValue(form.elements[key], typeof event[key] === 'string' ? event[key] : '');
    }
    for (const name of temporalFields) form.elements[name].removeAttribute('aria-invalid');
    const eventZone = typeof event.timeZone === 'string' ? event.timeZone.trim() : '';
    timeZonePicker.set(eventZone || Intl.DateTimeFormat().resolvedOptions().timeZone);
    form.elements.allDay.checked = event.allDay === true; setAllDay();
    const warnings = Array.isArray(event.warnings) ? event.warnings.filter(x => typeof x === 'string') : [];
    $('#warnings').textContent = warnings.length ? 'Review: ' + warnings.join(' · ') : ''; $('#warnings').hidden = !warnings.length;
    $('#empty-state').hidden = true; form.hidden = false; selectedPlace = null; eventIdentity = undefined; $('#location-state').textContent = 'Not verified'; $('#places').replaceChildren(); $('#place-status').textContent = ''; $('#form-status').textContent = '';
    $('#zone-hint').textContent = !eventZone && form.elements.timeZone.value
      ? 'Defaults to your device’s time zone when the event doesn’t specify one.'
      : zoneHint;
    if (matchMedia('(max-width: 740px)').matches) {
      const preview = $('#preview-title');
      preview.focus({preventScroll:true});
      preview.scrollIntoView();
    }
  } catch (error) { inputStatus.textContent = error.message || 'Couldn’t find event details. Try again.'; }
  finally { button.disabled = false; button.innerHTML = 'Find event details <span aria-hidden="true">↗</span>'; }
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
function downloadCalendar(content) {
  const url = URL.createObjectURL(new Blob([content], {type:'text/calendar;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'patro-event.ics';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function shareCalendar(event, identity) {
  if (localPreview) throw new Error('Open the live Patro site to create a share link.');
  const button = $('#share-event');
  button.disabled = true;
  button.textContent = 'Creating link…';
  try {
    const {token} = await api('/shares', {event, ...identity});
    $('#share-url').value = createShareLink(location.href, token);
    $('#share-status').textContent = '';
    const send = $('#send-share');
    send.hidden = !navigator.share;
    send.onclick = async () => {
      try {
        await navigator.share({title:event.title, url:$('#share-url').value});
      } catch (error) {
        if (error.name !== 'AbortError') $('#share-status').textContent = 'Use Copy link to share this event.';
      }
    };
    $('#share-dialog').showModal();
  } finally {
    button.disabled = false;
    button.textContent = 'Share';
  }
}

$('#copy-share').addEventListener('click', async () => {
  const input = $('#share-url');
  const status = $('#share-status');
  try {
    await navigator.clipboard.writeText(input.value);
    status.textContent = 'Link copied.';
  } catch {
    input.focus();
    input.select();
    status.textContent = 'Copy the selected link.';
  }
});

form.addEventListener('submit', async e => {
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
        : 'Enter a time like 8 PM or 1030p.';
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
  try {
    eventIdentity ??= {uid:crypto.randomUUID(), createdAt:Date.now()};
    const content = buildCalendar(values, eventIdentity.createdAt, eventIdentity.uid);
    status.textContent = '';
    if (e.submitter?.id === 'share-event') {
      await shareCalendar(values, eventIdentity);
    } else {
      downloadCalendar(content);
      status.style.color = '#a7d5b1';
      status.textContent = 'Downloaded. Open the file to add it to Apple Calendar.';
    }
  } catch (error) {
    status.style.color = '';
    status.textContent = error.message;
  }
});

const sharedDateFormat = new Intl.DateTimeFormat(undefined, {dateStyle:'long', timeZone:'UTC'});
function sharedSchedule(event) {
  const start = sharedDateFormat.format(new Date(`${event.startDate}T00:00:00Z`));
  const end = sharedDateFormat.format(new Date(`${event.endDate}T00:00:00Z`));
  const range = start === end ? start : `${start} – ${end}`;
  if (event.allDay) return `${range}\nAll day`;

  const startTime = formatEventTime(event.startTime);
  const endTime = formatEventTime(event.endTime);
  const when = start === end ? `${start}\n${startTime} – ${endTime}` : `${start}, ${startTime} – ${end}, ${endTime}`;
  return `${when}\n${timeZoneLabel(event.timeZone)}`;
}

let sharedExpiryTimer;
let sharedRequest;
let checkSharedExpiry;

async function readSharedLink(hash, signal) {
  if (hash.startsWith(eventFragment)) return readLegacyShareLink(hash);
  const token = hash.slice(shareFragment.length);
  if (!isShareToken(token)) throw new Error(invalidShareLink);

  const started = Date.now();
  const unavailable = 'Couldn’t open this event link. Try again.';
  let response;
  try {
    response = await fetch(API_BASE + '/shares/read', {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({token}), cache:'no-store', signal,
    });
  } catch {
    throw new Error(unavailable);
  }
  if (response.status === 410) return {expired:true};
  if (response.status === 404) throw new Error(invalidShareLink);
  if (!response.ok) throw new Error(unavailable);
  const result = await response.json();
  if (!Number.isFinite(result.expiresIn) || result.expiresIn > shareLifetime) throw new Error(unavailable);
  return {...sharedEvent(result), expiresAt:started + result.expiresIn};
}

async function renderSharedEvent() {
  clearTimeout(sharedExpiryTimer);
  sharedRequest?.abort();
  checkSharedExpiry = undefined;
  const hash = location.hash;
  const showingShare = hash.startsWith(shareFragment) || hash.startsWith(eventFragment);
  $('#creator').hidden = showingShare;
  $('#shared-event').hidden = !showingShare;
  document.title = 'Patro — event creator';
  if (!showingShare) return;

  const title = $('#shared-title');
  const schedule = $('#shared-schedule');
  const place = $('#shared-location');
  const notes = $('#shared-notes');
  const download = $('#shared-download');
  const status = $('#shared-status');
  function showUnavailable(message) {
    document.title = 'Patro — event creator';
    title.textContent = 'Shared event';
    for (const field of [schedule, place, notes]) {
      field.textContent = '';
      field.hidden = true;
    }
    download.hidden = true;
    download.onclick = null;
    status.textContent = message;
  }
  showUnavailable('Opening event…');
  const request = new AbortController();
  sharedRequest = request;
  const timeout = setTimeout(() => request.abort(), 15_000);
  try {
    const {event, uid, createdAt, expiresAt, expired} = await readSharedLink(hash, request.signal);
    if (sharedRequest !== request || location.hash !== hash) return;
    if (expired || Date.now() >= expiresAt) {
      showUnavailable(expiredShareLink);
      return;
    }
    const calendar = buildCalendar(event, createdAt, uid);
    document.title = `${event.title} — Patro`;
    title.textContent = event.title;
    schedule.textContent = sharedSchedule(event);
    schedule.hidden = false;
    place.textContent = event.location;
    place.hidden = !event.location;
    notes.textContent = event.notes;
    notes.hidden = !event.notes;
    status.textContent = '';
    download.hidden = false;
    checkSharedExpiry = () => {
      if (Date.now() < expiresAt) return false;
      showUnavailable(expiredShareLink);
      checkSharedExpiry = undefined;
      return true;
    };
    download.onclick = () => {
      if (!checkSharedExpiry()) downloadCalendar(calendar);
    };
    sharedExpiryTimer = setTimeout(checkSharedExpiry, Math.min(shareLifetime, Math.max(0, expiresAt - Date.now())));
  } catch (error) {
    if (sharedRequest === request && location.hash === hash) showUnavailable(error.message);
  } finally {
    clearTimeout(timeout);
  }
}

window.addEventListener('hashchange', renderSharedEvent);
window.addEventListener('pageshow', () => checkSharedExpiry?.());
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkSharedExpiry?.();
});
renderSharedEvent();
