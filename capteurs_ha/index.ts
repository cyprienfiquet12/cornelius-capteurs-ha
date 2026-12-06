/** Capteurs Home Assistant : jusqu'à quatre entités choisies, lues dans Home Assistant et
 * affichées en permanence sur le miroir (et à la demande, à la voix). */
import { AddonCollectError, type AddonDefinition } from '#cornelius/addons';
import { compile } from '#cornelius/validation';
import configSchema from './config.schema.json' with { type: 'json' };
import dataSchema from './data.schema.json' with { type: 'json' };

type Slot = 1 | 2 | 3 | 4;
type CapteursConfig = {
  haUrl: string;
  entity1: string | null;
  entity1Label: string | null;
  entity2: string | null;
  entity2Label: string | null;
  entity3: string | null;
  entity3Label: string | null;
  entity4: string | null;
  entity4Label: string | null;
};
type Entity = {
  id: string;
  name: string;
  state: string;
  unit: string | null;
  deviceClass: string | null;
};
type CapteursData = { entities: Entity[] };

type HaState = {
  entity_id?: unknown;
  state?: unknown;
  attributes?: { friendly_name?: unknown; unit_of_measurement?: unknown; device_class?: unknown };
};

const SLOTS: Slot[] = [1, 2, 3, 4];
const ENTITY_ID = /^[a-z_]+\.[a-z0-9_]+$/;
const BASE_URL = /^https?:\/\/[^/?#\s]+$/;
const validateData = compile<CapteursData>(dataSchema);

const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);
const str = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.trim() ? clip(value.trim(), max) : null;
const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

function selected(config: CapteursConfig): { id: string; label: string | null }[] {
  const out: { id: string; label: string | null }[] = [];
  for (const slot of SLOTS) {
    const id = config[`entity${slot}`];
    if (id && ENTITY_ID.test(id)) out.push({ id, label: config[`entity${slot}Label`] });
  }
  return out;
}

const STATES: Record<string, string> = {
  on: 'allumé',
  off: 'éteint',
  open: 'ouvert',
  closed: 'fermé',
  home: 'présent',
  not_home: 'absent',
  locked: 'verrouillé',
  unlocked: 'déverrouillé',
  unavailable: 'indisponible',
  unknown: 'inconnu',
};

/** « 21.23 » + « °C » → « 21,2 °C » ; « on » → « allumé ». */
function formatState(entity: Entity): string {
  const raw = entity.state.trim();
  if (raw !== '' && /^-?\d+(\.\d+)?$/.test(raw)) {
    const n = Number(raw);
    const decimals = (raw.split('.')[1] ?? '').length;
    const text = n.toLocaleString('fr-FR', {
      minimumFractionDigits: Math.min(decimals, 1),
      maximumFractionDigits: 1,
    });
    return clip(entity.unit ? `${text} ${entity.unit}` : text, 120);
  }
  const word = STATES[raw.toLowerCase()];
  if (word) return word;
  return clip(raw || 'inconnu', 120);
}

const ICONS: Record<string, string> = { temperature: 'thermometer', humidity: 'droplets' };
const iconOf = (entity: Entity) => {
  const icon = entity.deviceClass ? ICONS[entity.deviceClass] : undefined;
  return icon ? { icon } : {};
};

function authHeaders(token: string) {
  return { Authorization: `Bearer ${token}`, Accept: 'application/json' };
}

function checkStatus(status: number, what: string) {
  if (status === 401) throw new AddonCollectError('auth', 'Jeton Home Assistant refusé.');
  if (status === 403) throw new AddonCollectError('forbidden', 'Home Assistant refuse l’accès.');
  if (status === 404) throw new AddonCollectError('not_found', `${what} introuvable dans Home Assistant.`);
  if (status >= 500) throw new AddonCollectError('unavailable', 'Home Assistant ne répond pas.', true);
  if (status !== 200) throw new AddonCollectError('upstream', `Réponse HTTP ${status} inattendue de Home Assistant.`);
}

function toEntity(id: string, payload: HaState, label: string | null): Entity {
  const attributes = payload.attributes ?? {};
  return {
    id,
    name: label ?? str(attributes.friendly_name, 120) ?? id,
    state: typeof payload.state === 'string' ? clip(payload.state, 255) : 'unknown',
    unit: str(attributes.unit_of_measurement, 20),
    deviceClass: str(attributes.device_class, 40),
  };
}

