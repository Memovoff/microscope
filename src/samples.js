// Prepared slides. Each sample is a different community inside the same drop
// of water, with its own palette and its own set of organisms.

export const SAMPLE_TYPES = [
  'paramecium',
  'euglena',
  'rotifer',
  'diatom',
  'amoeba',
  'stentor',
  'vorticella',
  'volvox',
  'desmid',
  'tardigrade',
  'bacterium',
  'fiber',
  'detritus',
  'bubble',
];

const EMPTY = Object.fromEntries(SAMPLE_TYPES.map((type) => [type, 0]));

export const SAMPLES = {
  pond: {
    id: 'pond',
    label: 'Капля пруда',
    short: 'пруд',
    hint: 'Классическая проба: парамеции, эвглены, коловратки, диатомеи и амёбы.',
    palette: {
      water: ['#e9edde', '#e2e8d7', '#d5dfcf'],
      mote: [132, 154, 128],
      floc: [126, 186, 132],
    },
    counts: {
      ...EMPTY,
      paramecium: 14,
      euglena: 72,
      rotifer: 12,
      diatom: 68,
      amoeba: 7,
      volvox: 2,
      stentor: 1,
      vorticella: 3,
      desmid: 8,
      bacterium: 940,
      fiber: 26,
      detritus: 64,
      bubble: 5,
    },
  },
  hay: {
    id: 'hay',
    label: 'Сенной настой',
    short: 'сено',
    hint: 'Тёплый настой: много инфузорий, трубачи-стенторы и коловратки.',
    palette: {
      water: ['#eee7d2', '#e6ddc4', '#d8cfb4'],
      mote: [150, 138, 96],
      floc: [150, 176, 104],
    },
    counts: {
      ...EMPTY,
      paramecium: 34,
      euglena: 44,
      rotifer: 22,
      diatom: 18,
      amoeba: 12,
      stentor: 4,
      vorticella: 9,
      volvox: 1,
      desmid: 6,
      bacterium: 1250,
      fiber: 30,
      detritus: 82,
      bubble: 3,
    },
  },
  moss: {
    id: 'moss',
    label: 'Мох и тихоходки',
    short: 'мох',
    hint: 'Влажный мох: тихоходки, нематоды-соседи, десмидиевые водоросли и коловратки.',
    palette: {
      water: ['#dfe9d4', '#d3e0c6', '#c4d4b4'],
      mote: [104, 138, 88],
      floc: [92, 148, 86],
    },
    counts: {
      ...EMPTY,
      paramecium: 4,
      euglena: 12,
      rotifer: 26,
      diatom: 22,
      amoeba: 5,
      vorticella: 8,
      desmid: 34,
      tardigrade: 5,
      bacterium: 720,
      fiber: 38,
      detritus: 70,
      bubble: 2,
    },
  },
  marine: {
    id: 'marine',
    label: 'Морская капля',
    short: 'море',
    hint: 'Солёная вода: крупные диатомеи, десмидии, стенторы и колониальные вольвоксы.',
    palette: {
      water: ['#dde7ea', '#d2dfe3', '#c3d3d9'],
      mote: [104, 132, 146],
      floc: [96, 150, 156],
    },
    counts: {
      ...EMPTY,
      paramecium: 3,
      euglena: 6,
      rotifer: 8,
      diatom: 132,
      amoeba: 4,
      stentor: 3,
      vorticella: 7,
      volvox: 3,
      desmid: 36,
      tardigrade: 0,
      bacterium: 620,
      fiber: 18,
      detritus: 44,
      bubble: 8,
    },
  },
};

export const STAINS = {
  none: {
    id: 'none',
    label: 'Без окраски',
    tint: null,
    hint: 'Нативный препарат: видно естественный цвет клеток.',
  },
  methylene: {
    id: 'methylene',
    label: 'Метиленовый синий',
    tint: [206, 224, 242],
    hint: 'Синее окрашивание: ядра и бактерии становятся контрастнее.',
  },
  iodine: {
    id: 'iodine',
    label: 'Йод',
    tint: [248, 230, 192],
    hint: 'Йод окрашивает крахмал и цитоплазму в жёлто-коричневый.',
  },
};

export function sampleById(id) {
  return SAMPLES[id] ?? SAMPLES.pond;
}

export function stainById(id) {
  return STAINS[id] ?? STAINS.none;
}

export function sampleComposition(id) {
  const sample = sampleById(id);
  return { ...EMPTY, ...sample.counts };
}
