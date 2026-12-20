import type { LangCode } from './i18n.ts';

export type DrinkModifierGroup = 'size' | 'milk' | 'temperature' | 'extraShot' | 'extraSyrup';

export type PaymentMethod = 'CASH_ON_DELIVERY' | 'CARD_ON_DELIVERY' | 'DEMO_CARD' | 'ONLINE_CARD';

export interface ModifierOption {
  id: string;
  name: Record<LangCode, string>;
  priceCents: number; // millimes: 1000 = 1.000 DT, 1500 = 1.500 DT
  isDefault?: boolean;
}

export interface ModifierGroupConfig {
  group: DrinkModifierGroup;
  title: Record<LangCode, string>;
  isMulti?: boolean;
  options: ModifierOption[];
}

export interface SelectedModifiersState {
  size?: 'small' | 'medium' | 'large';
  milk?: 'whole' | 'oat' | 'almond' | 'skim';
  temperature?: 'hot' | 'iced';
  extraShot?: boolean;
  extraSyrup?: boolean;
}

export interface OrderItemModifierDto {
  group: DrinkModifierGroup;
  optionId: string;
  name: string;
  priceCents: number;
}

export type DrinkType =
  | 'milk_coffee'
  | 'non_milk_coffee'
  | 'matcha_tea'
  | 'tea'
  | 'cooler'
  | 'pastry';

export const SIZE_OPTIONS: ModifierOption[] = [
  {
    id: 'small',
    name: { en: 'Small', fr: 'Petit', ar: 'صغير' },
    priceCents: 0,
    isDefault: true,
  },
  {
    id: 'medium',
    name: { en: 'Medium (+1.000 DT)', fr: 'Moyen (+1.000 DT)', ar: 'وسط (+1.000 DT)' },
    priceCents: 1000,
  },
  {
    id: 'large',
    name: { en: 'Large (+2.000 DT)', fr: 'Grand (+2.000 DT)', ar: 'كبير (+2.000 DT)' },
    priceCents: 2000,
  },
];

export const MILK_OPTIONS: ModifierOption[] = [
  {
    id: 'whole',
    name: { en: 'Whole Milk (Included)', fr: 'Lait entier (Inclus)', ar: 'حليب كامل الدسم (مشمول)' },
    priceCents: 0,
    isDefault: true,
  },
  {
    id: 'oat',
    name: { en: 'Oat Milk (+1.000 DT)', fr: "Lait d'avoine (+1.000 DT)", ar: 'حليب شوفان (+1.000 DT)' },
    priceCents: 1000,
  },
  {
    id: 'almond',
    name: { en: 'Almond Milk (+1.000 DT)', fr: "Lait d'amande (+1.000 DT)", ar: 'حليب لوز (+1.000 DT)' },
    priceCents: 1000,
  },
  {
    id: 'skim',
    name: { en: 'Skim Milk (Included)', fr: 'Lait écrémé (Inclus)', ar: 'حليب خالي الدسم (مشمول)' },
    priceCents: 0,
  },
];

export const TEMP_OPTIONS_HOT_DEFAULT: ModifierOption[] = [
  {
    id: 'hot',
    name: { en: 'Hot', fr: 'Chaud', ar: 'ساخن' },
    priceCents: 0,
    isDefault: true,
  },
  {
    id: 'iced',
    name: { en: 'Iced', fr: 'Glacé', ar: 'مثلج' },
    priceCents: 0,
  },
];

export const TEMP_OPTIONS_ICED_DEFAULT: ModifierOption[] = [
  {
    id: 'iced',
    name: { en: 'Iced', fr: 'Glacé', ar: 'مثلج' },
    priceCents: 0,
    isDefault: true,
  },
  {
    id: 'hot',
    name: { en: 'Hot', fr: 'Chaud', ar: 'ساخن' },
    priceCents: 0,
  },
];

export const EXTRA_SHOT_OPTION: ModifierOption = {
  id: 'extra_shot',
  name: {
    en: 'Extra Espresso Shot (+1.500 DT)',
    fr: "Shot d'espresso supplémentaire (+1.500 DT)",
    ar: 'جرعة إسبريسو إضافية (+1.500 DT)',
  },
  priceCents: 1500,
};

export const EXTRA_SYRUP_OPTION: ModifierOption = {
  id: 'extra_syrup',
  name: {
    en: 'Extra Flavored Syrup (+1.000 DT)',
    fr: 'Sirop aromatisé (+1.000 DT)',
    ar: 'سيروب إضافي (+1.000 DT)',
  },
  priceCents: 1000,
};

