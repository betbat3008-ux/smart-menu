export type LangCode = 'en' | 'fr' | 'ar';

export interface LocalizedFieldMap {
  en?: string;
  fr?: string;
  ar?: string;
}

export interface ProductTranslations {
  name?: LocalizedFieldMap;
  description?: LocalizedFieldMap;
  dietaryTags?: LocalizedFieldMap;
}

export interface CategoryTranslations {
  name?: LocalizedFieldMap;
  description?: LocalizedFieldMap;
}

export const SUPPORTED_LANGUAGES: readonly LangCode[] = ['en', 'fr', 'ar'];

export const LANGUAGE_LABELS: Record<LangCode, { short: string; native: string }> = {
  en: { short: 'EN', native: 'English' },
  fr: { short: 'FR', native: 'Français' },
  ar: { short: 'AR', native: 'العربية' },
};

export function isLangCode(value: unknown): value is LangCode {
  return value === 'en' || value === 'fr' || value === 'ar';
}

export function getTextDir(lang: LangCode): 'ltr' | 'rtl' {
  return lang === 'ar' ? 'rtl' : 'ltr';
}

export const SEEDED_CATEGORY_TRANSLATIONS: Record<string, CategoryTranslations> = {
  cat_lum_espresso: {
    name: {
      en: 'Espresso & Classics',
      fr: 'Espresso et Classiques',
      ar: 'إسبريسو والكلاسيكيات',
    },
  },
  cat_lum_cold: {
    name: {
      en: 'Cold Brew & Matcha',
      fr: 'Cold Brew et Matcha',
      ar: 'قهوة باردة وماتشا',
    },
  },
  cat_lum_pastries: {
    name: {
      en: 'Bakery & Pastries',
      fr: 'Boulangerie et Pâtisseries',
      ar: 'مخبوزات وحلويات',
    },
  },
  cat_lum_filter: {
    name: {
      en: 'Single-Origin Filter',
      fr: 'Filtre Origine Unique',
      ar: 'قهوة مرشحة أحادية المنشأ',
    },
  },
  cat_kawa_signature: {
    name: {
      en: 'Signature Coffee',
      fr: 'Cafés Signature',
      ar: 'قهوة مميزة',
    },
  },
  cat_kawa_bakery: {
    name: {
      en: 'Patisserie',
      fr: 'Pâtisserie',
      ar: 'حلويات ومعجنات',
    },
  },
};

export const SEEDED_PRODUCT_TRANSLATIONS: Record<string, ProductTranslations> = {
  prod_lum_pour_over: {
    name: {
      en: 'Ethiopia V60 Pour-Over',
      fr: "V60 Pour-Over d'Éthiopie",
      ar: 'قهوة V60 إثيوبية',
    },
    description: {
      en: 'Bright, citrusy single origin poured over a V60. Notes of jasmine, bergamot, and sun-dried fruit.',
      fr: 'Origine unique lumineuse et citronnée, versée sur V60. Notes de jasmin, de bergamote et de fruits séchés au soleil.',
      ar: 'قهوة أحادية المنشأ مشرقة بنكهة الحمضيات، تُحضَّر بطريقة V60. نكهات الياسمين والبرغموت والفواكه المجففة بالشمس.',
    },
    dietaryTags: {
      en: 'Single Origin',
      fr: 'Origine unique',
      ar: 'منشأ واحد',
    },
  },
  prod_lum_flat_white: {
    name: {
      en: 'Artisan Flat White',
      fr: 'Flat White Artisanal',
      ar: 'فلات وايت حرفي',
    },
    description: {
      en: 'Velvety double shot with micro-foamed whole milk, pulled from our house espresso blend.',
      fr: 'Double dose veloutée avec du lait entier micro-moussé, préparée avec notre mélange espresso maison.',
      ar: 'جرعة مزدوجة مخملية مع حليب كامل مبخّر برغوة ناعمة، من خلطة الإسبريسو الخاصة بنا.',
    },
    dietaryTags: {
      en: 'House Roast',
      fr: 'Torréfaction maison',
      ar: 'تحميص منزلي',
    },
  },
  prod_lum_double_espresso: {
    name: {
      en: 'Double Espresso Origin',
      fr: "Double Espresso d'Origine",
      ar: 'دبل إسبريسو من منشأ واحد',
    },
    description: {
      en: 'Bold, single-origin double shot with honey sweetness and a syrupy body.',
      fr: "Double dose audacieuse d'origine unique, douceur de miel et corps sirupeux.",
      ar: 'جرعة مزدوجة جريئة من منشأ واحد، بحلاوة العسل وقوام كثيف.',
    },
    dietaryTags: {
      en: 'Vegan',
      fr: 'Végan',
      ar: 'نباتي',
    },
  },
  prod_lum_iced_matcha: {
    name: {
      en: 'Iced Ceremonial Matcha',
      fr: 'Matcha Cérémonial Glacé',
      ar: 'ماتشا احتفالية مثلجة',
    },
    description: {
      en: 'Ceremonial-grade matcha whisked with chilled oat milk and a whisper of vanilla.',
      fr: "Matcha de qualité cérémoniale fouetté avec du lait d'avoine glacé et une pointe de vanille.",
      ar: 'ماتشا احتفالية مخفوقة مع حليب الشوفان المثلج ولمسة من الفانيليا.',
    },
    dietaryTags: {
      en: 'Dairy-Free · Oat',
      fr: 'Sans lait · Avoine',
      ar: 'بدون ألبان · شوفان',
    },
  },
  prod_lum_pistachio_croissant: {
    name: {
      en: 'Pistachio Butter Croissant',
      fr: 'Croissant au Beurre de Pistache',
      ar: 'كرواسون بزبدة الفستق',
    },
    description: {
      en: 'Flaky croissant filled with silky pistachio butter and toasted pistachio crumble.',
      fr: "Croissant feuilleté garni de beurre de pistache soyeux et d'éclats de pistache grillée.",
      ar: 'كرواسون هش محشو بزبدة فستق حريرية ومغطى بفتات الفستق المحمص.',
    },
    dietaryTags: {
      en: 'Fresh Baked',
      fr: 'Frais du four',
      ar: 'طازج من الفرن',
    },
  },
  prod_lum_cardamom_cold_brew: {
    name: {
      en: 'Spiced Cardamom Cold Brew',
      fr: 'Cold Brew Épicé à la Cardamome',
      ar: 'قهوة باردة متبلة بالهيل',
    },
    description: {
      en: 'Slow-steeped cold brew infused with cardamom and cinnamon, served over ice.',
      fr: 'Cold brew infusé lentement à la cardamome et à la cannelle, servi sur glace.',
      ar: 'قهوة باردة تُنقع ببطء مع الهيل والقرفة، وتُقدَّم مع الثلج.',
    },
    dietaryTags: {
      en: 'Dairy-Free',
      fr: 'Sans lait',
      ar: 'بدون ألبان',
    },
  },
  prod_kawa_mint_tonic: {
    name: {
      en: 'Tunisian Mint Espresso Tonic',
      fr: 'Espresso Tonic à la Menthe Tunisienne',
      ar: 'إسبريسو تونيك بالنعناع التونسي',
    },
    description: {
      en: 'Bright espresso shot layered over botanical tonic water and fresh garden mint.',
      fr: 'Espresso vif sur eau tonique botanique et menthe fraîche du jardin.',
      ar: 'جرعة إسبريسو مشرقة فوق ماء التونيك والنعناع الطازج.',
    },
    dietaryTags: {
      en: 'Refreshing',
      fr: 'Rafraîchissant',
      ar: 'منعش',
    },
  },
  prod_kawa_brioche: {
    name: {
      en: 'Orange Blossom Brioche',
      fr: "Brioche à la Fleur d'Oranger",
      ar: 'بريوش بزهر البرتقال',
    },
    description: {
      en: 'Warm laminated brioche glazed with Nabeul neroli blossom syrup.',
      fr: "Brioche feuilletée tiède glacée au sirop de fleur d'oranger de Nabeul.",
      ar: 'بريوش دافئ مورق ومطلي بشراب زهر البرتقال من نابل.',
    },
    dietaryTags: {
      en: 'Vegetarian',
      fr: 'Végétarien',
      ar: 'نباتي',
    },
  },
  // --- Step 3 Catalog Expansion: Café Lumière (6 new items) ---
  prod_lum_cappuccino: {
    name: {
      en: 'Classic Cappuccino',
      fr: 'Cappuccino Classique',
      ar: 'كابتشينو كلاسيكي',
    },
    description: {
      en: 'Equal parts espresso, steamed milk and airy foam, dusted with cocoa.',
      fr: 'Espresso, lait chaud et mousse aérienne à parts égales, saupoudré de cacao.',
      ar: 'إسبريسو وحليب ساخن ورغوة خفيفة بكميات متساوية، مع رشة كاكاو.',
    },
    dietaryTags: {
      en: 'Classic',
      fr: 'Classique',
      ar: 'كلاسيكي',
    },
  },
  prod_lum_cafe_latte: {
    name: {
      en: 'Artisan Café Latte',
      fr: 'Café Latte Artisanal',
      ar: 'كافيه لاتيه حرفي',
    },
    description: {
      en: 'Smooth double shot under silky steamed milk, finished with latte art.',
      fr: "Double dose douce sous un lait chaud soyeux, décorée d'un latte art.",
      ar: 'جرعة مزدوجة ناعمة مع حليب ساخن حريري، مزيّنة بفن اللاتيه.',
    },
    dietaryTags: {
      en: 'Vegetarian',
      fr: 'Végétarien',
      ar: 'نباتي',
    },
  },
  prod_lum_iced_vanilla_latte: {
    name: {
      en: 'Iced Vanilla Latte',
      fr: 'Latte Glacé à la Vanille',
      ar: 'لاتيه مثلج بالفانيليا',
    },
    description: {
      en: 'Chilled espresso, cold milk and vanilla over ice.',
      fr: 'Espresso glacé, lait froid et vanille, servi sur glace.',
      ar: 'إسبريسو مثلج وحليب بارد وفانيليا، يُقدَّم مع الثلج.',
    },
    dietaryTags: {
      en: 'Iced',
      fr: 'Glacé',
      ar: 'مثلج',
    },
  },
  prod_lum_belgian_hot_chocolate: {
    name: {
      en: 'Belgian Hot Chocolate',
      fr: 'Chocolat Chaud Belge',
      ar: 'شوكولاتة ساخنة بلجيكية',
    },
    description: {
      en: 'Thick Belgian dark chocolate melted into steamed milk, topped with cream.',
      fr: 'Chocolat noir belge épais fondu dans du lait chaud, surmonté de crème.',
      ar: 'شوكولاتة بلجيكية داكنة سميكة مذابة في حليب ساخن، مغطاة بالكريمة.',
    },
    dietaryTags: {
      en: 'Vegetarian',
      fr: 'Végétarien',
      ar: 'نباتي',
    },
  },
  prod_lum_almond_pain_au_chocolat: {
    name: {
      en: 'Almond Pain au Chocolat',
      fr: 'Pain au Chocolat aux Amandes',
      ar: 'كرواسون بالشوكولاتة واللوز',
    },
    description: {
      en: 'Flaky pastry with dark chocolate and toasted almonds, baked this morning.',
      fr: 'Pâte feuilletée au chocolat noir et aux amandes grillées, cuite ce matin.',
      ar: 'معجنات هشة بالشوكولاتة الداكنة واللوز المحمص، تُخبز هذا الصباح.',
    },
    dietaryTags: {
      en: 'Fresh from the oven',
      fr: 'Frais du four',
      ar: 'طازج من الفرن',
    },
  },
  prod_lum_orange_mint_juice: {
    name: {
      en: 'Fresh Orange & Mint Juice',
      fr: "Jus d'Orange Frais à la Menthe",
      ar: 'عصير برتقال طازج بالنعناع',
    },
    description: {
      en: 'Freshly squeezed oranges with mint, served chilled.',
      fr: 'Oranges fraîchement pressées avec de la menthe, servies bien fraîches.',
      ar: 'برتقال طازج معصور مع النعناع، يُقدَّم باردًا.',
    },
    dietaryTags: {
      en: 'Fresh',
      fr: 'Frais',
      ar: 'طازج',
    },
  },

  // --- Step 3 Catalog Expansion: Maison Kawa (10 new items) ---
  prod_kawa_moroccan_spiced: {
    name: {
      en: 'Moroccan Spiced Coffee',
      fr: 'Café aux Épices Marocaines',
      ar: 'قهوة مغربية بالتوابل',
    },
    description: {
      en: 'Dark roast with cinnamon, cardamom and a hint of orange zest, brewed Moroccan-style.',
      fr: "Café noir aux notes de cannelle, de cardamome et d'une pointe de zeste d'orange, préparé à la marocaine.",
      ar: 'قهوة داكنة بالقرفة والهيل ولمسة من قشر البرتقال، تُحضَّر على الطريقة المغربية.',
    },
    dietaryTags: {
      en: 'Spiced',
      fr: 'Épicé',
      ar: 'متبّل',
    },
  },
  prod_kawa_saffron_latte: {
    name: {
      en: 'Saffron Milk Latte',
      fr: 'Latte au Safran',
      ar: 'لاتيه بالزعفران',
    },
    description: {
      en: 'Silky steamed milk with espresso and a thread of saffron, lightly sweetened with honey.',
      fr: 'Lait chaud soyeux, espresso et un fil de safran, légèrement sucré au miel.',
      ar: 'حليب ساخن ناعم مع إسبريسو وخيوط زعفران، محلّى قليلًا بالعسل.',
    },
    dietaryTags: {
      en: 'Signature',
      fr: 'Signature',
      ar: 'مميز',
    },
  },
  prod_kawa_iced_orange_blossom: {
    name: {
      en: 'Iced Orange Blossom Latte',
      fr: "Latte Glacé à la Fleur d'Oranger",
      ar: 'لاتيه مثلج بزهر البرتقال',
    },
    description: {
      en: 'Chilled espresso over ice with milk and orange blossom water.',
      fr: "Espresso glacé avec du lait et de l'eau de fleur d'oranger.",
      ar: 'إسبريسو مثلج مع الحليب وماء زهر البرتقال.',
    },
    dietaryTags: {
      en: 'Iced',
      fr: 'Glacé',
      ar: 'مثلج',
    },
  },
  prod_kawa_mint_tea: {
    name: {
      en: 'Mint Tea Ceremony',
      fr: 'Thé à la Menthe',
      ar: 'شاي بالنعناع',
    },
    description: {
      en: 'Green tea poured high with fresh mint and pine nuts, served the Moroccan way.',
      fr: 'Thé vert versé de haut avec de la menthe fraîche et des pignons, servi à la marocaine.',
      ar: 'شاي أخضر يُسكب من الأعلى مع النعناع الطازج والصنوبر، يُقدَّم على الطريقة المغربية.',
    },
    dietaryTags: {
      en: 'Traditional',
      fr: 'Traditionnel',
      ar: 'تقليدي',
    },
  },
  prod_kawa_almond_ghriba: {
    name: {
      en: 'Almond Ghriba',
      fr: 'Ghriba aux Amandes',
      ar: 'غريبة باللوز',
    },
    description: {
      en: 'Soft, crumbly almond cookies dusted with icing sugar, baked in-house.',
      fr: 'Biscuits moelleux aux amandes, saupoudrés de sucre glace, cuits sur place.',
      ar: 'بسكويت لوز طري وهش مغطى بالسكر الناعم، يُخبز في المقهى.',
    },
    dietaryTags: {
      en: 'Vegetarian',
      fr: 'Végétarien',
      ar: 'نباتي',
    },
  },
  prod_kawa_date_walnut_cake: {
    name: {
      en: 'Date & Walnut Cake',
      fr: 'Gâteau aux Dattes et aux Noix',
      ar: 'كعكة بالتمر والجوز',
    },
    description: {
      en: 'Moist date cake with walnuts and a touch of cinnamon, served warm.',
      fr: 'Gâteau moelleux aux dattes et aux noix, avec une pointe de cannelle, servi tiède.',
      ar: 'كعكة تمر رطبة بالجوز ولمسة من القرفة، تُقدَّم دافئة.',
    },
    dietaryTags: {
      en: 'Vegetarian',
      fr: 'Végétarien',
      ar: 'نباتي',
    },
  },
  prod_kawa_honey_almond_brioche: {
    name: {
      en: 'Honey Almond Brioche',
      fr: 'Brioche au Miel et aux Amandes',
      ar: 'بريوش بالعسل واللوز',
    },
    description: {
      en: 'Soft brioche brushed with honey and topped with flaked almonds.',
      fr: 'Brioche moelleuse nappée de miel et parsemée d\'amandes effilées.',
      ar: 'بريوش طري مدهون بالعسل ومغطى بشرائح اللوز.',
    },
    dietaryTags: {
      en: 'Vegetarian',
      fr: 'Végétarien',
      ar: 'نباتي',
    },
  },
  prod_kawa_double_ristretto: {
    name: {
      en: 'Double Ristretto',
      fr: 'Double Ristretto',
      ar: 'ريستريتو مزدوج',
    },
    description: {
      en: 'Short, intense double ristretto with a thick crema and dark chocolate notes.',
      fr: 'Double ristretto court et intense, à la crema épaisse et aux notes de chocolat noir.',
      ar: 'ريستريتو مزدوج قصير ومكثف بكريمة سميكة ونكهات الشوكولاتة الداكنة.',
    },
    dietaryTags: {
      en: 'Strong',
      fr: 'Corsé',
      ar: 'قوي',
    },
  },
  prod_kawa_rose_lemonade: {
    name: {
      en: 'Rose Lemonade',
      fr: 'Limonade à la Rose',
      ar: 'ليموناضة بالورد',
    },
    description: {
      en: 'Sparkling lemonade with rose water and fresh mint, served over ice.',
      fr: 'Limonade pétillante à l\'eau de rose et à la menthe fraîche, servie sur glace.',
      ar: 'ليموناضة فوارة بماء الورد والنعناع الطازج، تُقدَّم مع الثلج.',
    },
    dietaryTags: {
      en: 'Refreshing',
      fr: 'Rafraîchissant',
      ar: 'منعش',
    },
  },
  prod_kawa_spiced_drinking_choc: {
    name: {
      en: 'Spiced Drinking Chocolate',
      fr: 'Chocolat Chaud Épicé',
      ar: 'شوكولاتة ساخنة متبلة',
    },
    description: {
      en: 'Rich dark drinking chocolate with cinnamon and a whisper of chilli.',
      fr: 'Chocolat noir épais à la cannelle et une pointe de piment.',
      ar: 'شوكولاتة داكنة غنية بالقرفة ولمسة من الفلفل الحار.',
    },
    dietaryTags: {
      en: 'Vegetarian',
      fr: 'Végétarien',
      ar: 'نباتي',
    },
  },
};

