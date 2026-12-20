import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Coffee,
  Eye,
  EyeOff,
  ImagePlus,
  Link2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { CategoryDto, ProductAvailabilityStatus, ProductDto } from '../lib/types';
import {
  resolveLocalizedCategory,
  resolveLocalizedCategoryName,
  resolveLocalizedProduct,
  STAFF_SHARED_I18N,
  type LangCode,
} from '../shared/i18n';
import { getCurrencyDecimals, getCurrencyDivisor } from '../shared/orderRules';

interface AdminMenuManagementProps {
  lang?: LangCode;
  categories: CategoryDto[];
  products: ProductDto[];
  currency?: string;
  currencyDecimals?: 2 | 3;
  hideOutOfStockFromGuests: boolean;
  loading: boolean;
  savingProductId: string | null;
  savingMenuSettings: boolean;
  onCreateCategory: (name: string) => Promise<void>;
  onUpdateCategory?: (
    id: string,
    data: Partial<{
      name: string;
      description: string;
      imageUrl: string | null;
      isActive: boolean;
    }>
  ) => Promise<void>;
  onReorderCategories?: (orderedIds: string[]) => Promise<void>;
  onCreateProduct: (payload: {
    categoryId: string;
    name: string;
    description: string;
    priceCents: number;
    imageUrl?: string | null;
    prepMinutes: number;
    dietaryTags: string;
    rewardPointsCost?: number | null;
  }) => Promise<void>;
  onUploadImage: (file: File) => Promise<string>;
  onUpdateImage: (product: ProductDto, imageUrl: string | null) => Promise<void>;
  onToggleAvailability: (product: ProductDto) => Promise<void>;
  onUpdateAvailabilityStatus?: (
    product: ProductDto,
    status: ProductAvailabilityStatus
  ) => Promise<void>;
  onToggleFeatured?: (product: ProductDto, isFeatured: boolean) => Promise<void>;
  onUpdatePrice: (product: ProductDto, priceCents: number) => Promise<void>;
  onUpdateRewardPoints: (product: ProductDto, rewardPointsCost: number | null) => Promise<void>;
  onToggleHideOutOfStockGuests: (nextValue: boolean) => Promise<void>;
  onDeleteProduct: (productId: string) => Promise<void>;
}

function formatMinorUnitsToInput(
  minorUnits: number,
  currency: string,
  decimalsOverride?: number
): string {
  const divisor = getCurrencyDivisor(currency);
  const decimals = decimalsOverride ?? getCurrencyDecimals(currency);
  return (minorUnits / divisor).toFixed(decimals);
}