export function getProductDrinkType(
  productId: string,
  productName: string,
  categoryName = ''
): DrinkType {
  const normName = productName.toLowerCase();
  const normCat = categoryName.toLowerCase();

  // Pastries
  if (
    normCat.includes('pastr') ||
    normCat.includes('patiss') ||
    normCat.includes('baker') ||
    normName.includes('croissant') ||
    normName.includes('brioche') ||
    normName.includes('tart') ||
    normName.includes('cookie') ||
    normName.includes('babka') ||
    normName.includes('danish')
  ) {
    return 'pastry';
  }

  // Milk coffees & lattes
  if (
    normName.includes('flat white') ||
    normName.includes('cappuccino') ||
    normName.includes('latte') ||
    normName.includes('cortado') ||
    normName.includes('mocha')
  ) {
    return 'milk_coffee';
  }

  // Matcha
  if (normName.includes('matcha')) {
    return 'matcha_tea';
  }

  // Non-coffee teas
  if (normName.includes('tea') || normName.includes('thé') || normName.includes('شاي')) {
    return 'tea';
  }

  // Refreshers / coolers / juices
  if (
    normName.includes('cooler') ||
    normName.includes('juice') ||
    normName.includes('lemonade') ||
    normName.includes('hibiscus')
  ) {
    return 'cooler';
  }

  // Default to non-milk coffee for filter, pour-over, cold brew, espresso, tonic
  return 'non_milk_coffee';
}

export function getModifierGroupsForProduct(
  productId: string,
  productName: string,
  categoryName = ''
): ModifierGroupConfig[] {
  const drinkType = getProductDrinkType(productId, productName, categoryName);
  if (drinkType === 'pastry') {
    return [];
  }

  const groups: ModifierGroupConfig[] = [];

  // Size for all drinks
  groups.push({
    group: 'size',
    title: { en: 'Drink Size', fr: 'Taille de la boisson', ar: 'حجم المشروب' },
    isMulti: false,
    options: SIZE_OPTIONS,
  });

  // Milk choice for milk drinks ONLY (milk coffee & matcha)
  if (drinkType === 'milk_coffee' || drinkType === 'matcha_tea') {
    groups.push({
      group: 'milk',
      title: { en: 'Milk Choice', fr: 'Choix du lait', ar: 'نوع الحليب' },
      isMulti: false,
      options: MILK_OPTIONS,
    });
  }

  // Temperature where sensible (Hot / Iced)
  const normName = productName.toLowerCase();
  const isColdBrew = normName.includes('cold brew');
  const isTonic = normName.includes('tonic');
  const isCooler = normName.includes('cooler');
  const isExclusivelyCold = isColdBrew || isTonic || isCooler;

  if (!isExclusivelyCold) {
    const isIcedDefault = normName.includes('iced');
    groups.push({
      group: 'temperature',
      title: { en: 'Temperature', fr: 'Température', ar: 'درجة الحرارة' },
      isMulti: false,
      options: isIcedDefault ? TEMP_OPTIONS_ICED_DEFAULT : TEMP_OPTIONS_HOT_DEFAULT,
    });
  }

  // Extras: Extra shot (coffee only) & Extra syrup (all drinks)
  const isCoffee = drinkType === 'milk_coffee' || drinkType === 'non_milk_coffee';
  const extrasOptions: ModifierOption[] = [];
  if (isCoffee) {
    extrasOptions.push(EXTRA_SHOT_OPTION);
  }
  extrasOptions.push(EXTRA_SYRUP_OPTION);

  groups.push({
    group: 'extraShot', // group container for extras
    title: { en: 'Extras & Add-ons', fr: 'Suppléments & Extras', ar: 'إضافات واختيارات' },
    isMulti: true,
    options: extrasOptions,
  });

  return groups;
}

export function getDefaultModifiersForProduct(
  productId: string,
  productName: string,
  categoryName = ''
): SelectedModifiersState {
  const drinkType = getProductDrinkType(productId, productName, categoryName);
  if (drinkType === 'pastry') {
    return {};
  }

  const normName = productName.toLowerCase();
  const isIced = normName.includes('iced') || normName.includes('cold brew') || normName.includes('cooler');

  const state: SelectedModifiersState = {
    size: 'small',
    temperature: isIced ? 'iced' : 'hot',
    extraShot: false,
    extraSyrup: false,
  };

  if (drinkType === 'milk_coffee' || drinkType === 'matcha_tea') {
    state.milk = 'whole';
  }

  return state;
}