const CATEGORY_TRANSLATIONS_BY_EN_NAME = new Map<string, CategoryTranslations>();
for (const tr of Object.values(SEEDED_CATEGORY_TRANSLATIONS)) {
  if (tr.name?.en) {
    CATEGORY_TRANSLATIONS_BY_EN_NAME.set(tr.name.en.trim().toLowerCase(), tr);
  }
}

const PRODUCT_TRANSLATIONS_BY_EN_NAME = new Map<string, ProductTranslations>();
for (const tr of Object.values(SEEDED_PRODUCT_TRANSLATIONS)) {
  if (tr.name?.en) {
    PRODUCT_TRANSLATIONS_BY_EN_NAME.set(tr.name.en.trim().toLowerCase(), tr);
  }
}

export function resolveLocalizedCategory(
  category: {
    id?: string;
    name: string;
    description?: string;
    translations?: CategoryTranslations | null;
  },
  lang: LangCode
): { name: string; description: string } {
  const seededById = category.id ? SEEDED_CATEGORY_TRANSLATIONS[category.id] : undefined;
  const seededByName = CATEGORY_TRANSLATIONS_BY_EN_NAME.get(category.name.trim().toLowerCase());
  const tr = category.translations ?? seededById ?? seededByName;

  const localizedName =
    tr?.name?.[lang]?.trim() ||
    seededById?.name?.[lang]?.trim() ||
    seededByName?.name?.[lang]?.trim() ||
    category.name;

  const localizedDescription =
    tr?.description?.[lang]?.trim() ||
    seededById?.description?.[lang]?.trim() ||
    seededByName?.description?.[lang]?.trim() ||
    category.description ||
    '';

  return {
    name: localizedName,
    description: localizedDescription,
  };
}

export function resolveLocalizedProduct(
  product: {
    id?: string;
    name: string;
    description: string;
    dietaryTags: string;
    translations?: ProductTranslations | null;
  },
  lang: LangCode
): { name: string; description: string; dietaryTags: string } {
  const seededById = product.id ? SEEDED_PRODUCT_TRANSLATIONS[product.id] : undefined;
  const seededByName = PRODUCT_TRANSLATIONS_BY_EN_NAME.get(product.name.trim().toLowerCase());
  const tr = product.translations ?? seededById ?? seededByName;

  const localizedName =
    tr?.name?.[lang]?.trim() ||
    seededById?.name?.[lang]?.trim() ||
    seededByName?.name?.[lang]?.trim() ||
    product.name;

  const localizedDescription =
    tr?.description?.[lang]?.trim() ||
    seededById?.description?.[lang]?.trim() ||
    seededByName?.description?.[lang]?.trim() ||
    product.description;

  const localizedTags =
    tr?.dietaryTags?.[lang]?.trim() ||
    seededById?.dietaryTags?.[lang]?.trim() ||
    seededByName?.dietaryTags?.[lang]?.trim() ||
    product.dietaryTags;

  return {
    name: localizedName,
    description: localizedDescription,
    dietaryTags: localizedTags,
  };
}

export function resolveLocalizedProductName(
  productId: string | undefined,
  fallbackName: string,
  lang: LangCode,
  productsById?: ReadonlyMap<string, { id?: string; name: string; translations?: ProductTranslations | null }>
): string {
  const fromCatalog = productId && productsById ? productsById.get(productId) : undefined;
  if (fromCatalog) {
    return resolveLocalizedProduct(
      {
        id: fromCatalog.id,
        name: fromCatalog.name,
        description: '',
        dietaryTags: '',
        translations: fromCatalog.translations,
      },
      lang
    ).name;
  }
  const seededById = productId ? SEEDED_PRODUCT_TRANSLATIONS[productId] : undefined;
  const seededByName = PRODUCT_TRANSLATIONS_BY_EN_NAME.get(fallbackName.trim().toLowerCase());
  return (
    seededById?.name?.[lang]?.trim() ||
    seededByName?.name?.[lang]?.trim() ||
    fallbackName
  );
}

export function resolveLocalizedCategoryName(
  categoryId: string | undefined,
  fallbackName: string,
  lang: LangCode,
  categoriesById?: ReadonlyMap<string, { id?: string; name: string; translations?: CategoryTranslations | null }>
): string {
  const fromCat = categoryId && categoriesById ? categoriesById.get(categoryId) : undefined;
  if (fromCat) {
    return resolveLocalizedCategory(fromCat, lang).name;
  }
  const seededById = categoryId ? SEEDED_CATEGORY_TRANSLATIONS[categoryId] : undefined;
  const seededByName = CATEGORY_TRANSLATIONS_BY_EN_NAME.get(fallbackName.trim().toLowerCase());
  return (
    seededById?.name?.[lang]?.trim() ||
    seededByName?.name?.[lang]?.trim() ||
    fallbackName
  );
}

export interface GuestCopy {
  menu: string;
  orders: string;
  extendSession: string;
  allItems: string;
  featured: string;
  outOfStock: string;
  tempUnavailable: string;
  searchPlaceholder: string;
  noMatchingItems: string;
  addToOrder: string;
  trayTitle: string;
  orderTrayLabel: string;
  emptyTray: string;
  itemNotePlaceholder: string;
  tableNotes: string;
  tableNotesPlaceholder: string;
  estimatedTotal: string;
  placeOrder: string;
  sending: string;
  minOrderNotice: string;
  minOrderAddMore: (formattedAmount: string) => string;
  multipleDisabledNotice: string;
  liveOrderStatus: string;
  liveDrinkTracking: string;
  refresh: string;
  noOrders: string;
  cancelOrder: string;
  editNote: string;
  saveChanges: string;
  openNow: string;
  closedNow: string;
  browseOnlyClosed: string;
  modeDineIn: string;
  modeTakeaway: string;
  modePickup: string;
  customerName: string;
  customerPhone: string;
  pickupInfo: string;
  pickupPlaceholder: string;
  loyaltyEnabledPreview: string;
  loyaltyPerksTitle: string;
  loyaltyPerksSubtitle: string;
  loyaltyPerksGenericRate: (rateLabel: string) => string;
  checkYourPoints: string;
  checkingPoints: string;
  joinLoyaltyProgram: string;
  enterPhonePlaceholder: string;
  noAccountFound: string;
  yourFullNamePlaceholder: string;
  demoRegularLabel: string;
  availableBalance: string;
  inTrayLeft: (reserved: number, remaining: number) => string;
  activity: (count: number) => string;
  switchMember: string;
  noLoyaltyTransactions: string;
  visitLabel: (count: number) => string;
  earnedPtsSummary: (earned: number, redeemed: number) => string;
  redeemFree: (pts: number) => string;
  needPoints: (pts: number) => string;
  freeTag: string;
  loyaltyRewardLabel: string;
  pointsToRedeem: string;
  estimatedPointsEarned: string;
  ptsUnit: string;
  minUnit: string;
  seatsLabel: (count: number) => string;
  liveConnection: string;
  reconnecting: string;
  itemCountLabel: (count: number) => string;
  orderNumberLabel: (num: number) => string;
  notePrefix: string;
  estPrepLabel: (mins: number) => string;
  enjoyFooter: string;
  checkInHeading: string;
  checkInSubtitle: string;
  checkInSubtitleDemo: string;
  validatingQr: string;
  openDemoMenu: string;
  pasteQrLabel: string;
  pasteQrPlaceholder: string;
  startSession: string;
  validatingBtn: string;
  guestSpaceLabel: string;
  guestMenuNav: string;
  tableCheckInNav: string;
  allSpacesNav: string;
  switchTableBtn: string;
  demoTable4Btn: string;
  stepOrderReceived: string;
  stepOrderConfirmed: string;
  stepPreparingDrinks: string;
  stepOrderReady: string;
  stepOrderDelivered: string;
  statuses: Record<'PENDING' | 'CONFIRMED' | 'PREPARING' | 'READY' | 'SERVED' | 'CANCELLED', string>;
  customizeDrink: string;
  modifiersTitle: string;
  sizeLabel: string;
  milkLabel: string;
  tempLabel: string;
  extrasLabel: string;
  includedLabel: string;
  paymentMethodLabel: string;
  paymentMethodRequired: string;
  payCash: string;
  payCashDesc: string;
  payCard: string;
  payCardDesc: string;
  payDemoCard: string;
  payDemoCardDesc: string;
  payOnlineCard: string;
  payOnlineCardDesc: string;
  payOnlineCardSandboxNote: string;
  placeAndPayCard: string;
  redirectingToGateway: string;
  paymentStatusPaid: string;
  paymentStatusPending: string;
  paymentStatusFailed: string;
  paymentStatusUnpaid: string;
  gatewayRefLabel: string;
  retryCardPayment: string;
  switchToCash: string;
  paymentFailedNotice: string;
  paymentPendingNotice: string;
  paymentPaidNotice: string;
  paymentVerifying: string;
  orderSummary: string;
  subtotalLabel: string;
  modifiersAmountLabel: string;
  finalTotalLabel: string;
  viewReceipt: string;
  hideReceipt: string;
  receiptTitle: string;
  receiptThankYou: string;
  receiptTableLabel: string;
  receiptDateLabel: string;
  receiptPaymentLabel: string;
  taxAndFees: string;
  vat: string;
  vatRateLabel: (rate: number) => string;
  serviceFee: string;
  serviceFeeRateLabel: (rate: number) => string;
  phoneLabel: string;
  taxNumberLabel: string;
  printReceipt: string;
  downloadPdf: string;
  downloading: string;
  preTaxAmount: string;
  receiptOrderNumber: (num: number) => string;
  receiptClose: string;
  addressLabel: string;
  matriculeFiscal: string;
  editOptions: string;
  selectedCafeLabel: string;
  selectedTableLabel: string;
  openSelectedCafeMenu: (cafeName: string) => string;
  noCafesAvailable: string;
  noTablesAvailable: string;
  disabledCafeBanner: string;
  orderingModeLabel: (mode: string) => string;
  paymentStatusLabel: (status: string) => string;
  delivery: string;
  deliveryFee: string;
  deliveryAddress: string;
  deliveryNote: string;
  allergens: string;
  nutrition: string;
  notSpecified: string;
  duplicate: string;
  modifierGroups: string;
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
  milk: string;
  gluten: string;
  nuts: string;
  egg: string;
  soy: string;
  otherAllergens: string;
  payAtCounter: string;
}