const addon: AddonDefinition<CapteursConfig, CapteursData> = {
  id: 'capteurs_ha',
  apiVersion: 1,
  version: '1.0.0',
  minCoreVersion: '0.4.1',
  sourceLabel: 'Home Assistant',
  display: {
    name: 'Capteurs Home Assistant',
    description: 'Jusqu’à quatre capteurs de Home Assistant, à garder sous les yeux sur le miroir.',
    icon: 'thermometer',
    group: 'home',
    keywords: ['home assistant', 'capteur', 'température', 'humidité', 'thermomètre', 'maison'],
    example: { label: 'Thermomètre du salon', ref: 'salon' },
    spoken: { head: 'les capteurs', repeats: ['capteurs', 'capteur'] },
  },
  secrets: [
    {
      name: 'haToken',
      env: 'CORNELIUS_CAPTEURS_HA_TOKEN',
      label: 'un jeton longue durée Home Assistant',
      note: 'profil HA, onglet Sécurité',
    },
  ],
  configVersion: 1,
  configSchema,
  configDefaults: {
    haUrl: 'http://127.0.0.1:8123',
    entity1: null,
    entity1Label: null,
    entity2: null,
    entity2Label: null,
    entity3: null,
    entity3Label: null,
    entity4: null,
    entity4Label: null,
  },
  dataVersion: 1,
  dataSchema,
  freshMs: 60_000,
  search: {
    fields: SLOTS.map((slot) => ({
      kind: 'entity',
      label: slot === 1 ? 'Capteur principal (en grand)' : `Ligne ${slot - 1}`,
      target: `entity${slot}`,
      labelTarget: `entity${slot}Label`,
      placeholder: 'Nom ou identifiant : thermomètre, salon, sensor.…',
      clearLabel: 'Aucun',
    })),
    async find(input, context) {
      const query = fold(String(input.query ?? '').trim());
      if (query.length < 2) throw new Error('Tapez au moins deux lettres.');
      const baseUrl = String(input.values?.haUrl ?? '').trim().replace(/\/+$/, '');
      if (!BASE_URL.test(baseUrl)) throw new Error('Renseignez d’abord une adresse Home Assistant valide.');
      const token = context.secret('haToken');
      if (!token) throw new Error('Renseignez d’abord le jeton Home Assistant.');
      const response = await context.http.fetch({
        url: `${baseUrl}/api/states`,
        headers: authHeaders(token),
        timeoutMs: 8000,
        maxBytes: 8 * 1024 * 1024,
      });
      if (response.status === 401) throw new Error('Jeton Home Assistant refusé.');
      if (response.status !== 200) throw new Error(`Home Assistant a répondu ${response.status}.`);
      let states: unknown;
      try {
        states = response.json();
      } catch {
        throw new Error('Réponse de Home Assistant illisible.');
      }
      if (!Array.isArray(states)) throw new Error('Réponse de Home Assistant illisible.');
      const words = query.split(/\s+/);
      const results: { id: string; label: string; detail: string }[] = [];
      for (const item of states as HaState[]) {
        if (typeof item?.entity_id !== 'string' || !ENTITY_ID.test(item.entity_id)) continue;
        const entity = toEntity(item.entity_id, item, null);
        const haystack = fold(`${entity.name} ${entity.id}`);
        if (!words.every((w) => haystack.includes(w))) continue;
        results.push({ id: entity.id, label: entity.name, detail: `${formatState(entity)} · ${entity.id}` });
        if (results.length >= 25) break;
      }
      return results;
    },
  },
  tools: [
    {
      name: 'read',
      description:
        'Lire les capteurs Home Assistant choisis (température, humidité…) et afficher leur carte. ' +
        'Utiliser pour « quelle température fait-il au salon ? », « quelle est l’humidité ? ».',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['instanceRef'],
        properties: { instanceRef: { type: ['string', 'null'] } },
      },
    },
  ],
  async collect(context) {
    const token = context.secret('haToken');
    if (!token) throw new AddonCollectError('config_invalid', 'Jeton Home Assistant manquant.');
    const baseUrl = context.config.haUrl.replace(/\/+$/, '');
    if (!BASE_URL.test(baseUrl))
      throw new AddonCollectError('config_invalid', 'Adresse Home Assistant invalide.');
    const wanted = selected(context.config);
    if (wanted.length === 0)
      throw new AddonCollectError('config_invalid', 'Aucun capteur choisi.');

    const entities: Entity[] = [];
    for (const { id, label } of wanted) {
      const response = await context.http.fetch({
        url: `${baseUrl}/api/states/${encodeURIComponent(id)}`,
        headers: authHeaders(token),
        signal: context.signal,
        timeoutMs: 4000,
        maxBytes: 64 * 1024,
      });
      checkStatus(response.status, `Le capteur ${id}`);
      let payload: unknown;
      try {
        payload = response.json();
      } catch {
        throw new AddonCollectError('malformed', 'Réponse de Home Assistant illisible.');
      }
      if (!payload || typeof payload !== 'object')
        throw new AddonCollectError('malformed', 'Réponse de Home Assistant illisible.');
      entities.push(toEntity(id, payload as HaState, label));
    }
    const data = { entities };
    if (!validateData(data)) throw new AddonCollectError('malformed', 'État des capteurs invalide.');
    return { data, source: { provider: 'home-assistant', sourceId: clip(wanted.map((w) => w.id).join(','), 128) } };
  },
  ambient: {
    present(snapshot) {
      const entities = snapshot.data?.entities;
      if (!entities || entities.length === 0) throw new Error('Aucun capteur à afficher.');
      const [first, ...rest] = entities;
      return {
        layout: 'metric',
        title: 'Capteurs',
        ...iconOf(first),
        value: formatState(first),
        subtitle: clip(first.name, 120),
        items: rest.slice(0, 3).map((e) => ({ label: clip(e.name, 80), value: formatState(e), ...iconOf(e) })),
        showCollectedAt: false,
      };
    },
  },
  present(snapshot) {
    const entities = snapshot.data?.entities;
    if (!entities || entities.length === 0) throw new Error('Aucun capteur à présenter.');
    const [first, ...rest] = entities;
    const stale = snapshot.status === 'stale';
    const facts = entities.map((e) => `${e.name} : ${formatState(e)}`).join('. ');
    return {
      title: 'Capteurs Home Assistant',
      ...iconOf(first),
      primaryValue: formatState(first),
      subtitle: clip(first.name, 120),
      description: stale ? 'Dernier relevé connu, à vérifier.' : null,
      items: rest.slice(0, 5).map((e) => ({ label: clip(e.name, 80), value: formatState(e), ...iconOf(e) })),
      summary: clip(stale ? `Dernier relevé connu. ${facts}.` : `${facts}.`, 500),
      sources: ['capteurs_ha'],
    };
  },
};

export default addon;