export function computeModifierExtraCents(selected: SelectedModifiersState): number {
  let sum = 0;
  if (selected.size === 'medium') sum += 1000;
  if (selected.size === 'large') sum += 2000;
  if (selected.milk === 'oat' || selected.milk === 'almond') sum += 1000;
  if (selected.extraShot) sum += 1500;
  if (selected.extraSyrup) sum += 1000;
  return sum;
}

export function buildModifierKey(selected: SelectedModifiersState): string {
  const parts: string[] = [];
  if (selected.size) parts.push(`size:${selected.size}`);
  if (selected.milk) parts.push(`milk:${selected.milk}`);
  if (selected.temperature) parts.push(`temp:${selected.temperature}`);
  if (selected.extraShot) parts.push('extra:shot');
  if (selected.extraSyrup) parts.push('extra:syrup');
  return parts.sort().join('|');
}

export function formatSelectedModifiersText(
  selected: SelectedModifiersState,
  lang: LangCode = 'en'
): string[] {
  const parts: string[] = [];

  if (selected.size) {
    const opt = SIZE_OPTIONS.find((s) => s.id === selected.size);
    if (opt) {
      if (selected.size === 'small') {
        parts.push(opt.name[lang]);
      } else {
        parts.push(opt.name[lang]);
      }
    }
  }

  if (selected.milk) {
    const opt = MILK_OPTIONS.find((m) => m.id === selected.milk);
    if (opt) {
      parts.push(opt.name[lang]);
    }
  }

  if (selected.temperature) {
    if (selected.temperature === 'hot') {
      parts.push(lang === 'fr' ? 'Chaud' : lang === 'ar' ? 'ساخن' : 'Hot');
    } else if (selected.temperature === 'iced') {
      parts.push(lang === 'fr' ? 'Glacé' : lang === 'ar' ? 'مثلج' : 'Iced');
    }
  }

  if (selected.extraShot) {
    parts.push(EXTRA_SHOT_OPTION.name[lang]);
  }

  if (selected.extraSyrup) {
    parts.push(EXTRA_SYRUP_OPTION.name[lang]);
  }

  return parts;
}

export function buildModifierDtoList(
  selected: SelectedModifiersState,
  lang: LangCode = 'en'
): OrderItemModifierDto[] {
  const list: OrderItemModifierDto[] = [];

  if (selected.size && selected.size !== 'small') {
    const opt = SIZE_OPTIONS.find((s) => s.id === selected.size);
    if (opt) {
      list.push({
        group: 'size',
        optionId: selected.size,
        name: opt.name[lang],
        priceCents: opt.priceCents,
      });
    }
  }

  if (selected.milk && (selected.milk === 'oat' || selected.milk === 'almond')) {
    const opt = MILK_OPTIONS.find((m) => m.id === selected.milk);
    if (opt) {
      list.push({
        group: 'milk',
        optionId: selected.milk,
        name: opt.name[lang],
        priceCents: opt.priceCents,
      });
    }
  }

  if (selected.extraShot) {
    list.push({
      group: 'extraShot',
      optionId: 'extra_shot',
      name: EXTRA_SHOT_OPTION.name[lang],
      priceCents: EXTRA_SHOT_OPTION.priceCents,
    });
  }

  if (selected.extraSyrup) {
    list.push({
      group: 'extraSyrup',
      optionId: 'extra_syrup',
      name: EXTRA_SYRUP_OPTION.name[lang],
      priceCents: EXTRA_SYRUP_OPTION.priceCents,
    });
  }

  return list;
}