export const GUEST_I18N: Record<LangCode, GuestCopy> = {
  en: {
    menu: 'Menu',
    orders: 'Orders',
    extendSession: 'Extend Session',
    allItems: 'All Items',
    featured: 'Featured',
    outOfStock: 'Out of Stock',
    tempUnavailable: 'Temporarily Unavailable',
    searchPlaceholder: 'Search menu...',
    noMatchingItems: 'No items match your current filter.',
    addToOrder: 'Add to Order',
    trayTitle: 'Your Tray',
    orderTrayLabel: 'Order Tray',
    emptyTray: 'Select items from the menu to start your order.',
    itemNotePlaceholder: 'Add a note for this item…',
    tableNotes: 'Order Notes',
    tableNotesPlaceholder: 'Special instructions, allergies…',
    estimatedTotal: 'Estimated Total',
    placeOrder: 'Place Order',
    sending: 'Sending Order...',
    minOrderNotice: 'Minimum order required:',
    minOrderAddMore: (amt) => `(add ${amt} more)`,
    multipleDisabledNotice: 'Only one active order per session is allowed.',
    liveOrderStatus: 'Live Order Status',
    liveDrinkTracking: 'Live drink tracking',
    refresh: 'Refresh',
    noOrders: 'No orders yet — place your first order…',
    cancelOrder: 'Cancel Order',
    editNote: 'Edit Note',
    saveChanges: 'Save Changes',
    openNow: 'Open for Ordering',
    closedNow: 'Currently Closed',
    browseOnlyClosed: 'Browse-only mode — ordering resumes when we open.',
    modeDineIn: 'Dine-in',
    modeTakeaway: 'Takeaway',
    modePickup: 'Counter Pickup',
    customerName: 'Your Name',
    customerPhone: 'Phone Number',
    pickupInfo: 'Pickup Time / Note',
    pickupPlaceholder: 'e.g. 15 min / 14:30',
    loyaltyEnabledPreview: 'Loyalty Perks active for guests.',
    loyaltyPerksTitle: 'Loyalty Perks',
    loyaltyPerksSubtitle: 'Earn 10 pts for every 1.000 DT spent. Redeem free drinks and get a welcome gift.',
    loyaltyPerksGenericRate: (rate) => `Earn ${rate} and redeem points for free drinks & pastries.`,
    checkYourPoints: 'Check Your Points',
    checkingPoints: 'Checking...',
    joinLoyaltyProgram: 'Join Loyalty Program',
    enterPhonePlaceholder: 'Enter your phone number…',
    noAccountFound: 'No account found for this number. Try the demo number or sign up at the counter.',
    yourFullNamePlaceholder: 'Your full name',
    demoRegularLabel: 'Demo regular:',
    availableBalance: 'Available Balance',
    inTrayLeft: (reserved, remaining) => `-${reserved} in tray (${remaining} left)`,
    activity: (count) => `Activity (${count})`,
    switchMember: 'Switch Member',
    noLoyaltyTransactions: 'No loyalty transactions yet.',
    visitLabel: (count) => `${count} ${count === 1 ? 'visit' : 'visits'}`,
    earnedPtsSummary: (earned, redeemed) => `${earned} pts earned · ${redeemed} pts redeemed`,
    redeemFree: (pts) => `Redeem Free (-${pts} pts)`,
    needPoints: (pts) => `Need ${pts} pts`,
    freeTag: 'FREE',
    loyaltyRewardLabel: 'Loyalty Reward',
    pointsToRedeem: 'Points to Redeem',
    estimatedPointsEarned: 'Estimated Points Earned',
    ptsUnit: 'pts',
    minUnit: 'min',
    seatsLabel: (count) => `Seats ${count}`,
    liveConnection: 'Live',
    reconnecting: 'Reconnecting',
    itemCountLabel: (count) => `${count} ${count === 1 ? 'item' : 'items'}`,
    orderNumberLabel: (num) => `Order #${num}`,
    notePrefix: 'Note',
    estPrepLabel: (mins) => `Est. ${mins}m prep`,
    enjoyFooter: 'Enjoy your time at Café Lumière!',
    checkInHeading: 'Table Check-In',
    checkInSubtitle:
      'Scan a valid table QR code, paste a table QR link or token below, or launch the Table 4 demo session to order & earn loyalty rewards.',
    checkInSubtitleDemo: 'Table Check-In',
    validatingQr: 'Validating table QR code and opening your menu...',
    openDemoMenu: 'Open Table 4 Demo Menu',
    pasteQrLabel: 'Paste Table QR Link or Token',
    pasteQrPlaceholder: 'Paste a QR URL or table token...',
    startSession: 'Start Session',
    validatingBtn: 'Validating...',
    guestSpaceLabel: 'Café Guest Space',
    guestMenuNav: 'Guest Menu',
    tableCheckInNav: 'Table Check-In',
    allSpacesNav: 'All Spaces',
    switchTableBtn: 'Switch Table',
    demoTable4Btn: 'Demo Table 4',
    stepOrderReceived: 'Order Received',
    stepOrderConfirmed: 'Order confirmed',
    stepPreparingDrinks: 'Preparing your drinks',
    stepOrderReady: 'Your order is ready — enjoy!',
    stepOrderDelivered: 'Order delivered',
    statuses: {
      PENDING: 'Received',
      CONFIRMED: 'Order confirmed',
      PREPARING: 'Preparing',
      READY: 'Ready',
      SERVED: 'Served',
      CANCELLED: 'Cancelled',
    },
    customizeDrink: 'Customize Drink',
    modifiersTitle: 'Modifiers & Extras',
    sizeLabel: 'Drink Size',
    milkLabel: 'Milk Choice',
    tempLabel: 'Temperature',
    extrasLabel: 'Extras & Add-ons',
    includedLabel: 'Included',
    paymentMethodLabel: 'Payment Method',
    paymentMethodRequired: 'Please choose a payment method before placing your order.',
    payCash: 'Cash on delivery',
    payCashDesc: 'Pay our staff in cash directly at your table upon delivery.',
    payCard: 'Card on delivery',
    payCardDesc: 'Our team will bring a payment terminal to your table.',
    payDemoCard: 'Demo card',
    payDemoCardDesc: 'Simulation demo: instant confirmation. No real charge, no card info collected.',
    payOnlineCard: 'Pay by card now',
    payOnlineCardDesc: 'Pay securely on the gateway hosted checkout page — card details are never entered or stored in this app.',
    payOnlineCardSandboxNote: 'Test / Sandbox mode — no real charge',
    placeAndPayCard: 'Continue to Secure Card Payment',
    redirectingToGateway: 'Redirecting to secure payment gateway...',
    paymentStatusPaid: 'Paid',
    paymentStatusPending: 'Payment pending',
    paymentStatusFailed: 'Payment declined / failed',
    paymentStatusUnpaid: 'Pay at table',
    gatewayRefLabel: 'Ref',
    retryCardPayment: 'Retry Card Payment',
    switchToCash: 'Switch to Cash on delivery',
    paymentFailedNotice: 'Your card payment was declined or not completed. Retry card payment or switch to Cash on delivery without losing your order.',
    paymentPendingNotice: 'Card payment is awaiting confirmation. Complete checkout or switch to Cash on delivery.',
    paymentPaidNotice: 'Card payment authorised & confirmed.',
    paymentVerifying: 'Verifying card payment with gateway...',
    orderSummary: 'Order Summary',
    subtotalLabel: 'Subtotal',
    modifiersAmountLabel: 'Modifiers & Extras',
    finalTotalLabel: 'Total',
    viewReceipt: 'View Receipt',
    hideReceipt: 'Hide Receipt',
    receiptTitle: 'Guest Receipt',
    receiptThankYou: 'Thank you for your visit!',
    receiptTableLabel: 'Table',
    receiptDateLabel: 'Date',
    receiptPaymentLabel: 'Payment',
    taxAndFees: 'Tax & Fees',
    vat: 'VAT',
    vatRateLabel: (rate: number) => `VAT (${rate}%)`,
    serviceFee: 'Service Fee',
    serviceFeeRateLabel: (rate: number) => `Service Fee (${rate}%)`,
    phoneLabel: 'Phone',
    taxNumberLabel: 'Tax / VAT Number (Matricule Fiscal)',
    printReceipt: 'Print Receipt',
    downloadPdf: 'Download (PDF)',
    downloading: 'Downloading...',
    preTaxAmount: 'Pre-tax Amount',
    receiptOrderNumber: (num: number) => `#${num}`,
    receiptClose: 'Close',
    addressLabel: 'Address',
    matriculeFiscal: 'Matricule Fiscal',
    editOptions: 'Edit',
    selectedCafeLabel: 'Select Café',
    selectedTableLabel: 'Table',
    openSelectedCafeMenu: (cafeName) => `Open ${cafeName} Guest Menu`,
    noCafesAvailable: 'No enabled cafés are currently open for check-in.',
    noTablesAvailable: 'No active tables available for this café.',
    disabledCafeBanner: 'This café is currently disabled and not accepting new orders.',
    orderingModeLabel: (mode: string) => {
      if (mode === 'TAKEAWAY') return 'Takeaway';
      if (mode === 'PICKUP') return 'Counter Pickup';
      return 'Dine-In';
    },
    paymentStatusLabel: (status: string) => {
      if (status === 'PAID') return 'Paid';
      if (status === 'PENDING') return 'Pending';
      if (status === 'FAILED') return 'Failed / Declined';
      return 'Unpaid';
    },
    delivery: 'Delivery',
    deliveryFee: 'Delivery Fee',
    deliveryAddress: 'Delivery Address',
    deliveryNote: 'Delivery Instructions / Gate Code',
    allergens: 'Allergens',
    nutrition: 'Nutrition & Calories',
    notSpecified: 'Not specified',
    duplicate: 'Duplicate',
    modifierGroups: 'Variants & Modifiers',
    calories: 'Calories',
    protein: 'Protein',
    carbs: 'Carbs',
    fat: 'Fat',
    milk: 'Milk',
    gluten: 'Gluten',
    nuts: 'Nuts',
    egg: 'Egg',
    soy: 'Soy',
    otherAllergens: 'Other Allergens',
    payAtCounter: 'Cash / Pay at counter',
  },
  fr: {
    menu: 'Menu',
    orders: 'Commandes',
    extendSession: 'Prolonger la session',
    allItems: 'Tous les articles',
    featured: 'À la une',
    outOfStock: 'En rupture de stock',
    tempUnavailable: 'Temporairement indisponible',
    searchPlaceholder: 'Rechercher dans le menu…',
    noMatchingItems: 'Aucun article ne correspond à votre filtre.',
    addToOrder: 'Ajouter à la commande',
    trayTitle: 'Votre Panier',
    orderTrayLabel: 'Panier de commande',
    emptyTray: 'Sélectionnez des articles du menu pour commencer votre commande.',
    itemNotePlaceholder: 'Ajouter une note pour cet article…',
    tableNotes: 'Notes de commande',
    tableNotesPlaceholder: 'Instructions spéciales, allergies…',
    estimatedTotal: 'Total estimé',
    placeOrder: 'Commander',
    sending: 'Envoi de la commande…',
    minOrderNotice: 'Commande minimum requise :',
    minOrderAddMore: (amt) => `(ajoutez ${amt})`,
    multipleDisabledNotice: 'Une seule commande active est autorisée par session.',
    liveOrderStatus: 'Suivi de commande en direct',
    liveDrinkTracking: 'Suivi des boissons en direct',
    refresh: 'Actualiser',
    noOrders: 'Aucune commande pour le moment — passez votre première commande…',
    cancelOrder: 'Annuler la commande',
    editNote: 'Modifier la note',
    saveChanges: 'Enregistrer',
    openNow: 'Ouvert aux commandes',
    closedNow: 'Fermé actuellement',
    browseOnlyClosed: 'Mode consultation uniquement — les commandes reprendront à l’ouverture.',
    modeDineIn: 'Sur place',
    modeTakeaway: 'À emporter',
    modePickup: 'Retrait au comptoir',
    customerName: 'Votre nom',
    customerPhone: 'Numéro de téléphone',
    pickupInfo: 'Heure / Note de retrait',
    pickupPlaceholder: 'ex. 15 min / 14:30',
    loyaltyEnabledPreview: 'Avantages Fidélité actifs pour les clients.',
    loyaltyPerksTitle: 'Avantages Fidélité',
    loyaltyPerksSubtitle:
      'Gagnez 10 pts pour chaque 1,000 DT dépensé. Échangez des boissons gratuites et recevez un cadeau de bienvenue.',
    loyaltyPerksGenericRate: (rate) =>
      `Gagnez ${rate} et échangez vos points contre des boissons et pâtisseries gratuites.`,
    checkYourPoints: 'Vérifier mes points',
    checkingPoints: 'Vérification…',
    joinLoyaltyProgram: 'Rejoindre le programme fidélité',
    enterPhonePlaceholder: 'Entrez votre numéro de téléphone…',
    noAccountFound:
      'Aucun compte trouvé pour ce numéro. Essayez le numéro de démonstration ou inscrivez-vous au comptoir.',
    yourFullNamePlaceholder: 'Votre nom complet',
    demoRegularLabel: 'Numéro démo :',
    availableBalance: 'Solde disponible',
    inTrayLeft: (reserved, remaining) => `-${reserved} dans le panier (${remaining} restants)`,
    activity: (count) => `Activité (${count})`,
    switchMember: 'Changer de membre',
    noLoyaltyTransactions: 'Aucune transaction de fidélité pour le moment.',
    visitLabel: (count) => `${count} ${count === 1 ? 'visite' : 'visites'}`,
    earnedPtsSummary: (earned, redeemed) => `${earned} pts gagnés · ${redeemed} pts échangés`,
    redeemFree: (pts) => `Échanger gratuitement (-${pts} pts)`,
    needPoints: (pts) => `Il faut ${pts} pts`,
    freeTag: 'GRATUIT',
    loyaltyRewardLabel: 'Récompense fidélité',
    pointsToRedeem: 'Points à échanger',
    estimatedPointsEarned: 'Points estimés gagnés',
    ptsUnit: 'pts',
    minUnit: 'min',
    seatsLabel: (count) => `${count} places`,
    liveConnection: 'En direct',
    reconnecting: 'Reconnexion',
    itemCountLabel: (count) => `${count} ${count === 1 ? 'article' : 'articles'}`,
    orderNumberLabel: (num) => `Commande #${num}`,
    notePrefix: 'Note',
    estPrepLabel: (mins) => `Prépa. est. ${mins} min`,
    enjoyFooter: 'Profitez de votre moment au Café Lumière !',
    checkInHeading: 'Enregistrement à la table',
    checkInSubtitle:
      'Scannez un QR code de table valide, collez un lien ou jeton QR ci-dessous, ou lancez la session démo Table 4.',
    checkInSubtitleDemo: 'Enregistrement à la table',
    validatingQr: 'Validation du QR code et ouverture du menu…',
    openDemoMenu: 'Ouvrir le menu démo Table 4',
    pasteQrLabel: 'Coller le lien ou jeton QR de la table',
    pasteQrPlaceholder: 'Collez une URL QR ou un jeton de table…',
    startSession: 'Démarrer la session',
    validatingBtn: 'Validation…',
    guestSpaceLabel: 'Espace Client Café',
    guestMenuNav: 'Menu Client',
    tableCheckInNav: 'Accès Table',
    allSpacesNav: 'Tous les espaces',
    switchTableBtn: 'Changer de table',
    demoTable4Btn: 'Démo Table 4',
    stepOrderReceived: 'Commande reçue',
    stepOrderConfirmed: 'Commande confirmée',
    stepPreparingDrinks: 'Préparation de vos boissons',
    stepOrderReady: 'Votre commande est prête — bon appétit !',
    stepOrderDelivered: 'Commande livrée',
    statuses: {
      PENDING: 'Reçue',
      CONFIRMED: 'Commande confirmée',
      PREPARING: 'En préparation',
      READY: 'Prête',
      SERVED: 'Servie',
      CANCELLED: 'Annulée',
    },
    customizeDrink: 'Personnaliser la boisson',
    modifiersTitle: 'Options & Suppléments',
    sizeLabel: 'Taille de la boisson',
    milkLabel: 'Choix du lait',
    tempLabel: 'Température',
    extrasLabel: 'Suppléments & Extras',
    includedLabel: 'Inclus',
    paymentMethodLabel: 'Mode de paiement',
    paymentMethodRequired: 'Veuillez sélectionner un mode de paiement avant de commander.',
    payCash: 'Espèces à la livraison',
    payCashDesc: 'Réglez directement en espèces auprès de notre équipe à votre table.',
    payCard: 'Carte à la livraison',
    payCardDesc: 'Notre équipe vous apportera un terminal de paiement électronique à votre table.',
    payDemoCard: 'Carte démo',
    payDemoCardDesc: 'Simulation démo : confirmation immédiate. Aucun frais réel, aucune coordonnée bancaire prélevée.',
    payOnlineCard: 'Payer par carte maintenant',
    payOnlineCardDesc: 'Payez sur la page sécurisée hébergée par la passerelle — aucune donnée de carte n’est saisie ou stockée dans l’application.',
    payOnlineCardSandboxNote: 'Mode Test / Sandbox — aucun débit réel',
    placeAndPayCard: 'Continuer vers le paiement sécurisé',
    redirectingToGateway: 'Redirection vers la passerelle de paiement…',
    paymentStatusPaid: 'Payé',
    paymentStatusPending: 'Paiement en attente',
    paymentStatusFailed: 'Paiement refusé / échoué',
    paymentStatusUnpaid: 'À régler à table',
    gatewayRefLabel: 'Réf.',
    retryCardPayment: 'Réessayer le paiement par carte',
    switchToCash: 'Passer en espèces à la livraison',
    paymentFailedNotice: 'Votre paiement par carte a été refusé ou annulé. Réessayez ou passez en espèces sans perdre votre commande.',
    paymentPendingNotice: 'Le paiement par carte est en attente de confirmation. Finalisez le paiement ou passez en espèces.',
    paymentPaidNotice: 'Paiement par carte autorisé et confirmé.',
    paymentVerifying: 'Vérification du paiement auprès de la passerelle…',
    orderSummary: 'Récapitulatif de la commande',
    subtotalLabel: 'Sous-total',
    modifiersAmountLabel: 'Variantes & Suppléments',
    finalTotalLabel: 'Total',
    viewReceipt: 'Voir le reçu',
    hideReceipt: 'Masquer le reçu',
    receiptTitle: 'Reçu client',
    receiptThankYou: 'Merci pour votre visite !',
    receiptTableLabel: 'Table',
    receiptDateLabel: 'Date',
    receiptPaymentLabel: 'Paiement',
    taxAndFees: 'Taxes et frais',
    vat: 'TVA',
    vatRateLabel: (rate: number) => `TVA (${rate} %)`,
    serviceFee: 'Frais de service',
    serviceFeeRateLabel: (rate: number) => `Frais de service (${rate} %)`,
    phoneLabel: 'Téléphone',
    taxNumberLabel: 'Matricule fiscal (TVA)',
    printReceipt: 'Imprimer le reçu',
    downloadPdf: 'Télécharger (PDF)',
    downloading: 'Téléchargement…',
    preTaxAmount: 'Montant hors taxes',
    receiptOrderNumber: (num: number) => `N° ${num}`,
    receiptClose: 'Fermer',
    addressLabel: 'Adresse',
    matriculeFiscal: 'Matricule fiscal',
    editOptions: 'Modifier',
    selectedCafeLabel: 'Choisir le café',
    selectedTableLabel: 'Table',
    openSelectedCafeMenu: (cafeName) => `Ouvrir le menu de ${cafeName}`,
    noCafesAvailable: 'Aucun café actif n’est disponible pour le moment.',
    noTablesAvailable: 'Aucune table active disponible pour ce café.',
    disabledCafeBanner: 'Ce café est actuellement désactivé et n’accepte plus de nouvelles commandes.',
    orderingModeLabel: (mode: string) => {
      if (mode === 'TAKEAWAY') return 'À emporter';
      if (mode === 'PICKUP') return 'Retrait au comptoir';
      return 'Sur place';
    },
    paymentStatusLabel: (status: string) => {
      if (status === 'PAID') return 'Payé';
      if (status === 'PENDING') return 'En attente';
      if (status === 'FAILED') return 'Échoué / Refusé';
      return 'À régler';
    },
    delivery: 'Livraison',
    deliveryFee: 'Frais de livraison',
    deliveryAddress: 'Adresse de livraison',
    deliveryNote: 'Instructions de livraison / Code porte',
    allergens: 'Allergènes',
    nutrition: 'Nutrition & Calories',
    notSpecified: 'Non spécifié',
    duplicate: 'Dupliquer',
    modifierGroups: 'Variantes & Modificateurs',
    calories: 'Calories',
    protein: 'Protéines',
    carbs: 'Glucides',
    fat: 'Lipides',
    milk: 'Lait',
    gluten: 'Gluten',
    nuts: 'Fruits à coque',
    egg: 'Œuf',
    soy: 'Soja',
    otherAllergens: 'Autres allergènes',
    payAtCounter: 'Espèces / Paiement au comptoir',
  },
  ar: {
    menu: 'القائمة',
    orders: 'الطلبات',
    extendSession: 'تمديد الجلسة',
    allItems: 'كل الأصناف',
    featured: 'المميزة',
    outOfStock: 'نفدت الكمية',
    tempUnavailable: 'غير متوفر مؤقتاً',
    searchPlaceholder: 'ابحث في القائمة…',
    noMatchingItems: 'لا توجد أصناف مطابقة لبحثك.',
    addToOrder: 'أضف إلى الطلب',
    trayTitle: 'سلّتك',
    orderTrayLabel: 'سلة الطلب',
    emptyTray: 'اختر أصنافًا من القائمة لبدء طلبك.',
    itemNotePlaceholder: 'أضف ملاحظة لهذا الصنف…',
    tableNotes: 'ملاحظات الطلب',
    tableNotesPlaceholder: 'تعليمات خاصة، حساسيات…',
    estimatedTotal: 'المجموع التقديري',
    placeOrder: 'اطلب',
    sending: 'جارٍ إرسال الطلب…',
    minOrderNotice: 'الحد الأدنى للطلب:',
    minOrderAddMore: (amt) => `(أضف ${amt})`,
    multipleDisabledNotice: 'يُسمح بطلب نشط واحد فقط لكل جلسة.',
    liveOrderStatus: 'تتبع الطلب المباشر',
    liveDrinkTracking: 'تتبع المشروبات المباشر',
    refresh: 'تحديث',
    noOrders: 'لا توجد طلبات بعد — اطلب طلبك الأول…',
    cancelOrder: 'إلغاء الطلب',
    editNote: 'تعديل الملاحظة',
    saveChanges: 'حفظ التغييرات',
    openNow: 'مفتوح للطلبات',
    closedNow: 'مغلق حالياً',
    browseOnlyClosed: 'وضع التصفح فقط — تتوفر الطلبات عند الافتتاح.',
    modeDineIn: 'في المقهى',
    modeTakeaway: 'سفري',
    modePickup: 'استلام من الكاونتر',
    customerName: 'الاسم',
    customerPhone: 'رقم الهاتف',
    pickupInfo: 'وقت / ملاحظة الاستلام',
    pickupPlaceholder: 'مثال: 15 دقيقة / 14:30',
    loyaltyEnabledPreview: 'مزايا الولاء مفعّلة للضيوف.',
    loyaltyPerksTitle: 'مزايا الولاء',
    loyaltyPerksSubtitle:
      'اكسب 10 نقاط مقابل كل 1.000 د.ت تنفقه. استبدل مشروبات مجانية واحصل على هدية ترحيبية.',
    loyaltyPerksGenericRate: (rate) => `اكسب ${rate} واستبدل النقاط بمشروبات ومعجنات مجانية.`,
    checkYourPoints: 'تحقق من نقاطك',
    checkingPoints: 'جارٍ التحقق…',
    joinLoyaltyProgram: 'انضم لبرنامج الولاء',
    enterPhonePlaceholder: 'أدخل رقم هاتفك…',
    noAccountFound: 'لا يوجد حساب لهذا الرقم. جرّب رقم العرض أو سجّل في الكاونتر.',
    yourFullNamePlaceholder: 'اسمك الكامل',
    demoRegularLabel: 'رقم العرض:',
    availableBalance: 'الرصيد المتاح',
    inTrayLeft: (reserved, remaining) => `-${reserved} في السلة (${remaining} متبقي)`,
    activity: (count) => `النشاط (${count})`,
    switchMember: 'تبديل العضو',
    noLoyaltyTransactions: 'لا توجد معاملات ولاء بعد.',
    visitLabel: (count) => `${count} ${count === 1 ? 'زيارة' : 'زيارات'}`,
    earnedPtsSummary: (earned, redeemed) => `${earned} نقطة مكتسبة · ${redeemed} نقطة مستبدلة`,
    redeemFree: (pts) => `استبدل مجانًا (-${pts} نقطة)`,
    needPoints: (pts) => `تحتاج إلى ${pts} نقطة`,
    freeTag: 'مجاني',
    loyaltyRewardLabel: 'مكافأة الولاء',
    pointsToRedeem: 'نقاط للاستبدال',
    estimatedPointsEarned: 'النقاط المتوقعة المكتسبة',
    ptsUnit: 'نقطة',
    minUnit: 'د',
    seatsLabel: (count) => `${count} مقاعد`,
    liveConnection: 'مباشر',
    reconnecting: 'إعادة الاتصال',
    itemCountLabel: (count) => `${count} ${count === 1 ? 'صنف' : 'أصناف'}`,
    orderNumberLabel: (num) => `طلب #${num}`,
    notePrefix: 'ملاحظة',
    estPrepLabel: (mins) => `التحضير المتوقع ${mins} د`,
    enjoyFooter: 'استمتع بوقتك في مقهى لوميير!',
    checkInHeading: 'تسجيل الدخول للطاولة',
    checkInSubtitle:
      'امسح رمز QR صالح للطاولة، أو الصق رابط أو رمز الطاولة أدناه، أو افتح جلسة العرض للطاولة 4.',
    checkInSubtitleDemo: 'تسجيل الدخول للطاولة',
    validatingQr: 'جارٍ التحقق من رمز QR وفتح القائمة…',
    openDemoMenu: 'فتح قائمة العرض (الطاولة 4)',
    pasteQrLabel: 'الصق رابط أو رمز QR للطاولة',
    pasteQrPlaceholder: 'الصق رابط QR أو رمز الطاولة…',
    startSession: 'بدء الجلسة',
    validatingBtn: 'جارٍ التحقق…',
    guestSpaceLabel: 'مساحة ضيوف المقهى',
    guestMenuNav: 'قائمة الضيوف',
    tableCheckInNav: 'تسجيل الطاولة',
    allSpacesNav: 'كل المساحات',
    switchTableBtn: 'تغيير الطاولة',
    demoTable4Btn: 'عرض الطاولة 4',
    stepOrderReceived: 'تم استلام الطلب',
    stepOrderConfirmed: 'تم تأكيد الطلب',
    stepPreparingDrinks: 'نحضّر مشروباتك',
    stepOrderReady: 'طلبك جاهز — بالهناء!',
    stepOrderDelivered: 'تم توصيل الطلب',
    statuses: {
      PENDING: 'تم الاستلام',
      CONFIRMED: 'تم تأكيد الطلب',
      PREPARING: 'قيد التحضير',
      READY: 'جاهز',
      SERVED: 'تم التقديم',
      CANCELLED: 'ملغى',
    },
    customizeDrink: 'تخصيص المشروب',
    modifiersTitle: 'الخيارات والإضافات',
    sizeLabel: 'حجم المشروب',
    milkLabel: 'نوع الحليب',
    tempLabel: 'درجة الحرارة',
    extrasLabel: 'الإضافات والخيارات',
    includedLabel: 'مشمول',
    paymentMethodLabel: 'طريقة الدفع',
    paymentMethodRequired: 'يرجى اختيار طريقة الدفع قبل تأكيد الطلب.',
    payCash: 'نقداً عند الاستلام',
    payCashDesc: 'الدفع نقداً للنادل مباشرة عند استلام الطلب على الطاولة.',
    payCard: 'بطاقة عند الاستلام',
    payCardDesc: 'سيحضر فريقنا جهاز الدفع الإلكتروني إلى طاولتك.',
    payDemoCard: 'بطاقة تجريبية',
    payDemoCardDesc: 'محاكاة تجريبية: تأكيد فوري بدون خصم مالي وبدون جمع أي بيانات بنكية.',
    payOnlineCard: 'الدفع بالبطاقة الآن',
    payOnlineCardDesc: 'ادفع بأمان عبر صفحة الدفع المستضافة لدى البوابة — لا يتم إدخال أو حفظ بيانات البطاقة داخل التطبيق.',
    payOnlineCardSandboxNote: 'وضع التجربة / Sandbox — بدون خصم فعلي',
    placeAndPayCard: 'المتابعة إلى الدفع الآمن بالبطاقة',
    redirectingToGateway: 'جارٍ التحويل إلى بوابة الدفع الآمنة…',
    paymentStatusPaid: 'مدفوع',
    paymentStatusPending: 'الدفع قيد الانتظار',
    paymentStatusFailed: 'تم رفض الدفع / فشل',
    paymentStatusUnpaid: 'الدفع عند الطاولة',
    gatewayRefLabel: 'المرجع',
    retryCardPayment: 'إعادة المحاولة بالبطاقة',
    switchToCash: 'التبديل إلى الدفع نقداً',
    paymentFailedNotice: 'تم رفض الدفع بالبطاقة أو لم يكتمل. يمكنك إعادة المحاولة أو التبديل إلى الدفع نقداً دون فقدان طلبك.',
    paymentPendingNotice: 'الدفع بالبطاقة بانتظار التأكيد. أكمل عملية الدفع أو بدّل إلى الدفع نقداً.',
    paymentPaidNotice: 'تم تفويض الدفع بالبطاقة وتأكيده بنجاح.',
    paymentVerifying: 'جارٍ التحقق من حالة الدفع لدى البوابة…',
    orderSummary: 'ملخص الطلب',
    subtotalLabel: 'المجموع الفرعي',
    modifiersAmountLabel: 'التعديلات والإضافات',
    finalTotalLabel: 'المجموع الكلي',
    viewReceipt: 'عرض الإيصال',
    hideReceipt: 'إخفاء الإيصال',
    receiptTitle: 'إيصال الطلب',
    receiptThankYou: 'شكراً لزيارتكم!',
    receiptTableLabel: 'الطاولة',
    receiptDateLabel: 'التاريخ',
    receiptPaymentLabel: 'طريقة الدفع',
    taxAndFees: 'الضرائب والرسوم',
    vat: 'ضريبة القيمة المضافة',
    vatRateLabel: (rate: number) => `ضريبة القيمة المضافة (${rate}%)`,
    serviceFee: 'رسوم الخدمة',
    serviceFeeRateLabel: (rate: number) => `رسوم الخدمة (${rate}%)`,
    phoneLabel: 'الهاتف',
    taxNumberLabel: 'المعرف الجبائي (Matricule Fiscal)',
    printReceipt: 'طباعة الإيصال',
    downloadPdf: 'تحميل (PDF)',
    downloading: 'جاري التحميل…',
    preTaxAmount: 'المبلغ قبل الضريبة',
    receiptOrderNumber: (num: number) => `#${num}`,
    receiptClose: 'إغلاق',
    addressLabel: 'العنوان',
    matriculeFiscal: 'المعرف الجبائي',
    editOptions: 'تعديل',
    selectedCafeLabel: 'اختر المقهى',
    selectedTableLabel: 'الطاولة',
    openSelectedCafeMenu: (cafeName) => `فتح قائمة ${cafeName}`,
    noCafesAvailable: 'لا توجد مقاهٍ مفعّلة متاحة لتسجيل الدخول حالياً.',
    noTablesAvailable: 'لا توجد طاولات نشطة متاحة لهذا المقهى.',
    disabledCafeBanner: 'هذا المقهى معطّل حالياً ولا يستقبل طلبات جديدة.',
    orderingModeLabel: (mode: string) => {
      if (mode === 'TAKEAWAY') return 'سفري';
      if (mode === 'PICKUP') return 'استلام من الكاونتر';
      return 'في المقهى';
    },
    paymentStatusLabel: (status: string) => {
      if (status === 'PAID') return 'مدفوع';
      if (status === 'PENDING') return 'قيد الانتظار';
      if (status === 'FAILED') return 'مرفوض / فاشل';
      return 'غير مدفوع';
    },
    delivery: 'توصيل',
    deliveryFee: 'رسوم التوصيل',
    deliveryAddress: 'عنوان التوصيل',
    deliveryNote: 'تعليمات التوصيل / رقم البوابة',
    allergens: 'مكونات الحساسية',
    nutrition: 'السعرات والمعلومات الغذائية',
    notSpecified: 'غير محدد',
    duplicate: 'نسخ',
    modifierGroups: 'الخيارات والإضافات',
    calories: 'السعرات الحرارية',
    protein: 'البروتين',
    carbs: 'الكربوهيدرات',
    fat: 'الدهون',
    milk: 'حليب',
    gluten: 'جلوتين',
    nuts: 'مكسرات',
    egg: 'بيض',
    soy: 'صويا',
    otherAllergens: 'حساسيات أخرى',
    payAtCounter: 'نقداً / الدفع عند الكاونتر',
  },
};

