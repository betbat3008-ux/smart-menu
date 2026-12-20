import type { BusinessType } from './restaurantSettings.ts';

export interface BusinessPresetDefinition {
  type: BusinessType;
  label: string;
  taglineSuggestion: string;
  description: string;
  defaultPrepMinutes: number;
  suggestedCategories: string[];
  suggestedModifierTemplates: string[];
  recommendedAccentColor: string;
}

export const BUSINESS_PRESETS: Record<BusinessType, BusinessPresetDefinition> = {
  coffee_shop: {
    type: 'coffee_shop',
    label: 'Coffee Shop',
    taglineSuggestion: 'Specialty espresso bar · Single-origin pour-overs & house pastries',
    description:
      'Designed for specialty cafés, espresso bars, and roasteries with drink sizes, milk alternatives, and pastry pairings.',
    defaultPrepMinutes: 4,
    suggestedCategories: [
      'Espresso',
      'Coffee',
      'Iced Coffee',
      'Tea',
      'Hot Drinks',
      'Fresh Juice',
      'Smoothies',
      'Breakfast',
      'Pastries',
      'Desserts',
      'Sandwiches',
    ],
    suggestedModifierTemplates: [
      'Cup Size (Small / Medium / Large)',
      'Temperature (Hot / Iced)',
      'Caffeine (Regular / Decaf)',
      'Extra Espresso Shot',
      'Milk Type (Whole / Skim / Oat / Almond / Lactose-Free)',
      'Sugar Level',
      'Syrups & Whipped Cream',
    ],
    recommendedAccentColor: '#14532D',
  },
  restaurant: {
    type: 'restaurant',
    label: 'Restaurant',
    taglineSuggestion: 'Seasonal kitchen · Freshly prepared courses served to your table',
    description:
      'Configured for full-service dining rooms with multi-course categories, table service, and kitchen prep timing.',
    defaultPrepMinutes: 15,
    suggestedCategories: [
      'Starters',
      'Main Courses',
      'Grills',
      'Salads',
      'Pasta',
      'Pizza',
      'Desserts',
      'Drinks',
    ],
    suggestedModifierTemplates: [
      'Portion Size',
      'Side Dishes',
      'Cooking Preference',
      'Sauces & Dressings',
      'Extras & Dietary Notes',
    ],
    recommendedAccentColor: '#1E3A8A',
  },
  fast_food: {
    type: 'fast_food',
    label: 'Fast Food',
    taglineSuggestion: 'Made-to-order burgers, wraps, crispy fries & combos',
    description:
      'Streamlined for high-throughput counter & takeaway ordering with quick combo meals and sides.',
    defaultPrepMinutes: 7,
    suggestedCategories: [
      'Burgers',
      'Sandwiches',
      'Pizza',
      'Tacos',
      'Chicken',
      'Fries',
      'Combos',
      'Drinks',
      'Desserts',
    ],
    suggestedModifierTemplates: [
      'Meal Size',
      'Drink Choice',
      'Sauce Selection',
      'Additional Ingredients',
      'Combo Upgrades',
    ],
    recommendedAccentColor: '#B91C1C',
  },
  ice_cream: {
    type: 'ice_cream',
    label: 'Ice Cream Shop',
    taglineSuggestion: 'Artisanal gelato, sundaes, waffles & cold shakes',
    description:
      'Tailored for gelaterias and dessert counters with scoop counts, cups/cones, and sweet toppings.',
    defaultPrepMinutes: 3,
    suggestedCategories: [
      'Ice Cream',
      'Gelato',
      'Sundaes',
      'Milkshakes',
      'Waffles',
      'Toppings',
      'Cold Drinks',
    ],
    suggestedModifierTemplates: [
      'Number of Scoops',
      'Flavor Selection',
      'Cup or Cone',
      'Toppings & Sauces',
      'Portion Size',
    ],
    recommendedAccentColor: '#9D174D',
  },
  bakery: {
    type: 'bakery',
    label: 'Bakery',
    taglineSuggestion: 'Daily oven-baked breads, laminated viennoiserie & tarts',
    description:
      'Built for artisanal bakeries and patisseries balancing fresh bread batches, pastries, and café drinks.',
    defaultPrepMinutes: 3,
    suggestedCategories: [
      'Bread',
      'Croissants',
      'Pastries',
      'Cakes',
      'Cookies',
      'Sandwiches',
      'Hot Drinks',
      'Cold Drinks',
    ],
    suggestedModifierTemplates: [
      'Warming Preference',
      'Slice / Box Size',
      'Milk & Coffee Options',
    ],
    recommendedAccentColor: '#92400E',
  },
  custom: {
    type: 'custom',
    label: 'Custom',
    taglineSuggestion: 'Custom food & beverage menu',
    description:
      'Full flexibility with no preset categories forced—customize every category, label, and workflow manually.',
    defaultPrepMinutes: 8,
    suggestedCategories: [],
    suggestedModifierTemplates: [],
    recommendedAccentColor: '#18181B',
  },
};

export interface PresetMergePlan {
  businessType: BusinessType;
  categoriesToAdd: string[];
  alreadyExistingCategories: string[];
  defaultPrepMinutes: number;
  suggestedModifierTemplates: string[];
}

export function computePresetMergePlan(
  existingCategoryNames: readonly string[],
  targetType: BusinessType
): PresetMergePlan {
  const preset = BUSINESS_PRESETS[targetType];
  const existingNormalized = new Set(
    existingCategoryNames.map((name) => name.trim().toLowerCase())
  );

  const categoriesToAdd: string[] = [];
  const alreadyExistingCategories: string[] = [];

  for (const catName of preset.suggestedCategories) {
    if (existingNormalized.has(catName.trim().toLowerCase())) {
      alreadyExistingCategories.push(catName);
    } else {
      categoriesToAdd.push(catName);
    }
  }

  return {
    businessType: targetType,
    categoriesToAdd,
    alreadyExistingCategories,
    defaultPrepMinutes: preset.defaultPrepMinutes,
    suggestedModifierTemplates: preset.suggestedModifierTemplates,
  };
}