export function validateAndPriceModifiers(
  productId: string,
  productName: string,
  categoryName = '',
  rawModifiers: unknown
): {
  isValid: boolean;
  extraCents: number;
  selected: SelectedModifiersState;
  summaryText: string;
} {
  const drinkType = getProductDrinkType(productId, productName, categoryName);
  if (drinkType === 'pastry') {
    return {
      isValid: true,
      extraCents: 0,
      selected: {},
      summaryText: '',
    };
  }

  if (!rawModifiers || typeof rawModifiers !== 'object') {
    const defaults = getDefaultModifiersForProduct(productId, productName, categoryName);
    return {
      isValid: true,
      extraCents: 0,
      selected: defaults,
      summaryText: formatSelectedModifiersText(defaults, 'en').join(', '),
    };
  }

  const input = rawModifiers as Record<string, unknown>;
  const selected: SelectedModifiersState = {};
  let extraCents = 0;

  // Size validation
  if (input.size === 'medium') {
    selected.size = 'medium';
    extraCents += 1000;
  } else if (input.size === 'large') {
    selected.size = 'large';
    extraCents += 2000;
  } else {
    selected.size = 'small';
  }

  // Milk validation (only milk_coffee and matcha_tea)
  if (drinkType === 'milk_coffee' || drinkType === 'matcha_tea') {
    if (input.milk === 'oat') {
      selected.milk = 'oat';
      extraCents += 1000;
    } else if (input.milk === 'almond') {
      selected.milk = 'almond';
      extraCents += 1000;
    } else if (input.milk === 'skim') {
      selected.milk = 'skim';
    } else {
      selected.milk = 'whole';
    }
  }

  // Temperature
  if (input.temperature === 'iced') {
    selected.temperature = 'iced';
  } else {
    selected.temperature = 'hot';
  }

  // Extra shot (only coffee)
  if (Boolean(input.extraShot) && (drinkType === 'milk_coffee' || drinkType === 'non_milk_coffee')) {
    selected.extraShot = true;
    extraCents += 1500;
  }

  // Extra syrup
  if (Boolean(input.extraSyrup)) {
    selected.extraSyrup = true;
    extraCents += 1000;
  }

  const summary = formatSelectedModifiersText(selected, 'en').join(', ');

  return {
    isValid: true,
    extraCents,
    selected,
    summaryText: summary,
  };
}

export const PAYMENT_METHOD_DETAILS: Record<
  PaymentMethod,
  {
    name: Record<LangCode, string>;
    description: Record<LangCode, string>;
    badge: Record<LangCode, string>;
  }
> = {
  CASH_ON_DELIVERY: {
    name: {
      en: 'Cash / Pay at counter',
      fr: 'Espèces / Paiement au comptoir',
      ar: 'نقداً / الدفع عند الكاونتر',
    },
    description: {
      en: 'Pay our staff at your table or counter with cash.',
      fr: 'Réglez en espèces auprès de notre équipe ou au comptoir.',
      ar: 'الدفع نقداً للطاقم على الطاولة أو عند الكاونتر.',
    },
    badge: {
      en: 'Cash / Counter',
      fr: 'Espèces / Comptoir',
      ar: 'نقداً / كاونتر',
    },
  },
  CARD_ON_DELIVERY: {
    name: {
      en: 'Card on delivery',
      fr: 'Carte bancaire à la livraison',
      ar: 'بطاقة بنكية عند الاستلام',
    },
    description: {
      en: 'Our team will bring a payment terminal to your table.',
      fr: 'Notre équipe vous apportera un terminal de paiement électronique.',
      ar: 'سيحضر النادل جهاز الدفع الإلكتروني إلى طاولتك.',
    },
    badge: {
      en: 'Card terminal at table',
      fr: 'TPE à table',
      ar: 'جهاز دفع إلكتروني',
    },
  },
  DEMO_CARD: {
    name: {
      en: 'Demo Card (No real charge · Simulation)',
      fr: 'Carte Démo (Sans frais · Simulation)',
      ar: 'بطاقة تجريبية (بدون خصم · محاكاة)',
    },
    description: {
      en: 'Simulation demo: instant confirmation. No card details collected or charged.',
      fr: 'Simulation démo : confirmation immédiate. Aucune coordonnée bancaire prélevée.',
      ar: 'محاكاة تجريبية: تأكيد فوري بدون جمع أي بيانات بنكية أو خصم أي مبلغ.',
    },
    badge: {
      en: 'Demo Simulation (0 DT fee)',
      fr: 'Simulation Démo (0 DT)',
      ar: 'محاكاة تجريبية (0 د.ت)',
    },
  },
  ONLINE_CARD: {
    name: {
      en: 'Pay by card now',
      fr: 'Payer par carte maintenant',
      ar: 'الدفع بالبطاقة الآن',
    },
    description: {
      en: 'Redirect to secure hosted payment gateway checkout (Konnect / Stripe).',
      fr: 'Redirection vers la page de paiement sécurisée hébergée (Konnect / Stripe).',
      ar: 'التحويل إلى صفحة الدفع الآمنة المستضافة لدى البوابة (Konnect / Stripe).',
    },
    badge: {
      en: 'Online Card',
      fr: 'Carte en ligne',
      ar: 'دفع بالبطاقة',
    },
  },
};