export interface StaffSharedCopy {
  navBaristaBar: string;
  navFloor: string;
  navAdmin: string;
  navAllSpaces: string;
  signIn: string;
  signOut: string;
  resyncFeed: string;
  realtimeConnected: string;
  syncing: string;
  baristaQueueTitle: string;
  floorServiceTitle: string;
  incomingCol: string;
  brewingPrepCol: string;
  readyBarCol: string;
  emptyPendingTickets: string;
  emptyDrinksFiring: string;
  emptyPickupBar: string;
  confirmTicket: string;
  startPreparing: string;
  markReady: string;
  markServed: string;
  readyForDelivery: string;
  noOrdersWaitingBar: string;
  cafeTables: string;
  seatsUnit: string;
  activeSession: string;
  vacant: string;
  closeAndPaid: string;
  guestLabel: string;
  freeReward: string;
  notePrefix: string;
  tableNotePrefix: string;
  estReadyLabel: (mins: number, readyTime: string) => string;
  adminConsoleTitle: string;
  tabOverview: string;
  tabMenu: string;
  tabTables: string;
  tabLoyalty: string;
  tabOrders: string;
  tabSettings: string;
  tabStaff: string;
  tabCafes: string;
  tabAudit: string;
  menuManagementTitle: string;
  allCategories: string;
  available: string;
  outOfStock: string;
  tempUnavailable: string;
  featured: string;
  orderLedgerTitle: string;
  noOrdersYet: string;
  colOrder: string;
  colTableMode: string;
  colItems: string;
  colStatus: string;
  colTotal: string;
  colPayment: string;
  colAction: string;
  cancelBtn: string;
  modeDineIn: string;
  modeTakeaway: string;
  modePickup: string;
  payCash: string;
  payCard: string;
  payDemoCard: string;
  payOnlineCard: string;
  paymentStatusPaid: string;
  paymentStatusPending: string;
  paymentStatusFailed: string;
  paymentStatusUnpaid: string;
  gatewayRefLabel: string;
  viewReceipt: string;
  receiptBtn: string;
  taxAndFeesSettings: string;
  taxAndFeesDesc: string;
  vatRateLabel: string;
  serviceFeeRateLabel: string;
  cafePhoneLabel: string;
  taxNumberFieldLabel: string;
  taxSettingsSaved: string;
  taxVatRateHelper: string;
  taxServiceFeeHelper: string;
  taxPhoneHelper: string;
  taxNumberHelper: string;
  statuses: Record<'PENDING' | 'CONFIRMED' | 'PREPARING' | 'READY' | 'SERVED' | 'CANCELLED', string>;
}

