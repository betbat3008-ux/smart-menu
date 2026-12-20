import React, { useMemo, useState } from 'react';
import { Check, Sparkles, X } from 'lucide-react';
import type { ProductDto, RestaurantDto } from '../lib/types';
import {
  GUEST_I18N,
  resolveLocalizedProduct,
  type LangCode,
} from '../shared/i18n';
import {
  computeModifierExtraCents,
  getDefaultModifiersForProduct,
  getModifierGroupsForProduct,
  type ModifierOption,
  type SelectedModifiersState,
} from '../shared/modifiers';
import { formatCents } from '../shared/orderRules';

interface ProductModifierModalProps {
  isOpen: boolean;
  onClose: () => void;
  product: ProductDto;
  categoryName?: string;
  restaurant: RestaurantDto;
  lang: LangCode;
  initialModifiers?: SelectedModifiersState;
  isReward?: boolean;
  onConfirm: (modifiers: SelectedModifiersState) => void;
  isEditing?: boolean;
}

export const ProductModifierModal: React.FC<ProductModifierModalProps> = ({
  isOpen,
  onClose,
  product,
  categoryName,
  restaurant,
  lang,
  initialModifiers,
  isReward = false,
  onConfirm,
  isEditing = false,
}) => {
  const t = GUEST_I18N[lang] ?? GUEST_I18N.en;
  const groups = useMemo(
    () => getModifierGroupsForProduct(product.id, product.name, categoryName || product.categoryName),
    [product, categoryName]
  );

  const defaultModifiers = useMemo(
    () =>
      initialModifiers ??
      getDefaultModifiersForProduct(product.id, product.name, categoryName || product.categoryName),
    [product, categoryName, initialModifiers]
  );

  const [selected, setSelected] = useState<SelectedModifiersState>(defaultModifiers);

  // Sync when reopened or product changes
  React.useEffect(() => {
    if (isOpen) {
      setSelected(
        initialModifiers ??
          getDefaultModifiersForProduct(product.id, product.name, categoryName || product.categoryName)
      );
    }
  }, [isOpen, product, categoryName, initialModifiers]);

  if (!isOpen) return null;

  const locProduct = resolveLocalizedProduct(product, lang);
  const extraCents = computeModifierExtraCents(selected);
  const unitPriceCents = isReward ? 0 : product.priceCents + extraCents;

  const handleSelectSingle = (
    groupKey: 'size' | 'milk' | 'temperature',
    optionId: string
  ) => {
    setSelected((prev) => ({
      ...prev,
      [groupKey]: optionId,
    }));
  };

  const handleToggleExtra = (extraKey: 'extraShot' | 'extraSyrup') => {
    setSelected((prev) => ({
      ...prev,
      [extraKey]: !prev[extraKey],
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm(selected);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="modifier-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
    >
      <div className="relative flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--guest-border)] bg-[var(--guest-surface)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--guest-border)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-4 w-4 text-[var(--guest-primary-text)]" />
            <h3
              id="modifier-modal-title"
              className="text-base font-bold text-[var(--guest-text)] [font-family:var(--guest-heading-font)]"
            >
              {isEditing ? t.editOptions : t.customizeDrink}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--guest-text-muted)] hover:bg-[var(--guest-surface-muted)] hover:text-[var(--guest-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Product summary card */}
        <div className="flex items-center gap-3.5 border-b border-[var(--guest-border)] bg-[var(--guest-surface-muted)]/40 px-5 py-3.5">
          {product.imageUrl && (
            <img
              src={product.imageUrl}
              alt={locProduct.name}
              className="h-14 w-14 rounded-xl object-cover border border-[var(--guest-border)]"
            />
          )}
          <div className="min-w-0 flex-1">
            <h4 className="text-sm font-bold text-[var(--guest-text)] truncate">
              {locProduct.name}
            </h4>
            <p className="text-xs text-[var(--guest-text-muted)]">
              {isReward ? (
                <span className="font-semibold text-[var(--guest-primary)]">{t.freeTag}</span>
              ) : (
                <span>
                  {formatCents(product.priceCents, restaurant.currency, restaurant.currencyDecimals)}
                </span>
              )}
            </p>
          </div>
        </div>

        {/* Scrollable Groups */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {groups.map((group) => {
            const isExtrasGroup = group.isMulti;

            return (
              <div key={group.group} className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase tracking-wider text-[var(--guest-text-muted)]">
                    {group.title[lang] || group.title.en}
                  </label>
                  {!isExtrasGroup && (
                    <span className="text-[11px] text-[var(--guest-text-muted)]">
                      {group.group === 'size' ? t.sizeLabel : group.group === 'milk' ? t.milkLabel : t.tempLabel}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {group.options.map((option: ModifierOption) => {
                    let isSelected = false;

                    if (group.group === 'size') {
                      isSelected = selected.size === option.id;
                    } else if (group.group === 'milk') {
                      isSelected = selected.milk === option.id;
                    } else if (group.group === 'temperature') {
                      isSelected = selected.temperature === option.id;
                    } else if (isExtrasGroup) {
                      if (option.id === 'extra_shot') {
                        isSelected = Boolean(selected.extraShot);
                      } else if (option.id === 'extra_syrup') {
                        isSelected = Boolean(selected.extraSyrup);
                      }
                    }

                    const handleClick = () => {
                      if (group.group === 'size') {
                        handleSelectSingle('size', option.id);
                      } else if (group.group === 'milk') {
                        handleSelectSingle('milk', option.id);
                      } else if (group.group === 'temperature') {
                        handleSelectSingle('temperature', option.id);
                      } else if (isExtrasGroup) {
                        if (option.id === 'extra_shot') {
                          handleToggleExtra('extraShot');
                        } else if (option.id === 'extra_syrup') {
                          handleToggleExtra('extraSyrup');
                        }
                      }
                    };

                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={handleClick}
                        data-testid={`modifier-option-${option.id}`}
                        className={`flex items-center justify-between rounded-xl border p-3 text-start transition-all ${
                          isSelected
                            ? 'border-[var(--guest-primary)] bg-[var(--guest-primary)]/10 text-[var(--guest-text)] ring-1 ring-[var(--guest-primary)]'
                            : 'border-[var(--guest-border)] bg-[var(--guest-surface)] text-[var(--guest-text-muted)] hover:border-[var(--guest-primary)]/40 hover:text-[var(--guest-text)]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                              isSelected
                                ? 'border-[var(--guest-primary)] bg-[var(--guest-primary)] text-white'
                                : 'border-[var(--guest-border)]'
                            }`}
                          >
                            {isSelected && <Check className="h-3 w-3" strokeWidth={3} />}
                          </div>
                          <span className="text-xs font-semibold text-[var(--guest-text)]">
                            {option.name[lang] || option.name.en}
                          </span>
                        </div>

                        <span
                          dir="ltr"
                          className={`font-mono text-xs tabular-nums ${
                            option.priceCents > 0
                              ? 'font-semibold text-[var(--guest-primary-text)]'
                              : 'text-[var(--guest-text-muted)]'
                          }`}
                        >
                          {option.priceCents > 0
                            ? `+${formatCents(option.priceCents, restaurant.currency, restaurant.currencyDecimals)}`
                            : t.includedLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </form>

        {/* Footer with updated line total and confirm button */}
        <div className="border-t border-[var(--guest-border)] bg-[var(--guest-surface)] p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between text-xs text-[var(--guest-text-muted)]">
            <span>{t.subtotalLabel}</span>
            <span dir="ltr" className="font-mono font-bold text-sm text-[var(--guest-text)] tabular-nums">
              {formatCents(unitPriceCents, restaurant.currency, restaurant.currencyDecimals)}
            </span>
          </div>

          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-xl border border-[var(--guest-border)] py-2.5 text-xs font-semibold text-[var(--guest-text)] hover:bg-[var(--guest-surface-muted)]"
            >
              {t.cancelOrder}
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              data-testid="confirm-modifiers-button"
              className="flex-2 rounded-xl bg-[var(--guest-primary)] py-2.5 text-xs font-semibold text-white shadow-sm transition-opacity hover:opacity-90"
            >
              {isEditing ? t.saveChanges : t.addToOrder} ·{' '}
              <span dir="ltr" className="font-mono tabular-nums">
                {formatCents(unitPriceCents, restaurant.currency, restaurant.currencyDecimals)}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
