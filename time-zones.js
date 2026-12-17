// Extra city names and common search terms for time zones with several names.
const featured = [
  ['Asia/Kathmandu', 'Kathmandu', 'Nepal', ['Katmandu']],
  ['America/New_York', 'New York', 'Eastern Time', ['ET', 'EST', 'EDT', 'US/Eastern']],
  ['America/Los_Angeles', 'Los Angeles', 'Pacific Time', ['PT', 'PST', 'PDT', 'US/Pacific', 'Seattle', 'San Francisco']],
  ['America/Chicago', 'Chicago', 'Central Time', ['CT', 'CST', 'CDT', 'US/Central']],
  ['America/Denver', 'Denver', 'Mountain Time', ['MT', 'MST', 'MDT', 'US/Mountain']],
  ['America/Phoenix', 'Phoenix', 'Arizona', []],
  ['America/Toronto', 'Toronto', 'Canada', []],
  ['America/Vancouver', 'Vancouver', 'Canada', []],
  ['America/Mexico_City', 'Mexico City', 'Mexico', []],
  ['America/Sao_Paulo', 'São Paulo', 'Brazil', []],
  ['Europe/London', 'London', 'United Kingdom', ['UK time', 'British time']],
  ['Europe/Paris', 'Paris', 'France', []],
  ['Europe/Berlin', 'Berlin', 'Germany', []],
  ['Europe/Kyiv', 'Kyiv', 'Ukraine', ['Kiev']],
  ['Africa/Johannesburg', 'Johannesburg', 'South Africa', []],
  ['Asia/Dubai', 'Dubai', 'United Arab Emirates', []],
  ['Asia/Kolkata', 'Kolkata', 'India Standard Time', ['Calcutta', 'Delhi', 'New Delhi', 'Mumbai', 'Bengaluru', 'Bangalore']],
  ['Asia/Dhaka', 'Dhaka', 'Bangladesh', []],
  ['Asia/Singapore', 'Singapore', '', []],
  ['Asia/Shanghai', 'Shanghai', 'China', ['Beijing']],
  ['Asia/Hong_Kong', 'Hong Kong', '', []],
  ['Asia/Tokyo', 'Tokyo', 'Japan', []],
  ['Australia/Sydney', 'Sydney', 'Australia', []],
  ['Pacific/Auckland', 'Auckland', 'New Zealand', []],
  ['UTC', 'UTC', '', ['Coordinated Universal Time', 'GMT']],
];

const ianaAliases = new Map([
  ['Asia/Katmandu', 'Asia/Kathmandu'],
  ['Asia/Calcutta', 'Asia/Kolkata'],
  ['Europe/Kiev', 'Europe/Kyiv'],
]);
const normalize = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/['’]/g, '').replace(/[\/_.,·-]+/g, ' ').trim().replace(/\s+/g, ' ');
const abbreviation = /^[a-z]{2,3}$/i;

function makeZone(id, city, detail = '', aliases = []) {
  const label = detail ? `${city} · ${detail}` : city;
  const exact = [city, label, id, ...aliases.filter(alias => !abbreviation.test(alias))];
  if (detail.endsWith(' Time')) exact.push(detail);
  return {
    id,
    label,
    exact: exact.map(normalize),
    terms: [id, city, label, detail, ...aliases].map(normalize),
  };
}

const zones = new Map(featured.map(args => [args[0], makeZone(...args)]));

function otherZone(id) {
  const city = id.split('/').at(-1).replaceAll('_', ' ');
  return makeZone(id, city);
}

const otherIds = (Intl.supportedValuesOf?.('timeZone') ?? [])
  .map(id => ianaAliases.get(id) ?? id)
  .filter(id => !zones.has(id));
const otherZones = [...new Set(otherIds)].map(otherZone)
  .sort((a, b) => a.label.localeCompare(b.label));
for (const zone of otherZones) zones.set(zone.id, zone);

function fromId(value) {
  const id = ianaAliases.get(value) ?? value;
  if (zones.has(id)) return zones.get(id);
  try {
    const resolved = new Intl.DateTimeFormat('en', {timeZone: id}).resolvedOptions().timeZone;
    if (value === 'EST' || value === 'MST' || value === 'HST') {
      return makeZone(id, value, 'Fixed offset');
    }
    const canonical = ianaAliases.get(resolved) ?? resolved;
    return zones.get(canonical) ?? otherZone(canonical);
  } catch {
    return null;
  }
}

function searchZones(value) {
  const query = normalize(value);
  const words = query.split(' ');
  const matches = [...zones.values()].filter(zone =>
    words.every(word => zone.terms.some(term => term.includes(word))));
  if (!query) return matches;
  const score = zone => zone.terms.includes(query) ? 0 :
    zone.terms.some(term => term.startsWith(query)) ? 1 : 2;
  return matches.sort((a, b) => score(a) - score(b));
}

export function timeZoneLabel(id) {
  return fromId(id)?.label ?? id;
}

export function createTimeZonePicker(input, zoneId, list, empty) {
  let matches = [];
  let active = -1;

  function close() {
    list.hidden = empty.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  }

  function select(zone) {
    zoneId.value = zone?.id ?? '';
    input.value = zone?.label ?? '';
    input.removeAttribute('aria-invalid');
    close();
  }

  function render() {
    matches = searchZones(zoneId.value ? '' : input.value);
    active = -1;
    input.removeAttribute('aria-activedescendant');
    const options = matches.map((zone, index) => {
      const option = document.createElement('li');
      option.id = `zone-option-${index}`;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.textContent = zone.label;
      option.addEventListener('click', () => select(zone));
      return option;
    });
    list.replaceChildren(...options);
    list.scrollTop = 0;
    list.hidden = !options.length;
    empty.hidden = Boolean(options.length);
    input.setAttribute('aria-expanded', String(Boolean(options.length)));
  }

  function commitTypedValue() {
    if (zoneId.value || !input.value.trim()) return;
    const exact = searchZones(input.value).filter(zone => zone.exact.includes(normalize(input.value)));
    if (exact.length === 1) select(exact[0]);
  }

  input.addEventListener('focus', () => {
    input.select();
    render();
  });
  input.addEventListener('click', () => {
    if (list.hidden) render();
  });
  input.addEventListener('input', () => {
    zoneId.value = '';
    input.removeAttribute('aria-invalid');
    render();
  });
  input.addEventListener('blur', event => {
    if (list.contains(event.relatedTarget)) return;
    commitTypedValue();
    close();
  });
  // Keep the text field focused when a mouse user clicks an option.
  list.addEventListener('mousedown', event => event.preventDefault());
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      close();
      return;
    }
    if (event.key === 'Enter' && (!list.hidden || !empty.hidden)) {
      event.preventDefault();
      if (active >= 0) select(matches[active]);
      else commitTypedValue();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (list.hidden) render();
    if (!matches.length) return;
    event.preventDefault();
    list.children[active]?.setAttribute('aria-selected', 'false');
    const step = event.key === 'ArrowDown' ? 1 : -1;
    active = active < 0 && step < 0 ? matches.length - 1 :
      Math.max(0, Math.min(matches.length - 1, active + step));
    const option = list.children[active];
    option.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', option.id);
    option.scrollIntoView({block: 'nearest'});
  });

  return {
    set(value) { select(value ? fromId(value) : null); },
    validate() {
      commitTypedValue();
      if (zoneId.value) return true;
      input.focus();
      input.setAttribute('aria-invalid', 'true');
      return false;
    },
  };
}