export const STAFF_SHARED_I18N: Record<LangCode, StaffSharedCopy> = {
  en: {
    navBaristaBar: 'Barista Bar',
    navFloor: 'Floor',
    navAdmin: 'Admin',
    navAllSpaces: 'All Spaces',
    signIn: 'Staff Sign In',
    signOut: 'Sign Out',
    resyncFeed: 'Resync Feed',
    realtimeConnected: 'Realtime connected',
    syncing: 'Syncing...',
    baristaQueueTitle: 'Barista Ticket Queue',
    floorServiceTitle: 'Counter & Table Service',
    incomingCol: 'Incoming',
    brewingPrepCol: 'Brewing & Prep',
    readyBarCol: 'Ready at Pickup Bar',
    emptyPendingTickets: 'No pending tickets',
    emptyDrinksFiring: 'No drinks firing',
    emptyPickupBar: 'Pickup bar is clear',
    confirmTicket: 'Confirm Ticket',
    startPreparing: 'Start Preparing',
    markReady: 'Mark Ready',
    markServed: 'Mark Served',
    readyForDelivery: 'Ready for Table Delivery',
    noOrdersWaitingBar: 'No orders currently waiting at the pickup bar.',
    cafeTables: 'Café Tables',
    seatsUnit: 'seats',
    activeSession: 'Active session',
    vacant: 'Vacant',
    closeAndPaid: 'Close & Paid',
    guestLabel: 'Guest',
    freeReward: 'Free Reward',
    notePrefix: 'Note',
    tableNotePrefix: 'Table note',
    estReadyLabel: (mins, readyTime) => `Est. ${mins}m · Ready ~${readyTime}`,
    adminConsoleTitle: 'Administration Console',
    tabOverview: 'Overview',
    tabMenu: 'Menu Management',
    tabTables: 'Tables & QR',
    tabLoyalty: 'Customer Loyalty',
    tabOrders: 'Orders',
    tabSettings: 'Settings',
    tabStaff: 'Staff',
    tabCafes: 'Cafés',
    tabAudit: 'Audit Log',
    menuManagementTitle: 'Coffee Shop Menu Management',
    allCategories: 'All Categories',
    available: 'Available',
    outOfStock: 'Out of Stock',
    tempUnavailable: 'Temp. Unavailable',
    featured: 'Featured',
    orderLedgerTitle: 'Coffee Shop Order Ledger',
    noOrdersYet: 'No orders yet.',
    colOrder: 'Order',
    colTableMode: 'Table / Mode',
    colItems: 'Items',
    colStatus: 'Status',
    colTotal: 'Total',
    colPayment: 'Payment',
    colAction: 'Action',
    cancelBtn: 'Cancel',
    modeDineIn: 'Dine-In',
    modeTakeaway: 'Takeaway',
    modePickup: 'Counter Pickup',
    payCash: 'Cash on delivery',
    payCard: 'Card on delivery',
    payDemoCard: 'Demo card',
    payOnlineCard: 'Pay by card now',
    paymentStatusPaid: 'Paid',
    paymentStatusPending: 'Pending',
    paymentStatusFailed: 'Declined / Failed',
    paymentStatusUnpaid: 'Unpaid',
    gatewayRefLabel: 'Ref',
    viewReceipt: 'View Receipt',
    receiptBtn: 'Receipt',
    taxAndFeesSettings: 'Tax & Fees',
    taxAndFeesDesc: 'Configure VAT rate, service fees, café phone, and official tax identifier (matricule fiscal) for legally compliant customer receipts.',
    vatRateLabel: 'VAT Rate (%)',
    serviceFeeRateLabel: 'Service Fee Rate (%)',
    cafePhoneLabel: 'Café Phone',
    taxNumberFieldLabel: 'Tax / VAT Number (Matricule Fiscal)',
    taxSettingsSaved: 'Tax & fees settings saved successfully.',
    taxVatRateHelper: 'Standard VAT percentage (default 19%). Applied to pre-tax order amount.',
    taxServiceFeeHelper: 'Optional service fee percentage (default 0%). Hidden from receipts when set to 0%.',
    taxPhoneHelper: 'Direct café contact phone printed on customer receipts.',
    taxNumberHelper: 'Official Tunisian fiscal registration identifier (Matricule Fiscal) required on receipts.',
    statuses: {
      PENDING: 'Received',
      CONFIRMED: 'Order confirmed',
      PREPARING: 'Preparing',
      READY: 'Ready',
      SERVED: 'Served',
      CANCELLED: 'Cancelled',
    },
  },
  fr: {
    navBaristaBar: 'Bar Barista',
    navFloor: 'Salle',
    navAdmin: 'Administration',
    navAllSpaces: 'Tous les espaces',
    signIn: 'Connexion Staff',
    signOut: 'Déconnexion',
    resyncFeed: 'Actualiser le flux',
    realtimeConnected: 'Temps réel connecté',
    syncing: 'Synchronisation…',
    baristaQueueTitle: 'File des tickets Barista',
    floorServiceTitle: 'Comptoir & Service en salle',
    incomingCol: 'En attente',
    brewingPrepCol: 'En préparation',
    readyBarCol: 'Prêtes au comptoir',
    emptyPendingTickets: 'Aucun ticket en attente',
    emptyDrinksFiring: 'Aucune boisson en cours',
    emptyPickupBar: 'Le comptoir est libre',
    confirmTicket: 'Confirmer le ticket',
    startPreparing: 'Lancer la préparation',
    markReady: 'Marquer prête',
    markServed: 'Marquer servie',
    readyForDelivery: 'Prêtes pour le service',
    noOrdersWaitingBar: 'Aucune commande en attente au comptoir.',
    cafeTables: 'Tables du café',
    seatsUnit: 'places',
    activeSession: 'Session active',
    vacant: 'Libre',
    closeAndPaid: 'Clôturer & Payé',
    guestLabel: 'Client',
    freeReward: 'Récompense offerte',
    notePrefix: 'Note',
    tableNotePrefix: 'Note table',
    estReadyLabel: (mins, readyTime) => `Est. ${mins} min · Prêt ~${readyTime}`,
    adminConsoleTitle: "Console d'administration",
    tabOverview: 'Aperçu',
    tabMenu: 'Gestion du menu',
    tabTables: 'Tables & QR',
    tabLoyalty: 'Fidélité client',
    tabOrders: 'Commandes',
    tabSettings: 'Paramètres',
    tabStaff: 'Personnel',
    tabCafes: 'Cafés',
    tabAudit: "Journal d'audit",
    menuManagementTitle: 'Gestion du menu du café',
    allCategories: 'Toutes les catégories',
    available: 'Disponible',
    outOfStock: 'En rupture de stock',
    tempUnavailable: 'Indispo. temporaire',
    featured: 'À la une',
    orderLedgerTitle: 'Registre des commandes',
    noOrdersYet: 'Aucune commande pour le moment.',
    colOrder: 'Commande',
    colTableMode: 'Table / Mode',
    colItems: 'Articles',
    colStatus: 'Statut',
    colTotal: 'Total',
    colPayment: 'Paiement',
    colAction: 'Action',
    cancelBtn: 'Annuler',
    modeDineIn: 'Sur place',
    modeTakeaway: 'À emporter',
    modePickup: 'Retrait au comptoir',
    payCash: 'Espèces à la livraison',
    payCard: 'Carte à la livraison',
    payDemoCard: 'Carte démo',
    payOnlineCard: 'Carte en ligne',
    paymentStatusPaid: 'Payé',
    paymentStatusPending: 'En attente',
    paymentStatusFailed: 'Refusé / Échoué',
    paymentStatusUnpaid: 'Non payé',
    gatewayRefLabel: 'Réf.',
    viewReceipt: 'Voir le reçu',
    receiptBtn: 'Reçu',
    taxAndFeesSettings: 'Taxes et frais',
    taxAndFeesDesc: 'Configurez le taux de TVA, les frais de service, le téléphone du café et le matricule fiscal figurant sur les reçus clients conformes.',
    vatRateLabel: 'Taux de TVA (%)',
    serviceFeeRateLabel: 'Taux des frais de service (%)',
    cafePhoneLabel: 'Téléphone du café',
    taxNumberFieldLabel: 'Matricule fiscal (TVA)',
    taxSettingsSaved: 'Paramètres fiscaux et frais enregistrés avec succès.',
    taxVatRateHelper: 'Pourcentage standard de TVA (défaut 19 %). Appliqué au montant hors taxes.',
    taxServiceFeeHelper: 'Pourcentage facultatif des frais de service (défaut 0 %). Masqué du reçu si 0 %.',
    taxPhoneHelper: 'Numéro de téléphone direct du café imprimé sur les reçus clients.',
    taxNumberHelper: 'Identifiant officiel du registre fiscal tunisien (Matricule Fiscal) requis sur les reçus.',
    statuses: {
      PENDING: 'Reçue',
      CONFIRMED: 'Commande confirmée',
      PREPARING: 'En préparation',
      READY: 'Prête',
      SERVED: 'Servie',
      CANCELLED: 'Annulée',
    },
  },
  ar: {
    navBaristaBar: 'بار الباريستا',
    navFloor: 'الصالة',
    navAdmin: 'الإدارة',
    navAllSpaces: 'كل المساحات',
    signIn: 'دخول الطاقم',
    signOut: 'تسجيل الخروج',
    resyncFeed: 'تحديث القائمة',
    realtimeConnected: 'متصل بالزمن الحقيقي',
    syncing: 'جارٍ المزامنة…',
    baristaQueueTitle: 'قائمة طلبات الباريستا',
    floorServiceTitle: 'الكاونتر وخدمة الطاولات',
    incomingCol: 'طلبات واردة',
    brewingPrepCol: 'قيد التحضير',
    readyBarCol: 'جاهز للاستلام',
    emptyPendingTickets: 'لا توجد طلبات معلقة',
    emptyDrinksFiring: 'لا توجد مشروبات قيد التحضير',
    emptyPickupBar: 'منطقة الاستلام فارغة',
    confirmTicket: 'تأكيد الطلب',
    startPreparing: 'بدء التحضير',
    markReady: 'تحديد كجاهز',
    markServed: 'تم التقديم',
    readyForDelivery: 'جاهز للتقديم للطاولات',
    noOrdersWaitingBar: 'لا توجد طلبات بانتظار التقديم حاليًا.',
    cafeTables: 'طاولات المقهى',
    seatsUnit: 'مقاعد',
    activeSession: 'جلسة نشطة',
    vacant: 'شاغرة',
    closeAndPaid: 'إغلاق ومدفوع',
    guestLabel: 'الضيف',
    freeReward: 'مكافأة مجانية',
    notePrefix: 'ملاحظة',
    tableNotePrefix: 'ملاحظة الطاولة',
    estReadyLabel: (mins, readyTime) => `المقدر ${mins} د · جاهز ~${readyTime}`,
    adminConsoleTitle: 'لوحة الإدارة',
    tabOverview: 'نظرة عامة',
    tabMenu: 'إدارة القائمة',
    tabTables: 'الطاولات و QR',
    tabLoyalty: 'ولاء العملاء',
    tabOrders: 'الطلبات',
    tabSettings: 'الإعدادات',
    tabStaff: 'الطاقم',
    tabCafes: 'المقاهي',
    tabAudit: 'سجل التدقيق',
    menuManagementTitle: 'إدارة قائمة المقهى',
    allCategories: 'كل الفئات',
    available: 'متوفر',
    outOfStock: 'نفدت الكمية',
    tempUnavailable: 'غير متوفر مؤقتًا',
    featured: 'المميزة',
    orderLedgerTitle: 'سجل طلبات المقهى',
    noOrdersYet: 'لا توجد طلبات بعد.',
    colOrder: 'الطلب',
    colTableMode: 'الطاولة / النمط',
    colItems: 'الأصناف',
    colStatus: 'الحالة',
    colTotal: 'المجموع',
    colPayment: 'طريقة الدفع',
    colAction: 'الإجراء',
    cancelBtn: 'إلغاء',
    modeDineIn: 'في المقهى',
    modeTakeaway: 'سفري',
    modePickup: 'استلام من الكاونتر',
    payCash: 'نقداً عند الاستلام',
    payCard: 'بطاقة عند الاستلام',
    payDemoCard: 'بطاقة تجريبية',
    payOnlineCard: 'بطاقة عبر الإنترنت',
    paymentStatusPaid: 'مدفوع',
    paymentStatusPending: 'قيد الانتظار',
    paymentStatusFailed: 'مرفوض / فشل',
    paymentStatusUnpaid: 'غير مدفوع',
    gatewayRefLabel: 'المرجع',
    viewReceipt: 'عرض الإيصال',
    receiptBtn: 'الإيصال',
    taxAndFeesSettings: 'الضرائب والرسوم',
    taxAndFeesDesc: 'إعداد نسبة ضريبة القيمة المضافة ورسوم الخدمة وهاتف المقهى والمعرف الجبائي الرسمي المعروضة على إيصالات العملاء المعتمدة.',
    vatRateLabel: 'نسبة ضريبة القيمة المضافة (%)',
    serviceFeeRateLabel: 'نسبة رسوم الخدمة (%)',
    cafePhoneLabel: 'هاتف المقهى',
    taxNumberFieldLabel: 'المعرف الجبائي (Matricule Fiscal)',
    taxSettingsSaved: 'تم حفظ إعدادات الضرائب والرسوم بنجاح.',
    taxVatRateHelper: 'النسبة القياسية لضريبة القيمة المضافة (افتراضياً 19%). تطبق على المبلغ قبل الضريبة.',
    taxServiceFeeHelper: 'نسبة رسوم الخدمة الاختيارية (افتراضياً 0%). يتم إخفاء هذا البند إذا كانت النسبة 0%.',
    taxPhoneHelper: 'رقم هاتف المقهى المباشر المطبوع على إيصالات العملاء.',
    taxNumberHelper: 'المعرف الجبائي الرسمي التونسي المطلوب قانونياً على الإيصالات.',
    statuses: {
      PENDING: 'تم الاستلام',
      CONFIRMED: 'تم تأكيد الطلب',
      PREPARING: 'قيد التحضير',
      READY: 'جاهز',
      SERVED: 'تم التقديم',
      CANCELLED: 'ملغى',
    },
  },
};

