import {
  extractMasterEvents,
  toMasterEvent
} from '../domain/calendar-model.js';

const LINK_KEY = 'pocket.calendar.link.v1';
const NS_KEY_PREFIX = 'pocket.calendar.ns.v1.';
const LOCAL_KEY = 'pocket.calendar.local.v1';
const LEGACY_KEY = 'pocket.calendar.state.v4';
export const DEFAULT_NAMESPACE = 'default';
const VALID_PAGES = Object.freeze(['agenda', 'month', 'todo', 'settings']);

function readJson(storage, key) {
  try {
    const raw = storage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeJson(storage, key, value) {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function pickData(raw) {
  return {
    identity: raw.identity || null,
    lastSeq: Number(raw.lastSeq || 0),
    masterEvents: raw.masterEvents,
    todos: raw.todos,
    agents: raw.agents,
    offlineQueue: raw.offlineQueue
  };
}

function dataKeyFor(link) {
  if (link?.mode === 'cloud' && link.namespace) {
    return `${NS_KEY_PREFIX}${link.namespace}`;
  }
  return LOCAL_KEY;
}

export function loadNamespaceState(storage, namespace) {
  if (!storage || !namespace) {
    return null;
  }
  return readJson(storage, `${NS_KEY_PREFIX}${namespace}`);
}

export function loadPersistedBundle(storage) {
  if (!storage) {
    return null;
  }
  const link = readJson(storage, LINK_KEY);
  if (link) {
    return { link, data: readJson(storage, dataKeyFor(link)) };
  }
  const legacy = readJson(storage, LEGACY_KEY);
  if (!legacy) {
    return null;
  }
  const migratedLink = {
    mode: legacy.mode === 'cloud' ? 'cloud' : 'demo',
    baseUrl: String(legacy.baseUrl || ''),
    namespace: DEFAULT_NAMESPACE,
    theme: legacy.theme
  };
  const migratedData = pickData(legacy);
  writeJson(storage, LINK_KEY, migratedLink);
  writeJson(storage, dataKeyFor(migratedLink), migratedData);
  storage.removeItem?.(LEGACY_KEY);
  return { link: migratedLink, data: migratedData };
}

export function hasScope(identity, required) {
  const scopes = identity?.scopes || [];
  return scopes.includes('*') || scopes.includes(required);
}

export function resolveLocalDeviceFlag(state, isNative) {
  return (
    Boolean(isNative) ||
    state.mode !== 'cloud' ||
    state.identity?.source === 'local'
  );
}

export function upsertByRevision(list, idKey, incoming) {
  const id = incoming[idKey];
  const idx = list.findIndex((item) => item[idKey] === id);
  if (idx === -1) {
    return [incoming, ...list];
  }
  if ((list[idx].revision || 0) > (incoming.revision || 0)) {
    return list;
  }
  const copy = [...list];
  copy[idx] = incoming;
  return copy;
}

export function deleteByRevision(list, idKey, entityId, revision) {
  const idx = list.findIndex((item) => item[idKey] === entityId);
  if (idx === -1) {
    return list;
  }
  if (revision && (list[idx].revision || 0) > revision) {
    return list;
  }
  return list.filter((item) => item[idKey] !== entityId);
}

export function mergeMasterEvents(existingList, instances) {
  let next = [...existingList];
  for (const master of extractMasterEvents(instances || [])) {
    next = upsertByRevision(next, 'event_id', master);
  }
  return next;
}

export function mergeTodoList(existingList, incomingTodos) {
  let next = [...existingList];
  for (const item of incomingTodos || []) {
    next = upsertByRevision(next, 'todo_id', item);
  }
  return next;
}

export function applySyncFrame(data, frame) {
  const seq = Math.max(data.lastSeq || 0, Number(frame.seq || 0));
  if (frame.entity_type === 'event') {
    const masterEvents = frame.action === 'delete'
      ? deleteByRevision(
        data.masterEvents, 'event_id', frame.entity_id, frame.revision
      )
      : upsertByRevision(
        data.masterEvents, 'event_id', toMasterEvent(frame.payload)
      );
    return { ...data, lastSeq: seq, masterEvents };
  }
  if (frame.entity_type === 'todo') {
    const todos = frame.action === 'delete'
      ? deleteByRevision(data.todos, 'todo_id', frame.entity_id, frame.revision)
      : upsertByRevision(data.todos, 'todo_id', { ...frame.payload });
    return { ...data, lastSeq: seq, todos };
  }
  return { ...data, lastSeq: seq };
}

export function applySyncBatch(data, frames) {
  let next = data;
  for (const frame of frames || []) {
    next = applySyncFrame(next, frame);
  }
  return next;
}

export function savePersistedState(storage, state) {
  if (!storage) {
    return false;
  }
  const link = {
    mode: state.mode,
    baseUrl: state.baseUrl || '',
    namespace: state.namespace || '',
    theme: state.theme
  };
  const data = {
    identity: state.identity,
    lastSeq: state.lastSeq,
    masterEvents: state.masterEvents,
    todos: state.todos,
    agents: state.agents,
    offlineQueue: state.offlineQueue
  };
  const prevLink = readJson(storage, LINK_KEY);
  const okLink = prevLink && JSON.stringify(prevLink) === JSON.stringify(link)
    ? true
    : writeJson(storage, LINK_KEY, link);
  const okData = writeJson(storage, dataKeyFor(link), data);
  return okLink && okData;
}

export function parseUrlBootstrap(searchStr) {
  const params = new URLSearchParams(searchStr || '');
  const rawPage = params.get('page') || '';
  const page = VALID_PAGES.includes(rawPage) ? rawPage : 'agenda';
  return {
    page,
    theme: params.get('theme') === 'black' ? 'black' : null,
    motionOff: params.get('motion') === 'off',
    createKind: params.get('create') || '',
    cloudUrl: (params.get('cloud') || '').trim(),
    namespace: (params.get('namespace') || '').trim()
  };
}