export const AdminMenuManagement: React.FC<AdminMenuManagementProps> = ({
  lang = 'en',
  categories,
  products,
  currency = 'TND',
  currencyDecimals,
  hideOutOfStockFromGuests,
  loading,
  savingProductId,
  savingMenuSettings,
  onCreateCategory,
  onUpdateCategory,
  onReorderCategories,
  onCreateProduct,
  onUploadImage,
  onUpdateImage,
  onToggleAvailability,
  onUpdateAvailabilityStatus,
  onToggleFeatured,
  onUpdatePrice,
  onUpdateRewardPoints,
  onToggleHideOutOfStockGuests,
  onDeleteProduct,
}) => {
  const st = STAFF_SHARED_I18N[lang];
  const divisor = getCurrencyDivisor(currency);
  const decimals = currencyDecimals ?? getCurrencyDecimals(currency);
  const priceStep = decimals === 3 ? '0.001' : '0.01';
  const currencyLabel = currency.toUpperCase() === 'TND' ? 'DT' : currency.toUpperCase();

  const categoriesById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [hideOutOfStockInList, setHideOutOfStockInList] = useState(false);

  // Inline price & reward drafts keyed by product ID
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [priceErrorById, setPriceErrorById] = useState<Record<string, string>>({});
  const [rewardDrafts, setRewardDrafts] = useState<Record<string, string>>({});

  // Inline row image URL editor & upload state
  const [editingImageUrlId, setEditingImageUrlId] = useState<string | null>(null);
  const [imageUrlDrafts, setImageUrlDrafts] = useState<Record<string, string>>({});
  const [uploadingRowId, setUploadingRowId] = useState<string | null>(null);
  const [imageErrorById, setImageErrorById] = useState<Record<string, string>>({});

  // Create forms
  const [newCatName, setNewCatName] = useState('');
  const [newProdCatId, setNewProdCatId] = useState(categories[0]?.id ?? '');
  const [newProdName, setNewProdName] = useState('');
  const [newProdPriceInput, setNewProdPriceInput] = useState(decimals === 3 ? '5.500' : '5.50');
  const [newProdPrepMinutes, setNewProdPrepMinutes] = useState('4');
  const [newProdRewardPts, setNewProdRewardPts] = useState('');
  const [newProdDietary, setNewProdDietary] = useState('');
  const [newProdDesc, setNewProdDesc] = useState('');
  const [newProdImageUrl, setNewProdImageUrl] = useState('');
  const [uploadingNewImage, setUploadingNewImage] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Category manager state
  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [catEditName, setCatEditName] = useState('');
  const [catEditDesc, setCatEditDesc] = useState('');
  const [catEditImage, setCatEditImage] = useState('');
  const [savingCategoryId, setSavingCategoryId] = useState<string | null>(null);

  const newImageFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!newProdCatId && categories.length > 0) {
      setNewProdCatId(categories[0].id);
    }
  }, [categories, newProdCatId]);

  useEffect(() => {
    setPriceDrafts(() => {
      const next: Record<string, string> = {};
      for (const p of products) {
        next[p.id] = formatMinorUnitsToInput(p.priceCents, currency, decimals);
      }
      return next;
    });
    setRewardDrafts(() => {
      const next: Record<string, string> = {};
      for (const p of products) {
        next[p.id] = p.rewardPointsCost ? String(p.rewardPointsCost) : '';
      }
      return next;
    });
  }, [products, currency, decimals]);

  const counts = useMemo(() => {
    let available = 0;
    let outOfStock = 0;
    for (const p of products) {
      if (p.isAvailable) available += 1;
      else outOfStock += 1;
    }
    return { total: products.length, available, outOfStock };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (hideOutOfStockInList && !p.isAvailable) return false;
      if (categoryFilter !== 'ALL' && p.categoryId !== categoryFilter) return false;
      if (q) {
        const localized = resolveLocalizedProduct(p, lang);
        const localizedCatName = resolveLocalizedCategoryName(
          p.categoryId,
          p.categoryName || '',
          lang,
          categoriesById
        );
        if (
          !p.name.toLowerCase().includes(q) &&
          !p.description.toLowerCase().includes(q) &&
          !(p.categoryName || '').toLowerCase().includes(q) &&
          !localized.name.toLowerCase().includes(q) &&
          !localized.description.toLowerCase().includes(q) &&
          !localizedCatName.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [products, hideOutOfStockInList, categoryFilter, searchQuery, lang, categoriesById]);

  const handleCategorySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setFormError(null);
    await onCreateCategory(newCatName.trim());
    setNewCatName('');
  };

  const handleNewProductFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError(null);
    setUploadingNewImage(true);
    try {
      const uploadedUrl = await onUploadImage(file);
      setNewProdImageUrl(uploadedUrl);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to upload product picture.');
    } finally {
      setUploadingNewImage(false);
    }
  };

  const handleProductSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const priceMinor = Math.round(parseFloat(newProdPriceInput) * divisor);
    const prepMinutes = Math.round(parseFloat(newProdPrepMinutes));
    if (!newProdName.trim() || !newProdCatId || !Number.isFinite(priceMinor) || priceMinor < 0) {
      setFormError('Enter a valid menu item name, category, and non-negative price.');
      return;
    }
    if (!Number.isFinite(prepMinutes) || prepMinutes < 1 || prepMinutes > 180) {
      setFormError('Preparation time must be between 1 and 180 minutes.');
      return;
    }
    let parsedRewardCost: number | null = null;
    if (newProdRewardPts.trim() !== '') {
      const pts = Math.round(Number(newProdRewardPts));
      if (!Number.isFinite(pts) || pts < 10 || pts > 100_000) {
        setFormError('Loyalty reward cost must be at least 10 points (or left blank).');
        return;
      }
      parsedRewardCost = pts;
    }
    setFormError(null);
    await onCreateProduct({
      categoryId: newProdCatId,
      name: newProdName.trim(),
      description: newProdDesc.trim(),
      priceCents: priceMinor,
      imageUrl: newProdImageUrl.trim() || null,
      prepMinutes,
      dietaryTags: newProdDietary.trim(),
      rewardPointsCost: parsedRewardCost,
    });
    setNewProdName('');
    setNewProdDesc('');
    setNewProdDietary('');
    setNewProdRewardPts('');
    setNewProdImageUrl('');
  };

  const handleCommitPrice = async (product: ProductDto) => {
    const raw = (priceDrafts[product.id] ?? '').trim();
    const parsed = Number(raw);
    if (!raw || !Number.isFinite(parsed) || parsed < 0 || parsed > 100_000) {
      setPriceErrorById((prev) => ({
        ...prev,
        [product.id]: 'Enter a valid non-negative price.',
      }));
      return;
    }
    const nextMinor = Math.round(parsed * divisor);
    setPriceErrorById((prev) => {
      const copy = { ...prev };
      delete copy[product.id];
      return copy;
    });
    if (nextMinor === product.priceCents) {
      setPriceDrafts((prev) => ({
        ...prev,
        [product.id]: formatMinorUnitsToInput(product.priceCents, currency, decimals),
      }));
      return;
    }
    await onUpdatePrice(product, nextMinor);
  };

  const handleMoveCategory = async (index: number, delta: -1 | 1) => {
    if (!onReorderCategories) return;
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= categories.length) return;
    const nextOrder = categories.map((c) => c.id);
    const [moved] = nextOrder.splice(index, 1);
    nextOrder.splice(targetIdx, 0, moved);
    setSavingCategoryId(moved);
    try {
      await onReorderCategories(nextOrder);
    } finally {
      setSavingCategoryId(null);
    }
  };

  const handleSaveCategoryEdit = async (catId: string) => {
    if (!onUpdateCategory || !catEditName.trim()) return;
    setSavingCategoryId(catId);
    try {
      await onUpdateCategory(catId, {
        name: catEditName.trim(),
        description: catEditDesc.trim(),
        imageUrl: catEditImage.trim() || null,
      });
      setEditingCategoryId(null);
    } finally {
      setSavingCategoryId(null);
    }
  };

  const handleCommitRewardPoints = async (product: ProductDto) => {
    const raw = (rewardDrafts[product.id] ?? '').trim();
    let nextPts: number | null = null;
    if (raw !== '') {
      const parsed = Math.round(Number(raw));
      if (!Number.isFinite(parsed) || parsed < 10 || parsed > 100_000) {
        setPriceErrorById((prev) => ({
          ...prev,
          [product.id]: 'Reward points must be at least 10 pts (or cleared to disable).',
        }));
        return;
      }
      nextPts = parsed;
    }
    setPriceErrorById((prev) => {
      const copy = { ...prev };
      delete copy[product.id];
      return copy;
    });
    if ((product.rewardPointsCost ?? null) === nextPts) return;
    await onUpdateRewardPoints(product, nextPts);
  };

  const handleRowFileUpload = async (
    product: ProductDto,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImageErrorById((prev) => {
      const copy = { ...prev };
      delete copy[product.id];
      return copy;
    });
    setUploadingRowId(product.id);
    try {
      const uploadedUrl = await onUploadImage(file);
      await onUpdateImage(product, uploadedUrl);
      setEditingImageUrlId((cur) => (cur === product.id ? null : cur));
    } catch (err) {
      setImageErrorById((prev) => ({
        ...prev,
        [product.id]: err instanceof Error ? err.message : 'Failed to upload photo.',
      }));
    } finally {
      setUploadingRowId(null);
    }
  };

  const handleCommitRowImageUrl = async (product: ProductDto) => {
    const draftUrl = (imageUrlDrafts[product.id] ?? '').trim();
    setImageErrorById((prev) => {
      const copy = { ...prev };
      delete copy[product.id];
      return copy;
    });
    try {
      await onUpdateImage(product, draftUrl || null);
      setEditingImageUrlId(null);
    } catch (err) {
      setImageErrorById((prev) => ({
        ...prev,
        [product.id]: err instanceof Error ? err.message : 'Invalid image URL.',
      }));
    }
  };

  return (
    <section
      data-testid="menu-management-section"
      aria-label="Menu Management"
      className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-12"
    >
      {/* Left Sidebar: Add Category & Add Coffee Shop Item */}
      <div className="space-y-6 lg:col-span-4">
        <form
          onSubmit={handleCategorySubmit}
          className="rounded-xl border border-[#E6E3DC] bg-white p-5"
        >
          <h2 className="text-sm font-bold text-[#18181B]">Add Category</h2>
          <div className="mt-3 flex gap-2">
            <input
              type="text"
              required
              aria-label="Category name"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="e.g. Iced & Cold Brew"
              className="flex-1 rounded-lg border border-[#D6D3CB] px-3 py-2 text-sm focus:border-[#14532D] focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-[#18181B] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#27272A] whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </button>
          </div>
          {(onUpdateCategory || onReorderCategories) && categories.length > 0 && (
            <div className="mt-3 border-t border-[#F0EDE6] pt-3">
              <button
                type="button"
                data-testid="toggle-manage-categories"
                aria-expanded={showCategoryManager}
                onClick={() => setShowCategoryManager((prev) => !prev)}
                className="flex w-full items-center justify-between text-xs font-semibold text-[#14532D] hover:underline"
              >
                <span>Manage Categories ({categories.length})</span>
                {showCategoryManager ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>

              {showCategoryManager && (
                <div className="mt-3 space-y-2">
                  {categories.map((cat, idx) => {
                    const isActiveCat = cat.isActive !== false;
                    const isEditing = editingCategoryId === cat.id;
                    const isSavingCat = savingCategoryId === cat.id;
                    const localizedCat = resolveLocalizedCategory(cat, lang);
                    return (
                      <div
                        key={cat.id}
                        data-testid={`category-manage-row-${cat.id}`}
                        className="rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] p-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-[#18181B]">
                              {localizedCat.name}
                            </p>
                            <p className="text-[11px] text-[#57534E]">
                              {isActiveCat ? 'Visible to guests' : 'Hidden from guests'}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {onReorderCategories && (
                              <>
                                <button
                                  type="button"
                                  aria-label={`Move ${cat.name} up`}
                                  disabled={idx === 0 || isSavingCat}
                                  onClick={() => handleMoveCategory(idx, -1)}
                                  className="rounded border border-[#D6D3CB] bg-white p-1 text-[#57534E] hover:bg-[#EFECE6] disabled:opacity-40"
                                >
                                  <ArrowUp className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Move ${cat.name} down`}
                                  disabled={idx === categories.length - 1 || isSavingCat}
                                  onClick={() => handleMoveCategory(idx, 1)}
                                  className="rounded border border-[#D6D3CB] bg-white p-1 text-[#57534E] hover:bg-[#EFECE6] disabled:opacity-40"
                                >
                                  <ArrowDown className="h-3 w-3" />
                                </button>
                              </>
                            )}
                            {onUpdateCategory && (
                              <>
                                <button
                                  type="button"
                                  aria-label={isActiveCat ? `Hide ${cat.name}` : `Show ${cat.name}`}
                                  data-testid={`toggle-category-active-${cat.id}`}
                                  disabled={isSavingCat}
                                  onClick={() =>
                                    onUpdateCategory(cat.id, { isActive: !isActiveCat })
                                  }
                                  className={`rounded border px-1.5 py-1 text-[11px] font-semibold ${
                                    isActiveCat
                                      ? 'border-[#14532D]/30 bg-white text-[#14532D]'
                                      : 'border-[#DC2626]/30 bg-white text-[#B91C1C]'
                                  }`}
                                >
                                  {isActiveCat ? (
                                    <Eye className="h-3 w-3" />
                                  ) : (
                                    <EyeOff className="h-3 w-3" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Edit ${cat.name}`}
                                  onClick={() => {
                                    if (isEditing) {
                                      setEditingCategoryId(null);
                                    } else {
                                      setEditingCategoryId(cat.id);
                                      setCatEditName(cat.name);
                                      setCatEditDesc(cat.description ?? '');
                                      setCatEditImage(cat.imageUrl ?? '');
                                    }
                                  }}
                                  className="rounded border border-[#D6D3CB] bg-white p-1 text-[#18181B] hover:bg-[#EFECE6]"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {isEditing && (
                          <div className="mt-2.5 space-y-2 border-t border-[#E6E3DC] pt-2">
                            <input
                              type="text"
                              aria-label="Category title"
                              value={catEditName}
                              onChange={(e) => setCatEditName(e.target.value)}
                              className="w-full rounded border border-[#D6D3CB] bg-white px-2 py-1 text-xs"
                              placeholder="Category name"
                            />
                            <input
                              type="text"
                              aria-label="Category description"
                              value={catEditDesc}
                              onChange={(e) => setCatEditDesc(e.target.value)}
                              className="w-full rounded border border-[#D6D3CB] bg-white px-2 py-1 text-xs"
                              placeholder="Short description for guests"
                            />
                            <input
                              type="text"
                              aria-label="Category image URL"
                              value={catEditImage}
                              onChange={(e) => setCatEditImage(e.target.value)}
                              className="w-full rounded border border-[#D6D3CB] bg-white px-2 py-1 text-xs"
                              placeholder="Image URL (optional)"
                            />
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                disabled={isSavingCat || !catEditName.trim()}
                                onClick={() => handleSaveCategoryEdit(cat.id)}
                                className="rounded bg-[#14532D] px-2.5 py-1 text-[11px] font-semibold text-white"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingCategoryId(null)}
                                className="rounded border border-[#D6D3CB] bg-white px-2.5 py-1 text-[11px] text-[#57534E]"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </form>

        <form
          onSubmit={handleProductSubmit}
          className="space-y-3 rounded-xl border border-[#E6E3DC] bg-white p-5"
        >
          <h2 className="text-sm font-bold text-[#18181B]">Add Menu Item</h2>
          {formError && (
            <p role="alert" className="text-xs font-medium text-[#B91C1C]">
              {formError}
            </p>
          )}
          <div>
            <label htmlFor="prod-cat" className="block text-xs font-medium text-[#57534E]">
              Category
            </label>
            <select
              id="prod-cat"
              value={newProdCatId}
              onChange={(e) => setNewProdCatId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-sm focus:border-[#14532D] focus:outline-none"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {resolveLocalizedCategory(c, lang).name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="prod-name" className="block text-xs font-medium text-[#57534E]">
              Item Name
            </label>
            <input
              id="prod-name"
              type="text"
              required
              value={newProdName}
              onChange={(e) => setNewProdName(e.target.value)}
              placeholder="e.g. Pistachio Oat Latte"
              className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 text-sm focus:border-[#14532D] focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="prod-price" className="block text-xs font-medium text-[#57534E]">
                Price ({currency.toUpperCase()})
              </label>
              <div className="relative mt-1 flex items-center">
                <input
                  id="prod-price"
                  type="number"
                  step={priceStep}
                  min="0"
                  required
                  value={newProdPriceInput}
                  onChange={(e) => setNewProdPriceInput(e.target.value)}
                  className="w-full rounded-lg border border-[#D6D3CB] py-2 pl-3 pr-9 font-mono text-sm focus:border-[#14532D] focus:outline-none"
                />
                <span className="pointer-events-none absolute right-2.5 font-mono text-[11px] font-semibold text-[#57534E]">
                  {currencyLabel}
                </span>
              </div>
            </div>
            <div>
              <label htmlFor="prod-prep" className="block text-xs font-medium text-[#57534E]">
                Prep (min)
              </label>
              <input
                id="prod-prep"
                type="number"
                min="1"
                max="180"
                required
                value={newProdPrepMinutes}
                onChange={(e) => setNewProdPrepMinutes(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 font-mono text-sm focus:border-[#14532D] focus:outline-none"
              />
            </div>
          </div>

          {/* Product Picture Upload & URL */}
          <div>
            <label htmlFor="prod-image-url" className="block text-xs font-medium text-[#57534E]">
              Product Picture
            </label>
            <div className="mt-1.5 flex items-center gap-3">
              <div className="h-14 w-18 shrink-0 overflow-hidden rounded-lg border border-[#E6E3DC] bg-[#F8F7F4]">
                {newProdImageUrl ? (
                  <img
                    src={newProdImageUrl}
                    alt="New product preview"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[#A8A29E]">
                    <Coffee className="h-5 w-5" />
                  </div>
                )}
              </div>
              <div className="flex flex-1 flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={newImageFileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    data-testid="new-product-image-file-input"
                    onChange={handleNewProductFileChange}
                    className="sr-only"
                  />
                  <button
                    type="button"
                    disabled={uploadingNewImage}
                    onClick={() => newImageFileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CB] bg-[#F8F7F4] px-2.5 py-1.5 text-xs font-semibold text-[#18181B] hover:bg-[#EFECE6] disabled:opacity-60"
                  >
                    <ImagePlus className="h-3.5 w-3.5 text-[#14532D]" />
                    {uploadingNewImage ? 'Uploading...' : 'Upload Photo'}
                  </button>
                  {newProdImageUrl && (
                    <button
                      type="button"
                      onClick={() => setNewProdImageUrl('')}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E6E3DC] px-2 py-1.5 text-[11px] font-medium text-[#57534E] hover:bg-[#F3F1EC]"
                    >
                      <X className="h-3 w-3" />
                      Clear
                    </button>
                  )}
                </div>
                <input
                  id="prod-image-url"
                  data-testid="new-product-image-input"
                  type="text"
                  value={newProdImageUrl}
                  onChange={(e) => setNewProdImageUrl(e.target.value)}
                  placeholder="Or paste image URL (/uploads/... or https://...)"
                  className="w-full rounded-lg border border-[#D6D3CB] px-2.5 py-1.5 text-xs focus:border-[#14532D] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="prod-reward-pts" className="block text-xs font-medium text-[#57534E]">
                Reward Cost (pts, optional)
              </label>
              <input
                id="prod-reward-pts"
                type="number"
                min="10"
                max="100000"
                value={newProdRewardPts}
                onChange={(e) => setNewProdRewardPts(e.target.value)}
                placeholder="e.g. 200"
                className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 font-mono text-sm focus:border-[#14532D] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="prod-dietary" className="block text-xs font-medium text-[#57534E]">
                Dietary / Roast Tags
              </label>
              <input
                id="prod-dietary"
                type="text"
                value={newProdDietary}
                onChange={(e) => setNewProdDietary(e.target.value)}
                placeholder="e.g. Oat Milk"
                className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 text-sm focus:border-[#14532D] focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label htmlFor="prod-desc" className="block text-xs font-medium text-[#57534E]">
              Description
            </label>
            <textarea
              id="prod-desc"
              rows={2}
              value={newProdDesc}
              onChange={(e) => setNewProdDesc(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#D6D3CB] px-3 py-2 text-sm focus:border-[#14532D] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={uploadingNewImage}
            className="w-full rounded-lg bg-[#14532D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0F3F22] disabled:opacity-60"
          >
            Create Menu Item
          </button>
        </form>
      </div>

      {/* Right Main Panel: Menu Management Controls + Live Item Editor */}
      <div className="space-y-4 lg:col-span-8">
        <div className="rounded-xl border border-[#E6E3DC] bg-white p-5">
          <div className="flex flex-col justify-between gap-4 border-b border-[#E6E3DC] pb-4 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-bold text-[#18181B]">{st.menuManagementTitle}</h2>
              <p className="mt-0.5 font-mono text-xs text-[#57534E] tabular-nums">
                {counts.total} items · {counts.available} {st.available.toLowerCase()} ·{' '}
                {counts.outOfStock} {st.outOfStock.toLowerCase()}
                {loading ? ` · ${st.syncing}` : ''}
              </p>
            </div>

            {/* Real-Time Guest Storefront Out-of-Stock Switch */}
            <div className="flex items-center gap-3 rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] px-3.5 py-2">
              <div className="flex items-center gap-2">
                <EyeOff className="h-4 w-4 text-[#57534E]" aria-hidden="true" />
                <div>
                  <p className="text-xs font-semibold text-[#18181B]">
                    Hide out-of-stock on guest menu
                  </p>
                  <p className="text-[11px] text-[#57534E]">
                    Updates active table QR menus in real time
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={hideOutOfStockFromGuests}
                aria-label="Hide out-of-stock items on guest menu"
                data-testid="toggle-hide-out-of-stock-guests"
                disabled={savingMenuSettings}
                onClick={() => onToggleHideOutOfStockGuests(!hideOutOfStockFromGuests)}
                dir="ltr"
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-[#14532D] focus:ring-offset-2 disabled:opacity-60 ${
                  hideOutOfStockFromGuests ? 'bg-[#14532D]' : 'bg-[#D6D3CB]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    hideOutOfStockFromGuests ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Search, Category Filter & Admin List Visibility Filter */}
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
                <input
                  type="search"
                  aria-label="Filter menu items"
                  data-testid="menu-search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search drinks, pastries, or descriptions..."
                  className="w-full rounded-lg border border-[#D6D3CB] bg-white py-2 ps-9 pe-3 text-xs text-[#18181B] focus:border-[#14532D] focus:outline-none"
                />
              </div>

              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded-lg border border-[#D6D3CB] bg-white px-3 py-2 text-xs font-medium text-[#18181B] focus:border-[#14532D] focus:outline-none"
              >
                <option value="ALL">{st.allCategories}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {resolveLocalizedCategory(c, lang).name}
                  </option>
                ))}
              </select>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] px-3 py-2 text-xs font-medium text-[#18181B] whitespace-nowrap shrink-0">
              <input
                type="checkbox"
                data-testid="filter-hide-out-of-stock"
                checked={hideOutOfStockInList}
                onChange={(e) => setHideOutOfStockInList(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-[#D6D3CB] accent-[#14532D]"
              />
              Hide out-of-stock in list
            </label>
          </div>

          {/* Menu Items List */}
          <div className="mt-4 divide-y divide-[#F0EDE6]">
            {filteredProducts.length === 0 ? (
              <p className="py-10 text-center text-sm text-[#57534E]">
                No menu items match your current filters.
              </p>
            ) : (
              filteredProducts.map((p) => {
                const draft =
                  priceDrafts[p.id] ?? formatMinorUnitsToInput(p.priceCents, currency, decimals);
                const parsedDraft = Number(draft);
                const isPriceDirty =
                  draft.trim() !== '' &&
                  Number.isFinite(parsedDraft) &&
                  Math.round(parsedDraft * divisor) !== p.priceCents;
                const isBusy = savingProductId === p.id || uploadingRowId === p.id;
                const rowError = priceErrorById[p.id] || imageErrorById[p.id];
                const isEditingUrl = editingImageUrlId === p.id;
                const availStatus: ProductAvailabilityStatus =
                  p.availabilityStatus ?? (p.isAvailable ? 'AVAILABLE' : 'OUT_OF_STOCK');
                const localizedProd = resolveLocalizedProduct(p, lang);
                const localizedCatName = resolveLocalizedCategoryName(
                  p.categoryId,
                  p.categoryName || '',
                  lang,
                  categoriesById
                );

                return (
                  <div
                    key={p.id}
                    data-testid={`menu-item-row-${p.id}`}
                    className={`py-4 ${availStatus !== 'AVAILABLE' ? 'opacity-80' : ''}`}
                  >
                    <div className="flex flex-col gap-3">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        {/* Product Thumbnail */}
                        <div className="h-14 w-18 shrink-0 overflow-hidden rounded-lg border border-[#E6E3DC] bg-[#EFECE6]">
                          {p.imageUrl ? (
                            <img
                              src={p.imageUrl}
                              alt={localizedProd.name}
                              data-testid={`menu-item-thumb-${p.id}`}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[#78716C]">
                              <Coffee className="h-4 w-4" />
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-[#18181B]">
                              {localizedProd.name}
                            </p>
                            <span
                              className={`text-xs font-semibold ${
                                availStatus === 'AVAILABLE'
                                  ? 'text-[#14532D]'
                                  : availStatus === 'TEMPORARILY_UNAVAILABLE'
                                    ? 'text-[#B45309]'
                                    : 'text-[#B91C1C]'
                              }`}
                            >
                              {availStatus === 'AVAILABLE'
                                ? st.available
                                : availStatus === 'TEMPORARILY_UNAVAILABLE'
                                  ? st.tempUnavailable
                                  : st.outOfStock}
                            </span>
                            {p.isFeatured && (
                              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#B45309]">
                                <Sparkles className="h-3 w-3" />
                                {st.featured}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-[#57534E]">
                            {localizedCatName} · {p.prepMinutes} min
                            {localizedProd.dietaryTags ? ` · ${localizedProd.dietaryTags}` : ''}
                          </p>

                          {/* Picture Upload / URL Controls */}
                          <div className="mt-1.5 flex flex-wrap items-center gap-2">
                            <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-[#D6D3CB] bg-[#F8F7F4] px-2 py-0.5 text-[11px] font-semibold text-[#18181B] hover:bg-[#EFECE6]">
                              <ImagePlus className="h-3 w-3 text-[#14532D]" />
                              {uploadingRowId === p.id
                                ? 'Uploading...'
                                : p.imageUrl
                                  ? 'Change Photo'
                                  : 'Add Photo'}
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp,image/gif"
                                data-testid={`product-image-file-${p.id}`}
                                disabled={isBusy}
                                onChange={(e) => handleRowFileUpload(p, e)}
                                className="sr-only"
                              />
                            </label>

                            <button
                              type="button"
                              data-testid={`edit-image-url-btn-${p.id}`}
                              disabled={isBusy}
                              onClick={() => {
                                if (isEditingUrl) {
                                  setEditingImageUrlId(null);
                                } else {
                                  setImageUrlDrafts((prev) => ({
                                    ...prev,
                                    [p.id]: p.imageUrl ?? '',
                                  }));
                                  setEditingImageUrlId(p.id);
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded border border-[#E6E3DC] bg-white px-2 py-0.5 text-[11px] font-medium text-[#57534E] hover:bg-[#F3F1EC]"
                            >
                              <Link2 className="h-3 w-3" />
                              URL
                            </button>

                            {p.imageUrl && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => onUpdateImage(p, null)}
                                className="text-[11px] font-medium text-[#B91C1C] hover:underline"
                              >
                                Remove photo
                              </button>
                            )}
                          </div>

                          {rowError && (
                            <p role="alert" className="mt-1 text-xs font-medium text-[#B91C1C]">
                              {rowError}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 sm:pl-[84px]">
                        {/* Inline Price Editor in TND (millimes / 3 decimals) */}
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            handleCommitPrice(p);
                          }}
                          className="flex items-center gap-1.5"
                        >
                          <label htmlFor={`price-input-${p.id}`} className="sr-only">
                            Price for {p.name} ({currencyLabel})
                          </label>
                          <div className="relative flex items-center">
                            <input
                              id={`price-input-${p.id}`}
                              data-testid={`price-input-${p.id}`}
                              type="number"
                              step={priceStep}
                              min="0"
                              disabled={isBusy}
                              value={draft}
                              onChange={(e) =>
                                setPriceDrafts((prev) => ({
                                  ...prev,
                                  [p.id]: e.target.value,
                                }))
                              }
                              className="w-28 rounded-lg border border-[#D6D3CB] bg-white py-1.5 pl-2.5 pr-8 font-mono text-xs font-semibold text-[#18181B] tabular-nums focus:border-[#14532D] focus:outline-none"
                            />
                            <span className="pointer-events-none absolute right-2 font-mono text-[11px] font-semibold text-[#57534E]">
                              {currencyLabel}
                            </span>
                          </div>
                          <button
                            type="submit"
                            data-testid={`save-price-${p.id}`}
                            disabled={!isPriceDirty || isBusy}
                            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                              isPriceDirty
                                ? 'bg-[#14532D] text-white hover:bg-[#0F3F22]'
                                : 'border border-[#E6E3DC] bg-[#F8F7F4] text-[#78716C] opacity-60'
                            }`}
                          >
                            {isBusy && isPriceDirty ? 'Saving...' : 'Update Price'}
                          </button>
                        </form>

                        {/* Inline Loyalty Reward Points Cost Editor */}
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            handleCommitRewardPoints(p);
                          }}
                          className="flex items-center gap-1"
                        >
                          <label htmlFor={`reward-input-${p.id}`} className="sr-only">
                            Reward points cost for {p.name}
                          </label>
                          <div className="relative flex items-center">
                            <input
                              id={`reward-input-${p.id}`}
                              type="number"
                              min="10"
                              max="100000"
                              disabled={isBusy}
                              value={rewardDrafts[p.id] ?? ''}
                              onChange={(e) =>
                                setRewardDrafts((prev) => ({
                                  ...prev,
                                  [p.id]: e.target.value,
                                }))
                              }
                              placeholder="No pts"
                              className="w-24 rounded-lg border border-[#D6D3CB] bg-white py-1.5 pl-2 pr-7 font-mono text-xs text-[#18181B] tabular-nums focus:border-[#14532D] focus:outline-none"
                            />
                            <span className="pointer-events-none absolute right-2 font-mono text-[10px] font-semibold text-[#57534E]">
                              pts
                            </span>
                          </div>
                          {((rewardDrafts[p.id] ?? '').trim() !==
                            (p.rewardPointsCost ? String(p.rewardPointsCost) : '')) && (
                            <button
                              type="submit"
                              disabled={isBusy}
                              className="rounded-lg bg-[#18181B] px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-[#27272A]"
                            >
                              Save Pts
                            </button>
                          )}
                        </form>

                        {onToggleFeatured && (
                          <button
                            type="button"
                            aria-pressed={Boolean(p.isFeatured)}
                            aria-label={`Toggle featured highlight for ${localizedProd.name}`}
                            data-testid={`featured-toggle-${p.id}`}
                            disabled={isBusy}
                            onClick={() => onToggleFeatured(p, !p.isFeatured)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                              p.isFeatured
                                ? 'border-[#B45309]/40 bg-[#B45309]/10 text-[#B45309]'
                                : 'border-[#D6D3CB] bg-white text-[#57534E] hover:bg-[#F8F7F4]'
                            }`}
                          >
                            <Sparkles className="h-3 w-3" />
                            {st.featured}
                          </button>
                        )}

                        {onUpdateAvailabilityStatus && (
                          <select
                            aria-label={`Availability status for ${localizedProd.name}`}
                            data-testid={`availability-status-${p.id}`}
                            disabled={isBusy}
                            value={availStatus}
                            onChange={(e) =>
                              onUpdateAvailabilityStatus(
                                p,
                                e.target.value as ProductAvailabilityStatus
                              )
                            }
                            className="rounded-lg border border-[#D6D3CB] bg-white px-2 py-1.5 text-xs font-semibold text-[#18181B] focus:border-[#14532D] focus:outline-none disabled:opacity-60"
                          >
                            <option value="AVAILABLE">{st.available}</option>
                            <option value="TEMPORARILY_UNAVAILABLE">{st.tempUnavailable}</option>
                            <option value="OUT_OF_STOCK">{st.outOfStock}</option>
                          </select>
                        )}

                        {/* Real-Time Availability Toggle */}
                        <button
                          type="button"
                          role="switch"
                          aria-checked={p.isAvailable}
                          aria-label={`Toggle availability for ${localizedProd.name}`}
                          data-testid={`availability-toggle-${p.id}`}
                          disabled={isBusy}
                          onClick={() => onToggleAvailability(p)}
                          className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                            p.isAvailable
                              ? 'border-[#14532D]/30 bg-[#14532D]/5 text-[#14532D] hover:bg-[#14532D]/10'
                              : 'border-[#D6D3CB] bg-[#F8F7F4] text-[#57534E] hover:bg-[#EFECE6]'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            dir="ltr"
                            className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                              p.isAvailable ? 'bg-[#14532D]' : 'bg-[#A8A29E]'
                            }`}
                          >
                            <span
                              className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                                p.isAvailable ? 'translate-x-3.5' : 'translate-x-0.5'
                              }`}
                            />
                          </span>
                          {p.isAvailable ? st.available : st.outOfStock}
                        </button>

                        <button
                          type="button"
                          aria-label={`Delete ${p.name}`}
                          disabled={isBusy}
                          onClick={() => onDeleteProduct(p.id)}
                          className="rounded-lg border border-[#DC2626]/30 p-1.5 text-[#B91C1C] hover:bg-[#DC2626]/5 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {isEditingUrl && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleCommitRowImageUrl(p);
                        }}
                        className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-[#E6E3DC] bg-[#F8F7F4] p-2.5"
                      >
                        <input
                          type="text"
                          aria-label={`Image URL for ${p.name}`}
                          data-testid={`image-url-input-${p.id}`}
                          value={imageUrlDrafts[p.id] ?? ''}
                          onChange={(e) =>
                            setImageUrlDrafts((prev) => ({
                              ...prev,
                              [p.id]: e.target.value,
                            }))
                          }
                          placeholder="Paste /uploads/... or https://... image URL"
                          className="min-w-[200px] flex-1 rounded-md border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs focus:border-[#14532D] focus:outline-none"
                        />
                        <button
                          type="submit"
                          data-testid={`save-image-url-${p.id}`}
                          disabled={isBusy}
                          className="rounded-md bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0F3F22]"
                        >
                          Save Photo
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingImageUrlId(null)}
                          className="rounded-md border border-[#D6D3CB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#57534E] hover:bg-[#EFECE6]"
                        >
                          Cancel
                        </button>
                      </form>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