export function formatPrepStatusLabel(
  status: string,
  urgency: 'ready' | 'on_track' | 'due_soon' | 'overdue',
  remainingMinutes: number,
  overdueMinutes: number,
  lang: LangCode = 'en'
): string {
  if (status === 'SERVED') {
    return lang === 'fr' ? 'Servie' : lang === 'ar' ? 'تم التقديم' : 'Served';
  }
  if (status === 'READY') {
    return lang === 'fr'
      ? 'Prête au comptoir'
      : lang === 'ar'
        ? 'جاهز للاستلام'
        : 'Ready for pickup';
  }
  if (urgency === 'overdue') {
    if (overdueMinutes > 0) {
      return lang === 'fr'
        ? `En retard +${overdueMinutes} min`
        : lang === 'ar'
          ? `متأخر +${overdueMinutes} د`
          : `Overdue +${overdueMinutes}m`;
    }
    return lang === 'fr' ? 'À servir' : lang === 'ar' ? 'مستحق الآن' : 'Due now';
  }
  return lang === 'fr'
    ? `~${remainingMinutes} min restantes`
    : lang === 'ar'
      ? `متبقي ~${remainingMinutes} د`
      : `~${remainingMinutes}m left`;
}

export function formatEnjoyFooter(
  restaurantName: string | undefined,
  lang: LangCode = 'en'
): string {
  const trimmed = restaurantName?.trim() || '';
  const isKawa =
    trimmed.length > 0 &&
    (trimmed.toLowerCase().includes('kawa') || trimmed.includes('ميزون كاوا'));
  if (isKawa) {
    if (lang === 'fr') return 'Profitez de votre moment à Maison Kawa !';
    if (lang === 'ar') return 'استمتع بوقتك في ميزون كاوا!';
    return 'Enjoy your time at Maison Kawa!';
  }
  const isLumiere =
    trimmed.length === 0 ||
    trimmed.toLowerCase().includes('lumière') ||
    trimmed.toLowerCase().includes('lumiere') ||
    trimmed.includes('لوميير');
  if (isLumiere) {
    if (lang === 'fr') return 'Profitez de votre moment au Café Lumière !';
    if (lang === 'ar') return 'استمتع بوقتك في مقهى لوميير!';
    return 'Enjoy your time at Café Lumière!';
  }
  if (lang === 'fr') return `Profitez de votre moment à ${trimmed} !`;
  if (lang === 'ar') return `استمتع بوقتك في ${trimmed}!`;
  return `Enjoy your time at ${trimmed}!`;
}

export interface OnboardingCopy {
  createCafeBtn: string;
  createCafeTitle: string;
  createCafeSubtitle: string;
  fieldCafeName: string;
  placeholderCafeName: string;
  fieldAddress: string;
  placeholderAddress: string;
  fieldPhone: string;
  placeholderPhone: string;
  fieldCurrency: string;
  fieldDefaultLanguage: string;
  fieldStarterMenu: string;
  starterMenuEmpty: string;
  starterMenuEmptyDesc: string;
  starterMenuGeneric: string;
  starterMenuGenericDesc: string;
  adminAccountSection: string;
  adminAccountOptionalHint: string;
  fieldAdminEmail: string;
  fieldAdminName: string;
  fieldAdminPassword: string;
  creatingCafe: string;
  createCafeSubmit: string;
  cancel: string;
  tenantSwitcherLabel: string;
  switchingCafe: string;
  selectedCafeLabel: string;
  selectedTableLabel: string;
  openSelectedCafeMenu: (cafeName: string) => string;
  noCafesAvailable: string;
  noActiveTables: string;
  ownerSignInHint: string;
  cafesManagementTitle: string;
  cafesManagementSubtitle: string;
  statusEnabled: string;
  statusDisabled: string;
  disabledOrderingWarning: string;
  editProfileBtn: string;
  saveProfileBtn: string;
  savingProfile: string;
  enableCafeBtn: string;
  disableCafeBtn: string;
  switchToWorkspaceBtn: string;
  activeWorkspaceBadge: string;
  tablesCountLabel: (count: number) => string;
  itemsCountLabel: (count: number) => string;
  ordersCountLabel: (count: number) => string;
  cafeCreatedNotice: (name: string) => string;
  cafeUpdatedNotice: (name: string) => string;
  cafeEnabledNotice: (name: string) => string;
  cafeDisabledNotice: (name: string) => string;
  adminAccountEmailRequired: string;
  cafeAdminLabel: string;
  noCafeAdminLabel: string;
  pendingFirstLoginBadge: string;
  resetAdminPasswordBtn: string;
  confirmResetAdminPassword: (email: string) => string;
  confirmResetBtn: string;
  resettingPasswordBtn: string;
  resetAdminPasswordNotice: (email: string) => string;
  handoverTitle: string;
  handoverWarning: string;
  handoverCafeLabel: string;
  handoverAdminLabel: string;
  handoverEmailLabel: string;
  handoverPasswordLabel: string;
  copyPasswordBtn: string;
  copiedPasswordBtn: string;
  dismissBtn: string;
  languageNames: Record<LangCode, string>;
}

export const ONBOARDING_I18N: Record<LangCode, OnboardingCopy> = {
  en: {
    createCafeBtn: 'Create a café',
    createCafeTitle: 'Create a New Café',
    createCafeSubtitle:
      'Provision an isolated coffee shop tenant with its own tables, QR tokens, settings, and zero copied orders.',
    fieldCafeName: 'Café Name',
    placeholderCafeName: 'e.g. Café Sol Carthage',
    fieldAddress: 'Address',
    placeholderAddress: 'e.g. 24 Avenue Habib Bourguiba, Tunis',
    fieldPhone: 'Phone Number',
    placeholderPhone: 'e.g. +216 71 000 000',
    fieldCurrency: 'Currency',
    fieldDefaultLanguage: 'Default Language',
    fieldStarterMenu: 'Starter Menu',
    starterMenuEmpty: 'Empty menu (start fresh)',
    starterMenuEmptyDesc: 'Create your own categories and items from scratch.',
    starterMenuGeneric: 'Generic starter menu (editable)',
    starterMenuGenericDesc:
      'Includes 2 generic categories and 3 editable items (no Lumière/Kawa items copied).',
    adminAccountSection: 'Optional Café Manager Account',
    adminAccountOptionalHint:
      'Leave blank to manage solely with the Platform Owner account, or enter a name and email to create a café admin with a unique generated temporary password (they must choose their own password on first sign-in).',
    fieldAdminEmail: 'Admin Email',
    fieldAdminName: 'Admin Name',
    fieldAdminPassword: 'Password (min 10 chars)',
    creatingCafe: 'Creating café...',
    createCafeSubmit: 'Create Café Tenant',
    cancel: 'Cancel',
    tenantSwitcherLabel: 'Active Café',
    switchingCafe: 'Switching...',
    selectedCafeLabel: 'Selected Café',
    selectedTableLabel: 'Table',
    openSelectedCafeMenu: (cafeName) => `Open ${cafeName} Guest Menu`,
    noCafesAvailable: 'No enabled cafés available right now.',
    noActiveTables: 'No active tables available for this café.',
    ownerSignInHint: 'Platform Owner sign-in required to create a new café.',
    cafesManagementTitle: 'Platform Cafés Management',
    cafesManagementSubtitle:
      'Create new isolated cafés, edit each café profile, switch workspaces, or disable guest ordering.',
    statusEnabled: 'Enabled',
    statusDisabled: 'Disabled',
    disabledOrderingWarning: 'Guest ordering and QR check-in are blocked while disabled.',
    editProfileBtn: 'Edit Profile',
    saveProfileBtn: 'Save Profile',
    savingProfile: 'Saving...',
    enableCafeBtn: 'Enable Café',
    disableCafeBtn: 'Disable Café',
    switchToWorkspaceBtn: 'Switch Workspace',
    activeWorkspaceBadge: 'Active Workspace',
    tablesCountLabel: (count) => `${count} ${count === 1 ? 'table' : 'tables'}`,
    itemsCountLabel: (count) => `${count} ${count === 1 ? 'item' : 'items'}`,
    ordersCountLabel: (count) => `${count} ${count === 1 ? 'order' : 'orders'}`,
    cafeCreatedNotice: (name) => `Created isolated café "${name}" with fresh QR tables.`,
    cafeUpdatedNotice: (name) => `Saved profile updates for "${name}".`,
    cafeEnabledNotice: (name) => `Enabled "${name}" — guest ordering is active.`,
    cafeDisabledNotice: (name) => `Disabled "${name}" — new guest orders are now blocked.`,
    adminAccountEmailRequired:
      'Enter an admin email to create a café admin account, or leave both fields blank.',
    cafeAdminLabel: 'Café Admin',
    noCafeAdminLabel: 'No dedicated café admin assigned',
    pendingFirstLoginBadge: 'Must change password',
    resetAdminPasswordBtn: 'Reset admin password',
    confirmResetAdminPassword: (email) =>
      `Generate a new unique temporary password for ${email}? Active sessions will be signed out.`,
    confirmResetBtn: 'Confirm reset',
    resettingPasswordBtn: 'Resetting...',
    resetAdminPasswordNotice: (email) =>
      `Generated a new unique temporary password for ${email}. Copy it from the banner above to hand over.`,
    handoverTitle: 'Temporary Admin Password — Shown Once',
    handoverWarning:
      'Copy and hand this over to the café owner now. They will be required to choose their own password on first sign-in. This password will not be shown again after you dismiss or reload.',
    handoverCafeLabel: 'Café',
    handoverAdminLabel: 'Admin Name',
    handoverEmailLabel: 'Admin Email',
    handoverPasswordLabel: 'Temporary Password',
    copyPasswordBtn: 'Copy',
    copiedPasswordBtn: 'Copied',
    dismissBtn: 'Dismiss',
    languageNames: {
      en: 'English (EN)',
      fr: 'Français (FR)',
      ar: 'العربية (AR)',
    },
  },
  fr: {
    createCafeBtn: 'Créer un café',
    createCafeTitle: 'Créer un nouveau café',
    createCafeSubtitle:
      'Créez un établissement isolé avec ses propres tables, jetons QR, paramètres et aucune commande copiée.',
    fieldCafeName: 'Nom du café',
    placeholderCafeName: 'ex. Café Sol Carthage',
    fieldAddress: 'Adresse',
    placeholderAddress: 'ex. 24 Avenue Habib Bourguiba, Tunis',
    fieldPhone: 'Téléphone',
    placeholderPhone: 'ex. +216 71 000 000',
    fieldCurrency: 'Devise',
    fieldDefaultLanguage: 'Langue par défaut',
    fieldStarterMenu: 'Menu de départ',
    starterMenuEmpty: 'Menu vide (partir de zéro)',
    starterMenuEmptyDesc: 'Créez vos propres catégories et articles manuellement.',
    starterMenuGeneric: 'Petit menu générique (modifiable)',
    starterMenuGenericDesc:
      'Inclut 2 catégories et 3 articles génériques modifiables (aucun article Lumière/Kawa copié).',
    adminAccountSection: 'Compte gérant du café (optionnel)',
    adminAccountOptionalHint:
      'Laissez vide pour gérer uniquement via le propriétaire plateforme, ou saisissez un nom et un e-mail pour créer un admin avec un mot de passe temporaire unique généré (il devra choisir le sien à sa première connexion).',
    fieldAdminEmail: 'E-mail admin',
    fieldAdminName: 'Nom admin',
    fieldAdminPassword: 'Mot de passe (min 10 car.)',
    creatingCafe: 'Création du café…',
    createCafeSubmit: 'Créer le café',
    cancel: 'Annuler',
    tenantSwitcherLabel: 'Café actif',
    switchingCafe: 'Changement…',
    selectedCafeLabel: 'Café sélectionné',
    selectedTableLabel: 'Table',
    openSelectedCafeMenu: (cafeName) => `Ouvrir le menu de ${cafeName}`,
    noCafesAvailable: 'Aucun café actif disponible pour le moment.',
    noActiveTables: 'Aucune table active disponible pour ce café.',
    ownerSignInHint: 'Connexion propriétaire plateforme requise pour créer un nouveau café.',
    cafesManagementTitle: 'Gestion des cafés de la plateforme',
    cafesManagementSubtitle:
      'Créez de nouveaux cafés isolés, modifiez chaque profil, changez d’espace ou désactivez les commandes.',
    statusEnabled: 'Activé',
    statusDisabled: 'Désactivé',
    disabledOrderingWarning: 'Les commandes et scans QR sont bloqués tant que le café est désactivé.',
    editProfileBtn: 'Modifier le profil',
    saveProfileBtn: 'Enregistrer',
    savingProfile: 'Enregistrement…',
    enableCafeBtn: 'Activer le café',
    disableCafeBtn: 'Désactiver le café',
    switchToWorkspaceBtn: 'Basculer vers ce café',
    activeWorkspaceBadge: 'Espace actif',
    tablesCountLabel: (count) => `${count} ${count <= 1 ? 'table' : 'tables'}`,
    itemsCountLabel: (count) => `${count} ${count <= 1 ? 'article' : 'articles'}`,
    ordersCountLabel: (count) => `${count} ${count <= 1 ? 'commande' : 'commandes'}`,
    cafeCreatedNotice: (name) => `Café isolé « ${name} » créé avec ses propres tables QR.`,
    cafeUpdatedNotice: (name) => `Profil mis à jour pour « ${name} ».`,
    cafeEnabledNotice: (name) => `« ${name} » activé — les commandes clients sont ouvertes.`,
    cafeDisabledNotice: (name) => `« ${name} » désactivé — les nouvelles commandes sont bloquées.`,
    adminAccountEmailRequired:
      'Saisissez l’e-mail de l’admin pour créer un compte, ou laissez les deux champs vides.',
    cafeAdminLabel: 'Admin du café',
    noCafeAdminLabel: 'Aucun admin dédié assigné',
    pendingFirstLoginBadge: 'Changement de mot de passe requis',
    resetAdminPasswordBtn: 'Réinitialiser le mot de passe admin',
    confirmResetAdminPassword: (email) =>
      `Générer un nouveau mot de passe temporaire unique pour ${email} ? Les sessions actives seront déconnectées.`,
    confirmResetBtn: 'Confirmer',
    resettingPasswordBtn: 'Réinitialisation…',
    resetAdminPasswordNotice: (email) =>
      `Nouveau mot de passe temporaire unique généré pour ${email}. Copiez-le dans la bannière ci-dessus.`,
    handoverTitle: 'Mot de passe admin temporaire — affiché une seule fois',
    handoverWarning:
      'Copiez et remettez-le maintenant au propriétaire du café. Il devra choisir son propre mot de passe à la première connexion. Il ne sera plus affiché après fermeture ou rechargement.',
    handoverCafeLabel: 'Café',
    handoverAdminLabel: 'Nom admin',
    handoverEmailLabel: 'E-mail admin',
    handoverPasswordLabel: 'Mot de passe temporaire',
    copyPasswordBtn: 'Copier',
    copiedPasswordBtn: 'Copié',
    dismissBtn: 'Fermer',
    languageNames: {
      en: 'Anglais (EN)',
      fr: 'Français (FR)',
      ar: 'Arabe (AR)',
    },
  },
  ar: {
    createCafeBtn: 'إنشاء مقهى',
    createCafeTitle: 'إنشاء مقهى جديد',
    createCafeSubtitle:
      'أنشئ مقهى مستقلاً بطاولاته ورموز QR وإعداداته الخاصة وبدون نسخ أي طلبات.',
    fieldCafeName: 'اسم المقهى',
    placeholderCafeName: 'مثال: مقهى صول قرطاج',
    fieldAddress: 'العنوان',
    placeholderAddress: 'مثال: 24 شارع الحبيب بورقيبة، تونس',
    fieldPhone: 'رقم الهاتف',
    placeholderPhone: 'مثال: 000 000 71 216+',
    fieldCurrency: 'العملة',
    fieldDefaultLanguage: 'اللغة الافتراضية',
    fieldStarterMenu: 'قائمة البداية',
    starterMenuEmpty: 'قائمة فارغة (البدء من الصفر)',
    starterMenuEmptyDesc: 'أنشئ فئاتك وأصنافك الخاصة من البداية.',
    starterMenuGeneric: 'قائمة بداية عامة (قابلة للتعديل)',
    starterMenuGenericDesc:
      'تتضمن فئتين و3 أصناف عامة قابلة للتعديل (دون نسخ أصناف لوميير أو كاوا).',
    adminAccountSection: 'حساب مدير المقهى (اختياري)',
    adminAccountOptionalHint:
      'اتركه فارغاً للإدارة عبر حساب مالك المنصة فقط، أو أدخل الاسم والبريد الإلكتروني لإنشاء مدير بكلمة مرور مؤقتة فريدة يتم توليدها تلقائياً (سيُطلب منه تعيين كلمة مروره الخاصة عند أول تسجيل دخول).',
    fieldAdminEmail: 'البريد الإلكتروني للمدير',
    fieldAdminName: 'اسم المدير',
    fieldAdminPassword: 'كلمة المرور (10 أحرف على الأقل)',
    creatingCafe: 'جارٍ إنشاء المقهى…',
    createCafeSubmit: 'إنشاء المقهى',
    cancel: 'إلغاء',
    tenantSwitcherLabel: 'المقهى النشط',
    switchingCafe: 'جارٍ التبديل…',
    selectedCafeLabel: 'المقهى المحدد',
    selectedTableLabel: 'الطاولة',
    openSelectedCafeMenu: (cafeName) => `فتح قائمة ${cafeName}`,
    noCafesAvailable: 'لا توجد مقاهٍ مفعّلة متاحة حالياً.',
    noActiveTables: 'لا توجد طاولات نشطة متاحة لهذا المقهى.',
    ownerSignInHint: 'مطلوب تسجيل دخول مالك المنصة لإنشاء مقهى جديد.',
    cafesManagementTitle: 'إدارة مقاهي المنصة',
    cafesManagementSubtitle:
      'أنشئ مقاهي جديدة معزولة، عدّل ملف كل مقهى، بدّل مساحة العمل أو عطّل استقبال الطلبات.',
    statusEnabled: 'مفعّل',
    statusDisabled: 'معطّل',
    disabledOrderingWarning: 'يتم حظر طلبات الضيوف ومسح رموز QR أثناء التعطيل.',
    editProfileBtn: 'تعديل الملف',
    saveProfileBtn: 'حفظ التعديلات',
    savingProfile: 'جارٍ الحفظ…',
    enableCafeBtn: 'تفعيل المقهى',
    disableCafeBtn: 'تعطيل المقهى',
    switchToWorkspaceBtn: 'التبديل إلى هذا المقهى',
    activeWorkspaceBadge: 'مساحة العمل النشطة',
    tablesCountLabel: (count) => `${count} ${count === 1 ? 'طاولة' : 'طاولات'}`,
    itemsCountLabel: (count) => `${count} ${count === 1 ? 'صنف' : 'أصناف'}`,
    ordersCountLabel: (count) => `${count} ${count === 1 ? 'طلب' : 'طلبات'}`,
    cafeCreatedNotice: (name) => `تم إنشاء المقهى المعزول "${name}" مع طاولات QR جديدة.`,
    cafeUpdatedNotice: (name) => `تم حفظ تحديثات الملف لمقهى "${name}".`,
    cafeEnabledNotice: (name) => `تم تفعيل "${name}" — استقبال الطلبات متاح الآن.`,
    cafeDisabledNotice: (name) => `تم تعطيل "${name}" — تم حظر الطلبات الجديدة.`,
    adminAccountEmailRequired:
      'أدخل البريد الإلكتروني للمدير لإنشاء حساب، أو اترك الحقلين فارغين.',
    cafeAdminLabel: 'مدير المقهى',
    noCafeAdminLabel: 'لا يوجد مدير مخصص للمقهى',
    pendingFirstLoginBadge: 'يلزم تغيير كلمة المرور',
    resetAdminPasswordBtn: 'إعادة تعيين كلمة مرور المدير',
    confirmResetAdminPassword: (email) =>
      `إنشاء كلمة مرور مؤقتة فريدة جديدة لـ ${email}؟ سيتم إنهاء الجلسات النشطة.`,
    confirmResetBtn: 'تأكيد إعادة التعيين',
    resettingPasswordBtn: 'جارٍ إعادة التعيين…',
    resetAdminPasswordNotice: (email) =>
      `تم إنشاء كلمة مرور مؤقتة فريدة جديدة لـ ${email}. انسخها من الشريط أعلاه لتسليمها.`,
    handoverTitle: 'كلمة مرور المدير المؤقتة — تُعرض مرة واحدة فقط',
    handoverWarning:
      'انسخها وسلّمها لصاحب المقهى الآن. سيُطلب منه اختيار كلمة مروره الخاصة عند أول تسجيل دخول. لن تظهر مرة أخرى بعد الإغلاق أو إعادة التحميل.',
    handoverCafeLabel: 'المقهى',
    handoverAdminLabel: 'اسم المدير',
    handoverEmailLabel: 'البريد الإلكتروني للمدير',
    handoverPasswordLabel: 'كلمة المرور المؤقتة',
    copyPasswordBtn: 'نسخ',
    copiedPasswordBtn: 'تم النسخ',
    dismissBtn: 'إغلاق',
    languageNames: {
      en: 'الإنجليزية (EN)',
      fr: 'الفرنسية (FR)',
      ar: 'العربية (AR)',
    },
  },
};

export type StaffRoleDisplayKey = 'SUPER_ADMIN' | 'ADMIN' | 'MANAGER' | 'KITCHEN' | 'WAITER';

export interface StaffAuthCopy {
  roleLabels: Record<StaffRoleDisplayKey, string>;
  loginTitle: string;
  loginSubtitle: string;
  twoFactorTitle: string;
  twoFactorSubtitle: string;
  emailLabel: string;
  emailPlaceholder: string;
  passwordLabel: string;
  passwordPlaceholder: string;
  signInSubmit: string;
  signingInBtn: string;
  signInFailed: string;
  accountDisabledNotice: string;
  sessionRevokedNotice: string;
  twoFactorCodeLabel: string;
  backBtn: string;
  verifyCodeBtn: string;
  verifyingBtn: string;
  closeSignInLabel: string;
  emailPrefillTitle: string;
  emailPrefillNote: string;
  changePasswordBtn: string;
  changePasswordTitle: string;
  changePasswordSubtitle: string;
  currentPasswordLabel: string;
  newPasswordLabel: string;
  confirmPasswordLabel: string;
  passwordMinLengthHint: string;
  passwordMismatchError: string;
  updatePasswordBtn: string;
  updatingPasswordBtn: string;
  passwordUpdatedNotice: string;
  roleBlockedHeading: string;
  roleBlockedBody: (name: string, roleLabel: string, screenLabel: string) => string;
  screenAdminLabel: string;
  screenKitchenLabel: string;
  screenFloorLabel: string;
  goToAllowedScreenBtn: (screenLabel: string) => string;
  staffPanelTitle: string;
  staffPanelSubtitle: string;
  addStaffTitle: string;
  fieldName: string;
  placeholderName: string;
  fieldEmail: string;
  placeholderEmail: string;
  fieldPassword: string;
  placeholderPassword: string;
  fieldRole: string;
  fieldCafe: string;
  createStaffBtn: string;
  creatingStaffBtn: string;
  filterCafeLabel: string;
  allCafesOption: string;
  colStaffMember: string;
  colEmail: string;
  colRole: string;
  colCafe: string;
  colStatus: string;
  colActions: string;
  statusActive: string;
  statusDisabled: string;
  editBtn: string;
  disableBtn: string;
  enableBtn: string;
  saveBtn: string;
  savingBtn: string;
  cancelBtn: string;
  newPasswordOptionalLabel: string;
  newPasswordPlaceholder: string;
  selfAccountBadge: string;
  staffCreatedNotice: (name: string, email: string) => string;
  staffUpdatedNotice: (name: string) => string;
  staffDisabledNotice: (name: string) => string;
  staffEnabledNotice: (name: string) => string;
  setInitialPasswordTitle: string;
  setInitialPasswordSubtitle: (cafeName: string) => string;
  setInitialPasswordSubmit: string;
  savingPasswordBtn: string;
  passwordUnchangedError: string;
  showPasswordLabel: string;
  hidePasswordLabel: string;
  signOutBtn: string;
  pendingFirstLoginBadge: string;
  resetToDefaultBtn: string;
  accountSecurityGroup: string;
  accountSecurityDesc: string;
  noStaffFound: string;
}

export const STAFF_AUTH_I18N: Record<LangCode, StaffAuthCopy> = {
  en: {
    roleLabels: {
      SUPER_ADMIN: 'Platform Owner',
      ADMIN: 'Admin',
      MANAGER: 'Manager',
      KITCHEN: 'Barista',
      WAITER: 'Counter',
    },
    loginTitle: 'Staff Sign In',
    loginSubtitle: 'Enter your staff email and password to access your café workspace.',
    twoFactorTitle: 'Two-Factor Verification',
    twoFactorSubtitle: 'Enter the 6-digit code from your authenticator.',
    emailLabel: 'Staff Email',
    emailPlaceholder: 'you@example.com',
    passwordLabel: 'Password',
    passwordPlaceholder: 'Enter your password',
    signInSubmit: 'Sign In',
    signingInBtn: 'Signing in...',
    signInFailed: 'Sign-in failed. Check your email and password.',
    accountDisabledNotice: 'This staff account is disabled. Contact your café admin.',
    sessionRevokedNotice: 'Your staff session was signed out or disabled. Sign in again.',
    twoFactorCodeLabel: '6-Digit Authenticator Code',
    backBtn: 'Back',
    verifyCodeBtn: 'Verify Code',
    verifyingBtn: 'Verifying...',
    closeSignInLabel: 'Close sign in dialog',
    emailPrefillTitle: 'Pre-fill account email (password required):',
    emailPrefillNote: 'Quick-fill only populates the email address — always enter your password.',
    changePasswordBtn: 'Change Password',
    changePasswordTitle: 'Change Your Password',
    changePasswordSubtitle: 'Update your account password. Other active sessions will be signed out.',
    currentPasswordLabel: 'Current Password',
    newPasswordLabel: 'New Password (min 8 characters)',
    confirmPasswordLabel: 'Confirm New Password',
    passwordMinLengthHint: 'Password must be at least 8 characters.',
    passwordMismatchError: 'New passwords do not match.',
    updatePasswordBtn: 'Update Password',
    updatingPasswordBtn: 'Updating...',
    passwordUpdatedNotice: 'Password updated cleanly.',
    roleBlockedHeading: 'Not allowed for your role',
    roleBlockedBody: (name, roleLabel, screenLabel) =>
      `Signed in as ${name} (${roleLabel}). Opening ${screenLabel} is not allowed for your role.`,
    screenAdminLabel: 'Admin Console & Settings',
    screenKitchenLabel: 'Barista Bar',
    screenFloorLabel: 'Counter & Floor Service',
    goToAllowedScreenBtn: (screenLabel) => `Go to ${screenLabel}`,
    staffPanelTitle: 'Staff & Users Management',
    staffPanelSubtitle:
      'Create, edit, reset passwords, and disable or enable real staff accounts per café. Disabling blocks sign-in and active sessions immediately.',
    addStaffTitle: 'Create Staff Account',
    fieldName: 'Full Name',
    placeholderName: 'e.g. Nadia Mansour',
    fieldEmail: 'Email',
    placeholderEmail: 'staff@example.com',
    fieldPassword: 'Initial Password (min 8 chars)',
    placeholderPassword: 'Set a strong password',
    fieldRole: 'Role',
    fieldCafe: 'Café',
    createStaffBtn: 'Create Staff User',
    creatingStaffBtn: 'Creating...',
    filterCafeLabel: 'Filter by Café',
    allCafesOption: 'All Cafés',
    colStaffMember: 'Staff Member',
    colEmail: 'Email',
    colRole: 'Role',
    colCafe: 'Café',
    colStatus: 'Status',
    colActions: 'Actions',
    statusActive: 'Active',
    statusDisabled: 'Disabled',
    editBtn: 'Edit',
    disableBtn: 'Disable',
    enableBtn: 'Enable',
    saveBtn: 'Save Changes',
    savingBtn: 'Saving...',
    cancelBtn: 'Cancel',
    newPasswordOptionalLabel: 'Set New Password (optional)',
    newPasswordPlaceholder: 'Leave blank to keep current password',
    selfAccountBadge: 'You',
    staffCreatedNotice: (name, email) => `Created staff account for ${name} (${email}).`,
    staffUpdatedNotice: (name) => `Updated staff account for ${name}.`,
    staffDisabledNotice: (name) => `Disabled ${name} — sign-in and active sessions blocked immediately.`,
    staffEnabledNotice: (name) => `Re-enabled ${name} — sign-in is now allowed.`,
    setInitialPasswordTitle: 'Set your password',
    setInitialPasswordSubtitle: (cafeName) =>
      `Welcome to ${cafeName}. Before accessing your admin console, replace the temporary password with your own personal password.`,
    setInitialPasswordSubmit: 'Save password & continue',
    savingPasswordBtn: 'Saving password...',
    passwordUnchangedError: 'Please choose a new password different from the temporary password.',
    showPasswordLabel: 'Show password',
    hidePasswordLabel: 'Hide password',
    signOutBtn: 'Sign Out',
    pendingFirstLoginBadge: 'Must change password',
    resetToDefaultBtn: 'Reset password',
    accountSecurityGroup: 'Account Security',
    accountSecurityDesc: 'Update your personal sign-in password anytime.',
    noStaffFound: 'No staff accounts found for this selection.',
  },
  fr: {
    roleLabels: {
      SUPER_ADMIN: 'Propriétaire plateforme',
      ADMIN: 'Admin',
      MANAGER: 'Gérant',
      KITCHEN: 'Barista',
      WAITER: 'Comptoir',
    },
    loginTitle: 'Connexion Staff',
    loginSubtitle: 'Saisissez votre e-mail et votre mot de passe pour accéder à votre espace.',
    twoFactorTitle: 'Vérification en deux étapes',
    twoFactorSubtitle: 'Saisissez le code à 6 chiffres de votre application d’authentification.',
    emailLabel: 'E-mail professionnel',
    emailPlaceholder: 'vous@exemple.com',
    passwordLabel: 'Mot de passe',
    passwordPlaceholder: 'Saisissez votre mot de passe',
    signInSubmit: 'Se connecter',
    signingInBtn: 'Connexion…',
    signInFailed: 'Échec de connexion. Vérifiez votre e-mail et mot de passe.',
    accountDisabledNotice: 'Ce compte personnel est désactivé. Contactez votre administrateur.',
    sessionRevokedNotice: 'Votre session a été déconnectée ou désactivée. Reconnectez-vous.',
    twoFactorCodeLabel: 'Code d’authentification à 6 chiffres',
    backBtn: 'Retour',
    verifyCodeBtn: 'Vérifier le code',
    verifyingBtn: 'Vérification…',
    closeSignInLabel: 'Fermer la fenêtre de connexion',
    emailPrefillTitle: 'Pré-remplir l’e-mail uniquement (mot de passe requis) :',
    emailPrefillNote: 'Seul l’e-mail est pré-rempli — saisissez toujours votre mot de passe.',
    changePasswordBtn: 'Changer le mot de passe',
    changePasswordTitle: 'Modifier votre mot de passe',
    changePasswordSubtitle:
      'Mettez à jour votre mot de passe. Vos autres sessions actives seront déconnectées.',
    currentPasswordLabel: 'Mot de passe actuel',
    newPasswordLabel: 'Nouveau mot de passe (min 8 car.)',
    confirmPasswordLabel: 'Confirmer le nouveau mot de passe',
    passwordMinLengthHint: 'Le mot de passe doit contenir au moins 8 caractères.',
    passwordMismatchError: 'Les nouveaux mots de passe ne correspondent pas.',
    updatePasswordBtn: 'Mettre à jour',
    updatingPasswordBtn: 'Mise à jour…',
    passwordUpdatedNotice: 'Mot de passe mis à jour.',
    roleBlockedHeading: 'Accès non autorisé pour votre rôle',
    roleBlockedBody: (name, roleLabel, screenLabel) =>
      `Connecté en tant que ${name} (${roleLabel}). L’accès à « ${screenLabel} » n’est pas autorisé pour votre rôle.`,
    screenAdminLabel: "Console d'administration & Paramètres",
    screenKitchenLabel: 'Bar Barista',
    screenFloorLabel: 'Comptoir & Salle',
    goToAllowedScreenBtn: (screenLabel) => `Aller à ${screenLabel}`,
    staffPanelTitle: 'Gestion du personnel et des comptes',
    staffPanelSubtitle:
      'Créez, modifiez, réinitialisez les mots de passe et activez ou désactivez les comptes réels par café. La désactivation bloque immédiatement la connexion et les sessions actives.',
    addStaffTitle: 'Créer un compte personnel',
    fieldName: 'Nom complet',
    placeholderName: 'ex. Nadia Mansour',
    fieldEmail: 'E-mail',
    placeholderEmail: 'staff@exemple.com',
    fieldPassword: 'Mot de passe initial (min 8 car.)',
    placeholderPassword: 'Définir un mot de passe solide',
    fieldRole: 'Rôle',
    fieldCafe: 'Café',
    createStaffBtn: 'Créer le compte',
    creatingStaffBtn: 'Création…',
    filterCafeLabel: 'Filtrer par café',
    allCafesOption: 'Tous les cafés',
    colStaffMember: 'Membre',
    colEmail: 'E-mail',
    colRole: 'Rôle',
    colCafe: 'Café',
    colStatus: 'Statut',
    colActions: 'Actions',
    statusActive: 'Actif',
    statusDisabled: 'Désactivé',
    editBtn: 'Modifier',
    disableBtn: 'Désactiver',
    enableBtn: 'Activer',
    saveBtn: 'Enregistrer',
    savingBtn: 'Enregistrement…',
    cancelBtn: 'Annuler',
    newPasswordOptionalLabel: 'Nouveau mot de passe (optionnel)',
    newPasswordPlaceholder: 'Laisser vide pour conserver l’actuel',
    selfAccountBadge: 'Vous',
    staffCreatedNotice: (name, email) => `Compte créé pour ${name} (${email}).`,
    staffUpdatedNotice: (name) => `Compte mis à jour pour ${name}.`,
    staffDisabledNotice: (name) => `${name} désactivé — connexion et sessions actives bloquées immédiatement.`,
    staffEnabledNotice: (name) => `${name} réactivé — la connexion est de nouveau autorisée.`,
    setInitialPasswordTitle: 'Définissez votre mot de passe',
    setInitialPasswordSubtitle: (cafeName) =>
      `Bienvenue chez ${cafeName}. Avant d’accéder à votre espace d’administration, remplacez le mot de passe temporaire par votre propre mot de passe.`,
    setInitialPasswordSubmit: 'Enregistrer et continuer',
    savingPasswordBtn: 'Enregistrement…',
    passwordUnchangedError:
      'Veuillez choisir un nouveau mot de passe différent du mot de passe temporaire.',
    showPasswordLabel: 'Afficher le mot de passe',
    hidePasswordLabel: 'Masquer le mot de passe',
    signOutBtn: 'Déconnexion',
    pendingFirstLoginBadge: 'Changement requis',
    resetToDefaultBtn: 'Réinitialiser',
    accountSecurityGroup: 'Sécurité du compte',
    accountSecurityDesc: 'Modifiez votre mot de passe de connexion à tout moment.',
    noStaffFound: 'Aucun compte trouvé pour cette sélection.',
  },
  ar: {
    roleLabels: {
      SUPER_ADMIN: 'مالك المنصة',
      ADMIN: 'مدير',
      MANAGER: 'مشرف',
      KITCHEN: 'باريستا',
      WAITER: 'كاونتر',
    },
    loginTitle: 'دخول الطاقم',
    loginSubtitle: 'أدخل بريدك الإلكتروني وكلمة المرور للوصول إلى مساحة المقهى الخاصة بك.',
    twoFactorTitle: 'التحقق بخطوتين',
    twoFactorSubtitle: 'أدخل الرمز المكوّن من 6 أرقام من تطبيق المصادقة.',
    emailLabel: 'البريد الإلكتروني للطاقم',
    emailPlaceholder: 'you@example.com',
    passwordLabel: 'كلمة المرور',
    passwordPlaceholder: 'أدخل كلمة المرور',
    signInSubmit: 'تسجيل الدخول',
    signingInBtn: 'جارٍ تسجيل الدخول…',
    signInFailed: 'فشل تسجيل الدخول. تحقق من البريد الإلكتروني وكلمة المرور.',
    accountDisabledNotice: 'حساب الطاقم هذا معطّل. تواصل مع مدير المقهى.',
    sessionRevokedNotice: 'تم إنهاء جلستك أو تعطيل حسابك. يرجى تسجيل الدخول مجدداً.',
    twoFactorCodeLabel: 'رمز المصادقة المكوّن من 6 أرقام',
    backBtn: 'رجوع',
    verifyCodeBtn: 'تحقق من الرمز',
    verifyingBtn: 'جارٍ التحقق…',
    closeSignInLabel: 'إغلاق نافذة تسجيل الدخول',
    emailPrefillTitle: 'تعبئة البريد الإلكتروني فقط (كلمة المرور مطلوبة):',
    emailPrefillNote: 'يتم تعبئة البريد الإلكتروني فقط — أدخل كلمة المرور دائماً.',
    changePasswordBtn: 'تغيير كلمة المرور',
    changePasswordTitle: 'تغيير كلمة المرور',
    changePasswordSubtitle: 'حدّث كلمة مرور حسابك. سيتم إنهاء الجلسات النشطة الأخرى.',
    currentPasswordLabel: 'كلمة المرور الحالية',
    newPasswordLabel: 'كلمة المرور الجديدة (8 أحرف على الأقل)',
    confirmPasswordLabel: 'تأكيد كلمة المرور الجديدة',
    passwordMinLengthHint: 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.',
    passwordMismatchError: 'كلمتا المرور الجديدتان غير متطابقتين.',
    updatePasswordBtn: 'تحديث كلمة المرور',
    updatingPasswordBtn: 'جارٍ التحديث…',
    passwordUpdatedNotice: 'تم تحديث كلمة المرور بنجاح.',
    roleBlockedHeading: 'غير مسموح لدورك الوصول إلى هذه الشاشة',
    roleBlockedBody: (name, roleLabel, screenLabel) =>
      `تم تسجيل الدخول باسم ${name} (${roleLabel}). دورك غير مخوّل لفتح ${screenLabel}.`,
    screenAdminLabel: 'لوحة الإدارة والإعدادات',
    screenKitchenLabel: 'بار الباريستا',
    screenFloorLabel: 'الكاونتر وخدمة الصالة',
    goToAllowedScreenBtn: (screenLabel) => `الانتقال إلى ${screenLabel}`,
    staffPanelTitle: 'إدارة الطاقم والمستخدمين',
    staffPanelSubtitle:
      'إنشاء وتعديل وإعادة تعيين كلمات المرور وتفعيل أو تعطيل حسابات الطاقم الفعلية لكل مقهى. التعطيل يوقف تسجيل الدخول والجلسات المفتوحة فوراً.',
    addStaffTitle: 'إضافة حساب موظف',
    fieldName: 'الاسم الكامل',
    placeholderName: 'مثال: نادية منصور',
    fieldEmail: 'البريد الإلكتروني',
    placeholderEmail: 'staff@example.com',
    fieldPassword: 'كلمة المرور الأولية (8 أحرف على الأقل)',
    placeholderPassword: 'أدخل كلمة مرور قوية',
    fieldRole: 'الدور',
    fieldCafe: 'المقهى',
    createStaffBtn: 'إنشاء حساب الموظف',
    creatingStaffBtn: 'جارٍ الإنشاء…',
    filterCafeLabel: 'تصفية حسب المقهى',
    allCafesOption: 'كل المقاهي',
    colStaffMember: 'الموظف',
    colEmail: 'البريد الإلكتروني',
    colRole: 'الدور',
    colCafe: 'المقهى',
    colStatus: 'الحالة',
    colActions: 'الإجراءات',
    statusActive: 'نشط',
    statusDisabled: 'معطّل',
    editBtn: 'تعديل',
    disableBtn: 'تعطيل',
    enableBtn: 'تفعيل',
    saveBtn: 'حفظ التغييرات',
    savingBtn: 'جارٍ الحفظ…',
    cancelBtn: 'إلغاء',
    newPasswordOptionalLabel: 'تعيين كلمة مرور جديدة (اختياري)',
    newPasswordPlaceholder: 'اتركه فارغاً للإبقاء على كلمة المرور الحالية',
    selfAccountBadge: 'أنت',
    staffCreatedNotice: (name, email) => `تم إنشاء حساب الطاقم لـ ${name} (${email}).`,
    staffUpdatedNotice: (name) => `تم تحديث حساب ${name}.`,
    staffDisabledNotice: (name) => `تم تعطيل ${name} — تم حظر تسجيل الدخول والجلسات النشطة فوراً.`,
    staffEnabledNotice: (name) => `تم إعادة تفعيل ${name} — تسجيل الدخول مسموح الآن.`,
    setInitialPasswordTitle: 'عيّن كلمة مرورك',
    setInitialPasswordSubtitle: (cafeName) =>
      `مرحباً بك في ${cafeName}. قبل الدخول إلى لوحة الإدارة، استبدل كلمة المرور المؤقتة بكلمة مرور خاصة بك.`,
    setInitialPasswordSubmit: 'حفظ كلمة المرور والمتابعة',
    savingPasswordBtn: 'جارٍ الحفظ…',
    passwordUnchangedError: 'يرجى اختيار كلمة مرور جديدة مختلفة عن كلمة المرور المؤقتة.',
    showPasswordLabel: 'إظهار كلمة المرور',
    hidePasswordLabel: 'إخفاء كلمة المرور',
    signOutBtn: 'تسجيل الخروج',
    pendingFirstLoginBadge: 'يلزم التغيير',
    resetToDefaultBtn: 'إعادة تعيين',
    accountSecurityGroup: 'أمان الحساب',
    accountSecurityDesc: 'حدّث كلمة مرور تسجيل الدخول الخاصة بك في أي وقت.',
    noStaffFound: 'لا توجد حسابات طاقم لهذا الاختيار.',
  },
};

